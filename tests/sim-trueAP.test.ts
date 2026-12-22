import { expect, it } from 'vitest';
import { mean } from '../src/engine/stats';
import { cold, fraction, gap, runSeeds } from './sim-helpers';

it('true AP succeeds', async () => {
  const rs = await runSeeds('trueAP');
  expect(fraction(rs, (r) => r.maxK === 12)).toBe(1);
  expect(mean(rs.map(cold))).toBeGreaterThan(0.85);
  expect(fraction(rs, (r) => cold(r) > 0.85)).toBeGreaterThanOrEqual(0.9);
  expect(Math.abs(mean(rs.map(gap)))).toBeLessThan(0.05);
  expect(fraction(rs, (r) => r.advised)).toBe(0);
}, 120_000);
