import { expect, it } from 'vitest';
import { kappa, mean } from '../src/engine/stats';
import { cold, fraction, runSeeds } from './sim-helpers';

it('always answering Other scores at chance', async () => {
  const rs = await runSeeds('alwaysOther');
  expect(Math.abs(mean(rs.map(cold)))).toBeLessThan(0.1);
  const noFeedback = rs.flatMap((r) => r.state.noFeedback);
  const acc = mean(noFeedback.map((t) => (t.correct ? 1 : 0)));
  expect(Math.abs(kappa(acc, mean(noFeedback.map((t) => t.chance))))).toBeLessThan(0.05);
  expect(fraction(rs, (r) => r.maxK <= 2)).toBeGreaterThanOrEqual(0.95);
}, 120_000);
