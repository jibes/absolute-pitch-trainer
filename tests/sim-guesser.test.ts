import { expect, it } from 'vitest';
import { mean } from '../src/engine/stats';
import { cold, fraction, runSeeds } from './sim-helpers';

it('a guesser never progresses and gets no positive claim', async () => {
  const rs = await runSeeds('guesser');
  expect(fraction(rs, (r) => r.maxK <= 2)).toBeGreaterThanOrEqual(0.95);
  expect(Math.abs(mean(rs.map(cold)))).toBeLessThan(0.1);
  expect(fraction(rs, (r) => r.state.maintenance)).toBe(0);
  expect(fraction(rs.filter((r) => r.evaluated), (r) => r.advised)).toBeGreaterThan(0.8);
}, 120_000);
