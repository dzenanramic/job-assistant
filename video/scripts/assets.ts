/** Brand files from the app, and music and sounds we synthesise ourselves (no licence needed). */
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const RATE = 44100;

mkdirSync(path.join(ROOT, "public/brand"), { recursive: true });
mkdirSync(path.join(ROOT, "public/audio"), { recursive: true });
// The extension's own typeface, Instrument Sans (OFL).
for (const file of ["instrument-sans-latin.woff2", "instrument-sans-latin-ext.woff2"])
  copyFileSync(path.join(ROOT, "../extension/fonts", file), path.join(ROOT, "public/brand", file));

function wav(name: string, left: Float32Array, right = left) {
  const data = Buffer.alloc(44 + left.length * 4);
  data.write("RIFF", 0); data.writeUInt32LE(36 + left.length * 4, 4); data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(2, 22);
  data.writeUInt32LE(RATE, 24); data.writeUInt32LE(RATE * 4, 28); data.writeUInt16LE(4, 32);
  data.writeUInt16LE(16, 34); data.write("data", 36); data.writeUInt32LE(left.length * 4, 40);
  left.forEach((v, i) => {
    data.writeInt16LE(Math.round(Math.tanh(v * 1.5) * 27000), 44 + i * 4);
    data.writeInt16LE(Math.round(Math.tanh(right[i]! * 1.5) * 27000), 46 + i * 4);
  });
  writeFileSync(path.join(ROOT, "public/audio", name), data);
}

/** Warm electric-piano chords, a soft pulse and a shaker: 47 s, 108 bpm, F major. */
function music() {
  const beat = 60 / 108, bars = 21, size = Math.ceil(bars * 4 * beat * RATE);
  const L = new Float32Array(size + RATE * 3), R = new Float32Array(L.length);
  const add = (at: number, seconds: number, pan: number, tone: (t: number) => number) => {
    const from = Math.round(at * RATE), n = Math.round(seconds * RATE);
    for (let i = 0; i < n && from + i < L.length; i++) {
      const v = tone(i / RATE);
      L[from + i]! += v * (1 - pan) ; R[from + i]! += v * (1 + pan);
    }
  };
  const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
  const key = (at: number, midi: number, gain: number, pan: number, decay = 1.1) => add(at, decay * 3, pan, (t) => {
    const w = 2 * Math.PI * hz(midi) * t;
    return gain * Math.min(1, t / 0.006) * Math.exp(-t / decay) * Math.sin(w + 1.1 * Math.exp(-t / 0.25) * Math.sin(w * 2));
  });
  const chords = [[53, 57, 60, 64], [50, 57, 60, 65], [46, 57, 62, 65], [48, 58, 62, 65]]; // Fmaj7 Dm7 Bbmaj7 C9sus
  const riff = [3, 1, 2, 3, 0, 2, 3, 2];
  let seed = 7;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let bar = 0; bar < bars; bar++) {
    const chord = chords[bar % 4]!, at = bar * 4 * beat;
    chord.forEach((n, i) => key(at + i * 0.012, n, 0.085, (i - 1.5) * 0.2, 1.6));
    riff.forEach((n, i) => key(at + (i * beat) / 2, chord[n]! + 12, i % 2 ? 0.04 : 0.055, i % 2 ? 0.45 : -0.45, 0.35));
    for (let b = 0; b < 4; b++) {
      if (bar > 0) add(at + b * beat, 0.3, 0, (t) => 0.34 * Math.exp(-t / 0.09) * Math.sin(2 * Math.PI * (48 * t + 5 * (1 - Math.exp(-t / 0.03)))));
      if (bar > 0) { let last = 0; add(at + (b + 0.5) * beat, 0.09, 0.2, (t) => { const n = noise(), v = n - last; last = n; return 0.022 * Math.exp(-t / 0.022) * v; }); }
      add(at + b * beat, beat, 0, (t) => 0.1 * Math.min(1, t / 0.02) * Math.min(1, (beat - t) / 0.08) * Math.sin(2 * Math.PI * hz(chord[0]! - 12) * t));
    }
  }
  wav("music.wav", L, R);
}

function click() {
  const n = Math.round(0.06 * RATE), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    out[i] = 0.5 * Math.exp(-t / 0.006) * Math.sin(2 * Math.PI * 1900 * t) + 0.35 * Math.exp(-t / 0.012) * Math.sin(2 * Math.PI * 420 * t);
  }
  wav("click.wav", out);
}

// Synthesising takes a few seconds, so only when this file has changed.
const made = path.join(ROOT, "public/audio/click.wav");
if (!existsSync(made) || statSync(made).mtimeMs < statSync(import.meta.filename).mtimeMs) { music(); click(); }
