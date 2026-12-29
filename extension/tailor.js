// The "Tailor my CV" section. Suggestions hold lines of the CV, so they are kept
// in the panel's memory only and are gone when it closes.
import { t } from "./i18n.js";

// Model output is untrusted, so it is only ever written as text.
const node = (doc, tag, className, text = "") => {
  const element = doc.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
};

export const createTailor = ({
  elements: { section, button, status, error, list },
  copy,
}) => {
  const doc = section.ownerDocument;
  const results = new Map();
  const errors = new Map();
  const pending = new Set();
  // Bumped by clear(), so a request that was still running cannot put lines of a
  // removed CV back.
  let generation = 0;
  // What the panel is about: { key, run }, or null when there is nothing to tailor.
  let current = null;
  let drawn;

  const editCard = (result, edit) => {
    const card = node(doc, "div", "tailor-edit");
    const copyButton = node(doc, "button", "plain", t("tailorCopy"));
    copyButton.type = "button";
    copyButton.addEventListener("click", async () => {
      try {
        await copy(edit.suggested);
        copyButton.textContent = t("tailorCopied");
      } catch (failure) {
        console.error(failure);
        copyButton.textContent = t("tailorCopyFailed");
      }
    });
    const dismiss = node(doc, "button", "plain", t("tailorDismiss"));
    dismiss.type = "button";
    dismiss.addEventListener("click", () => {
      result.edits = result.edits.filter((other) => other !== edit);
      card.remove();
      if (!result.edits.length) draw(true);
    });
    const actions = node(doc, "div", "tailor-actions");
    actions.append(copyButton, dismiss);

    card.append(
      node(doc, "p", "tailor-label", t("tailorFor", edit.requirement)),
      node(doc, "p", "tailor-label", t("tailorBefore")),
      node(doc, "p", "tailor-text", edit.original),
      node(doc, "p", "tailor-label", t("tailorAfter")),
      node(doc, "p", "tailor-text", edit.suggested),
      node(doc, "p", "tailor-reason", edit.reason),
      ...(edit.flagged.length
        ? [
            node(
              doc,
              "p",
              "tailor-flag",
              t("tailorFlagged", edit.flagged.join(", ")),
            ),
          ]
        : []),
      actions,
    );
    return card;
  };

  const resultNodes = (result) => {
    const nodes = result.edits.length
      ? [
          node(doc, "p", "tailor-reason", t("tailorCheck")),
          ...result.edits.map((edit) => editCard(result, edit)),
        ]
      : [node(doc, "p", "tailor-reason", t("tailorNone"))];
    if (result.missing.length) {
      const questions = node(doc, "ul", "");
      questions.append(
        ...result.missing.map((item) =>
          node(doc, "li", "", t("tailorQuestion", item)),
        ),
      );
      nodes.push(node(doc, "h3", "", t("tailorQuestionsTitle")), questions);
    }
    return nodes;
  };

  // The cards are rebuilt only when their content changes, so that "Copied" and
  // the focus survive the panel's frequent redraws.
  const draw = (force = false) => {
    section.hidden = !current;
    if (!current) return;
    const { key } = current;
    const result = results.get(key);
    const busy = pending.has(key);
    button.disabled = busy;
    status.textContent = busy ? t("tailorWorking") : "";
    error.textContent = errors.get(key) ?? "";
    error.hidden = !errors.has(key);
    if (force || drawn !== (result ?? null)) {
      drawn = result ?? null;
      list.replaceChildren(...(result ? resultNodes(result) : []));
    }
  };

  button.addEventListener("click", async () => {
    if (!current || pending.has(current.key)) return;
    const { key, run } = current;
    const started = generation;
    pending.add(key);
    errors.delete(key);
    draw();
    try {
      const response = await run();
      if (started === generation) results.set(key, response);
    } catch (failure) {
      console.error(failure);
      if (started === generation) {
        errors.set(key, t("errorPrefix", failure.message));
      }
    } finally {
      if (started === generation) pending.delete(key);
      draw();
    }
  });

  return {
    show(context) {
      current = context;
      draw();
    },
    clear() {
      generation++;
      results.clear();
      errors.clear();
      pending.clear();
      current = null;
      draw();
    },
  };
};
