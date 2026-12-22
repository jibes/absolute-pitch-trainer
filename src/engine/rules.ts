import { config } from '../config';
import type { Activity } from './sampling';

export const gateLength = (k: number): number =>
  k <= config.gate.shortUpToK ? config.gate.shortTrials : config.gate.longTrials;

/** The epsilon stops 0.9 * 30-style rounding noise from raising the bar by one. */
export const gatePassMark = (n: number): number => Math.ceil(config.gate.passFraction * n - 1e-9);

export function blockLength(activity: Activity, k: number): number {
  switch (activity) {
    case 'probe':
      return 1;
    case 'gate':
      return gateLength(k);
    case 'practice':
      return config.practice.blockTrials;
    case 'transfer':
      return config.transfer.trials;
    case 'assessment':
      return 12 * config.assessment.perChroma;
  }
}

export function deadlineMs(k: number, activity: Activity, offsetMs: number): number {
  const base = config.deadline.baseMs + config.deadline.perNoteMs * (k - 1);
  return base * (activity === 'practice' ? config.deadline.practiceMultiplier : 1) + offsetMs;
}

export const latencyOffset = (medianMs: number): number =>
  Math.min(config.calibration.maxMs, Math.max(0, medianMs - config.calibration.subtractMs));

export interface RawResponse<A> {
  answer: A;
  /** Same timebase as the onset (performance.now). */
  at: number;
}

/** Only the first input at or after onset counts; it is a timeout if it came after the deadline. */
export function scoreResponse<A>(
  inputs: readonly RawResponse<A>[],
  onset: number,
  deadline: number,
): { answer: A; responseMs: number } | null {
  const first = inputs.find((i) => i.at >= onset);
  if (!first || first.at - onset > deadline) return null;
  return { answer: first.answer, responseMs: first.at - onset };
}
