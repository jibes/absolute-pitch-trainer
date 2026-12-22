import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import type { AppEvent, EventBody, TrialBody } from '../src/engine/events';
import { coldScore, referenceDependence } from '../src/engine/metrics';
import {
  activeSet,
  allMidi,
  answersFor,
  chanceFor,
  chromaOf,
  circularDistance,
  correctAnswer,
  midiToHz,
  semitoneError,
} from '../src/engine/pitch';
import { initialState, isNewSound, reduce, replay } from '../src/engine/reducer';
import type { State } from '../src/engine/reducer';
import { createRng } from '../src/engine/rng';
import { deadlineMs, gateLength, gatePassMark, latencyOffset, scoreResponse } from '../src/engine/rules';
import {
  assertSourceAllowed,
  assessmentOrder,
  drawOtherChroma,
  drawStimulus,
  mostConfusedPair,
  placements,
  sourcePool,
} from '../src/engine/sampling';
import type { SourceInfo } from '../src/engine/sampling';
import {
  assessmentDue,
  gateEligible,
  nextActivity,
  probeEligible,
  transferDue,
} from '../src/engine/schedule';
import { kappa, wilson } from '../src/engine/stats';
import { learners } from '../src/sim/learners';
import { simulate } from '../src/sim/simulate';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 0, 1);
const range12 = Array.from({ length: 12 }, (_, i) => i + 1);
const sources: SourceInfo[] = [
  { id: 'a', heldOut: false, canPlay: () => true },
  { id: 'b', heldOut: false, canPlay: (m) => m > 60 },
  { id: 'x', heldOut: true, canPlay: () => true },
];

let n = 0;
const ev = (body: EventBody, ts: number): AppEvent =>
  ({ ...body, id: `t${n++}`, ts, appVersion: 'test' }) as AppEvent;
const trial = (over: Partial<TrialBody>): TrialBody => ({
  type: 'trial', activity: 'practice', blockId: 'b', k: 1, midi: 53, chroma: 5, timbre: 'a', answer: 5,
  correct: true, responseMs: 800, deadlineMs: 1200, feedback: false, prevMidi: null, msSinceSound: null, ...over,
});
const state = (over: Partial<State>): State => ({ ...initialState, setupDone: true, ...over });

function runGate(s: State, correct: number, ts = T0): State {
  const blockId = `g${n++}`;
  let out = reduce(s, ev({ type: 'blockStart', blockId, activity: 'gate', k: s.k, feedback: false }, ts));
  const len = gateLength(s.k);
  for (let i = 0; i < len; i++) {
    out = reduce(out, ev(trial({ activity: 'gate', blockId, k: s.k, correct: i < correct }), ts));
  }
  return out;
}

const probes = (correct: number, total: number, k: number): State['probes'] =>
  Array.from({ length: total }, (_, i) => ({ ts: T0, k, chance: chanceFor(k), correct: i < correct }));

describe('pitch', () => {
  it('tunes to A4 = 440 Hz', () => {
    expect(midiToHz(69)).toBe(440);
    expect(midiToHz(48)).toBeCloseTo(130.813, 3);
    expect(midiToHz(95)).toBeCloseTo(1975.533, 3);
    expect(allMidi).toHaveLength(48);
  });
  it('has the prescribed introduction order and answers', () => {
    expect(activeSet(12)).toEqual([5, 4, 6, 3, 7, 2, 8, 1, 9, 0, 10, 11]);
    for (const k of range12) {
      expect(answersFor(k)).toHaveLength(k < 12 ? k + 1 : 12);
      expect(chanceFor(k)).toBe(1 / answersFor(k).length);
    }
  });
  it('computes circular error only between named notes', () => {
    expect(circularDistance(11, 0)).toBe(1);
    expect(circularDistance(0, 6)).toBe(6);
    expect(semitoneError(5, 2, 4)).toBe(1);
    expect(semitoneError(5, 2, 'other')).toBeNull();
    expect(semitoneError(5, 2, null)).toBeNull();
    expect(semitoneError(0, 2, 5)).toBeNull();
  });
});

