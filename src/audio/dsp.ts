import { config } from '../config';
import type { Rng } from '../engine/rng';

const TAU = 2 * Math.PI;

export interface Partial {
  /** Multiple of the fundamental. */
  ratio: number;
  gain: number;
  /** Exponential decay time constant in seconds; Infinity for sustained partials. */
  decay: number;
  /** Rise time constant in seconds; 0 for immediate. */
  rise?: number;
}

export function additive(
  hz: number,
  partials: readonly Partial[],
  seconds: number,
  sampleRate: number,
  rng: Rng,
): Float32Array {
  const out = new Float32Array(Math.ceil(seconds * sampleRate));
  for (const p of partials) {
    const f = hz * p.ratio;
    if (f >= 0.45 * sampleRate) continue;
    const step = (TAU * f) / sampleRate;
    const phase = TAU * rng();
    const decay = Math.exp(-1 / (p.decay * sampleRate));
    const rise = p.rise ? Math.exp(-1 / (p.rise * sampleRate)) : 0;
    let env = p.gain;
    let gap = 1;
    for (let i = 0; i < out.length; i++) {
      gap *= rise;
      out[i] = (out[i] as number) + env * (1 - gap) * Math.sin(phase + step * i);
      env *= decay;
    }
  }
  return out;
}

/** Second-order Butterworth low-pass (RBJ), in place. */
export function lowPass(x: Float32Array, cutoffHz: number, sampleRate: number): void {
  const w = (TAU * Math.min(cutoffHz, 0.45 * sampleRate)) / sampleRate;
  const alpha = Math.sin(w) / Math.SQRT2;
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  const b1 = (1 - cos) / a0;
  const b0 = b1 / 2;
  const a1 = (-2 * cos) / a0;
  const a2 = (1 - alpha) / a0;
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  for (let i = 0; i < x.length; i++) {
    const v = x[i] as number;
    const y = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
    [x2, x1, y2, y1] = [x1, v, y1, y];
    x[i] = y;
  }
}

/** Raised-cosine fades, in place. */
export function fade(x: Float32Array, attackMs: number, releaseMs: number, sampleRate: number): void {
  const a = Math.round((attackMs / 1000) * sampleRate);
  const r = Math.round((releaseMs / 1000) * sampleRate);
  for (let i = 0; i < a && i < x.length; i++) {
    x[i] = (x[i] as number) * (0.5 - 0.5 * Math.cos((Math.PI * i) / a));
  }
  for (let i = 0; i < r && i < x.length; i++) {
    const j = x.length - 1 - i;
    x[j] = (x[j] as number) * (0.5 - 0.5 * Math.cos((Math.PI * i) / r));
  }
}

/** Scales to a target RMS, but never past the peak ceiling. */
export function setLevel(x: Float32Array, levelDb: number): void {
  let sum = 0;
  let peak = 0;
  for (const v of x) {
    sum += v * v;
    peak = Math.max(peak, Math.abs(v));
  }
  if (peak === 0) return;
  const { rms, peakCeiling } = config.stimulus;
  const wanted = (rms * 10 ** (levelDb / 20)) / Math.sqrt(sum / x.length);
  const gain = Math.min(wanted, peakCeiling / peak);
  for (let i = 0; i < x.length; i++) x[i] = (x[i] as number) * gain;
}
