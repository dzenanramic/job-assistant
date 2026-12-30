/**
 * Film scenarios with the extension as it is now:
 *
 *   npm run record -- fit            replays saved AI answers (free)
 *   npm run record -- fit --live     asks the AI again and saves the answers
 *
 * Without a name: all of them. An answer that was never saved is always asked for.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";
import { adPage, adUrl } from "../demo/ads.ts";
import { API, serve } from "../demo/server.ts";
import type { Device, ScreenName, Take } from "../src/take.ts";
import { Actor, type Scenario, type Stage } from "./actor.ts";
import { DEVICES, SCALE } from "./devices.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const CACHE = path.join(ROOT, ".cache");
const EXTENSION = path.join(CACHE, "extension");
const CV = path.join(CACHE, "Ena-Maric-CV.pdf");
/** One file for all scenarios, so every video shows the same score and quotes. */
const ANSWERS = path.join(ROOT, "scenarios/answers.json");
/** The endpoints that call paid models. Everything else always runs for real. */
const PAID = /^\/jobs\/(tailor|cover-letter)?$/;
const REPLAY_WAIT = 900; // so the panel's own waiting state is seen, as it is live

const STEPS = "steps.ts"; // shared by scenarios, not one itself
const args = process.argv.slice(2);
const live = args.includes("--live");
const named = args.filter((a) => a !== "--live");
const ids = named.length ? named
  : readdirSync(path.join(ROOT, "scenarios")).filter((f) => f.endsWith(".ts") && f !== STEPS).map((f) => f.replace(/\.ts$/, ""));
for (const id of ids) if (!existsSync(path.join(ROOT, "scenarios", `${id}.ts`))) throw new Error(`No scenarios/${id}.ts`);

type Answer = { status: number; body: string };
const saved: Record<string, Answer> = existsSync(ANSWERS) ? JSON.parse(readFileSync(ANSWERS, "utf8")) : {};
/** Asked for in this run, so --live asks once even when several scenarios share a question. */
const fresh = new Set<string>();

mkdirSync(CACHE, { recursive: true });
rmSync(EXTENSION, { recursive: true, force: true });
execFileSync(process.execPath, ["build.mjs", EXTENSION], { cwd: path.join(ROOT, "../extension"), stdio: "ignore" });
await printCv();
const stop = await serve();
try {
  for (const id of ids) await record(id);
} finally {
  stop();
}

async function printCv() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(readFileSync(path.join(ROOT, "demo/cv.html"), "utf8"));
    await page.pdf({ path: CV, format: "A4", margin: { top: "20mm", bottom: "20mm", left: "20mm", right: "20mm" } });
  } finally {
    await browser.close();
  }
}

/** Answers the ads' addresses with our pages and the panel's requests with the demo backend. */
async function network(context: BrowserContext) {
  await context.route(/^https?:/, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname !== "127.0.0.1") {
      const html = adPage(request.url());
      return html ? route.fulfill({ contentType: "text/html; charset=utf-8", body: html }) : route.abort();
    }
    // The extension asks its own server's address, whatever it is; only the path is kept.
    const forward = () => route.fetch({ url: API + url.pathname + url.search, timeout: 180_000 });
    if (!PAID.test(url.pathname)) return route.fulfill({ response: await forward() });

    const key = `${url.pathname} ${request.postData()}`;
    let answer = live && !fresh.has(key) ? undefined : saved[key];
    if (answer) {
      await new Promise((r) => setTimeout(r, REPLAY_WAIT));
    } else {
      console.log(`  live AI call: ${url.pathname} (${request.postData()?.length} characters)`);
      const response = await forward();
      answer = { status: response.status(), body: await response.text() };
      // A rejected ad is an answer to film; any other error is a failed take.
      if (!response.ok() && !answer.body.includes("PROMPT_INJECTION")) throw new Error(`${url.pathname}: ${answer.status} ${answer.body}`);
      saved[key] = answer;
      fresh.add(key);
      writeFileSync(ANSWERS, JSON.stringify(saved, null, 2) + "\n");
    }
    await route.fulfill({ status: answer.status, contentType: "application/json", body: answer.body });
  });
}