describe('sampling', () => {
  it('reaches every chroma from every pitch with a jump above 12', () => {
    for (const prev of allMidi)
      for (let c = 0; c < 12; c++) {
        const ps = placements(c, prev);
        expect(ps.length).toBeGreaterThan(0);
        expect(ps.every((m) => Math.abs(m - prev) > 12 && chromaOf(m) === c)).toBe(true);
      }
  });

  it('draws answers uniformly within 1 percentage point at every k', () => {
    const N = 100_000;
    for (const k of range12) {
      const rng = createRng(k);
      const counts = new Map<unknown, number>();
      let prevMidi: number | null = null;
      let bad = 0;
      for (let i = 0; i < N; i++) {
        const s = drawStimulus({ rng, activity: 'gate', k, prevMidi, sources });
        if (prevMidi !== null && Math.abs(s.midi - prevMidi) <= 12) bad++;
        if (chromaOf(s.midi) !== s.chroma || correctAnswer(s.chroma, k) !== s.answer || s.sourceId === 'x') bad++;
        counts.set(s.answer, (counts.get(s.answer) ?? 0) + 1);
        prevMidi = s.midi;
      }
      expect(bad).toBe(0);
      for (const a of answersFor(k)) expect(Math.abs((counts.get(a) ?? 0) / N - chanceFor(k))).toBeLessThan(0.01);
    }
  });

  it('draws Other tones near the active set 70% of the time', () => {
    const rng = createRng(1);
    let near = 0;
    for (let i = 0; i < 50_000; i++) {
      const c = drawOtherChroma(rng, 1);
      expect(c).not.toBe(5);
      if (circularDistance(c, 5) <= 2) near++;
    }
    expect(near / 50_000).toBeCloseTo(0.7, 1);
    for (let i = 0; i < 100; i++) expect(drawOtherChroma(rng, 11)).toBe(11);
  });

  it('confines held-out timbres to the transfer test', () => {
    for (const a of ['probe', 'gate', 'practice', 'assessment'] as const) {
      expect(sourcePool(sources, a).map((s) => s.id)).toEqual(['a', 'b']);
      expect(() => assertSourceAllowed(sources[2] as SourceInfo, a)).toThrow();
    }
    expect(sourcePool(sources, 'transfer').map((s) => s.id)).toEqual(['x']);
    expect(() => assertSourceAllowed(sources[2] as SourceInfo, 'transfer')).not.toThrow();
  });

  it('balances the assessment only', () => {
    const order = assessmentOrder(createRng(3));
    expect(order).toHaveLength(36);
    for (let c = 0; c < 12; c++) expect(order.filter((x) => x === c)).toHaveLength(3);
  });

  it('finds the most confused usable pair', () => {
    expect(mostConfusedPair([], 3)).toBeNull();
    const t = (chroma: number, answer: number | 'other' | null) => ({ chroma, answer });
    expect(mostConfusedPair([t(5, 4), t(4, 5), t(6, 5), t(5, 5), t(5, null)], 3)).toEqual([4, 5]);
    expect(mostConfusedPair([t(0, 1), t(1, 0), t(4, 5)], 1)).toEqual([4, 5]);
  });
});

