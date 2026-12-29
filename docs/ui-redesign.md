# UI redesign plan

Written 2026-12-29. It was built the same day; [What was built](#what-was-built) lists where the result differs from the plan.

It covers the extension side panel (`extension/popup.html`), the extension's privacy page and the web client (`web/public/`). The features, the backend and the API stay as they are. The order of things on screen changes, because the current order is the biggest problem.

The audit is based on the source and on screenshots of the current panel at 360 px with sample data, and of the web client at 1280 px. The panel was rendered in headless Chrome with a stubbed `chrome` API, not docked in a real browser.

The method follows [unslop](https://x.com/heydamir) by Damir Sokolovsky (CC BY 4.0).

## The idea

**When a line of your CV proves a requirement, that line is highlighted in yellow. Nothing else on the screen is yellow.**

The backend already supports this. `check_evidence` in `services/requirements.py` keeps a quote only if it really appears in the CV, and lowers "met" to "partial" when there is no such quote. So the highlight stands for something the code has checked. No other product could use this screen by swapping the name.

## Direction

| | |
|---|---|
| **Product** | Checks one job ad against your CV, requirement by requirement, and shows the CV line behind each answer |
| **Character** | Exact, plain-spoken, on your side |
| **World** | A printed CV on a desk, read next to the ad with a highlighter in hand |
| **Moments** | The score bar, and the highlighted CV quotes |
| **Signature** | The highlighter mark, used only for text or credit that comes from the CV |

We take the highlighter from that world and leave the rest: no paper texture, cream background, handwriting font or serif headlines.

## What is wrong today

### Structure

| # | Problem | Where |
|---|---|---|
| 1 | With a CV loaded, the result starts about 865 px down the panel, so on many screens it is out of view when it arrives | `popup.html`, `#result` after the whole form |
| 2 | The scrollbar is hidden, so nothing shows that there is more below | `popup.html`, `html` and `::-webkit-scrollbar` |
| 3 | The upload box stays full size after the CV is loaded, followed by a second card about the same CV | `.upload-area`, `#cvDetails` |
| 4 | An eight-line privacy paragraph sits above the main button on every visit | `.privacy-notice` |
| 5 | Every requirement is its own grey box with its own label. "Must have" is repeated on almost every row | `render.js`, `#result li` |
| 6 | The score is a bare number, with no scale and no hint of how it was reached | `#score` |
| 7 | The prompt injection warning is the last item in the result, although it affects how far to trust the rest | `#flags` |
| 8 | An open saved job is a long form. Title, company and location come before notes, and the analysis is folded away near the end | `jobs-view.js`, `build` |
| 9 | "Delete all saved jobs" sits beside "Export CSV" at the same size | `#viewJobs` |
| 10 | On a desktop the web client is a phone column, with the ad and the CV stacked and the button below the fold | `web/public/styles.css`, `main` |

### Signs of generated UI

| Sign | Where |
|---|---|
| Gradient button with a blue glow that lifts on hover | `#extract` |
| Uppercase, widely spaced headings with a small blue bar in front | `#result h3`, `#result h3::before` |
| Dashed drop zone with a big `↑` character, though dropping a file is not handled in code | `.upload-area`, `.upload-icon` |
| `✓` typed into a label | `cvAdded` |
| Shimmering skeleton that imitates content not yet known | `.skeleton` in both clients |
| Tailwind's default blue and slate colors, chosen by nobody | everywhere |
| Cards inside a card, and coloured dots on lists where they mean nothing | `#result li`, `#result li::before` |
| Arial in one client, `system-ui` in the other | `popup.html`, `styles.css` |
| Default browser selects next to custom buttons | `#language`, `#filterStatus`, `#sortJobs` |
| Seven font sizes and five radii in one narrow panel, and values off any grid (`9px`, `14px`, `18px`, `22px`) | `popup.html` |

### Fix along the way

- **Empty cover letter field:** saved jobs without a draft still show a large "Cover letter" box. `fill` in `jobs-view.js` hides its label, but `.saved-body label { display: flex }` overrides the `hidden` attribute. A global `[hidden] { display: none !important }`, as `web/` already has, fixes it.
- **Dead styles:** `#dealBreakers`, `.conflict`, `.unclear` and `.match` belong to the removed preferences feature.

## Design system

### Color

Neutral greys, near-black buttons and one yellow. The current blue goes.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--page` | `#f7f7f6` | `#161615` | Page background |
| `--surface` | `#ffffff` | `#1e1e1c` | Inputs, saved job rows, edits |
| `--raised` | `#efefed` | `#2a2a28` | Hover, active tab, read-only text |
| `--line` | `#1a1a19` at 10% | `#ededeb` at 10% | Dividers |
| `--control` | `#8a8a85` | `#73736e` | Borders of inputs and of the score bar |
| `--text` | `#1a1a19` | `#ededeb` | Primary text |
| `--text-2` | `#53534f` | `#a6a6a1` | Secondary text |
| `--text-3` | `#6c6c67` | `#94948f` | Labels, dates, counts |
| `--action` / `--on-action` | `#1a1a19` / `#ffffff` | `#ededeb` / `#161615` | The primary button |
| `--mark` / `--on-mark` | `#ffe45e` / `#1a1a19` | `#5a4b00` / `#fff6c9` | Behind CV quotes |
| `--mark-fill` | `#ffe45e` | `#d9bd2f` | Fill of the score bar |
| `--bad` | `#b3261e` | `#f2857d` | "Missing", errors, delete |
| `--warn` | `#8a5300` | `#e0a94a` | Warnings, words not found in the CV |

- Every text pair above was calculated at 4.5:1 or better on the surface it is meant for, and the control borders at 3:1 or better.
- There is no green. "Met" is shown by the highlighted quote and the word itself.
- Yellow is never a button, tab, badge, focus ring or warning. Warnings use `--warn` text without a yellow box.
- Dark mode follows the system through `prefers-color-scheme`. There is no switch.

### Type

**Instrument Sans**, in both clients. It is a little warmer than the usual interface fonts. It also has a width axis (75 to 100%), which helps with long Croatian and Serbian labels in a narrow panel. Google's Latin Extended subset covers `č ć đ š ž`.

- Two variable files, Latin and Latin Extended, about 76 KB together. They ship with each client and are never loaded from Google.
- The fallback is `system-ui, sans-serif`. Cyrillic job titles use it too.

| Use | Size / line | Weight |
|---|---|---|
| Score | 40 / 40 | 500, tabular figures |
| Job title | 18 / 24 | 500 |
| Section heading | 15 / 20 | 500 |
| Body, requirements, quotes, buttons | 14 / 20 | 400, buttons 500 |
| Labels, dates, counts, notices | 12 / 16 | 400 |

The web client uses 16 px for body text and inputs, which also stops iOS zooming in on focus. Everything is in sentence case, with no letter spacing.

### Space, shape and icons

- **Spacing:** 4, 8, 12, 16, 24, 32. The panel edge is 16. Use 8 inside a group, 24 between sections.
- **Sections** are separated by space and one hairline, not by cards. Boxes are kept for things you can edit or act on.
- **Radius:** 8 for buttons, inputs and boxes, 2 for the highlighter mark. No pills.
- **Heights:** 36 for panel controls and 40 for its primary button; 44 or more for all controls in the web client.
- **Shadows:** none, apart from a hairline above the pinned action bar.
- **Icons:** lucide, 16 px, 1.5 stroke, inline SVG in the text color. Only five: file, external link, copy, chevron and trash. Everything else is a word.

### Motion

- One curve, `cubic-bezier(0.22, 1, 0.36, 1)`. 150 ms for hover and press, 250 ms for a new result, which fades in and rises 8 px once.
- The only looping motion is the button spinner while a request runs.
- `prefers-reduced-motion` turns off the entrance and stops the spinner; the status text still shows progress.

## Components

### Score bar

It is drawn from the real scoring rule: a must-have weighs 3, a nice-to-have 1, and a partly met requirement earns half.

```
 70 of 100
 ┌─────┬─────┬─────┬─────┬─────┬─────┬──┬──┐
 │     │▄▄▄▄▄│█████│█████│█████│█████│  │▄▄│
 └─────┴─────┴─────┴─────┴─────┴─────┴──┴──┘
 4 of 6 must-haves met · 0 of 2 nice-to-haves met
```

- One segment per requirement, 3 parts wide for a must-have and 1 part for a nice-to-have.
- Full yellow is met, the lower half is partly met, empty is missing. **The yellow area is the score.**
- 16 px tall with a `--control` border and 1 px dividers. It must stay readable with 30 requirements (the maximum) at 320 px.
- The fullest segments come first, so the bar fills from the left.
- It is `aria-hidden`, because the score, the counts and the list say the same in words.
- With no clear requirements there is no bar and no number, only the existing explanation. Saved jobs from before requirements existed show the number alone.

### Requirement row

```
 Must have
 ──────────────────────────────────────
 Kubernetes                     Missing
 Nothing in your CV shows this
 ──────────────────────────────────────
 CI/CD pipelines             Partly met
 ▒maintained GitLab jobs▒
 ──────────────────────────────────────
 Python in production               Met
 ▒5 years of Python, FastAPI services▒
 ▒in production▒
```

- Rows are grouped under "Must have" and "Nice to have", and go missing, partly met, met. An empty group is not shown.
- The status is always a word. "Missing" uses `--bad`; the other two use `--text-2`.
- The quote is a `<mark>` with `box-decoration-break: clone`, so the highlight wraps cleanly across lines.
- A partly met requirement without a quote says "No matching line found in your CV" and has no highlight.
- Screen readers still get "From your CV:" before each quote, as visually hidden text.

### CV row

After loading, the CV is one line:

```
 ▯ amra-cv.pdf                Replace  Remove
   Check the extracted text ⌄
```

The disclosure holds the character count and the preview. Before loading, the row is a full-width "Choose your CV (PDF)" button. The dashed box goes. If drag and drop is wanted later, it should be built, not hinted at.

### Suggested edit

- "In your CV now" is a quote from the CV, so it gets the highlight. "Suggested" is plain text below it.
- Words in `flagged` get a dotted `--warn` underline inside the suggested text, as well as the existing note. Build this by splitting text nodes, never with `innerHTML`.
- "Copy" is the main action and "Dismiss" is a quiet text button.

### Notices

Errors, warnings and "made with a different CV" share one component: a 2 px line in the matching color on the left, and text. No tinted boxes. The `role="alert"` and `role="status"` attributes stay.

## Side panel

Chrome already shows the extension's name above the panel, so the visible title goes. The `h1` stays for screen readers. The two views become text tabs with a 2 px underline on the active one.

### Before analysis

```
 This job    My jobs
 ─────────────────────────────────────
 Senior Backend Developer
 LinkedIn                     Save job
 Saving keeps the ad, its analysis and
 any letter draft on this computer

 Your CV
 ▯ amra-cv.pdf         Replace  Remove
   Check the extracted text ⌄

 Result language             English ⌄




 ─────────────────────────────────────
 Analyze sends your CV and this ad to the
 server on your computer, then to TypeSafe
 and DeepSeek. Privacy details
 [              Analyze              ]
```

- The bottom bar is pinned, so the action and what it sends are always seen together.
- Without a CV, the primary button is "Choose your CV (PDF)" and Analyze is not shown. That removes the "add your CV first" error from the normal path; the check in `handleExtract` stays.
- On an unsupported page the panel names the three supported sites and still offers "My jobs" and the CV row.

### While analyzing

The spinner sits in the button, with one line above it: "Comparing your CV with the ad. This can take a minute". The skeleton goes. There are no fake steps or percentages, because the backend does not report progress.

### Result

```
 This job    My jobs
 ─────────────────────────────────────
 Senior Backend Developer
 LinkedIn                     Save job

 70 of 100
 [ score bar ]
 4 of 6 must-haves met · 0 of 2 nice...

 Must have
   ...rows
 Nice to have
   ...rows

 What to change          (suggestions)
 What fits               (strengths)
 What is missing         (gaps)
 ─────────────────────────────────────
 Tailor my CV                 [ Start ]
 Cover letter                 [ Draft ]
 ─────────────────────────────────────
 ▯ amra-cv.pdf · English  Analyze again
```

1. The result comes directly under the job title. Setup shrinks to one line in the bottom bar; clicking the file name opens the CV row and the language.
2. The prompt injection flag moves above the score. The section is hidden when there are no flags.
3. Suggestions come before strengths and gaps, because they are what you act on. All three are plain lists without dots or boxes.
4. "Tailor my CV" and "Cover letter" open in place. Each keeps its line saying what is sent and that it costs another analysis.
5. When a result arrives, the panel scrolls to the top of it if the user has not scrolled since clicking. Focus does not move; the status region announces it.
6. An outdated result stays readable, with a notice above the score and "Analyze again" as the primary button.

### My jobs

```
 This job    My jobs
 ─────────────────────────────────────
 All statuses ⌄            Date saved ⌄
 4 of 4 jobs
 ─────────────────────────────────────
 Python Engineer                    81
 Mistral · Interview · 20 Dec
 ─────────────────────────────────────
 Platform Engineer                   –
 Saved · 20 Dec
 ─────────────────────────────────────
 Export CSV
 Delete all saved jobs
```

- A flat list with hairlines. Scores align right in one column, with `–` and a hidden "No score" label when there is none.
- An open job shows, in order: status, notes, cover letter if there is one, "Open the ad", the analysis with the same score bar and rows, then title, company and location, job description, status history and "Delete job".
- "Delete all saved jobs" gets its own line in `--bad` text, below the export. The "Click again to delete" step stays.
- The empty state says how to save a first job. No illustration.

The code that keeps open rows, focus and unsaved typing across redraws stays as it is. Only the markup it builds changes.

## Web client

The same components, with more room.

**From 960 px up**, the ad and the CV sit side by side, at most 1120 px wide:

```
 Job Assistant

 The job ad                    Your CV
 [ https://         ][ Get ]   [ Upload a PDF or DOCX ]
 [                         ]   [                      ]
 [ paste the ad            ]   [ or paste it as text  ]
 [                         ]   [                      ]

 Result language  English ⌄
 What is sent, in full                       [ Analyze ]
```

The result opens below at the same width, with the requirement on the left and the highlighted CV line on the right. This is the clearest view of the whole idea.

**Below 960 px** everything stacks, and it must still work at 360 px. The result rows then look like the panel's.

- "No analysis yet" goes. The space stays empty until there is a result.
- The full privacy text stays on the page, since this client has no separate privacy page.
- The web client stays English only. Translating it is a separate job.

## Privacy page

Same colors and font, one column of at most 640 px, and nothing removed. The two "In your browser" items and the long storage section get subheadings, so people can find the part they need.

The short notice in the panel does not replace anything the page promises. What "Save job" keeps on disk moves from the main notice to a line under the "Save job" button, shown until the job is saved. The page keeps the full text.

## Copy

Short strings lose their full stops, and no label contains a symbol. English is below; Croatian and Serbian need the same changes, checked by someone fluent.

| Key | Now | New |
|---|---|---|
| `tabCurrent` | Current job | This job |
| `intro` | Upload your CV and extract its text for job analysis. | *(removed)* |
| `chooseCv` | Choose your CV | Choose your CV (PDF) |
| `chooseCvHint`, `supportedFormat` | Click here to select a file / Supported format: PDF | *(removed)* |
| `cvAdded` | CV added ✓ | *(removed, the file name says it)* |
| `cvReplaceHint` | $1 (click to replace) | *(removed)*, with a new "Replace" |
| `cvCount` | $1 characters extracted. Starts with: | $1 characters read. Starts with: |
| `removeCv` | Remove CV | Remove, with "Remove CV" as its accessible name |
| `privacyBefore`, `privacyAfter` | Eight lines | Analyze sends your CV and this ad to the server on your computer, then to TypeSafe and DeepSeek |
| `analyzingJob` | Analyzing your CV against this job... | Comparing your CV with the ad. This can take a minute |
| `readyToAnalyze` | Ready to analyze this job. | *(removed)* |
| `headingScore` | Score | *(replaced by "$1 of 100")* |
| `headingStrengths` | Strengths | What fits |
| `headingGaps` | Gaps | What is missing |
| `headingSuggestions` | Suggestions | What to change |
| `noAnalysis` | No analysis saved. | Not analyzed yet |

New strings: Saving keeps the ad, its analysis and any letter draft on this computer; Analyze again, Replace, Check the extracted text, $1 of $2 must-haves met, $1 of $2 nice-to-haves met, Nothing in your CV shows this, No matching line found in your CV.

`pDeleteCv` and `pDeleteResults` tell people to click "Remove CV", so update them in the same change as the button.

## Build order

First commit the work now in the tree. It touches the same files as steps 2 to 5. Each step after that can be shipped by itself.

| Step | Work | Files |
|---|---|---|
| 1 | Tokens, font files with their licence, and a global `[hidden]` rule. Move the panel's styles out of `popup.html` | new `extension/tokens.css`, `extension/popup.css`, `extension/fonts/`, `web/public/tokens.css`, `web/public/fonts/` |
| 2 | Score bar, grouped requirements, highlight and result order | `render.js`, `requirements.js`, `popup.html`, `tests/render.test.mjs` |
| 3 | CV row, pinned action bar, short notice, and the before, during and after states | `popup.html`, `popup.js`, `_locales/*` |
| 4 | Tailor and cover letter | `tailor.js`, `letter.js`, `popup.css` |
| 5 | My jobs | `jobs-view.js`, `popup.html`, `popup.css` |
| 6 | Web client | `index.html`, `styles.css`, `view.js`, `app.js` |
| 7 | Privacy page, dark mode check, new icon, screenshots for the READMEs | `privacy.html`, `icons/`, READMEs |

### Constraints

- **No framework, bundler or runtime dependency.** Plain CSS and the existing modules are enough.
- **Element ids stay** where the element survives, so `popup.js` and `app.js` need few changes.
- **Model output is written as text only.** Tests fail on `innerHTML`.
- **The web CSP starts from `default-src 'none'`**, so it needs `font-src 'self'`. The extension's CSP already allows local fonts.
- **`orderRequirements` is also used by the CSV export and saved jobs.** Add grouping as a separate function and leave the export as it is.
- **Every locale needs the same keys**, and the HTML pages may not contain text of their own. `tests/i18n.test.mjs` checks both.
- **`tokens.css` exists twice**, because the clients share no build. Add a small test that the two copies match.
- **Saved jobs from older versions must still render**, with and without requirements.

## Done when

- [ ] In a 360 × 800 panel with a finished analysis, the score, the bar and the first requirement are visible without scrolling
- [ ] The Analyze button and what it sends are visible together in the same panel
- [ ] Yellow appears only behind CV text and in the score bar
- [ ] The share of the bar that is filled matches the score, checked in a test with mixed requirements
- [ ] There are no gradients, glows, uppercase headings, skeletons or symbols inside labels
- [ ] Nothing overflows or is cut off at 320, 360 and 480 px in English, Croatian and Serbian
- [ ] The web client works at 360, 768 and 1280 px
- [ ] Every state has been looked at in light and dark: no job page, no CV, ready, running, result, no score, outdated, error, saved, empty list
- [ ] Every action works from the keyboard with a visible 2 px focus ring, and the status is never shown by color alone
- [ ] Extension and web lint, type checks and tests pass
- [ ] It has been tried docked in real Chrome, on a live ad from each supported site

## Not included

Job preferences (removed on 2026-12-29), analysis history, drag and drop, a landing page, a theme switch and translating the web client.

## What was built

All seven steps, with the blue replaced, the new icon and dark mode. Differences from the plan:

- **First run:** until there is a CV, the panel shows a short example result, so the highlight is explained before it is needed.
- **CV row:** "Remove CV" keeps its full name, so the privacy page still matches it. The extracted text is open by default.
- **Analyzing again:** the previous result stays on screen, dimmed, until the new one arrives.
- **Icons:** only the file icon is an SVG. The other actions are words, and chevrons are drawn in CSS.
- **Counts** read "Must have: 4 of 6 met", which translates without plural forms.
- **Privacy page:** new styles only, no new subheadings.
- **README screenshots** were not added.

Checked in headless Chromium with a stubbed `chrome` API and backend. Still to do: try it docked in Chrome on a live ad from each site, and have the new Croatian and Serbian strings read by someone fluent.
