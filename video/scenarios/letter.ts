/** A first draft of the cover letter. */
import type { Stage } from "../recorder/actor.ts";
import { button, ready } from "./steps.ts";

export const screens = { page: "page", panel: "panel" } as const;

export const setup = ready;

/** What the invented candidate writes where the letter asks why this company: it follows "jer". */
const OWN_WORDS = "želim raditi na servisima koje klijenti koriste svaki dan";

export default async function (stage: Stage) {
  const { panel } = stage;
  const { page } = panel;
  const toggle = button(stage, "Motivacijsko pismo");
  await panel.scrollTo(toggle, 200);
  await panel.click(toggle);
  await panel.still();
  const options = page.locator(".letter-options");
  await panel.scrollTo(options, 90);
  await panel.mark("options", options);
  // Choices of a <select> open in the browser's own menu, which is not filmed.
  await panel.pause(500);
  await page.locator("#letterTone").selectOption("friendly");
  await panel.pause(500);
  await page.locator("#letterLength").selectOption("short");
  await panel.pause(700);
  await panel.mark("chosen", options);

  await panel.click(button(stage, "Napiši nacrt"));
  const text = page.locator("#letterText");
  await text.waitFor({ timeout: 180_000 });
  await panel.still();
  await panel.scrollTo(text, 40);
  await panel.mark("draft", text);
  await panel.pause(800);

  // Select that place in square brackets, as dragging over it would, and type over it.
  const found = await text.evaluate((e: HTMLTextAreaElement) => {
    const match = /\[zašto[^\[\]\n]*\]/i.exec(e.value);
    if (!match) return false;
    e.focus();
    e.setSelectionRange(match.index, match.index + match[0].length);
    return true;
  });
  if (!found) throw new Error("The letter leaves no [zašto ...] place to fill in. Ask again with --live.");
  await panel.pause(400);
  await panel.mark("placeholder", text);
  await panel.pause(900);
  await panel.type(OWN_WORDS);
  await panel.pause(500);
  await panel.mark("filled", text);

  const copy = page.locator("#letterCopy");
  await panel.click(copy);
  await panel.pause(600);
  await panel.mark("copied", copy);
  await panel.pause(600);
}
