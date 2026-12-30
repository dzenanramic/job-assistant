/** Every match shows the line from the CV. */
import type { Stage } from "../recorder/actor.ts";
import { ready } from "./steps.ts";

export const screens = { page: "page", panel: "panel" } as const;

export const setup = ready;

export default async function ({ panel }: Stage) {
  const { page } = panel;
  const cards = page.locator("#result section .card");
  await panel.scrollTo(page.locator("#result section h3").first(), 70);
  await panel.mark("list", cards.first(), cards.nth(3));
  await panel.pause(900);

  // The requirement whose quote says the most: the database one.
  const row = page.locator("#result .met-row", { hasText: "PostgreSQL" }).first();
  await panel.reveal(row);
  await panel.click(row.locator("summary"));
  await panel.still();
  await panel.mark("opened", row);
  await panel.pause(700);
  await panel.mark("quote", row.locator("mark"));
  await panel.pause(900);

  const partial = page.locator("#result .card.partial").first();
  await panel.scrollTo(partial, 180);
  await panel.mark("partial", partial);
  await panel.pause(900);
  const missing = page.locator("#result .card.missing").first();
  await panel.scrollTo(missing, 180);
  await panel.mark("missing", missing);
  await panel.pause(900);
}