async function record(id: string) {
  const scenario: Scenario = await import(path.join(ROOT, "scenarios", `${id}.ts`));
  const wanted = Object.entries(scenario.screens) as [ScreenName, Device][];
  const scale = SCALE;
  // Filmed next to the last good take, which is replaced only if this one succeeds.
  const out = path.join(ROOT, "public/takes", id), draft = `${out}.draft`;
  rmSync(draft, { recursive: true, force: true });

  // Full Chromium: the headless shell can't load extensions. The scale has to be a browser
  // flag: frames ignore Playwright's deviceScaleFactor and come out blurry.
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium", viewport: DEVICES.panel, colorScheme: "light", locale: "hr-HR", timezoneId: "Europe/Sarajevo",
    args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`, "--lang=hr",
      `--force-device-scale-factor=${scale}`, "--hide-scrollbars", "--enable-gpu", "--use-angle=vulkan"],
    env: { ...process.env, LANGUAGE: "hr", LANG: "hr_HR.UTF-8" } as Record<string, string>,
  });
  try {
    context.setDefaultTimeout(20_000);
    await network(context);
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
    const popup = `chrome-extension://${new URL(worker.url()).host}/popup.html`;

    const panel = context.pages()[0]!;
    // A second window, not a tab: tabs share one size, and then a screen may film nothing.
    const cdp = await context.newCDPSession(panel);
    const [ad] = await Promise.all([context.waitForEvent("page"), cdp.send("Target.createTarget", { url: "about:blank", newWindow: true })]) as [Page, unknown];
    const problems: string[] = [];
    for (const [name, page] of [["page", ad], ["panel", panel]] as const)
      page.on("pageerror", (e) => problems.push(`${name}: ${e.message}`));
    // The panel is opened as a page here, so it would take itself for the tab in front.
    // Only that question is redirected, to the ad's tab; reading the ad runs for real.
    await panel.addInitScript(() => {
      const tabs = (globalThis as any).chrome.tabs;
      const query = tabs.query.bind(tabs);
      tabs.query = (info: { active?: boolean }) => (info.active ? query({ url: "https://dzobs.com/posao/*" }) : query(info));
    });
    // The recording browser only has an English dictionary and would underline every Bosnian word.
    await panel.addInitScript(() => addEventListener("DOMContentLoaded", () => (document.documentElement.spellcheck = false)));
    await ad.goto(adUrl("primjer"));
    await panel.goto(popup);
    // The language of the results; the panel itself has no Bosnian and follows the browser.
    await panel.evaluate(() => (globalThis as any).chrome.storage.local.set({ language: "bs" }));
    await panel.reload();

    const pages: Record<ScreenName, Page> = { panel, page: ad };
    const stage = { panel: new Actor(panel), page: new Actor(ad), cv: CV } as Stage;
    for (const [name, device] of wanted) await pages[name].setViewportSize(DEVICES[device]);
    await scenario.setup?.(stage);
    // What the drawn browser's tab and address bar say, and from when.
    const visits: { t: number; title: string; path: string }[] = [];
    const visit = async () => visits.push({ t: Date.now(), title: await ad.title(), path: new URL(ad.url()).pathname });
    await visit();
    ad.on("load", () => void visit());
    for (const page of [ad, panel]) await page.evaluate(() => document.fonts.ready);

    const films = await Promise.all(wanted.map(async ([name, device]) => {
      const actor = stage[name], dir = path.join(draft, name), { width, height } = DEVICES[device];
      mkdirSync(dir, { recursive: true });
      const frames: Take["frames"] = [], writes: Promise<void>[] = [];
      await actor.page.screencast.start({
        quality: 95, size: { width: width * scale, height: height * scale },
        onFrame: async ({ data, timestamp }) => {
          const file = `${String(frames.length).padStart(5, "0")}.jpg`;
          frames.push({ t: timestamp, file });
          writes.push(writeFile(path.join(dir, file), data));
        },
      });
      return { name, device, actor, dir, frames, writes };
    }));
    // A page that does not move sends no frames at all: repaint each once.
    for (const f of films) await f.actor.page.evaluate(async () => {
      const frame = () => new Promise(requestAnimationFrame);
      document.body.style.opacity = "0.99";
      await frame(); await frame();
      document.body.style.opacity = "";
      await frame(); await frame();
    });
    for (const f of films) { await f.actor.still(); await f.actor.mark("start"); }
    await scenario.default(stage);
    for (const f of films) { await f.actor.still(); await f.actor.mark("end"); }
    for (const f of films) { await f.actor.page.screencast.stop(); await Promise.all(f.writes); }
    if (problems.length) throw new Error(`The extension reported errors:\n${problems.join("\n")}`);
    for (const f of films) if (!f.frames.length) throw new Error(`${f.name}: nothing was filmed. Is viewport x scale a whole number? (recorder/devices.ts)`);

    const zero = Math.min(...films.map((f) => f.frames[0]!.t));
    for (const { name, device, actor: { log }, dir, frames } of films) {
      const take: Take = {
        device, viewport: DEVICES[device],
        frames: frames.map((x) => ({ ...x, t: x.t - zero })),
        pointer: log.pointer.map((p) => ({ ...p, t: p.t - zero })),
        typing: log.typing.map((s) => ({ from: s.from - zero, to: s.to - zero })),
        clicks: log.clicks.map((t) => t - zero),
        ...(name === "page" && { visits: visits.map((v) => ({ ...v, t: v.t - zero })) }),
        marks: Object.fromEntries(Object.entries(log.marks).map(([k, m]) => [k, { ...m, t: m.t - zero }])),
      };
      writeFileSync(path.join(dir, "take.json"), JSON.stringify(take));
      console.log(`${id} / ${name}: ${frames.length} frames; ${Object.entries(take.marks).map(([k, m]) => `${k} ${(m.t / 1000).toFixed(1)}`).join(", ")}`);
    }
    rmSync(out, { recursive: true, force: true });
    renameSync(draft, out);
  } catch (error) {
    // What each screen showed when it failed.
    for (const [i, page] of context.pages().entries())
      await page.screenshot({ path: path.join(CACHE, `failed-${id}-${i}.png`) }).catch(() => {});
    throw error;
  } finally {
    await context.close();
  }
}
