/** CV edits for one ad. */
import type { Stage } from "../recorder/actor.ts";
import { button, ready } from "./steps.ts";

export const screens = { page: "page", panel: "panel" } as const;

export const setup = ready;

export default async function (stage: Stage) {
  const { panel } = stage;
  const { page } = panel;
  const ask = button(stage, "Prilagodi životopis");
  await panel.scrollTo(ask, 300);
  await panel.mark("ask", ask);
  await panel.pause(500);
  await panel.click(ask);
  const edits = page.locator(".tailor-edit");
  await edits.first().waitFor({ timeout: 180_000 });
  await panel.still();

  // An edit with words the CV does not have, if there is one.
  const flagged = edits.filter({ has: page.locator(".unproven-note") });
  const edit = (await flagged.count()) ? flagged.first() : edits.first();
  await panel.scrollTo(edit, 60);
  const before = edit.locator(".tailor-text").first();
  const after = edit.locator(".tailor-text").nth(1);
  await panel.mark("before", before);
  await panel.pause(1000);
  await panel.mark("after", after);
  await panel.pause(1000);
  const note = edit.locator(".unproven-note");
  if (await note.count()) await panel.mark("flagged", after, note);
  else await panel.mark("flagged", after);
  await panel.pause(1000);
  const copy = edit.getByRole("button", { name: "Kopiraj" });
  await panel.click(copy);
  await panel.pause(600);
  await panel.mark("copied", edit.locator(".tailor-actions"));
  await panel.pause(600);
}
