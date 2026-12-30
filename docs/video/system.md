# Video studio: how it works

For whoever changes the system in `video/`, person or AI. Videos, scripts and rules: [`plan.md`](plan.md).

**Status (30 December 2026): built.** All eight videos render. How to run it: [`video/README.md`](../../video/README.md).

## The studio

`video/` was copied from the engine in `~/moj_friz/video`.

```
extension/ ──► build + invented CV and ads ──► recorder (Playwright) ──► frames + take.json ──► edit (Remotion) ──► MP4 ──► checks
```

A scenario names moments (`panel.mark("score", element)`) and the edit refers to them, so captions and timing
change without filming again. Every recording has two screens on one clock: `panel` (384×600, used with a mouse)
and `page`, the ad's tab (872×640). They are two browser windows, because tabs of one window share a size and a
screen may then film nothing.

The extension is for desktop Chrome, so `Screen.tsx` puts both recordings in a drawn Chrome window with its side
panel open. The whole window is shown, unless a shot has a `highlight` or a `focus` mark, which the camera moves
close to. The address bar says `oglasi.example`: our pages must not be shown under a real site's name. Check the
drawn window against the real Chrome when Chrome's design changes.

### How the extension is filmed

| Subject | Solution |
|---|---|
| It is an extension, not a website | `record.ts` copies it with `extension/build.mjs` to `.cache/`, loads it in full Chromium and opens `popup.html` as a page. The browser runs in Croatian (`LANGUAGE=hr`) |
| The panel asks which tab is active | Only that one question is redirected to the ad's tab. Reading the ad runs the real `dzobs` adapter |
| Job sites must not be filmed | Playwright answers `https://dzobs.com/posao/<name>` with our own page (`demo/ads.ts`). Every other web request is aborted |
| The adapter cuts the ad at markers | Our page has "Objavi oglas" above the ad and "Prijavi se" below, or the panel would show a layout warning |
| The CV must be a PDF | Printed from `demo/cv.html` and chosen through the normal file field |
| The extension's server address | Requests to `127.0.0.1` are forwarded by path to a backend on port 8010, started from `backend/` with `BILLING_ENABLED=false`. At launch, match the new host in `network()` in `record.ts` |
| AI answers cost money | The paid endpoints are answered from `scenarios/answers.json`; only a request not saved there, or `--live`, is sent |
| The rejected ad returns an error | The status code is saved with the answer. `PROMPT_INJECTION` is kept; any other error fails the take |
| Saved jobs need scores | The `my-jobs` and `showcase` setups analyze and save the other invented ads through the panel, before filming |
| The browser's own menus aren't filmed | Values of a `<select>` are chosen directly. The result language is set to Bosnian before filming |
| The recording browser has only an English spellchecker | Spellchecking is off, or every Bosnian word typed into the panel would be underlined |
| Paid plans change the panel | **Not built.** If they are on at launch, answer the plan request in `network()` as an active pass, so the filmed panel matches what a pass owner sees |

**Demo content:** Ena Marić, junior backend developer, applying to the invented "Primjer d.o.o.". The ad has ten
requirements, and the saved analysis meets some, partly meets two and lacks two. Four other invented ads fill
"Moji poslovi" and carry the hidden instruction.

Nothing in `extension/`, `backend/` or `web/` was changed for the videos. `video/` is in git, with only generated
folders ignored.

## Look

| Role | Value |
|---|---|
| Background | the panel's own blue, `#1e40af` to a darker `#172f80` |
| Text, smaller text | `#ffffff`, `#dbeafe` |
| Emphasised words | dark text on a `#dbeafe` marker that sweeps in once |
| Browser window | drawn like desktop Chrome, light theme; the panel is `#f7f8fa` |
| Type | Instrument Sans, from `extension/fonts/` |
| Logo | the icon redrawn as SVG, because the largest file is 128 px |

The marker is the signature: it is in the icon, in the panel it marks lines from your CV, and in the videos it sweeps over emphasised words. It also keeps this apart from Streber (green), Ispiti (near-black and yellow) and Moj friz (petrol). Not used: phone or laptop mock-ups, stock footage, emoji, glows.

## What is left

`plan.md` lists what has to be true before the videos are posted. By hand, for every video: watch it on a phone
and preview it in each app.
