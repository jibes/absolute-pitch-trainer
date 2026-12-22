import type { Naming } from '../engine/events';
import type { Answer } from '../engine/pitch';

const names: Record<Naming, readonly string[]> = {
  english: ['C', 'C♯/D♭', 'D', 'D♯/E♭', 'E', 'F', 'F♯/G♭', 'G', 'G♯/A♭', 'A', 'A♯/B♭', 'B'],
  german: ['C', 'C♯/D♭', 'D', 'D♯/E♭', 'E', 'F', 'F♯/G♭', 'G', 'G♯/A♭', 'A', 'A♯/B', 'H'],
};

export const answerName = (a: Answer, naming: Naming): string =>
  a === 'other' ? 'Other' : (names[naming][a] as string);

/** Physical number row, left to right, C upwards. Letters would clash with note names. */
export const noteKeys = [
  'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6',
  'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal',
];
export const keyLabels = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '−', '='];
