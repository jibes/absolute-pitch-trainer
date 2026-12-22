import { config } from '../config';
import { Driver } from '../engine/driver';
import type { Host } from '../engine/driver';
import type { AppEvent } from '../engine/events';
import { initialState, isNewSound, reduce } from '../engine/reducer';
import type { State } from '../engine/reducer';
import { createRng, uniform } from '../engine/rng';
import type { Activity, SourceInfo } from '../engine/sampling';
import { nextActivity, probeEligible } from '../engine/schedule';
import type { Learner } from './learners';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const START = Date.UTC(2026, 0, 5);

const sources: SourceInfo[] = ['a', 'b', 'c', 'd', 'x', 'y'].map((id, i) => ({
  id,
  heldOut: i >= 4,
  canPlay: () => true,
}));

export interface SimResult {
  state: State;
  /** True if stop advice was shown at any evaluation. */
  advised: boolean;
  evaluated: boolean;
  maxK: number;
  events: AppEvent[];
}

export interface SimOptions {
  learner: Learner;
  seed: number;
  days?: number;
  keepEvents?: boolean;
}

/**
 * Plays the real driver, schedule and reducer against a virtual clock: three random prompts a day
 * for a cold probe, and a full session on the recommended four days a week.
 */
export async function simulate({ learner, seed, days = 60, keepEvents = false }: SimOptions): Promise<SimResult> {
  const rng = createRng(seed);
  const learnerRng = createRng(seed + 1_000_003);
  let now = START;
  let state = initialState;
  let heard = false;
  let advised = false;
  let maxK = 1;
  let ids = 0;
  const events: AppEvent[] = [];

  let soundUntil = 0;
  const sound = (until: number): void => {
    soundUntil = until;
    if (isNewSound(state, until)) host.append({ type: 'sound', until });
  };
  const run = async (activity: Activity): Promise<void> => {
    await driver.run(activity);
    if (soundUntil > (state.lastSoundUntil ?? 0)) host.append({ type: 'sound', until: soundUntil });
  };

  const host: Host = {
    rng,
    sources,
    now: () => now,
    newId: () => `b${ids++}`,
    state: () => state,
    append(body) {
      const e = { ...body, id: `e${ids++}`, ts: Math.round(now), appVersion: config.appVersion } as AppEvent;
      if (keepEvents) events.push(e);
      state = reduce(state, e);
      advised ||= state.stop?.advise === true;
      maxK = Math.max(maxK, state.k);
      return { id: e.id, ts: e.ts };
    },
    async shepard() {
      sound(now + config.shepard.durationMs);
      now += config.shepard.durationMs + config.interference.silenceMs;
      return 'ok';
    },
    async present({ stimulus, k, interference }) {
      const lead = interference ? config.interference.count * config.interference.toneMs + config.interference.silenceMs : 0;
      sound(now + lead + stimulus.durationMs);
      now += lead;
      const onsetAt = now;
      const answer = learner({ correct: stimulus.answer, k, heardLabelledTone: heard }, learnerRng);
      const responseMs = uniform(learnerRng, 700, 1100);
      now += Math.max(responseMs, stimulus.durationMs);
      return { onsetAt, answer, responseMs };
    },
    async feedback(trial, stimulus) {
      heard = true;
      if (!trial.correct || trial.activity === 'probe') {
        sound(now + stimulus.durationMs);
        now += stimulus.durationMs;
      }
      now += config.practice.feedbackMs;
      return 'ok';
    },
    async example(stimulus) {
      heard = true;
      sound(now + stimulus.durationMs);
      now += stimulus.durationMs + config.practice.exampleGapMs;
      return 'ok';
    },
    async boundary() {
      return 'ok';
    },
  };

  const driver = new Driver(host);

  host.append({ type: 'settings', patch: { naming: 'english' } });
  host.append({ type: 'sound', until: now });
  host.append({ type: 'calibration', medianMs: 250, offsetMs: 0 });
  host.append({ type: 'setupDone' });

  for (let day = 0; day < days; day++) {
    const isSessionDay = [0, 1, 3, 5].includes(day % 7);
    const prompts = Array.from({ length: 3 }, () => ({ at: uniform(rng, 8, 21) * HOUR, session: false }));
    if (isSessionDay) prompts.push({ at: uniform(rng, 17, 20) * HOUR, session: true });
    prompts.sort((a, b) => a.at - b.at);
    for (const p of prompts) {
      const at = START + day * DAY + p.at;
      if (at > now) now = at;
      if (now - (state.lastSoundUntil ?? 0) >= HOUR) heard = false;
      if (!p.session) {
        if (probeEligible(state, now)) await run('probe');
        continue;
      }
      let practised = false;
      for (let a = nextActivity(state, now); a !== null; a = nextActivity(state, now)) {
        if (a === 'practice') {
          if (practised) break;
          practised = true;
        }
        await run(a);
      }
    }
  }
  return { state, advised, evaluated: state.stop !== null, maxK, events };
}
