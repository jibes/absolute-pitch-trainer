import { midiToHz } from '../engine/pitch';
import { uniform } from '../engine/rng';
import type { Rng } from '../engine/rng';
import type { SourceInfo } from '../engine/sampling';
import { additive } from './dsp';
import type { Partial } from './dsp';

/** A swappable instrument. Filtering, envelope and level are applied afterwards by renderStimulus. */
export interface SoundSource extends SourceInfo {
  render(midi: number, seconds: number, sampleRate: number, rng: Rng): Float32Array;
}

const harmonics = (n: number, f: (h: number) => Omit<Partial, 'ratio'>): Partial[] =>
  Array.from({ length: n }, (_, i) => ({ ratio: i + 1, ...f(i + 1) }));

/** Decays shorten with pitch, as on real strings and bars. */
const pitchDecay = (hz: number, seconds: number): number => seconds * Math.sqrt(220 / hz);

const synth = (id: string, heldOut: boolean, partials: (hz: number, rng: Rng) => Partial[]): SoundSource => ({
  id,
  heldOut,
  canPlay: () => true,
  render(midi, seconds, sampleRate, rng) {
    const hz = midiToHz(midi);
    return additive(hz, partials(hz, rng), seconds, sampleRate, rng);
  },
});

const piano = synth('synth-piano', false, (hz) =>
  harmonics(12, (h) => ({ gain: h ** -1.3 * (h === 7 ? 0.2 : 1), decay: pitchDecay(hz, 1.1) / h ** 0.7 })),
);

const plucked = synth('synth-plucked', false, (hz, rng) => {
  const position = uniform(rng, 0.15, 0.3);
  return harmonics(16, (h) => ({
    gain: Math.abs(Math.sin(Math.PI * h * position)) / h + 0.01,
    decay: pitchDecay(hz, 0.45) / h ** 0.5,
  }));
});

const reed = synth('synth-reed', false, () =>
  harmonics(15, (h) => ({ gain: (h % 2 ? 1 : 0.12) / h ** 0.9, decay: Infinity, rise: 0.012 })),
);

const flute = synth('synth-flute', false, () =>
  [1, 0.35, 0.12, 0.04].map((gain, i) => ({ ratio: i + 1, gain, decay: Infinity, rise: 0.04 })),
);

const bowed = synth('synth-bowed', true, (hz) =>
  harmonics(20, (h) => {
    const f = hz * h;
    const body = 1 + 1.5 * Math.exp(-(((f - 500) / 200) ** 2)) + 2 * Math.exp(-(((f - 2600) / 700) ** 2));
    return { gain: body / h, decay: Infinity, rise: 0.05 };
  }),
);

/** Tuned bar: partials at 1, 4 and 10 times the fundamental. */
const mallet = synth('synth-mallet', true, (hz) => [
  { ratio: 1, gain: 1, decay: pitchDecay(hz, 1.2) },
  { ratio: 4, gain: 0.45, decay: pitchDecay(hz, 0.25) },
  { ratio: 10, gain: 0.15, decay: pitchDecay(hz, 0.06) },
]);

export const synthSources: readonly SoundSource[] = [piano, plucked, reed, flute, bowed, mallet];