describe('timing', () => {
  it('computes deadlines and calibration offset', () => {
    expect(deadlineMs(1, 'gate', 0)).toBe(1200);
    expect(deadlineMs(12, 'assessment', 0)).toBe(2025);
    expect(deadlineMs(12, 'practice', 100)).toBe(3137.5);
    expect([200, 250, 300, 650, 900].map(latencyOffset)).toEqual([0, 0, 50, 400, 400]);
  });
  it('scores the first answer at or after onset, up to and including the deadline', () => {
    const at = (t: number, answer = 'F') => ({ at: t, answer });
    expect(scoreResponse([at(99), at(300, 'E'), at(400)], 100, 1200)).toEqual({ answer: 'E', responseMs: 200 });
    expect(scoreResponse([at(1300)], 100, 1200)).toEqual({ answer: 'F', responseMs: 1200 });
    expect(scoreResponse([at(1300.1)], 100, 1200)).toBeNull();
    expect(scoreResponse([at(1400), at(1500)], 100, 1200)).toBeNull();
    expect(scoreResponse([], 100, 1200)).toBeNull();
  });
});

describe('statistics', () => {
  it('matches hand calculations', () => {
    expect(kappa(0.75, 0.5)).toBe(0.5);
    expect(kappa(1 / 12, 1 / 12)).toBe(0);
    // 8/10, z = 1.96: centre (0.8 + 0.19208) / 1.38416 = 0.71674; half-width 0.22659
    const w = wilson(8, 10, 1.96);
    expect(w.low).toBeCloseTo(0.4902, 4);
    expect(w.high).toBeCloseTo(0.9433, 4);
    // 0/20: upper bound z^2 / (n + z^2) = 3.8416 / 23.8416
    expect(wilson(0, 20, 1.96).low).toBeCloseTo(0, 12);
    expect(wilson(0, 20, 1.96).high).toBeCloseTo(0.16113, 5);
  });

  it('hides the cold score below 20 probes and uses the last 50', () => {
    expect(coldScore(state({ probes: probes(19, 19, 1) }))).toBeNull();
    const at20 = coldScore(state({ probes: probes(15, 20, 1) }));
    expect(at20?.kappa).toBeCloseTo(0.5, 12);
    const ci = wilson(15, 20, 1.959964);
    expect(at20?.low).toBeCloseTo((ci.low - 0.5) / 0.5, 12);
    expect(at20?.high).toBeCloseTo((ci.high - 0.5) / 0.5, 12);
    // Older correct probes fall out of the window.
    expect(coldScore(state({ probes: [...probes(30, 30, 1), ...probes(25, 50, 1)] }))?.kappa).toBeCloseTo(0, 12);
    // Mixed k uses the mean chance level: (1/2 + 1/12) / 2.
    const mixed = coldScore(state({ probes: [...probes(10, 10, 1), ...probes(0, 10, 12)] }));
    expect(mixed?.kappa).toBeCloseTo((0.5 - 7 / 24) / (1 - 7 / 24), 12);
  });

  it('computes reference dependence as warm minus cold', () => {
    const s = state({ probes: probes(10, 20, 1), noFeedback: probes(9, 10, 1) });
    expect(referenceDependence(s)).toBeCloseTo(0.8, 12);
    expect(referenceDependence(state({ probes: probes(10, 20, 1) }))).toBeNull();
  });
});

