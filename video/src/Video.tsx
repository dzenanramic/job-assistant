import { AbsoluteFill, Easing, Html5Audio, interpolate, Sequence, spring, staticFile, useCurrentFrame } from "remotion";
import { COLOR, FONT, FPS } from "./brand.ts";
import { End, Hook, Scene } from "./components/Cards.tsx";
import { Screen } from "./components/Screen.tsx";
import { Words } from "./components/Words.tsx";
import type { VideoSpec } from "./spec.ts";
import type { Takes } from "./take.ts";
import { layout, videoFrame } from "./timeline.ts";
import { useFormat } from "./useFormat.ts";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** `takes` is empty only until Root has loaded them. */
export type VideoProps = { spec: VideoSpec; takes: Takes };

/** Hook, then the recorded app with captions, then the logo. */
export const Video: React.FC<VideoProps> = ({ spec, takes }) => {
  const frame = useCurrentFrame();
  const format = useFormat();
  const { hook, scenes, shots, end, total } = layout(spec);
  const loaded = shots.length > 0 && !!takes.panel && !!takes.page;

  const captions = shots.filter((s) => s.caption).map((s, i, all) => ({
    text: s.caption!, sub: s.sub, start: s.start, length: (all[i + 1]?.start ?? end) - s.start,
  }));
  const enter = spring({ frame: frame - hook + 8, fps: FPS, config: { damping: 24, stiffness: 110 } });
  const leave = interpolate(frame, [end - 4, end + 8], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) });
  const clicks = loaded ? Object.entries(takes).flatMap(([screen, take]) =>
    take.clicks.map((t) => videoFrame(take, shots.filter((s) => s.screen === screen), t)).filter((f) => f !== null)) : [];

  return (
    <AbsoluteFill style={{ background: `linear-gradient(${COLOR.blue}, ${COLOR.deep})` }}>
      <Sequence durationInFrames={hook}><Hook lines={spec.hook.lines} logo={spec.hook.logo} length={hook} /></Sequence>

      {loaded && frame >= hook - 8 && leave < 1 ? (
        <AbsoluteFill style={{ translate: `0 ${(1 - enter) * (format.height - format.stage.top) + leave * format.height}px` }}>
          <Screen takes={takes} takeId={spec.take!} shots={shots} />
        </AbsoluteFill>
      ) : null}

      {scenes.map((s) => (
        <Sequence key={s.start} from={s.start} durationInFrames={s.length}>
          <Scene text={s.text} length={s.length} />
        </Sequence>
      ))}

      {captions.map((c) => (
        <Sequence key={c.start} from={c.start} durationInFrames={c.length}>
          <AbsoluteFill style={{
            left: format.caption.left, top: format.caption.top, width: format.caption.width, height: format.caption.height,
            justifyContent: "center", alignItems: "center", textAlign: "center",
          }}>
            <Words text={c.text} leaveAt={c.length}
              style={{ fontFamily: FONT, fontWeight: 600, fontSize: format.caption.size, lineHeight: 1.18, letterSpacing: "-0.01em", color: COLOR.white }} />
            {c.sub ? <Words text={c.sub} delay={8} leaveAt={c.length}
              style={{ marginTop: 8, fontFamily: FONT, fontWeight: 400, fontSize: format.caption.sub, lineHeight: 1.3, color: COLOR.soft }} /> : null}
          </AbsoluteFill>
        </Sequence>
      ))}

      <Sequence from={end}><End end={spec.end} /></Sequence>

      {spec.music === false ? null : (
        <Html5Audio src={staticFile("audio/music.wav")}
          volume={(f) => interpolate(f, [0, 6, total - 40, total - 2], [0, 1, 1, 0], clamp)} />
      )}
      {[...new Set(clicks)].map((f) => (
        <Sequence key={f} from={f} durationInFrames={10}><Html5Audio src={staticFile("audio/click.wav")} volume={0.55} /></Sequence>
      ))}
    </AbsoluteFill>
  );
};
