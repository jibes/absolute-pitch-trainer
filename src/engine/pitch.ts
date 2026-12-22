import { config } from '../config';

/** A chroma 0..11 (C = 0) or the "Other" button. */
export type Answer = number | 'other';

export const chromaOf = (midi: number): number => ((midi % 12) + 12) % 12;

export const midiToHz = (midi: number): number =>
  config.tuning.a4Hz * 2 ** ((midi - config.tuning.a4Midi) / 12);

export const allMidi: readonly number[] = Array.from(
  { length: config.range.high - config.range.low + 1 },
  (_, i) => config.range.low + i,
);

export const activeSet = (k: number): readonly number[] => config.introductionOrder.slice(0, k);

export const answersFor = (k: number): readonly Answer[] =>
  k < 12 ? [...activeSet(k), 'other'] : activeSet(12);

export const chanceFor = (k: number): number => (k < 12 ? 1 / (k + 1) : 1 / 12);

export const correctAnswer = (chroma: number, k: number): Answer =>
  activeSet(k).includes(chroma) ? chroma : 'other';

export function circularDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 12;
  return Math.min(d, 12 - d);
}

/** Defined only when the tone's correct answer and the given answer are both named notes. */
export function semitoneError(chroma: number, k: number, answer: Answer | null): number | null {
  if (typeof answer !== 'number' || correctAnswer(chroma, k) === 'other') return null;
  return circularDistance(chroma, answer);
}