describe('gate rules', () => {
  it('has the right lengths and pass marks', () => {
    expect([1, 5, 6, 12].map(gateLength)).toEqual([24, 24, 36, 36]);
    expect([24, 36, 10, 20, 30].map(gatePassMark)).toEqual([22, 33, 9, 18, 27]);
  });
  it('promotes at the pass mark and not one below', () => {
    expect(runGate(state({ k: 1 }), 22)).toMatchObject({ k: 2, pendingExamples: 4, lowGates: 0 });
    expect(runGate(state({ k: 1 }), 21).k).toBe(1);
    expect(runGate(state({ k: 6 }), 33).k).toBe(7);
    expect(runGate(state({ k: 6 }), 32).k).toBe(6);
    expect(runGate(state({ k: 12 }), 33)).toMatchObject({ k: 12, passedAtFullSet: true });
  });
  it('demotes after three consecutive gates below 60%', () => {
    let s = state({ k: 3 });
    s = runGate(runGate(s, 14), 14); // 58.3%
    expect(s).toMatchObject({ k: 3, lowGates: 2 });
    expect(runGate(s, 14)).toMatchObject({ k: 2, lowGates: 0 });
    expect(runGate(s, 15)).toMatchObject({ k: 3, lowGates: 0 }); // 62.5% breaks the run
    let one = state({ k: 1 });
    for (let i = 0; i < 3; i++) one = runGate(one, 0);
    expect(one).toMatchObject({ k: 1, lowGates: 0 });
  });
  it('discards an interrupted gate and allows one restart', () => {
    let s = state({ k: 2, lastPracticeAt: T0 - 12 * HOUR });
    const start = (ts: number, blockId: string) =>
      ev({ type: 'blockStart', blockId, activity: 'gate', k: 2, feedback: false }, ts);
    s = reduce(s, start(T0, 'one'));
    for (let i = 0; i < 23; i++) s = reduce(s, ev(trial({ activity: 'gate', blockId: 'one', k: 2 }), T0));
    expect(s.gates).toHaveLength(0);
    expect(gateEligible(s, T0 + 1)).toBe(true);
    s = reduce(s, start(T0 + 1, 'two'));
    expect(s.block?.n).toBe(0);
    s = reduce(s, ev(trial({ activity: 'gate', blockId: 'one', k: 2 }), T0 + 2));
    expect(s.gates).toHaveLength(0);
    expect(gateEligible(s, T0 + 2)).toBe(false);
    expect(gateEligible(s, T0 + 1 + 12 * HOUR)).toBe(true);
  });
});

describe('eligibility boundaries', () => {
  const at = (s: Partial<State>) => state({ lastAssessmentAt: T0 - DAY, ...s });
  it('cold probe: 60 minutes', () => {
    expect(probeEligible(at({ lastSoundUntil: T0 }), T0 + HOUR - 1)).toBe(false);
    expect(probeEligible(at({ lastSoundUntil: T0 }), T0 + HOUR)).toBe(true);
    expect(probeEligible({ ...initialState }, T0)).toBe(false);
  });
  it('logs only sounds that move the last-sound time noticeably', () => {
    expect(isNewSound(at({}), T0)).toBe(true);
    expect(isNewSound(at({ lastSoundUntil: T0 }), T0 + 10_000)).toBe(false);
    expect(isNewSound(at({ lastSoundUntil: T0 }), T0 + 10_001)).toBe(true);
    expect(reduce(at({ lastSoundUntil: T0 }), ev(trial({}), T0 + 5000)).lastSoundUntil).toBe(T0 + 5000);
  });
  it('gate: 12 hours since practice, assessment and previous gate, and needs prior practice', () => {
    expect(gateEligible(at({}), T0)).toBe(false);
    expect(gateEligible(at({ lastPracticeAt: T0 }), T0 + 12 * HOUR - 1)).toBe(false);
    expect(gateEligible(at({ lastPracticeAt: T0 }), T0 + 12 * HOUR)).toBe(true);
    expect(gateEligible(at({ lastPracticeAt: T0, lastAssessmentAt: T0 + HOUR }), T0 + 12 * HOUR)).toBe(false);
    expect(gateEligible(at({ lastPracticeAt: T0, lastGateAt: T0 + HOUR }), T0 + 12 * HOUR)).toBe(false);
  });
  it('transfer 7 days, assessment 28 days, maintenance gate 7 days', () => {
    expect(transferDue(at({}), T0)).toBe(false);
    expect(transferDue(at({ firstPracticeAt: T0 }), T0 + 7 * DAY - 1)).toBe(false);
    expect(transferDue(at({ firstPracticeAt: T0 }), T0 + 7 * DAY)).toBe(true);
    expect(transferDue(at({ firstPracticeAt: T0, lastTransferAt: T0 + DAY }), T0 + 7 * DAY)).toBe(false);
    expect(assessmentDue(state({}), T0)).toBe(true);
    expect(assessmentDue(state({ lastAssessmentAt: T0 }), T0 + 28 * DAY - 1)).toBe(false);
    expect(assessmentDue(state({ lastAssessmentAt: T0 }), T0 + 28 * DAY)).toBe(true);
    const m = at({ maintenance: true, k: 12, lastPracticeAt: T0, lastGateAt: T0 });
    expect(gateEligible(m, T0 + 7 * DAY - 1)).toBe(false);
    expect(gateEligible(m, T0 + 7 * DAY)).toBe(true);
  });
  it('follows the session order', () => {
    const s = state({ lastSoundUntil: T0, lastPracticeAt: T0, firstPracticeAt: T0 });
    const later = T0 + 30 * DAY;
    expect(nextActivity(s, later)).toBe('probe');
    expect(nextActivity(s, later, true)).toBe('assessment');
    const assessed = { ...s, lastSoundUntil: later, lastAssessmentAt: later };
    expect(nextActivity(assessed, later)).toBe('practice');
    expect(nextActivity({ ...assessed, lastPracticeAt: later }, later)).toBe('transfer');
    expect(nextActivity({ ...assessed, lastPracticeAt: later, lastTransferAt: later }, later)).toBe('practice');
    expect(nextActivity({ ...assessed, lastAssessmentAt: later - DAY }, later)).toBe('gate');
    expect(nextActivity({ ...assessed, maintenance: true, lastGateAt: later }, later)).toBeNull();
  });
  it('does not lock timers when the clock moves back', () => {
    const s = state({ lastTs: T0 + 100 * DAY, lastSoundUntil: T0 + 100 * DAY, lastPracticeAt: T0 + 100 * DAY });
    const back = reduce(s, ev({ type: 'clock' }, T0));
    expect(back).toMatchObject({ lastSoundUntil: T0, lastPracticeAt: T0 });
    expect(probeEligible(back, T0 + HOUR)).toBe(true);
    const jitter = reduce(state({ lastTs: T0 + 10, lastSoundUntil: T0 + 20_000 }), ev({ type: 'clock' }, T0));
    expect(jitter.lastSoundUntil).toBe(T0 + 20_000);
  });
});

