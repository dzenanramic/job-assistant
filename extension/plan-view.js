// The Plan tab. It exists only while the server charges.
import { t } from "./i18n.js";
import { getLicense, saveLicense } from "./plan.js";
import { node } from "./render.js";

const FEATURES = [
  ["analysis", "planAnalyses"],
  ["tailor", "planEdits"],
  ["cover_letter", "planLetters"],
];

// The text beside it says the same, so screen readers skip it.
export const meter = (doc, { remaining, limit }) => {
  const parts = limit <= 10 ? limit : 1;
  const box = node(doc, "div", "meter");
  box.setAttribute("aria-hidden", "true");
  for (let part = 0; part < parts; part++) {
    const fill = node(doc, "i");
    const share = (remaining * parts) / limit - part;
    fill.style.width = `${Math.round(Math.min(Math.max(share, 0), 1) * 100)}%`;
    const segment = node(doc, "span");
    segment.append(fill);
    box.append(segment);
  }
  return box;
};

const day = (value) =>
  new Date(value).toLocaleDateString(t("localeCode"), {
    day: "numeric",
    month: "long",
    year: "numeric",
    // resets_on is a date without a time
    ...(value.length === 10 && { timeZone: "UTC" }),
  });

// `load(key)` asks the server; without a key it uses the saved one.
export const createPlan = ({
  elements: { title, status, usage, offer, offerTitle, uses, edits, letters, buy, form, key, use, remove, error },
  load,
  open,
  onChange,
}) => {
  const doc = title.ownerDocument;
  // null: unknown, or the server does not charge. Nothing is shown then.
  let plan = null;
  let version = 0;
  let hasKey = false;

  const showError = (message) => {
    error.textContent = message;
    error.hidden = !message;
  };

  const draw = () => {
    if (!plan) return;
    const pro = plan.plan === "pro";
    title.textContent = t(pro ? "planPass" : "planFree");
    const ended = plan.license === "invalid";
    status.className = ended ? "notice" : "small";
    status.textContent = ended
      ? t("planEnded")
      : pro && plan.pass_ends
        ? t("planUntil", day(plan.pass_ends))
        : "";
    status.hidden = !status.textContent;

    const shown = FEATURES.filter(([name]) => plan.allowances[name]?.limit);
    const rows = shown.flatMap(
      ([name, label], index) => {
        const { remaining, limit, resets_on: resets } = plan.allowances[name];
        const row = node(doc, "li");
        const words = node(doc, "div", "plan-row");
        words.append(
          node(doc, "span", "", t(label)),
          node(doc, "span", "small", t("planLeft", remaining, limit)),
        );
        row.append(words, meter(doc, { remaining, limit }));
        // said once for the features that start again together
        const next = plan.allowances[shown[index + 1]?.[0]];
        return next?.resets_on === resets
          ? [row]
          : [row, node(doc, "li", "meta", t("planResets", day(resets)))];
      },
    );
    usage.replaceChildren(...rows);

    offer.hidden = pro;
    offerTitle.textContent = plan.price
      ? t("planOfferPrice", plan.price)
      : t("planPass");
    const gives = plan.pass_uses ?? {};
    uses.textContent = t("planOfferAnalyses", gives.analysis);
    edits.textContent = t("planOfferEdits", gives.tailor);
    letters.textContent = t("planOfferLetters", gives.cover_letter);
    form.hidden = pro;
    remove.hidden = !hasKey;
  };

  const apply = async (next) => {
    hasKey = !!(await getLicense());
    plan = next && next.plan !== "unlimited" ? next : null;
    draw();
    onChange();
  };

  // A failure keeps what is known: the server decides at every request anyway.
  const refresh = async () => {
    const mine = ++version;
    try {
      const next = await load();
      if (mine === version) await apply(next);
    } catch (failure) {
      console.error(failure);
    }
  };

  buy.addEventListener("click", () => {
    // The address comes from the server, so only a web page is opened.
    if (/^https:\/\//.test(plan?.checkout_url ?? "")) open(plan.checkout_url);
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const candidate = key.value.trim();
    if (!candidate || use.disabled) return;
    showError("");
    use.disabled = true;
    const mine = ++version;
    try {
      const next = await load(candidate);
      if (next?.license !== "valid") {
        showError(t("planKeyRefused"));
        return;
      }
      await saveLicense(candidate);
      key.value = "";
      if (mine === version) await apply(next);
    } catch (failure) {
      console.error(failure);
      showError(failure.message);
    } finally {
      use.disabled = false;
    }
  });

  remove.addEventListener("click", async () => {
    showError("");
    await saveLicense("");
    await refresh();
  });

  return {
    refresh,
    // { plan, allowances, ... } or null
    current: () => plan,
  };
};
