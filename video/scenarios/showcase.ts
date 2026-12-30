/** LinkedIn: the whole product in one take, the ad beside the panel. */
import type { Stage } from "../recorder/actor.ts";
import { addCv, analyzed, button, openAd } from "./steps.ts";

export const screens = { page: "page", panel: "panel" } as const;

export async function setup(stage: Stage) {
  // Two jobs saved earlier, so that "Moji poslovi" has a list to show.
  await addCv(stage);
  for (const name of ["testna", "ogledni"] as const) {
    await openAd(stage, name);
    await button(stage, "Analiziraj").click();
    await analyzed(stage);
    await stage.panel.page.locator("#saveJob").click();
    await stage.panel.page.locator("#savedNote").waitFor();
  }
  await openAd(stage, "primjer");
  await stage.panel.page.locator("#removeCv").evaluate((e: HTMLElement) => {
    (e.closest("#setup") as HTMLElement).hidden = false;
    e.click();
  });
  await button(stage, "Odaberite životopis (PDF)").waitFor();
}

export default async function (stage: Stage) {
  const { panel, page } = stage;
  const p = panel.page;
  await page.mark("ad");
  await panel.mark("empty");
  await panel.pause(1800);
  await panel.mark("idle");
  await addCv(stage);
  await panel.still();
  await panel.click(button(stage, "Analiziraj"));
  await panel.pause(500);
  await panel.mark("waiting");
  await analyzed(stage);
  await panel.mark("score", p.locator("#hero"));
  await panel.pause(1500);

  const missing = p.locator("#result .card.missing").first();
  await panel.scrollTo(missing, 150);
  await panel.mark("missing", missing);
  await panel.pause(1200);

  const row = p.locator("#result .met-row", { hasText: "PostgreSQL" }).first();
  await panel.scrollTo(row, 180);
  await panel.click(row.locator("summary"));
  await panel.still();
  await panel.mark("quote", row);
  await panel.pause(1200);

  const ask = button(stage, "Prilagodi životopis");
  await panel.scrollTo(ask, 300);
  await panel.click(ask);
  const edits = p.locator(".tailor-edit");
  await edits.first().waitFor({ timeout: 180_000 });
  await panel.still();
  const flagged = edits.filter({ has: p.locator(".unproven-note") });
  const edit = (await flagged.count()) ? flagged.first() : edits.first();
  await panel.scrollTo(edit, 60);
  await panel.mark("edits", edit);
  await panel.pause(1800);

  const toggle = button(stage, "Motivacijsko pismo");
  await panel.scrollTo(toggle, 200);
  await panel.click(toggle);
  await panel.still();
  await panel.click(button(stage, "Napiši nacrt"));
  const text = p.locator("#letterText");
  await text.waitFor({ timeout: 180_000 });
  await panel.still();
  await panel.scrollTo(text, 40);
  await panel.mark("letter", text);
  await panel.pause(1800);

  await p.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await panel.still();
  await panel.click(p.locator("#saveJob"));
  await p.locator("#savedNote").waitFor();
  await panel.click(button(stage, "Moji poslovi"));
  await p.locator(".saved-job").nth(2).waitFor();
  await panel.still();
  await panel.mark("jobs");
  await panel.pause(1500);
}