describe('stop advice', () => {
  // Two practice trials one minute apart carry training time across a threshold.
  const practise = (s: State): State =>
    reduce({ ...s, lastPracticeAt: T0 }, ev(trial({}), T0 + 60_000));
  const below = 15 * HOUR - 60_001;
  it('waits for 15 hours and 60 probes', () => {
    expect(practise(state({ trainingMs: below, probes: probes(0, 60, 1) })).stop).toBeNull();
    expect(practise(state({ trainingMs: below + 1, probes: probes(0, 60, 1) })).stop?.advise).toBe(true);
    const few = practise(state({ trainingMs: below + 1, probes: probes(0, 59, 1) }));
    expect(few.stop).toBeNull();
    expect(reduce(few, ev(trial({ activity: 'probe', correct: false }), T0)).stop?.advise).toBe(true);
  });
  it('compares the one-sided lower bound with chance', () => {
    // k = 1: 36/60 has lower bound 0.4938, 37/60 has 0.5106; chance is 0.5.
    expect(wilson(36, 60, 1.644854).low).toBeLessThan(0.5);
    expect(wilson(37, 60, 1.644854).low).toBeGreaterThan(0.5);
    expect(practise(state({ trainingMs: 15 * HOUR, probes: probes(36, 60, 1) })).stop?.advise).toBe(true);
    expect(practise(state({ trainingMs: 15 * HOUR, probes: probes(37, 60, 1) })).stop?.advise).toBe(false);
  });
  it('re-evaluates every 5 hours and can be acknowledged', () => {
    let s = practise(state({ trainingMs: 15 * HOUR, probes: probes(0, 60, 1) }));
    expect(s.nextStopCheckHours).toBe(20);
    s = reduce(s, ev({ type: 'stopAcknowledged' }, T0 + 60_000));
    expect(s.stop?.acknowledged).toBe(true);
    s = practise({ ...s, trainingMs: 20 * HOUR - 60_000, probes: probes(60, 60, 1) });
    expect(s.stop).toMatchObject({ hours: 20, advise: false });
    expect(s.nextStopCheckHours).toBe(25);
  });
});

