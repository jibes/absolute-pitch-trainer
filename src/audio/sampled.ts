import { config } from '../config';
import { allMidi } from '../engine/pitch';
import { pick } from '../engine/rng';
import type { SoundSource } from './sources';
import manifest from './samples.json';

/** 4-point Hermite interpolation. */
function resample(pcm: Int16Array, start: number, end: number, ratio: number, out: Float32Array): void {
  const at = (i: number): number => (i < start || i >= end ? 0 : (pcm[i] as number) / 32_768);
  for (let i = 0; i < out.length; i++) {
    const p = start + i * ratio;
    const n = Math.floor(p);
    const f = p - n;
    const [a, b, c, d] = [at(n - 1), at(n), at(n + 1), at(n + 2)];
    const k1 = 0.5 * (c - a);
    const k2 = a - 2.5 * b + 2 * c - 0.5 * d;
    const k3 = 0.5 * (d - a) + 1.5 * (b - c);
    out[i] = ((k3 * f + k2) * f + k1) * f + b;
  }
}

const near = (midi: number, root: number): boolean =>
  Math.abs(midi - root) <= config.samples.maxShiftSemitones;

export const pitchesServed = (root: number): number[] => allMidi.filter((m) => near(m, root));

/** Drops recordings at the edge of the range, whose sound alone would narrow down the note. */
export const usableRoots = (roots: readonly number[]): { root: number; index: number }[] =>
  roots
    .map((root, index) => ({ root, index }))
    .filter(({ root }) => pitchesServed(root).length >= config.samples.minTargetsPerRecording);

export function sampledSource(id: string, heldOut: boolean, roots: readonly number[], pcm: Int16Array): SoundSource {
  const usable = usableRoots(roots);
  const candidates = (midi: number) => usable.filter(({ root }) => near(midi, root));
  return {
    id,
    heldOut,
    canPlay: (midi) => candidates(midi).length > 0,
    render(midi, seconds, sampleRate, rng) {
      const { root, index } = pick(rng, candidates(midi));
      const out = new Float32Array(Math.ceil(seconds * sampleRate));
      const ratio = (2 ** ((midi - root) / 12) * manifest.sampleRate) / sampleRate;
      resample(pcm, index * manifest.length, (index + 1) * manifest.length, ratio, out);
      return out;
    },
  };
}

/** `load` returns the raw little-endian 16-bit PCM file of one instrument. */
export const loadSampledSources = (load: (file: string) => Promise<ArrayBuffer>): Promise<SoundSource[]> =>
  Promise.all(
    manifest.instruments.map(async ({ id, heldOut, roots }) => {
      const pcm = new Int16Array(await load(`${id}.pcm`));
      if (pcm.length !== roots.length * manifest.length) throw new Error(`Damaged sample file ${id}`);
      return sampledSource(id, heldOut, roots, pcm);
    }),
  );
