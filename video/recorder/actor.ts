import type { Locator, Page } from "playwright";
import type { Device, ScreenName, Take } from "../src/take.ts";

const ease = (p: number) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2);

/** A calm, human-looking person with a mouse. Everything done is logged for the edit. */
export class Actor {
  readonly page: Page;
  readonly log: Pick<Take, "pointer" | "clicks" | "typing" | "marks"> = { pointer: [], clicks: [], typing: [], marks: {} };
  private at = { x: 192, y: 400 };

  constructor(page: Page) {
    this.page = page;
  }

  /** Name this moment, and where on screen it happened (around all targets), so the edit can refer to it. */
  async mark(name: string, ...targets: Locator[]) {
    const boxes = await Promise.all(targets.map(async (target) => {
      const box = await target.boundingBox();
      if (!box) throw new Error(`Mark "${name}": ${target} is not visible`);
      return box;
    }));
    let rect = null;
    if (boxes.length) {
      const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
      rect = {
        x, y,
        width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
        height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
      };
    }
    this.log.marks[name] = { t: Date.now(), rect };
  }

  pause(ms: number) {
    return this.page.waitForTimeout(ms);
  }

  /** Wait until nothing on the page moves: no running animation, no scrolling. */
  async still() {
    await this.page.evaluate(async () => {
      const frame = () => new Promise(requestAnimationFrame);
      const layout = () => [...document.querySelectorAll("body *")]
        .map((e) => { const r = e.getBoundingClientRect(); return `${r.x},${r.y},${r.height}`; }).join();
      for (let same = 0, last = ""; same < 8; await frame()) {
        const now = layout();
        same = now === last ? same + 1 : 0;
        last = now;
      }
    });
  }

  /** Scroll smoothly until the element is in view (in the middle, clear of the sticky bars). */
  async reveal(target: Locator) {
    await target.waitFor();
    await this.still();
    await target.evaluate((e, block) => {
      const r = e.getBoundingClientRect();
      if (r.top < 110 || r.bottom > innerHeight - 150) e.scrollIntoView({ block, behavior: "smooth" });
    }, "center" as const);
    await this.still();
  }

  /** Scroll smoothly until the element's top is `top` pixels below the top of the screen. */
  async scrollTo(target: Locator, top = 80) {
    await target.waitFor();
    await this.still();
    await target.evaluate((e, y) => window.scrollBy({ top: e.getBoundingClientRect().top - y, behavior: "smooth" }), top);
    await this.still();
  }

  private async aim(target: Locator) {
    await this.reveal(target);
    const box = await target.boundingBox();
    if (!box) throw new Error("Target is not visible");
    // Large targets are aimed at near their start, as people do.
    const to = { x: box.x + Math.min(box.width / 2, 130), y: box.y + box.height / 2 };
    const hit = await target.evaluate((e, p) => e.contains(document.elementFromPoint(p.x, p.y)), to);
    if (!hit) throw new Error(`Something covers ${target}`);
    return to;
  }

  async click(target: Locator) {
    const to = await this.aim(target);
    const from = this.at;
    const ms = 260 + Math.hypot(to.x - from.x, to.y - from.y) * 0.9;
    const start = Date.now();
    for (let p = 0; p < 1; ) {
      p = Math.min(1, (Date.now() - start) / ms);
      const k = ease(p);
      this.at = { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
      await this.page.mouse.move(this.at.x, this.at.y);
      this.log.pointer.push({ t: Date.now(), ...this.at });
      await this.page.waitForTimeout(8);
    }
    await this.page.waitForTimeout(110); // hand settles before pressing
    this.log.clicks.push(Date.now());
    await this.page.mouse.down();
    await this.page.waitForTimeout(70);
    await this.page.mouse.up();
  }

  /** Type into whatever has focus. The rhythm varies, but identically on every take. */
  async type(text: string, msPerKey = 38) {
    const from = Date.now();
    for (const [i, key] of [...text].entries()) {
      await this.page.keyboard.type(key);
      await this.page.waitForTimeout(msPerKey * (key === " " ? 1.5 : 0.75 + ((i * 7) % 5) / 8));
    }
    this.log.typing.push({ from, to: Date.now() });
  }
}

/** The panel, the ad's tab, and the CV printed to PDF. */
export type Stage = Record<ScreenName, Actor> & { cv: string };
export type Scenario = {
  /** The screens to film, and on what. Sizes are in recorder/devices.ts. */
  screens: Partial<Record<ScreenName, Device>>;
  /** Before filming: bring the panel to where the recording starts. */
  setup?: (stage: Stage) => Promise<void>;
  default: (stage: Stage) => Promise<void>;
};
