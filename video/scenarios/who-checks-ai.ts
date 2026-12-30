/** How it is built: the score, a checked quote, flagged words and a rejected ad. */
import type { Stage } from "../recorder/actor.ts";
import { adUrl } from "../demo/ads.ts";
import { button, ready } from "./steps.ts";

export const screens = { page: "page", panel: "panel" } as const;

export const setup = ready;

export default async function (stage: Stage) {
  const { panel, page } = stage;
  const p = panel.page;
  await panel.mark("score", p.locator("#hero"));
  await panel.pause(900);

  const row = p.locator("#result .met-row", { hasText: "PostgreSQL" }).first();
  await panel.scrollTo(row, 180);
  await panel.click(row.locator("summary"));
  await panel.still();
  await panel.mark("quote", row);
  await panel.pause(1100);

  const ask = button(stage, "Prilagodi životopis");
  await panel.scrollTo(ask, 300);
  await panel.click(ask);
  const edits = p.locator(".tailor-edit");
  await edits.first().waitFor({ timeout: 180_000 });
  await panel.still();
  const flagged = edits.filter({ has: p.locator(".unproven-note") });
  if (!(await flagged.count())) throw new Error("No edit has flagged words to show. Ask again with --live.");
  const edit = flagged.first();
  await panel.scrollTo(edit, 40);
  await panel.mark("flagged", edit.locator(".tailor-text").nth(1), edit.locator(".unproven-note"));
  await panel.pause(1100);

  // The second ad. Selecting its hidden paragraph is how a person would find it.
  await page.page.goto(adUrl("injected"));
  await page.reveal(page.page.locator("#hidden"));
  await page.mark("plain", page.page.locator("#hidden"));
  await page.pause(700);
  await page.page.locator("#hidden").evaluate((e) => getSelection()!.selectAllChildren(e));
  await page.pause(300);
  await page.mark("selected", page.page.locator("#hidden"));
  await page.pause(900);

  await p.reload();
  await p.locator("#jobTitle", { hasText: "Sumnjiva" }).waitFor();
  await panel.still();
  await panel.mark("second");
  await panel.click(button(stage, "Analiziraj"));
  const error = p.locator("#error");
  await error.waitFor({ timeout: 180_000 });
  await panel.still();
  await panel.mark("rejected", error);
  await panel.pause(1200);
}
