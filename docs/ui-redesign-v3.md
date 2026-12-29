# UI redesign, version 3: the highlighted CV

Written and approved 2026-12-29. **Built the same day**, from the [mockup](mockups/ui-redesign-v3.html).

Notes on the build:

- Changed after trying it: "Tailor CV" and "Cover letter" share one row. "Cover letter" opens tone,
  length and "Write draft" under it; "Tailor CV" closes that again, so the edits are not below it.
- Changed after trying it: the waiting bar fills over 45 seconds and completes when the reply arrives,
  and it and the spinners move even with reduced motion. The theme switch was removed for now.
- A dropped PDF is taken on the first-run box only. A file dropped elsewhere on the panel is refused.
- The old result is dimmed to half while a new one is made or after the CV changed. Dimmed text is
  below the 4.5:1 asked for under "Done when".
- Still to do by hand in Chrome: load unpacked, drop a PDF, go through everything with the keyboard,
  turn on reduced motion. These were checked only in headless Chrome with a stubbed `chrome.*`.

## Context

You like the current look but want it taken further. This plan covers the extension's side panel. It keeps the palette, font, copy style and order of sections, and changes three things:

1. the result answers "how well do I fit" at one glance
2. the panel gets one detail that only this product would have
3. weak contrast, dead ends and empty waiting are fixed

You chose: signature plus polish, title merged with score, compact cards for what you meet, extension only.

**How I reviewed it:** from the code, plus calculated contrast. I have not seen it rendered, because plan mode doesn't allow producing screenshots. Step 1 starts with them. I used `frontend-design` and `unslop`. `design-taste-frontend` is for marketing sites, so I took only general rules from it.

## What I found

| # | Finding | Where |
|---|---|---|
| 1 | The blue title block is the loudest thing, but it only repeats what the page beside it says. The score sits below it, plain | `popup.css` `.title-row.job` |
| 2 | After a result, no button is the main one. Analyze stops being blue and Tailor never becomes blue | `popup.js` `render()`, `tailor.js` |
| 3 | Green means two things: "met", and "a line from your CV". In CV edits, the line that needs changing is green | `mark` in `tokens.css` |
| 4 | What you already meet takes as much space as what you lack | `render.js` `requirementCard` |
| 5 | Borders of inputs and buttons have 1.6:1 contrast in light and 2.2:1 in dark. The accessibility minimum is 3:1 | `--control` |
| 6 | An analysis can take a minute, and only a small spinner in the bottom bar shows it. Tailor and Draft just turn grey | `popup.html`, `tailor.js`, `letter.js` |
| 7 | The first-run box looks like a drop area, but dropping a PDF does nothing | `#example` |
| 8 | Saved jobs have no sign that they open, and "sort by date" sorts by a date that isn't shown | `jobs-view.js`, `.saved-job` |
| 9 | Save is a 24 px target. White cards almost vanish on the page (1.06:1). `#jobTitle` is styled twice, and `--text-3` equals `--text-2` | `popup.css`, `tokens.css` |

**Already good, and unchanged:** palette, Instrument Sans, tabs, tinted cards, short copy, CV edit layout, bottom bar, theme switch.

## The idea: a marker over your CV

Your icon already shows it: lines of text, one highlighted in light blue. In the panel, **every line quoted from your CV gets that highlight**, and nothing else does.

- Green, amber and red then only mean met, partly met and missing.
- When a new analysis arrives, the marker sweeps once across the quotes. It does not repeat when you switch tabs or scroll.
- It is the only decoration. Everything else stays quiet.

## The result screen

```
 This job         My jobs
 ───────────────────────────────────
 ╭─────────────────────────────────╮
 │ Senior Backend Developer    [⚑] │  deep blue block
 │                                 │
 │ 70            4 of 6 must-haves │
 │ ███████████████████░░░░░░░░░    │
 ╰─────────────────────────────────╯

 Must-haves
 ╭─────────────────────────────────╮
 │ They ask                Missing │  red tint, as now
 │ Kubernetes                      │
 │ You have                        │
 │ Nothing yet                     │
 ╰─────────────────────────────────╯
 ╭─────────────────────────────────╮
 │ They ask                 Partly │  amber tint, as now
 │ CI/CD pipelines                 │
 │ You have                        │
 │ ▒maintained GitLab jobs▒        │  marker on white
 ╰─────────────────────────────────╯
 ╭─────────────────────────────────╮
 │ ✓ Python                      ⌄ │  green, one row
 ╰─────────────────────────────────╯
 ╭─────────────────────────────────╮
 │ ✓ PostgreSQL                  ⌄ │  tap: the CV line
 ╰─────────────────────────────────╯

 CV edits
 [█████████ Tailor my CV ██████████]  now the main button
```

- **Top block:** title, score, count and bar. The blue is one step deeper than the buttons, so it doesn't look pressable. Without a score, it holds only the title.
- **Flags** ("Possible prompt injection") stay above the score.
- **Old result, while a new one is made or after the CV changed:** the score dims with the rest.
- **Met cards:** a `details` row. With no quote there is nothing to open, so there is no arrow.
- **One main button at a time:** Analyze, then Tailor my CV, then none once the edits are there.

