import { describe, it } from 'vitest';
import { synthSources } from '../src/audio/sources';
import { checkTimbre, SR } from './timbre-helpers';

describe('synthesised timbres at every pitch', () => {
  for (const source of synthSources) {
    it(source.id, () => {
      checkTimbre(source, [{ cutoffMultiple: 4 }, { cutoffMultiple: 12, durationMs: 900 }], SR);
      checkTimbre(source, [{}], 48_000);
    });
  }
});
