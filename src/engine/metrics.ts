import { config } from '../config';
import type { Scored, State } from './reducer';
import { kappa, mean, median, wilson } from './stats';

const accuracyAndChance = (xs: readonly Scored[]): { accuracy: number; chance: number } => ({
  accuracy: mean(xs.map((x) => (x.correct ? 1 : 0))),
  chance: mean(xs.map((x) => x.chance)),
});

export interface ColdScore {
  kappa: number;
  low: number;
  high: number;
  n: number;
}

/** Headline metric. null while there are too few probes to say anything. */
export function coldScore(s: State): ColdScore | null {
  if (s.probes.length < config.metrics.probeMinimum) return null;
  const last = s.probes.slice(-config.metrics.probeWindow);
  const { accuracy, chance } = accuracyAndChance(last);
  const ci = wilson(Math.round(accuracy * last.length), last.length, config.metrics.z95TwoSided);
  return {
    kappa: kappa(accuracy, chance),
    low: kappa(ci.low, chance),
    high: kappa(ci.high, chance),
    n: last.length,
  };
}

/** Warm minus cold kappa. */
export function referenceDependence(s: State): number | null {
  const cold = coldScore(s);
  if (cold === null || s.noFeedback.length === 0) return null;
  const { accuracy, chance } = accuracyAndChance(s.noFeedback);
  return kappa(accuracy, chance) - cold.kappa;
}

export const trainingHours = (s: State): number => s.trainingMs / 3_600_000;

export const showStopAdvice = (s: State): boolean => s.stop?.advise === true;

export function medianResponseMs(s: State): number | null {
  const rts = s.recent.flatMap((t) => (t.responseMs === null ? [] : [t.responseMs]));
  return rts.length === 0 ? null : median(rts);
}

/** rows: tone chroma; columns: answers 0..11, 12 = Other, 13 = timeout. */
export function confusionMatrix(s: State): number[][] {
  const m = Array.from({ length: 12 }, () => new Array<number>(14).fill(0));
  for (const t of s.recent) {
    const row = m[t.chroma] as number[];
    const col = t.answer === null ? 13 : t.answer === 'other' ? 12 : t.answer;
    row[col] = (row[col] as number) + 1;
  }
  return m;
}
