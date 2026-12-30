/** What scenarios share: the panel's steps, used as a person would. */
import { adUrl, type AdName } from "../demo/ads.ts";
import type { Stage } from "../recorder/actor.ts";

export const button = ({ panel }: Stage, name: string) => panel.page.getByRole("button", { name, exact: true });

/** Opens an ad in the tab, and the panel again on it. */
export async function openAd({ panel, page }: Stage, name: AdName) {
  await page.page.goto(adUrl(name));
  await panel.page.reload();
  await panel.page.locator("#jobTitle", { hasText: "," }).waitFor();
}

export async function addCv(stage: Stage) {
  const chooser = stage.panel.page.waitForEvent("filechooser");
  await stage.panel.click(button(stage, "Odaberite životopis (PDF)"));
  await (await chooser).setFiles(stage.cv);
  await button(stage, "Analiziraj").waitFor();
}

export async function analyzed({ panel }: Stage) {
  await panel.page.locator("#score strong").waitFor({ timeout: 180_000 });
  // The score's fade, bar and marker play once.
  await panel.pause(900);
  await panel.still();
}

/** Before filming: the CV added and the ad already analyzed. */
export async function ready(stage: Stage) {
  await addCv(stage);
  await button(stage, "Analiziraj").click();
  await analyzed(stage);
}
