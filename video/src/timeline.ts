import { FPS } from "./brand.ts";
import type { Shot, VideoSpec } from "./spec.ts";
import type { ScreenName, Take } from "./take.ts";

export const frames = (seconds: number) => Math.round(seconds * FPS);

export type TimedShot = Shot & { screen: ScreenName; start: number; length: number };

export function layout(spec: VideoSpec) {
  const hook = frames(spec.hook.seconds);
  let at = hook;
  const scenes = (spec.scenes ?? []).map((scene) => {
    const length = frames(scene.seconds), start = at;
    at += length;
    return { ...scene, start, length };
  });
  const shots: TimedShot[] = (spec.shots ?? []).map((shot) => {
    const length = frames(shot.seconds), start = at;
    at += length;
    return { ...shot, screen: shot.screen ?? "panel", start, length };
  });
  return { hook, scenes, shots, end: at, total: at + frames(spec.end.seconds) };
}

export function mark(take: Take, name: string) {
  const found = take.marks[name];
  if (!found) throw new Error(`No mark "${name}" in the take. It has: ${Object.keys(take.marks).join(", ")}`);
  return found;
}

export function rectOf(take: Take, name: string) {
  const { rect } = mark(take, name);
  if (!rect) throw new Error(`Mark "${name}" was recorded without an element`);
  return rect;
}

/** The moment of the recording, in ms, that is on screen `frame` frames into a shot. */
export function takeTime(take: Take, shot: TimedShot, frame: number) {
  const from = mark(take, shot.from).t, to = mark(take, shot.to).t;
  if (to < from) throw new Error(`Shot goes backwards: ${shot.from} -> ${shot.to}`);
  const speed = Math.max(1, (to - from) / ((shot.length / FPS) * 1000));
  return Math.min(to, from + (frame / FPS) * 1000 * speed);
}

/** Where in the video a moment of one screen's recording is shown, or null if it was cut. Pass only that screen's shots. */
export function videoFrame(take: Take, shots: TimedShot[], t: number) {
  for (const shot of shots) {
    const from = mark(take, shot.from).t, to = mark(take, shot.to).t;
    if (t < from || t >= to) continue;
    const speed = Math.max(1, (to - from) / ((shot.length / FPS) * 1000));
    return shot.start + Math.round(((t - from) / 1000 / speed) * FPS);
  }
  return null;
}
