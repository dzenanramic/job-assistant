/** All applications in one place. The other three jobs are saved through the panel first. */
import type { Stage } from "../recorder/actor.ts";
import { addCv, analyzed, button, openAd } from "./steps.ts";

export const screens = { page: "page", panel: "panel" } as const;

export async function setup(stage: Stage) {
  await addCv(stage);
  for (const name of ["uzorak", "ogledni", "testna"] as const) {
    await openAd(stage, name);
    await button(stage, "Analiziraj").click();
    await analyzed(stage);
    await stage.panel.page.locator("#saveJob").click();
    await stage.panel.page.locator("#savedNote").waitFor();
  }
  await openAd(stage, "primjer");
  await button(stage, "Analiziraj").click();
  await analyzed(stage);
}

export default async function (stage: Stage) {
  const { panel } = stage;
  const { page } = panel;
  const bookmark = page.locator("#saveJob");
  await panel.mark("unsaved", bookmark);
  await panel.pause(500);
  await panel.click(bookmark);
  await page.locator("#savedNote").waitFor();
  await panel.still();
  await panel.mark("saved", page.locator("#hero"), page.locator(".job-line"));
  await panel.pause(900);

  await panel.click(button(stage, "Moji poslovi"));
  const jobs = page.locator(".saved-job");
  await jobs.nth(3).waitFor();
  await panel.still();
  await panel.mark("list", jobs.first(), jobs.nth(3));
  await panel.pause(1100);

  const main = jobs.filter({ hasText: "Primjer" });
  await panel.click(main.locator("summary").first());
  await panel.still();
  const status = main.getByLabel("Status");
  await panel.mark("open", main);
  await panel.pause(600);
  await status.selectOption("Interview");
  await panel.pause(500);
  await panel.still();
  await panel.mark("interview", main.locator("summary").first(), status);
  await panel.pause(900);

  await panel.click(main.locator("summary").first());
  await panel.still();
  const sort = page.locator("#sortJobs");
  await sort.selectOption("score");
  await panel.still();
  await panel.scrollTo(sort, 70);
  await panel.mark("sorted", jobs.first(), jobs.nth(3));
  await panel.pause(1100);

  await panel.click(main.locator("summary").first());
  await panel.still();
  const notes = main.getByLabel("Bilješke");
  await panel.click(notes);
  await panel.mark("note", notes);
  await panel.type("Razgovor u petak u 10.");
  await panel.pause(700);
  await panel.mark("noted", notes);
  await panel.pause(600);
}
