import { expect, it } from 'vitest';
import { mean } from '../src/engine/stats';
import { SEEDS, cold, fraction, gap, runSeeds } from './sim-helpers';

it('relative pitch does not look like absolute pitch', async () => {
  const rs = await runSeeds('relativePitch');
  expect(Math.abs(mean(rs.map(cold)))).toBeLessThan(0.1);
  expect(mean(rs.map(gap))).toBeGreaterThan(0.7);
  const eligible = rs.filter((r) => r.evaluated);
  expect(eligible.length).toBeGreaterThan(SEEDS / 2);
  expect(fraction(eligible, (r) => r.advised)).toBeGreaterThan(0.8);
  expect(fraction(rs, (r) => r.state.maintenance)).toBe(0);
}, 120_000);
