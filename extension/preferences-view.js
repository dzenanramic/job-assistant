// The "Your preferences" form of the side panel.
import "./localize.js";
import { t } from "./i18n.js";
import {
  BASES,
  CATEGORIES,
  CHOICES,
  CURRENCIES,
  PERIODS,
  PREFERENCES_KEY,
  categoryName,
  clearPreferences,
  getPreferences,
  languageName,
  normalizePreferences,
  parseLocations,
  savePreferences,
  valueName,
} from "./preferences.js";

const form = document.getElementById("preferenceForm");
const clearButton = document.getElementById("clearPreferences");
const message = document.getElementById("preferenceMessage");

const element = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const select = (options, label) => {
  const node = element(
    "select",
    {},
    ...options.map(([value, textContent]) =>
      element("option", { value, textContent }),
    ),
  );
  node.setAttribute("aria-label", label);
  return node;
};

const named = (values) => values.map((value) => [value, valueName(value)]);

const controls = {};

const build = () => {
  for (const kind of CATEGORIES) {
    const name = categoryName(kind);
    const control = {
      level: select(
        [
          ["", t("prefNice")],
          ["yes", t("prefDealBreaker")],
        ],
        `${name}: ${t("prefLevel")}`,
      ),
    };
    let inputs;
    if (kind === "locations") {
      control.text = element("input", {
        type: "text",
        placeholder: t("prefLocationsHint"),
      });
      control.text.setAttribute("aria-label", name);
      inputs = [control.text];
    } else if (kind === "salary") {
      control.min = element("input", {
        type: "number",
        min: "0",
        placeholder: t("prefSalaryMin"),
      });
      control.min.setAttribute("aria-label", t("prefSalaryMin"));
      control.currency = select(
        CURRENCIES.map((code) => [code, code]),
        t("prefCurrency"),
      );
      control.period = select(named(PERIODS), t("prefPeriod"));
      control.basis = select(
        [["", t("prefBasisUnset")], ...named(BASES)],
        t("prefBasis"),
      );
      inputs = [control.min, control.currency, control.period, control.basis];
    } else {
      control.boxes = CHOICES[kind].map((value) =>
        element("input", { type: "checkbox", value }),
      );
      inputs = control.boxes.map((box) =>
        element(
          "label",
          {},
          box,
          kind === "languages" ? languageName(box.value) : valueName(box.value),
        ),
      );
    }
    controls[kind] = control;
    form.append(
      element(
        "fieldset",
        {},
        element("legend", { textContent: name }),
        element("div", { className: "preference-inputs" }, ...inputs),
        control.level,
      ),
    );
  }
};

const read = () =>
  normalizePreferences(
    Object.fromEntries(
      Object.entries(controls).map(([kind, control]) => {
        const value = { dealBreaker: control.level.value === "yes" };
        if (kind === "locations") {
          value.values = parseLocations(control.text.value);
        } else if (kind === "salary") {
          value.min = Number(control.min.value);
          for (const name of ["currency", "period", "basis"]) {
            value[name] = control[name].value;
          }
        } else {
          value.values = control.boxes
            .filter((box) => box.checked)
            .map((box) => box.value);
        }
        return [kind, value];
      }),
    ),
  );

const fill = (preferences) => {
  for (const [kind, control] of Object.entries(controls)) {
    const value = preferences[kind];
    control.level.value = value.dealBreaker ? "yes" : "";
    if (kind === "locations") {
      control.text.value = value.values.join(", ");
    } else if (kind === "salary") {
      control.min.value = value.min ?? "";
      for (const name of ["currency", "period", "basis"]) {
        control[name].value = value[name];
      }
    } else {
      for (const box of control.boxes) {
        box.checked = value.values.includes(box.value);
      }
    }
  }
};

const run = async (action) => {
  try {
    await action();
    message.textContent = "";
  } catch (error) {
    console.error(error);
    message.textContent = t("prefSaveFailed");
  }
};

const load = () => run(async () => fill(await getPreferences()));

build();
// On "input", as closing the panel fires no "change" for a field being typed in.
form.addEventListener("input", () => run(() => savePreferences(read())));
clearButton.addEventListener("click", () =>
  run(async () => {
    await clearPreferences();
    fill(await getPreferences());
  }),
);
// Changed in another window. A field being edited here is left alone.
chrome.storage.local.onChanged.addListener((changes) => {
  if (changes[PREFERENCES_KEY] && !form.contains(document.activeElement)) load();
});
load();
