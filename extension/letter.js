// The "Cover letter" section. A draft is built from the CV, so it stays in the
// panel's memory, unless the job is saved: then `persist` keeps it with the job.
import { t } from "./i18n.js";

const SAVE_DELAY_MS = 400;
const CONFIRM_MS = 5000;

// What only the user knows, e.g. "[why this company interests you]".
export const placeholders = (text) => text.match(/\[[^[\]\n]{1,120}\]/g) ?? [];

// Model output is untrusted, so it is only ever written as text or as the value
// of the text area.
export const createLetter = ({
  elements: {
    section,
    toggle,
    tone,
    length,
    button,
    status,
    error,
    draft: box,
    text: area,
    removed,
    removedList,
    flagged,
    copyButton,
    warning,
  },
  copy,
  persist,
}) => {
  const doc = section.ownerDocument;
  const label = button.textContent;
  const spinner = doc.createElement("span");
  spinner.className = "spinner";
  spinner.setAttribute("aria-hidden", "true");
  const toggleSpinner = doc.createElement("span");
  toggleSpinner.className = "spinner";
  toggleSpinner.setAttribute("aria-hidden", "true");
  toggleSpinner.hidden = true;
  toggle.prepend(toggleSpinner);
  // Per key: { jobKey, text, generated, stored, removed, flagged, timer, writing }
  const drafts = new Map();
  const errors = new Map();
  const pending = new Set();
  // Bumped by clear(), so a request that was still running cannot put a draft of
  // a removed CV back.
  let generation = 0;
  // What the panel is about: { key, jobKey, saved, run }, or null.
  let current = null;
  let shownKey;
  let confirmTimer;
  // Whether the section is shown, under the button that names it.
  let open = false;

  const resetConfirm = () => {
    clearTimeout(confirmTimer);
    confirmTimer = undefined;
  };

  const save = async (key, draft) => {
    clearTimeout(draft.timer);
    draft.timer = undefined;
    if (draft.text === draft.stored) return;
    draft.writing++;
    const previous = draft.stored;
    draft.stored = draft.text;
    try {
      await persist(draft.jobKey, draft.text);
    } catch (failure) {
      console.error(failure);
      draft.stored = previous;
      errors.set(key, t("errorPrefix", failure.message));
      draw();
    } finally {
      draft.writing--;
    }
  };

  const item = (text) => {
    const li = doc.createElement("li");
    li.textContent = text;
    return li;
  };

  const draw = () => {
    toggle.hidden = !current;
    section.hidden = !current || !open;
    toggle.setAttribute("aria-expanded", String(open));
    // Closed while a draft is being written: the button says that it is.
    toggleSpinner.hidden = open || !pending.has(current?.key);
    if (!current) return;
    const { key } = current;
    const draft = drafts.get(key);
    const busy = pending.has(key);
    button.disabled = busy;
    button.textContent =
      confirmTimer !== undefined
        ? t("letterConfirm")
        : draft
          ? t("letterRegenerate")
          : label;
    button.setAttribute("aria-busy", String(busy));
    // Writing the label removed it.
    if (busy) button.prepend(spinner);
    status.textContent = busy
      ? t("letterWorking")
      : draft?.empty
        ? t("letterNone")
        : "";
    error.textContent = errors.get(key) ?? "";
    error.hidden = !errors.has(key);

    box.hidden = !draft;
    // Nothing to edit when the whole draft was removed or none was written.
    area.hidden = copyButton.hidden =
      !!draft && !draft.text && draft.generated === "";
    // Edits made while a new draft is on its way would be lost without asking.
    area.readOnly = busy;
    // Left alone if unchanged, so the cursor stays where it is.
    const text = draft?.text ?? "";
    if (shownKey !== key || area.value !== text) {
      area.value = text;
      warning.textContent = "";
      copyButton.textContent = t("letterCopy");
    }
    shownKey = key;
    removed.hidden = !draft?.removed.length;
    removedList.replaceChildren(...(draft?.removed ?? []).map(item));
    flagged.hidden = !draft?.flagged.length;
    flagged.textContent = draft?.flagged.length
      ? t("letterFlagged", draft.flagged.join(", "))
      : "";
  };

  const setOpen = (value) => {
    open = value;
    resetConfirm();
    draw();
  };
  toggle.addEventListener("click", () => setOpen(!open));

  area.addEventListener("input", () => {
    const draft = current && drafts.get(current.key);
    if (!draft) return;
    const { key } = current;
    draft.text = area.value;
    resetConfirm();
    button.textContent = t("letterRegenerate");
    copyButton.textContent = t("letterCopy");
    if (!placeholders(draft.text).length) warning.textContent = "";
    clearTimeout(draft.timer);
    // Saved while typing, as closing the panel fires no "change".
    draft.timer = setTimeout(() => save(key, draft), SAVE_DELAY_MS);
  });
  area.addEventListener("change", () => {
    const draft = current && drafts.get(current.key);
    if (draft) return save(current.key, draft);
  });

  copyButton.addEventListener("click", async () => {
    const left = placeholders(area.value);
    warning.textContent = left.length
      ? t("letterPlaceholders", left.join(", "))
      : "";
    try {
      await copy(area.value);
      copyButton.textContent = t("letterCopied");
    } catch (failure) {
      console.error(failure);
      copyButton.textContent = t("letterCopyFailed");
    }
  });

  button.addEventListener("click", async () => {
    if (!current || pending.has(current.key)) return;
    const { key, jobKey, run } = current;
    const before = drafts.get(key);
    // The first click asks, the second one replaces the user's edits.
    const edited = before && before.text && before.text !== before.generated;
    if (edited && confirmTimer === undefined) {
      confirmTimer = setTimeout(() => {
        resetConfirm();
        draw();
      }, CONFIRM_MS);
      draw();
      return;
    }
    resetConfirm();
    const started = generation;
    pending.add(key);
    errors.delete(key);
    draw();
    try {
      const response = await run({ tone: tone.value, length: length.value });
      if (started !== generation) return;
      const draft = drafts.get(key) ?? {
        jobKey,
        text: "",
        stored: "",
        writing: 0,
      };
      // Nothing usable came back: an earlier draft is worth more than nothing.
      draft.empty = !response.letter;
      if (response.letter || !draft.text) {
        draft.generated = response.letter;
        draft.text = response.letter;
        draft.removed = response.removed;
        draft.flagged = response.flagged;
      }
      drafts.set(key, draft);
      // Not awaited: the draft is shown without waiting for storage.
      if (response.letter) save(key, draft);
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
  button.addEventListener("blur", () => {
    if (confirmTimer === undefined) return;
    resetConfirm();
    draw();
  });

  return {
    // Whether there is something to show for this key, or soon will be.
    has: (key) => drafts.has(key) || pending.has(key) || errors.has(key),
    close() {
      setOpen(false);
    },
    show(context) {
      // Another job or CV starts closed.
      if (context?.key !== current?.key) {
        resetConfirm();
        open = false;
      }
      current = context;
      if (current?.saved !== undefined) {
        const { key, jobKey, saved } = current;
        const draft = drafts.get(key);
        if (!draft) {
          // Saved earlier: treated as the user's own text.
          drafts.set(key, {
            jobKey,
            text: saved,
            generated: null,
            stored: saved,
            removed: [],
            flagged: [],
            writing: 0,
          });
        } else if (
          saved !== draft.stored &&
          draft.timer === undefined &&
          !draft.writing
        ) {
          // Edited in My jobs or in another window.
          draft.text = saved;
          draft.stored = saved;
        }
      }
      draw();
    },
    // The draft to keep when the job is saved.
    draftFor(key) {
      return drafts.get(key)?.text || undefined;
    },
    clear() {
      generation++;
      resetConfirm();
      // What the user typed into a saved job's letter is not dropped.
      for (const [key, draft] of drafts) {
        if (draft.timer !== undefined) save(key, draft);
      }
      drafts.clear();
      errors.clear();
      pending.clear();
      current = null;
      shownKey = undefined;
      open = false;
      area.value = "";
      warning.textContent = "";
      removedList.replaceChildren();
      flagged.textContent = "";
      draw();
    },
  };
};
