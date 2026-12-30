// The "Tailor my CV" section. Suggestions hold lines of the CV, so they are kept
// in the panel's memory only and are gone when it closes.
import { t } from "./i18n.js";
import { node } from "./render.js";

// The suggested text, with the words the CV does not contain underlined.
const suggestion = (doc, { suggested, flagged }) => {
  const words = flagged
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((word) => word.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"));
  const parts = words.length
    ? suggested.split(
        new RegExp(`(?<![\\p{L}\\p{N}])(${words.join("|")})(?![\\p{L}\\p{N}])`, "u"),
      )
    : [suggested];
  if (parts.length === 1) return node(doc, "p", "tailor-text", suggested);
  const text = node(doc, "p", "tailor-text");
  // split() puts what the group matched at the odd positions
  text.append(
    ...parts.map((part, index) =>
      node(doc, "span", index % 2 ? "unproven" : "", part),
    ),
  );
  return text;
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
  const spinner = node(doc, "span", "spinner");
  spinner.setAttribute("aria-hidden", "true");
  spinner.hidden = true;
  button.prepend(spinner);
  // Per edit on screen, where the focus goes when the one before it is dismissed.
  const copyButtons = new WeakMap();

  const editCard = (result, edit) => {
    const card = node(doc, "div", "tailor-edit");
    const copyButton = node(doc, "button", "", t("tailorCopy"));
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
    const dismiss = node(doc, "button", "text", t("tailorDismiss"));
    dismiss.type = "button";
    dismiss.addEventListener("click", () => {
      const index = result.edits.indexOf(edit);
      result.edits = result.edits.filter((other) => other !== edit);
      card.remove();
      if (!result.edits.length) draw(true);
      // The focus would otherwise go back to the top of the panel.
      const next = result.edits[index] ?? result.edits[index - 1];
      (next ? copyButtons.get(next) : button).focus();
    });
    const actions = node(doc, "div", "tailor-actions");
    actions.append(copyButton, dismiss);
    copyButtons.set(edit, copyButton);
    const original = node(doc, "p", "tailor-text");
    original.append(node(doc, "mark", "", edit.original));

    card.append(
      node(doc, "p", "meta tailor-for", t("tailorFor", edit.requirement)),
      node(doc, "p", "meta", t("tailorBefore")),
      original,
      node(doc, "p", "meta", t("tailorAfter")),
      suggestion(doc, edit),
      node(doc, "p", "small", edit.reason),
      ...(edit.flagged.length
        ? [
            node(
              doc,
              "p",
              "small unproven-note",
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
          node(doc, "p", "small", t("tailorCheck")),
          ...result.edits.map((edit) => editCard(result, edit)),
        ]
      : [node(doc, "p", "small", t("tailorNone"))];
    if (result.missing.length) {
      const questions = node(doc, "ul", "points");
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
    button.hidden = !current;
    // The section has nothing to show before the first click.
    section.hidden = true;
    if (!current) return;
    const { key } = current;
    const result = results.get(key);
    const busy = pending.has(key);
    button.disabled = busy;
    button.setAttribute("aria-busy", String(busy));
    spinner.hidden = !busy;
    // The next thing to press, until there are edits.
    button.className = result ? "" : "primary";
    status.textContent = busy ? t("tailorWorking") : "";
    error.textContent = errors.get(key) ?? "";
    error.hidden = !errors.has(key);
    section.hidden = !(result || busy || errors.has(key));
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
    // Whether there is something to show for this key, or soon will be.
    has: (key) => results.has(key) || pending.has(key) || errors.has(key),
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
