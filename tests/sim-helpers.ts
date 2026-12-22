import { coldScore, referenceDependence, trainingHours } from '../src/engine/metrics';
import { mean } from '../src/engine/stats';
import { learners } from '../src/sim/learners';
import { simulate } from '../src/sim/simulate';
import type { SimResult } from '../src/sim/simulate';

export const SEEDS = 20;
export const cold = (r: SimResult): number => coldScore(r.state)?.kappa ?? NaN;
export const gap = (r: SimResult): number => referenceDependence(r.state) ?? NaN;
export const fraction = (rs: SimResult[], f: (r: SimResult) => boolean): number =>
  rs.filter(f).length / rs.length;

/** One file per learner lets Vitest run them in parallel. */
export async function runSeeds(name: keyof typeof learners): Promise<SimResult[]> {
  const rs: SimResult[] = [];
  for (let seed = 0; seed < SEEDS; seed++) rs.push(await simulate({ learner: learners[name], seed }));
  const range = (xs: number[]): string =>
    `${mean(xs).toFixed(3)} [${Math.min(...xs).toFixed(3)}, ${Math.max(...xs).toFixed(3)}]`;
  process.stdout.write(
    `SIM ${name}: cold kappa ${range(rs.map(cold))}; gap ${range(rs.map(gap))}; ` +
      `max k ${range(rs.map((r) => r.maxK))}; probes ${range(rs.map((r) => r.state.probes.length))}; ` +
      `hours ${range(rs.map((r) => trainingHours(r.state)))}; evaluated ${fraction(rs, (r) => r.evaluated)}; ` +
      `advised ${fraction(rs, (r) => r.advised)}; maintenance ${fraction(rs, (r) => r.state.maintenance)}\n`,
  );
  return rs;
}
