import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { renderStimulus } from '../src/audio/render';
import { loadSampledSources } from '../src/audio/sampled';
import type { SoundSource } from '../src/audio/sources';
import { allMidi, chromaOf, midiToHz } from '../src/engine/pitch';
import type { Stimulus } from '../src/engine/sampling';
import { centsOff, peak, periodicity } from './audio-helpers';

export const SR = 44_100;

export const stim = (midi: number, sourceId: string, over: Partial<Stimulus> = {}): Stimulus => ({
  answer: chromaOf(midi), chroma: chromaOf(midi), midi, sourceId, durationMs: 500, levelDb: 6,
  cutoffMultiple: 8, seed: midi, ...over,
});

export const recorded = (): Promise<SoundSource[]> =>
  loadSampledSources(async (file) => {
    const b = await readFile(`public/samples/${file}`);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  });

/** In tune, unclipped and silent at both edges for every supported pitch. Returns the worst tuning error. */
export function checkTimbre(source: SoundSource, variants: Partial<Stimulus>[], sampleRate = SR): number {
  let worst = 0;
  for (const midi of allMidi.filter((m) => source.canPlay(m))) {
    for (const over of variants) {
      const x = renderStimulus(stim(midi, source.id, over), 'transfer', [{ ...source, heldOut: true }], sampleRate);
      const hz = midiToHz(midi);
      const cents = Math.abs(centsOff(x, hz, sampleRate));
      worst = Math.max(worst, cents);
      expect(cents, `${source.id} ${midi} ${JSON.stringify(over)}`).toBeLessThan(5);
      expect(periodicity(x, hz, sampleRate), `${source.id} ${midi}`).toBeGreaterThan(0.85);
      expect(peak(x)).toBeLessThanOrEqual(0.9001);
      const ms = Math.round(sampleRate / 1000);
      expect(peak(x.subarray(0, ms))).toBeLessThan(0.05);
      expect(peak(x.subarray(x.length - ms))).toBeLessThan(0.05);
      expect(Math.abs(x[0] as number) + Math.abs(x[x.length - 1] as number)).toBeLessThan(1e-6);
    }
  }
  return worst;
}

/** One call per test file, so that Vitest checks the instruments in parallel. */
export function checkRecorded(ids: readonly string[]): void {
  // Several seeds, so that every recording near a pitch is used.
  const variants = [1, 2, 3, 4, 5, 6].flatMap((seed) => [
    { seed, durationMs: 500, cutoffMultiple: 12 },
    { seed, durationMs: 900, cutoffMultiple: 4 },
  ]);
  describe('recorded timbres at every supported pitch', () => {
    for (const id of ids) {
      it(id, async () => {
        const source = (await recorded()).find((s) => s.id === id) as SoundSource;
        const worst = checkTimbre(source, variants);
        checkTimbre(source, variants.slice(0, 2), 48_000);
        const pitches = allMidi.filter((m) => source.canPlay(m));
        expect(pitches.length).toBeGreaterThanOrEqual(12);
        process.stdout.write(`TIMBRE ${id}: ${pitches.length} pitches, worst ${worst.toFixed(1)} cents\n`);
      });
    }
  });
}
