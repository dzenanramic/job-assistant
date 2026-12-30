# Promotional videos

Films the real extension and edits it into desktop (1920×1080) MP4 videos at 30 fps, with the panel docked beside
an ad in a Chrome window. The window is drawn (`src/components/Screen.tsx`); what is inside the tab and the panel
is filmed. Separate from the app: nothing in `extension/`, `backend/` or
`web/` imports it.

What to make, the scripts and the rules: [`docs/video/plan.md`](../docs/video/plan.md).
Changing or extending the system: [`docs/video/system.md`](../docs/video/system.md).

## Make a video

Needs Node 24+, ffmpeg, `uv` and a filled `backend/.env`. The demo backend runs even when every answer is
replayed, so the keys are needed although nothing is paid for.

```bash
cd video
npm install && npx playwright install chromium   # once; full Chromium, the headless shell can't load extensions
npm run record -- fit            # builds the extension and films it
npm run marks -- fit             # .cache/fit-*.png: the frame at every named moment
npm run render -- --draft fit    # small, quick copy in .cache/draft/
npm run render -- fit            # out/fit.mp4, then checks it and draws out/fit.sheet.png
```

Without a name, `record` and `render` do all of them. `coming-soon` is text only and needs no recording.
`npm run studio` opens a live preview: edit a caption, see it at once.

| Change | What to do |
|---|---|
| Caption, timing, zoom, highlight | Edit `videos/<name>.ts`, render |
| Closing screen | Edit `videos/shared.ts`, render all |
| Colours, fonts | Edit `src/brand.ts`, render all |
| What is clicked, or the panel's design changed | Edit `scenarios/<name>.ts` if needed, record, render |
| The invented CV or an ad | Edit `demo/cv.html` or `demo/ads.ts`, record all (asks the AI again), read the new answers, render |

## AI answers

`scenarios/answers.json` holds the app's real answers, one file for every scenario, so all videos show the same
score and quotes. A recording replays them. A request that was never saved (new CV, ad or app behaviour) calls
DeepSeek and TypeSafe, which costs money. `npm run record -- <name> --live` asks again even if it was saved.
Never edit an answer by hand. Answers to requests that are no longer made stay in the file; delete it and record
all to start clean.

## Where things are

| Folder | What it holds |
|---|---|
| `demo/` | The invented CV and job ads, and the demo backend on port 8010 |
| `scenarios/` | What is clicked, one file per recording, and the saved answers |
| `videos/` | Hook, captions, shot timing, closing line: one file per video |
| `recorder/`, `src/`, `scripts/` | Filming, editing, rendering and checks. Rarely change |
| `out/`, `public/`, `.cache/` | Generated, not in git |

## Licences

Remotion is free for individuals and companies of up to 3 people; larger ones need a paid licence
(<https://www.remotion.dev/docs/license>). Playwright is Apache-2.0, Instrument Sans is OFL. The music and click
are synthesised by `scripts/assets.ts`, so there is nothing to license.