## Tokens

| Name | Light | Dark | Use |
|---|---|---|---|
| `--hero` (new) | `#1e40af` | `#1f3b7a` | Top block. Text on it 8.7:1 and 9.7:1 |
| `--on-hero` (new) | `#ffffff` | `#f1f4f9` | Text and bar. The bar's track is this at 25% |
| `--marker` (new) | `#dbeafe` | `#25427c` | CV quotes. Text on it 14.5:1 and 8.9:1 |
| `--control` | `#858e9f` | `#6b7890` | Input and button borders, 3.1:1 or better |
| `--text-3` | removed | removed | Use `--text-2` |

- **Type:** 48 for the score, 20 for titles and saved scores, 16 for tabs, 15 for headings, 13 for the rest. All numbers use `tabular-nums`.
- **White cards** (CV box, saved jobs, CV edits, pass offer) all get the same 1 px `--line` border. No shadows.
- **Notices** become a small tinted box, not colored text beside a line.

## Other screens

- **Analyzing:** the top block shows the title, a moving bar, and the text we already have ("Reading the ad", then "Comparing. Up to a minute"). No invented percentage. With reduced motion the bar stands still. Tailor and Draft get the same spinner as Analyze.
- **First run:** dropping a PDF on the panel works. The box reacts while you drag, and a PDF dropped beside it doesn't open in the browser.
- **My jobs:** an arrow on each card, and the saved date next to the company. When empty, one line says how to save a job, next to the bookmark icon.
- **Dismissing a CV edit:** keyboard focus moves to the next card, not to the top.
- **Motion:** result fade and bar fill once per new result, marker sweep once, buttons shrink slightly on press. Nothing loops except the waiting bar and spinners.

## Build order

| Step | Work | Files |
|---|---|---|
| 1 | Save this plan in the repo. Take "before" screenshots. Build a **static mockup** (result, analyzing, first run, My jobs; light and dark, 360 px). **Stop for your approval** | `docs/ui-redesign-v3.md`, `docs/mockups/ui-redesign-v3.html` |
| 2 | Tokens, marker, notices, borders. Copy `tokens.css` to `web/public/` | `tokens.css`, `popup.css` |
| 3 | Top block and met rows, with tests | `render.js`, `popup.html`, `popup.js`, `popup.css` |
| 4 | Waiting state, main button, spinners, focus after Dismiss | `popup.js`, `tailor.js`, `letter.js` |
| 5 | PDF drop, My jobs | `popup.js`, `jobs-view.js`, `_locales/{en,hr,sr}` |
| 6 | Check everything below. Update the design docs | `docs/ui-redesign-v2.md` (pointer to v3) |

### Notes for the build

- `analysisNodes` in `render.js` already takes `{ tips: false }`. Add `score` and `flags` options the same way and export `scoreNodes`, so the panel places them itself. Saved jobs keep the score inside the result, with the same bar on the page background.
- Put the score in its own `role="status"` element beside `#job`, so a finished analysis is announced. Today it isn't.
- Keep the class names tests use (`.requirement-text`, `.requirement-status`, `.requirement-evidence`, `mark`). In met rows the word "Met" stays for screen readers, and the check is drawn in CSS.
- Play the entrance only when `handleExtract` succeeds. Now `drawResult` replays it for every tab with another job.
- Split `handleAddCv` into file selection and `addCv(file)`. The picker and drop both use `addCv`, and `readCv` already rejects files that aren't PDFs.
- In `jobs-view.js`, reuse `date()` with `record.savedAt`.
- Model and page text is still written only as text, never as HTML.
- The working tree has uncommitted UI changes. Build on them and don't revert any.

**Web client:** a test requires its `tokens.css` to be identical, so it also gets the marker, borders and notices. Its layout stays, and full cards remain there. New panel-only styles go in `popup.css`.

**Unchanged:** backend, API, saved data, CSV, and what is sent or stored, so the privacy page needs no new text.

## Verification

- `extension/`: `npm run lint && npm test`. `web/`: `npm run types:check && npm run typecheck && npm test`.
- New tests: a met row is closed and holds its quote; a met row without a quote doesn't open; score and flags can be left out; Tailor is the main button only until there are edits; Dismiss moves focus.
- Screenshots in Chromium with stubbed `chrome.*` and sample data, light and dark, at 320, 360 and 480 px, in all three languages:
  - before a CV, before analysis, analyzing, result, outdated, error, CV edits, letter, My jobs empty, closed and open, Plan
  - 30 requirements, all met, none met, very long requirements, no score, an old saved job without requirements
- The web client at 390 and 1280 px, to confirm that nothing broke.
- By hand in Chrome: load unpacked, drop a PDF, go through everything with the keyboard, turn on reduced motion.

**Done when**

- [ ] At 360 × 800, the top block and the first gap card show without scrolling
- [ ] Every screen has at most one blue main button
- [ ] The marker appears only on lines from your CV
- [ ] Text contrast is at least 4.5:1, and control borders at least 3:1
- [ ] Nothing overflows at 320 px in any language
