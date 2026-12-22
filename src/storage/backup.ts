import { config } from '../config';
import type { AppEvent, TrialEvent } from '../engine/events';
import { chromaOf, correctAnswer } from '../engine/pitch';

const FORMAT = 'absolute-pitch-trainer';
const VERSION = 1;

export const exportBackup = (events: readonly AppEvent[]): string =>
  JSON.stringify({ format: FORMAT, version: VERSION, events });

type Check = (v: unknown) => boolean;
const num: Check = (v) => typeof v === 'number' && Number.isFinite(v);
const nonNegative: Check = (v) => num(v) && (v as number) >= 0;
const str: Check = (v) => typeof v === 'string' && v.length > 0;
const bool: Check = (v) => typeof v === 'boolean';
const int =
  (lo: number, hi: number): Check =>
  (v) =>
    Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const oneOf =
  (...xs: unknown[]): Check =>
  (v) =>
    xs.includes(v);
const nullable =
  (c: Check): Check =>
  (v) =>
    v === null || c(v);
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const chroma = int(0, 11);
const midi = int(config.range.low, config.range.high);
const activity = oneOf('probe', 'gate', 'practice', 'transfer', 'assessment');
const { min, max } = config.practice.sessionMinutes;

const settingChecks: Record<string, Check> = {
  naming: oneOf('english', 'german'),
  sessionMinutes: int(min, max),
  volume: (v) => num(v) && (v as number) >= config.volume.min && (v as number) <= config.volume.max,
};

const schemas: Record<AppEvent['type'], Record<string, Check>> = {
  settings: {
    patch: (v) => isObject(v) && Object.entries(v).every(([key, x]) => settingChecks[key]?.(x) === true),
  },
  setupDone: {},
  calibration: { medianMs: num, offsetMs: (v) => nonNegative(v) && (v as number) <= config.calibration.maxMs },
  sound: { until: nonNegative },
  blockStart: { blockId: str, activity, k: int(1, 12), feedback: bool },
  trial: {
    activity,
    blockId: str,
    k: int(1, 12),
    midi,
    chroma,
    timbre: str,
    answer: nullable((v) => v === 'other' || chroma(v)),
    correct: bool,
    responseMs: nullable(nonNegative),
    deadlineMs: nonNegative,
    feedback: bool,
    prevMidi: nullable(midi),
    msSinceSound: nullable(nonNegative),
  },
  examples: { chroma },
  stopAcknowledged: {},
  clock: {},
};
const common: Record<string, Check> = { id: str, ts: nonNegative, appVersion: str };

function validate(e: unknown, seen: Set<unknown>): string | null {
  if (!isObject(e)) return 'is not an object';
  const schema = Object.hasOwn(schemas, String(e.type)) ? schemas[e.type as AppEvent['type']] : undefined;
  if (!schema) return 'has an unknown type';
  const checks = { ...common, ...schema };
  for (const [key, check] of Object.entries(checks)) if (!check(e[key])) return `has an invalid ${key}`;
  const extra = Object.keys(e).find((key) => key !== 'type' && !(key in checks));
  if (extra) return `has an unknown field ${extra}`;
  if (seen.has(e.id)) return 'has a duplicate id';
  seen.add(e.id);
  if (e.type === 'trial') {
    const t = e as unknown as TrialEvent;
    if (chromaOf(t.midi) !== t.chroma) return 'has a chroma that does not match its pitch';
    if ((t.answer === null) !== (t.responseMs === null)) return 'has an inconsistent response';
    if (t.correct !== (t.answer === correctAnswer(t.chroma, t.k))) return 'is scored inconsistently';
  }
  return null;
}

/** Returns the events or throws an Error with a readable message. Touches no stored data. */
export function parseBackup(text: string): AppEvent[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  if (!isObject(data) || data.format !== FORMAT) throw new Error('This is not an Absolute Pitch Trainer backup.');
  if (data.version !== VERSION) throw new Error(`Backup version ${String(data.version)} is not supported.`);
  if (!Array.isArray(data.events)) throw new Error('The backup contains no event list.');
  const seen = new Set<unknown>();
  data.events.forEach((e: unknown, i) => {
    const problem = validate(e, seen);
    if (problem) throw new Error(`Event ${i + 1} ${problem}.`);
  });
  return data.events as AppEvent[];
}
