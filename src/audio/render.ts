import { config } from '../config';
import { midiToHz } from '../engine/pitch';
import { createRng, uniform } from '../engine/rng';
import type { Rng } from '../engine/rng';
import { assertSourceAllowed } from '../engine/sampling';
import type { Activity, Stimulus } from '../engine/sampling';
import { fade, lowPass, setLevel } from './dsp';
import type { SoundSource } from './sources';

const TAU = 2 * Math.PI;

/** Pure offline rendering. The only path from a stimulus to audio, so the held-out rule is enforced here. */
export function renderStimulus(
  s: Stimulus,
  activity: Activity,
  sources: readonly SoundSource[],
  sampleRate: number,
): Float32Array {
  const source = sources.find((x) => x.id === s.sourceId);
  if (!source) throw new Error(`Unknown timbre ${s.sourceId}`);
  assertSourceAllowed(source, activity);
  const x = source.render(s.midi, s.durationMs / 1000, sampleRate, createRng(s.seed));
  lowPass(x, s.cutoffMultiple * midiToHz(s.midi), sampleRate);
  fade(x, config.stimulus.attackMs, config.stimulus.releaseMs, sampleRate);
  setLevel(x, s.levelDb);
  return x;
}

export function interferenceFrequencies(rng: Rng): number[] {
  const { count, lowHz, highHz } = config.interference;
  return Array.from({ length: count }, () => lowHz * (highHz / lowHz) ** rng());
}

/** The tones only; the caller adds the silence that follows. */
export function renderInterference(rng: Rng, sampleRate: number): Float32Array {
  const { count, toneMs, rampMs } = config.interference;
  const len = Math.round((toneMs / 1000) * sampleRate);
  const out = new Float32Array(len * count);
  interferenceFrequencies(rng).forEach((f, i) => {
    const tone = new Float32Array(len);
    for (let j = 0; j < len; j++) tone[j] = Math.sin((TAU * f * j) / sampleRate);
    fade(tone, rampMs, rampMs, sampleRate);
    setLevel(tone, 0);
    out.set(tone, i * len);
  });
  return out;
}

/** Continuously descending Shepard glissando: partials wrap only where their envelope is inaudible. */
export function renderShepard(rng: Rng, sampleRate: number): Float32Array {
  const { durationMs, lowHz, octaves, sigmaOctaves, octavesPerSecond, fadeMs } = config.shepard;
  const out = new Float32Array(Math.round((durationMs / 1000) * sampleRate));
  const start = rng();
  for (let p = 0; p < octaves; p++) {
    let position = p + start;
    let phase = TAU * rng();
    const down = octavesPerSecond / sampleRate;
    const ratio = 2 ** -down;
    let hz = lowHz * 2 ** position;
    for (let i = 0; i < out.length; i++) {
      const z = (position - octaves / 2) / sigmaOctaves;
      if (z > -4.5 && z < 4.5) out[i] = (out[i] as number) + Math.exp(-0.5 * z * z) * Math.sin(phase);
      phase += (TAU * hz) / sampleRate;
      position -= down;
      hz *= ratio;
      if (position < 0) {
        position += octaves;
        hz = lowHz * 2 ** position;
      }
    }
  }
  fade(out, fadeMs, fadeMs, sampleRate);
  setLevel(out, 0);
  return out;
}

export function renderNoise(rng: Rng, ms: number, sampleRate: number): Float32Array {
  const x = Float32Array.from({ length: Math.round((ms / 1000) * sampleRate) }, () => uniform(rng, -1, 1));
  fade(x, 2, 10, sampleRate);
  setLevel(x, 0);
  return x;
}
