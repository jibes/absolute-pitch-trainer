import { describe, expect, it } from 'vitest';
import manifest from '../src/audio/samples.json';
import { pitchesServed, usableRoots } from '../src/audio/sampled';
import { synthSources } from '../src/audio/sources';
import { allMidi, chromaOf } from '../src/engine/pitch';
import { sourcePool } from '../src/engine/sampling';
import { checkRecorded, recorded } from './timbre-helpers';

const sources = await recorded();

checkRecorded(['rec-piano', 'rec-trombone']);

describe('recorded timbre pool', () => {
  it('has at least two held out and covers the whole range in both pools', () => {
    expect(sources.filter((s) => s.heldOut)).toHaveLength(2);
    const all = [...synthSources, ...sources];
    for (const activity of ['practice', 'transfer'] as const)
      for (const m of allMidi) expect(sourcePool(all, activity).some((s) => s.canPlay(m))).toBe(true);
  });
  it('uses only recordings that serve at least four different notes', () => {
    for (const { roots } of manifest.instruments) {
      const usable = usableRoots(roots);
      expect(usable.length).toBeGreaterThanOrEqual(3);
      for (const { root } of usable) {
        expect(new Set(pitchesServed(root).map(chromaOf)).size).toBeGreaterThanOrEqual(4);
      }
    }
    // B6 is within 3 semitones of the piano recording at 97.1, which could only ever be A#6 or B6.
    expect(usableRoots([93.1, 97.1]).map((r) => r.root)).toEqual([93.1]);
  });
});
