import { config } from '../config';
import { activeSet, allMidi, answersFor, chromaOf, circularDistance, correctAnswer } from './pitch';
import type { Answer } from './pitch';
import { pick, randomInt, shuffle, uniform } from './rng';
import type { Rng } from './rng';

export type Activity = 'probe' | 'gate' | 'practice' | 'transfer' | 'assessment';

/** What sampling needs to know about a sound source. */
export interface SourceInfo {
  readonly id: string;
  readonly heldOut: boolean;
  canPlay(midi: number): boolean;
}

export interface Stimulus {
  answer: Answer;
  chroma: number;
  midi: number;
  sourceId: string;
  durationMs: number;
  levelDb: number;
  cutoffMultiple: number;
  /** Seeds render-time randomness (partial phases, choice of recorded sample). */
  seed: number;
}

/** Held-out sources are reachable only through the transfer test. */
export const sourcePool = <S extends SourceInfo>(sources: readonly S[], activity: Activity): S[] =>
  sources.filter((s) => s.heldOut === (activity === 'transfer'));

export function assertSourceAllowed(source: SourceInfo, activity: Activity): void {
  if (source.heldOut && activity !== 'transfer') {
    throw new Error(`Held-out timbre ${source.id} may only play in the transfer test`);
  }
}

export function drawOtherChroma(rng: Rng, k: number): number {
  const active = activeSet(k);
  const inactive = config.introductionOrder.slice(k);
  const isNear = (c: number): boolean =>
    active.some((a) => circularDistance(a, c) <= config.stimulus.nearOtherDistance);
  const near = inactive.filter(isNear);
  const far = inactive.filter((c) => !isNear(c));
  const wantNear = rng() < config.stimulus.nearOtherProbability;
  const group = wantNear ? near : far;
  return pick(rng, group.length > 0 ? group : wantNear ? far : near);
}

const pitchesOf: readonly number[][] = Array.from({ length: 12 }, (_, c) =>
  allMidi.filter((m) => chromaOf(m) === c),
);

export const placements = (chroma: number, prevMidi: number | null): number[] =>
  (pitchesOf[chroma] as number[]).filter(
    (m) => prevMidi === null || Math.abs(m - prevMidi) > config.stimulus.minJumpExclusive,
  );

export interface DrawOptions {
  rng: Rng;
  activity: Activity;
  k: number;
  prevMidi: number | null;
  sources: readonly SourceInfo[];
  /** Fixes the chroma: assessment order, confusion targeting, new-note examples. */
  chroma?: number;
}

export function drawStimulus({ rng, activity, k, prevMidi, sources, chroma }: DrawOptions): Stimulus {
  let target = chroma;
  if (target === undefined) {
    const answer = pick(rng, answersFor(k));
    target = answer === 'other' ? drawOtherChroma(rng, k) : answer;
  }
  const midi = pick(rng, placements(target, prevMidi));
  const source = pick(rng, sourcePool(sources, activity).filter((s) => s.canPlay(midi)));
  const s = config.stimulus;
  return {
    answer: correctAnswer(target, k),
    chroma: target,
    midi,
    sourceId: source.id,
    durationMs: uniform(rng, ...s.durationMs),
    levelDb: uniform(rng, ...s.levelDb),
    cutoffMultiple: uniform(rng, ...s.cutoffMultiple),
    seed: randomInt(rng, 2 ** 32),
  };
}

/** Three of each chroma in random order: the only balanced sequence in the app. */
export const assessmentOrder = (rng: Rng): number[] =>
  shuffle(
    rng,
    Array.from({ length: 12 * config.assessment.perChroma }, (_, i) => i % 12),
  );

export interface AnsweredTrial {
  chroma: number;
  answer: Answer | null;
}

/** Most frequent unordered {tone, answer} confusion with at least one active member. */
export function mostConfusedPair(trials: readonly AnsweredTrial[], k: number): [number, number] | null {
  const active = activeSet(k);
  const counts = new Map<number, number>();
  for (const t of trials) {
    if (typeof t.answer !== 'number' || t.answer === t.chroma) continue;
    if (!active.includes(t.chroma) && !active.includes(t.answer)) continue;
    const key = Math.min(t.chroma, t.answer) * 12 + Math.max(t.chroma, t.answer);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let best: number | null = null;
  let bestCount = 0;
  for (const [key, n] of counts) {
    if (n > bestCount) [best, bestCount] = [key, n];
  }
  return best === null ? null : [Math.floor(best / 12), best % 12];
}
