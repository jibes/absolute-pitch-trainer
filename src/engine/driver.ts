import { config } from '../config';
import type { EventBody, TrialEvent } from './events';
import { chromaOf } from './pitch';
import type { Answer } from './pitch';
import type { State } from './reducer';
import { randomInt, pick } from './rng';
import type { Rng } from './rng';
import { blockLength, deadlineMs } from './rules';
import { assessmentOrder, drawStimulus, mostConfusedPair } from './sampling';
import type { Activity, SourceInfo, Stimulus } from './sampling';

export type Flow = 'ok' | 'abort';

export interface Presentation {
  stimulus: Stimulus;
  activity: Activity;
  k: number;
  deadlineMs: number;
  /** Play the random-tone interference and the silence before the stimulus. */
  interference: boolean;
}

export interface Response {
  /** UTC time of tone onset. */
  onsetAt: number;
  answer: Answer | null;
  responseMs: number | null;
}

/** Everything impure. Implemented by the browser UI and by the simulator. */
export interface Host {
  readonly rng: Rng;
  readonly sources: readonly SourceInfo[];
  now(): number;
  newId(): string;
  state(): State;
  /** Appends to the log and returns the stamped event. */
  append(body: EventBody): { id: string; ts: number };
  shepard(): Promise<Flow>;
  /** 'void' means the trial was interrupted and must be redrawn. */
  present(p: Presentation): Promise<Response | 'void' | 'abort'>;
  feedback(trial: TrialEvent, stimulus: Stimulus): Promise<Flow>;
  example(stimulus: Stimulus): Promise<Flow>;
  /** Called between practice blocks. */
  boundary(): Promise<Flow>;
}

/** Runs activities. Shared by app and simulator so that the simulated rules are the real ones. */
export class Driver {
  /** prevMidi carries the jump constraint and interference over from the previous activity. */
  constructor(
    private readonly host: Host,
    public prevMidi: number | null = null,
  ) {}

  async run(activity: Activity): Promise<Flow> {
    return activity === 'practice' ? this.practice() : this.block(activity, activity === 'probe');
  }

  private async practice(): Promise<Flow> {
    const { host } = this;
    const endAt = host.now() + host.state().settings.sessionMinutes * 60_000;
    const fresh = host.state().pendingExamples;
    if (fresh !== null) {
      if ((await this.examples(fresh)) === 'abort') return 'abort';
      host.append({ type: 'examples', chroma: fresh });
    }
    for (let feedback = true; host.now() < endAt; feedback = !feedback) {
      if ((await this.block('practice', feedback, endAt)) === 'abort') return 'abort';
      if (host.now() < endAt && (await host.boundary()) === 'abort') return 'abort';
    }
    return 'ok';
  }

  private async examples(chroma: number): Promise<Flow> {
    const { host } = this;
    const used: Stimulus[] = [];
    while (used.length < config.practice.examples) {
      const s = drawStimulus({
        rng: host.rng,
        activity: 'practice',
        k: host.state().k,
        prevMidi: null,
        sources: host.sources,
        chroma,
      });
      if (used.some((u) => u.midi === s.midi || u.sourceId === s.sourceId)) continue;
      used.push(s);
      if ((await host.example(s)) === 'abort') return 'abort';
      this.prevMidi = s.midi;
    }
    return 'ok';
  }

  private async block(activity: Activity, feedback: boolean, endAt = Infinity): Promise<Flow> {
    const { host } = this;
    const { rng, sources } = host;
    const k = activity === 'assessment' ? 12 : host.state().k;
    const n = blockLength(activity, k);
    const blockId = host.newId();
    const order = activity === 'assessment' ? assessmentOrder(rng) : null;
    const deadline = deadlineMs(k, activity, host.state().latencyMs);

    host.append({ type: 'blockStart', blockId, activity, k, feedback });
    if (activity === 'probe') this.prevMidi = null;
    let afterShepard = false;
    if (!feedback) {
      if ((await host.shepard()) === 'abort') return 'abort';
      afterShepard = true;
    }

    // Targeting is confined to feedback blocks so that every scored block stays uniform.
    const pair =
      activity === 'practice' && feedback
        ? mostConfusedPair(host.state().recent.slice(-config.confusion.window), k)
        : null;

    for (let done = 0; done < n && host.now() < endAt; ) {
      let chroma = order?.[done];
      if (pair && rng() < config.confusion.probability) chroma = pick(rng, pair);
      const stimulus = drawStimulus({ rng, activity, k, prevMidi: this.prevMidi, sources, chroma });
      const interference = this.prevMidi !== null && !afterShepard;
      const lastSound = host.state().lastSoundUntil;

      const r = await host.present({ stimulus, activity, k, deadlineMs: deadline, interference });
      if (r === 'abort') return 'abort';
      const prevMidi = this.prevMidi;
      this.prevMidi = stimulus.midi;
      afterShepard = false;
      if (r === 'void') {
        // A second tone would not be cold.
        if (activity === 'probe') return 'abort';
        if (order) {
          // Move the voided chroma to a random remaining position so the redraw is not predictable.
          order.splice(done, 1);
          order.splice(done + randomInt(rng, order.length - done + 1), 0, stimulus.chroma);
        }
        continue;
      }

      const body = {
        type: 'trial',
        activity,
        blockId,
        k,
        midi: stimulus.midi,
        chroma: chromaOf(stimulus.midi),
        timbre: stimulus.sourceId,
        answer: r.answer,
        correct: r.answer === stimulus.answer,
        responseMs: r.responseMs,
        deadlineMs: deadline,
        feedback,
        prevMidi,
        msSinceSound: interference
          ? config.interference.silenceMs
          : lastSound === null
            ? null
            : Math.max(0, r.onsetAt - lastSound),
      } as const;
      const stamped = host.append(body);
      done++;
      if (feedback) {
        const trial: TrialEvent = { ...body, appVersion: config.appVersion, ...stamped };
        if ((await host.feedback(trial, stimulus)) === 'abort') return 'abort';
      }
    }
    return 'ok';
  }
}
