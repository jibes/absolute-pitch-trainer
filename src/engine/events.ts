import type { Answer } from './pitch';
import type { Activity } from './sampling';

export type Naming = 'english' | 'german';

export interface Settings {
  naming: Naming;
  sessionMinutes: number;
  volume: number;
}

export interface TrialBody {
  type: 'trial';
  activity: Activity;
  blockId: string;
  /** Size of the answer set's active notes. Always 12 in a full assessment. */
  k: number;
  midi: number;
  chroma: number;
  timbre: string;
  /** null is a timeout. */
  answer: Answer | null;
  correct: boolean;
  responseMs: number | null;
  deadlineMs: number;
  feedback: boolean;
  prevMidi: number | null;
  /** null when the app has never made a sound before. */
  msSinceSound: number | null;
}

export type EventBody =
  | { type: 'settings'; patch: Partial<Settings> }
  | { type: 'setupDone' }
  | { type: 'calibration'; medianMs: number; offsetMs: number }
  /** Written before any sound starts, so a crash cannot hide that something was heard. */
  | { type: 'sound'; until: number }
  | { type: 'blockStart'; blockId: string; activity: Activity; k: number; feedback: boolean }
  | TrialBody
  | { type: 'examples'; chroma: number }
  | { type: 'stopAcknowledged' }
  /** Written when the system clock is found to have moved backwards. */
  | { type: 'clock' };

export type AppEvent = EventBody & { id: string; ts: number; appVersion: string };
export type TrialEvent = TrialBody & { id: string; ts: number; appVersion: string };