describe('completion', () => {
  const probe = (s: State, correct: boolean): State =>
    reduce(s, ev(trial({ activity: 'probe', k: 12, correct }), T0));
  it('needs k = 12, a passed gate at 12 and 80% over 40 probes at 12', () => {
    const base = { k: 12, passedAtFullSet: true };
    expect(probe(state({ ...base, probes: probes(31, 39, 12) }), true).maintenance).toBe(true);
    expect(probe(state({ ...base, probes: probes(31, 39, 12) }), false).maintenance).toBe(false);
    expect(probe(state({ ...base, probes: probes(38, 38, 12) }), true).maintenance).toBe(false);
    expect(probe(state({ ...base, passedAtFullSet: false, probes: probes(39, 39, 12) }), true).maintenance).toBe(false);
    expect(probe(state({ ...base, probes: probes(39, 39, 11) }), true).maintenance).toBe(false);
    expect(runGate(state({ k: 12, probes: probes(32, 40, 12) }), 33).maintenance).toBe(true);
  });
  it('returns to training after a demotion', () => {
    let s = state({ k: 12, passedAtFullSet: true, maintenance: true });
    for (let i = 0; i < 3; i++) s = runGate(s, 0);
    expect(s).toMatchObject({ k: 11, maintenance: false, passedAtFullSet: false });
  });
});

describe('event log from the real driver', () => {
  it('replays identically and obeys the per-activity rules', async () => {
    const { events, state: live } = await simulate({ learner: learners.trueAP, seed: 7, days: 20, keepEvents: true });
    expect(replay(events)).toEqual(live);
    expect(replay(JSON.parse(JSON.stringify(events)) as AppEvent[])).toEqual(live);

    const trials = events.filter((e) => e.type === 'trial');
    expect(new Set(trials.map((t) => t.activity)).size).toBe(5);
    expect(trials.every((t) => ['x', 'y'].includes(t.timbre) === (t.activity === 'transfer'))).toBe(true);
    expect(trials.every((t) => t.prevMidi === null || Math.abs(t.midi - t.prevMidi) > 12)).toBe(true);
    for (const p of trials.filter((t) => t.activity === 'probe')) {
      expect(p.prevMidi).toBeNull();
      expect(p.msSinceSound).toBeGreaterThanOrEqual(config.probe.silenceMs);
    }
    expect(trials.every((t) => t.feedback === false || ['probe', 'practice'].includes(t.activity))).toBe(true);
  });

  it('uses confusion targeting only in feedback practice', async () => {
    // A learner that always mistakes F for E, so {E, F} is targeted once k >= 2.
    const { events } = await simulate({
      seed: 11, days: 40, keepEvents: true,
      learner: (q, rng) => (q.correct === 5 && q.k >= 2 && rng() < 0.3 ? 4 : q.correct),
    });
    const rate = (activity: string, feedback: boolean): number => {
      const ts = events.filter((e) => e.type === 'trial' && e.activity === activity && e.feedback === feedback && e.k === 2);
      const hit = ts.filter((e) => e.type === 'trial' && (e.chroma === 4 || e.chroma === 5)).length;
      return hit / ts.length;
    };
    // Uniform: 2/3. Targeted: 0.3 + 0.7 * 2/3 = 0.767.
    expect(rate('practice', true)).toBeCloseTo(0.767, 1);
    expect(rate('practice', true)).toBeGreaterThan(0.735);
    expect(rate('practice', false)).toBeLessThan(0.7);
  });
});
