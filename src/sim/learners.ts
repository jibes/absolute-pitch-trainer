import { answersFor } from '../engine/pitch';
import type { Answer } from '../engine/pitch';
import { pick } from '../engine/rng';
import type { Rng } from '../engine/rng';

export interface Question {
  correct: Answer;
  k: number;
  /** A tone whose name the learner knows has sounded in this session. */
  heardLabelledTone: boolean;
}

export type Learner = (q: Question, rng: Rng) => Answer;

const guess = (q: Question, rng: Rng): Answer => pick(rng, answersFor(q.k));

const accurate = (q: Question, rng: Rng): Answer =>
  rng() < 0.95 ? q.correct : pick(rng, answersFor(q.k).filter((a) => a !== q.correct));

export const learners = {
  trueAP: accurate,
  relativePitch: (q, rng) => (q.heardLabelledTone ? accurate(q, rng) : guess(q, rng)),
  guesser: guess,
  alwaysOther: (q, rng) => (answersFor(q.k).includes('other') ? 'other' : guess(q, rng)),
} satisfies Record<string, Learner>;
