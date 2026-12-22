import { config } from '../config';
import type { AppEvent, Settings, TrialEvent } from './events';
import { activeSet, chanceFor, semitoneError } from './pitch';
import type { Answer } from './pitch';
import { blockLength, gatePassMark } from './rules';
import type { Activity } from './sampling';
import { mean, wilson } from './stats';

export interface Scored {
  correct: boolean;
  chance: number;
}
export interface ProbeRecord extends Scored {
  ts: number;
  k: number;
}
export interface RecentTrial {
  chroma: number;
  answer: Answer | null;
  correct: boolean;
  responseMs: number | null;
}
export interface BlockResult {
  ts: number;
  k: number;
  n: number;
  correct: number;
  /** Mean over trials where both tone and answer are named notes; null if there were none. */
  semitoneError: number | null;
}
interface OpenBlock {
  id: string;
  activity: Activity;
  k: number;
  n: number;
  correct: number;
  errorSum: number;
  errorCount: number;
}

export interface State {
  lastTs: number;
  settings: Settings & { namingChosen: boolean };
  setupDone: boolean;
  calibrated: boolean;
  latencyMs: number;

  k: number;
  lowGates: number;
  pendingExamples: number | null;
  passedAtFullSet: boolean;
  maintenance: boolean;

  lastSoundUntil: number | null;
  firstPracticeAt: number | null;
  lastPracticeAt: number | null;
  lastGateAt: number | null;
  lastAssessmentAt: number | null;
  lastTransferAt: number | null;
  gateStarts: number[];

  block: OpenBlock | null;
  probes: ProbeRecord[];
  noFeedback: Scored[];
  recent: RecentTrial[];
  gates: BlockResult[];
  transfers: BlockResult[];
  assessments: BlockResult[];

  trainingMs: number;
  nextStopCheckHours: number;
  stop: { hours: number; advise: boolean; acknowledged: boolean } | null;
}

export const initialState: State = {
  lastTs: 0,
  settings: {
    naming: 'english',
    namingChosen: false,
    sessionMinutes: config.practice.sessionMinutes.default,
    volume: config.volume.default,
  },
  setupDone: false,
  calibrated: false,
  latencyMs: 0,
  k: 1,
  lowGates: 0,
  pendingExamples: config.introductionOrder[0] as number,
  passedAtFullSet: false,
  maintenance: false,
  lastSoundUntil: null,
  firstPracticeAt: null,
  lastPracticeAt: null,
  lastGateAt: null,
  lastAssessmentAt: null,
  lastTransferAt: null,
  gateStarts: [],
  block: null,
  probes: [],
  noFeedback: [],
  recent: [],
  gates: [],
  transfers: [],
  assessments: [],
  trainingMs: 0,
  nextStopCheckHours: config.stop.firstHours,
  stop: null,
};

/**
 * Whether a sound ending at `until` must be logged on its own. Within a block the trial events already
 * keep lastSoundUntil current to a few seconds, so logging every tone would only double the log.
 */
export const isNewSound = (s: State, until: number): boolean =>
  s.lastSoundUntil === null || until - s.lastSoundUntil > config.probe.soundResolutionMs;

const pushLimited = <T>(xs: readonly T[], x: T, limit: number): T[] => {
  const out = xs.length >= limit ? xs.slice(xs.length - limit + 1) : xs.slice();
  out.push(x);
  return out;
};

export const newestNote = (k: number): number => activeSet(k)[k - 1] as number;

/** If the clock went back, timers recorded "in the future" restart from now instead of locking. */
function clampClock(s: State, ts: number): State {
  if (s.lastTs - ts <= config.clockToleranceMs) return s;
  const c = (t: number | null): number | null => (t === null ? null : Math.min(t, ts));
  return {
    ...s,
    lastSoundUntil: c(s.lastSoundUntil),
    firstPracticeAt: c(s.firstPracticeAt),
    lastPracticeAt: c(s.lastPracticeAt),
    lastGateAt: c(s.lastGateAt),
    lastAssessmentAt: c(s.lastAssessmentAt),
    lastTransferAt: c(s.lastTransferAt),
    gateStarts: s.gateStarts.map((t) => Math.min(t, ts)),
  };
}

function applyGate(s: State, r: BlockResult): State {
  const next = { ...s, lastGateAt: r.ts, gates: [...s.gates, r] };
  if (r.correct >= gatePassMark(r.n)) {
    if (s.k === 12) return { ...next, lowGates: 0, passedAtFullSet: true };
    return { ...next, lowGates: 0, k: s.k + 1, pendingExamples: newestNote(s.k + 1) };
  }
  if (r.correct / r.n >= config.gate.lowFraction) return { ...next, lowGates: 0 };
  if (s.lowGates + 1 < config.gate.lowGatesToDemote) return { ...next, lowGates: s.lowGates + 1 };
  return {
    ...next,
    lowGates: 0,
    k: Math.max(1, s.k - 1),
    pendingExamples: s.k > 1 ? null : s.pendingExamples,
    passedAtFullSet: false,
    maintenance: false,
  };
}

