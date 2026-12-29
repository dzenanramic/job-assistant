# UI redesign, version 2

Written 2026-12-29. **Built the same day**, after the [mockup](mockups/ui-redesign-v2.html) was approved.

[Version 3](ui-redesign-v3.md) changes the side panel's result, waiting state, first run and My jobs.

Where the build differs from the plan below:

- Above Tailor and Draft the line is "Sent to TypeSafe and DeepSeek. Privacy", not "Uses 1 analysis".
  Edits and letters have their own limits, and the line has to say who receives the data.
- Changed after trying it: every must-have is a card, tinted green, amber or red, and there are no
  "You have" tags. Nice-to-haves are behind one closed row. The tabs share the width, "Save job" is a
  button under the title, and choosing a first CV is a box in the middle of the panel.
- The deep green palette was replaced: a neutral page with blue as the main color. Green, amber and
  red are only for met, partly met and missing. `extension/tokens.css` has the values.
- Later removed on request: the line naming TypeSafe and DeepSeek, and the link to the privacy page,
  in both clients. The data is sent without a notice on screen.

It replaces the look described in [ui-redesign.md](ui-redesign.md), which is what the app shows now.

## Your feedback, and what changes

| You said | Why it happens | Change |
|---|---|---|
| The must-have list is confusing | Each row stacks what the job wants, a status and a quote, all with equal weight. You can't tell their words from yours, and what you already have takes as much space as what you lack | Show only the gaps as cards, labelled "They ask" and "You have". Everything you already have shrinks to small tags |
| Lists look bad | The result is up to six lists in a row, all split by thin lines | No line-separated lists. "What fits" and "What is missing" go, because they repeat the requirements |
| Black and yellow feels off | Together they read as a warning sign, and yellow marks what is fine, so your eye goes to the wrong place | Deep green and soft tints on a cool, light page. No yellow, no black buttons |
| CV edits and its buttons look good | It is a clear box: before, after, two buttons | That section stays as it is, and its box becomes the model for the gap cards |
| Keep text to a minimum | Hints, notes and explanations sit on every screen | A text budget, below |

## The result screen

```
 This job   My jobs
 ─────────────────────────────────────
 Senior Backend Developer         Save

 70
 ████████████████████████░░░░░░░░░░
 4 of 6 must-haves

 To fix
 ╭───────────────────────────────────╮
 │ They ask                  Missing │
 │ Kubernetes                        │
 │                                   │
 │ You have                          │
 │ Nothing yet                       │
 ╰───────────────────────────────────╯
 ╭───────────────────────────────────╮
 │ They ask                   Partly │
 │ CI/CD pipelines                   │
 │                                   │
 │ You have                          │
 │ maintained GitLab jobs            │
 ╰───────────────────────────────────╯
 Show 2 more

 You have
 (✓ Python) (✓ PostgreSQL) (✓ Docker)
 (✓ English B2)

 CV edits
 [           Tailor my CV            ]

 Cover letter
 [ Formal ⌄ ]  [ Full letter ⌄ ]
 [        Draft cover letter         ]

 ─────────────────────────────────────
 cv.pdf ⌄              [Analyze again]
```

It answers three questions in order: how well do I fit, what do I fix, what do I already have.

### Gap cards

- One card per requirement that is missing or partly met. Must-haves come first, and missing before partly met.
- At most three are shown, then "Show 2 more".
- "They ask" is the job's requirement. "You have" is the line from your CV, on a soft tint so it reads as yours.
- The status is one small word in the corner: "Missing" or "Partly".
- A requirement that isn't a must-have says "Nice to have" next to "They ask". Must-haves need no label.
- With no gaps, the section is one line: "Nothing to fix".

### "You have" tags

- One tag per requirement you meet, with a check icon. They wrap in rows, so they read as a group and not as a list.
- Tapping a tag shows the full requirement and the CV line that proves it.
- Long requirements are cut to one line in the tag.
- Up to eight are shown, then "+7".

### Score

A number, one solid bar and one short line. The segmented bar goes, because it needed explaining.

### Suggestions

They move into one closed row under CV edits, "3 tips". Opening it shows short paragraphs without lines between them.

### CV edits and cover letter

The cards, the before and after text, and the Copy and Dismiss buttons keep their layout. Only the colors change, and the yellow behind "In your CV now" becomes the soft green used for "You have".

## Color

The job page next to the panel is usually white and blue, so the panel gets its own calm color.

