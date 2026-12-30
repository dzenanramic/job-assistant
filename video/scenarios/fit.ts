/** From an ad to an answer. */
import type { Stage } from "../recorder/actor.ts";
import { addCv, analyzed, button } from "./steps.ts";

export const screens = { page: "page", panel: "panel" } as const;

export default async function (stage: Stage) {
  const { panel, page } = stage;
  await page.mark("ad", page.page.locator("h1"));
  await page.pause(1500);
  await page.page.evaluate(() => window.scrollBy({ top: 230, behavior: "smooth" }));
  await page.still();
  await page.pause(400);
  await page.mark("adRead");

  await panel.mark("empty", button(stage, "Odaberite životopis (PDF)"));
  await addCv(stage);
  await panel.still();
  await panel.mark("cv", panel.page.locator(".cv-box"));
  await panel.pause(700);
  await panel.click(button(stage, "Analiziraj"));
  await panel.pause(500);
  await panel.mark("waiting");
  await analyzed(stage);
  await panel.mark("score", panel.page.locator("#hero"));
  await panel.pause(1200);

  const missing = panel.page.locator("#result .card.missing").first();
  await panel.scrollTo(missing, 150);
  await panel.mark("missing", missing);
  await panel.pause(900);
  const met = panel.page.locator("#result .card.met");
  await panel.scrollTo(met.first(), 110);
  await panel.mark("met", met.first(), met.nth(2));
  await panel.pause(900);
}