function applyBlock(s: State, e: TrialEvent): State {
  if (!s.block || s.block.id !== e.blockId) return s;
  const err = semitoneError(e.chroma, e.k, e.answer);
  const b: OpenBlock = {
    ...s.block,
    n: s.block.n + 1,
    correct: s.block.correct + (e.correct ? 1 : 0),
    errorSum: s.block.errorSum + (err ?? 0),
    errorCount: s.block.errorCount + (err === null ? 0 : 1),
  };
  if (b.n < blockLength(b.activity, b.k)) return { ...s, block: b };
  const done = { ...s, block: null };
  const result: BlockResult = {
    ts: e.ts,
    k: b.k,
    n: b.n,
    correct: b.correct,
    semitoneError: b.errorCount === 0 ? null : b.errorSum / b.errorCount,
  };
  switch (b.activity) {
    case 'gate':
      return applyGate(done, result);
    case 'transfer':
      return { ...done, lastTransferAt: e.ts, transfers: [...s.transfers, result] };
    case 'assessment':
      return { ...done, lastAssessmentAt: e.ts, assessments: [...s.assessments, result] };
    default:
      return done;
  }
}

const countCorrect = (xs: readonly Scored[]): number => xs.reduce((n, x) => n + (x.correct ? 1 : 0), 0);

function applyStopCheck(s: State): State {
  const hours = s.trainingMs / 3_600_000;
  if (hours < s.nextStopCheckHours || s.probes.length < config.stop.probes) return s;
  const last = s.probes.slice(-config.stop.probes);
  const { low } = wilson(countCorrect(last), last.length, config.metrics.z95OneSided);
  const { firstHours, everyHours } = config.stop;
  return {
    ...s,
    nextStopCheckHours: firstHours + everyHours * (Math.floor((hours - firstHours) / everyHours) + 1),
    stop: { hours, advise: low <= mean(last.map((p) => p.chance)), acknowledged: false },
  };
}

function applyCompletion(s: State): State {
  if (s.maintenance || s.k !== 12 || !s.passedAtFullSet) return s;
  const last = s.probes.filter((p) => p.k === 12).slice(-config.completion.probes);
  if (last.length < config.completion.probes) return s;
  return { ...s, maintenance: countCorrect(last) / last.length >= config.completion.fraction };
}

function applyTrial(s0: State, e: TrialEvent): State {
  const scored: Scored = { correct: e.correct, chance: chanceFor(e.k) };
  const s: State = {
    ...s0,
    lastSoundUntil: Math.max(s0.lastSoundUntil ?? 0, e.ts),
    recent: pushLimited(
      s0.recent,
      { chroma: e.chroma, answer: e.answer, correct: e.correct, responseMs: e.responseMs },
      config.metrics.recentWindow,
    ),
  };
  if (e.activity === 'probe') {
    s.probes = [...s.probes, { ...scored, ts: e.ts, k: e.k }];
  } else if (e.activity === 'practice') {
    const gap = s.lastPracticeAt === null ? Infinity : e.ts - s.lastPracticeAt;
    if (gap >= 0 && gap <= config.metrics.trainingGapMs) s.trainingMs += gap;
    s.firstPracticeAt ??= e.ts;
    s.lastPracticeAt = e.ts;
    if (!e.feedback) {
      s.noFeedback = pushLimited(s.noFeedback, scored, config.metrics.noFeedbackWindow);
    }
  }
  return applyCompletion(applyStopCheck(applyBlock(s, e)));
}

export function reduce(prev: State, e: AppEvent): State {
  const s: State = { ...clampClock(prev, e.ts), lastTs: e.ts };
  switch (e.type) {
    case 'settings':
      return {
        ...s,
        settings: {
          ...s.settings,
          ...e.patch,
          namingChosen: s.settings.namingChosen || e.patch.naming !== undefined,
        },
      };
    case 'setupDone':
      return { ...s, setupDone: true };
    case 'calibration':
      return { ...s, calibrated: true, latencyMs: e.offsetMs };
    case 'sound':
      return { ...s, lastSoundUntil: Math.max(s.lastSoundUntil ?? 0, e.until) };
    case 'blockStart':
      return {
        ...s,
        block: { id: e.blockId, activity: e.activity, k: e.k, n: 0, correct: 0, errorSum: 0, errorCount: 0 },
        gateStarts:
          e.activity === 'gate'
            ? [...s.gateStarts.filter((t) => e.ts - t < config.gate.restMs), e.ts]
            : s.gateStarts,
      };
    case 'trial':
      return applyTrial(s, e);
    case 'examples':
      return { ...s, pendingExamples: s.pendingExamples === e.chroma ? null : s.pendingExamples };
    case 'stopAcknowledged':
      return { ...s, stop: s.stop && { ...s.stop, acknowledged: true } };
    case 'clock':
      return s;
  }
}

export const replay = (events: Iterable<AppEvent>): State => {
  let s = initialState;
  for (const e of events) s = reduce(s, e);
  return s;
};