| Name | Light | Dark | Use |
|---|---|---|---|
| Page | `#f3f6f5` | `#131a18` | Background |
| Card | `#ffffff` | `#1b2421` | Gap cards, CV edits, saved jobs |
| Ink | `#1b2a26` | `#e6eeeb` | Main text |
| Quiet ink | `#51615c` | `#9db0aa` | Labels, small text |
| Pine | `#1f6652` | `#7cc7ae` | Main button, score bar, active tab |
| Yours | `#e1f0ea` with `#1b5a48` text | `#1e3a31` with `#a6dcc8` text | Your CV lines and "You have" tags |
| Partly | `#f4ecdc` with `#6f4e12` text | `#3a3020` with `#e2c48a` text | The "Partly" label |
| Missing | `#fae8e3` with `#9c3a26` text | `#44251e` with `#f0a897` text | The "Missing" label, errors |

- **Green means yours**, or the next thing to press. Nothing else is green.
- The partly and missing tints stay small: a label, never a whole card.
- All text pairs were calculated at 5.8:1 or better, above the 4.5:1 minimum.

## Shape and type

- **Three shapes, so it doesn't become a wall of identical boxes:** cards for gaps and edits (radius 12), tags for what you have (radius 8), and no box around the score, headings and tools.
- **Space separates things, not lines.** The only lines left are under the tabs and above the bottom bar.
- **No shadows.** White cards on the tinted page are enough.
- **Type:** Instrument Sans stays. Four sizes: 40 for the score, 18 for the job title, 15 for headings and requirements, 13 for the rest.

## Text budget

**Rule: if a screen is clear without a sentence, the sentence goes.** Headings are at most two words, and a card has no explanation.

| Now | New |
|---|---|
| "Keeps the ad, CV quotes and any letter on this computer" | Shown once, after the first save: "Saved on this computer" |
| "Nothing in your CV shows this" on each row | "Nothing yet" |
| "Must have: 4 of 6 met", "Nice to have: 0 of 2 met" | "4 of 6 must-haves" |
| Three lines about sending data | "Sent to TypeSafe and DeepSeek. Privacy" |
| Two or three lines above Tailor and Draft | "Uses 1 analysis. Privacy" |
| CV preview open | Closed |
| Example with a headline and two rows | "Add your CV to see your fit", and the button |
| "Comparing your CV with the ad. This can take a minute" | "Comparing. Up to a minute" |

What data is sent, and to whom, must still be stated before each action. The short lines do that, and the privacy page keeps the detail.

## Other screens

**Before analysis:** job title, one CV row, language, and the main button. Nothing else.

**My jobs:** one card per job instead of lines.

```
 ╭───────────────────────────────────╮
 │ Python Engineer                81 │
 │ Mistral                 Interview │
 ╰───────────────────────────────────╯
```

An open job shows status and notes, then the same result as above. Everything else sits under one "Details" row.

**Plan tab:** same content in the new colors and card style, with its text cut the same way. It stays hidden unless billing is on. The price, "pay once" and "does not renew" must stay visible.

**Web client:** the inputs stay side by side. In the result, gap cards sit two across on a wide screen, with the "You have" tags below. On a phone it matches the panel.

**Privacy page:** new colors only.

## Build order, once you approve

| Step | Work |
|---|---|
| 1 | **A static mockup of the result screen and My jobs, light and dark.** You approve or change it before any app code is touched |
| 2 | Colors and shapes in `tokens.css`, in both clients |
| 3 | Gap cards, tags and score in `render.js` and `web/public/view.js`, with tests |
| 4 | Shorter text in English, Croatian and Serbian |
| 5 | My jobs, Plan tab, web client, icon in the new colors |

Unchanged: the backend, saved data and CSV export. The model still returns strengths and gaps, and they stay in saved jobs and the CSV; the screen just stops repeating them. Older results without requirements have nothing else to show, so they keep both as short text.

## Done when

- [ ] You can say what to fix within five seconds of seeing a result
- [ ] In a 360 × 800 panel, the score and the first gap card show without scrolling
- [ ] No screen has a list separated by lines, and nothing is yellow
- [ ] No text on the result screen is longer than one line, apart from content from the ad, the CV or the model
- [ ] It holds up with 30 requirements, no gaps, only gaps, very long requirements and no score
- [ ] It works at 320 px in all three languages, in light and dark, and from the keyboard
