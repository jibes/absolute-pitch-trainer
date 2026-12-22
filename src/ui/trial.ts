import type { Player } from '../audio/player';
import { renderInterference, renderShepard, renderStimulus } from '../audio/render';
import type { SoundSource } from '../audio/sources';
import { config } from '../config';
import type { Flow, Host, Presentation, Response } from '../engine/driver';
import type { EventBody, Naming, TrialEvent } from '../engine/events';
import { answersFor } from '../engine/pitch';
import type { Answer } from '../engine/pitch';
import type { State } from '../engine/reducer';
import type { Rng } from '../engine/rng';
import { scoreResponse } from '../engine/rules';
import type { RawResponse } from '../engine/rules';
import type { Activity, Stimulus } from '../engine/sampling';
import { h, svg } from './dom';
import { answerName, keyLabels, noteKeys } from './names';
import { Stage } from './stage';

const RING_LENGTH = 100;
const titles: Record<Activity, string> = {
  probe: 'Cold probe',
  gate: 'Gate',
  practice: 'Practice',
  transfer: 'Transfer test',
  assessment: 'Full assessment',
};

export interface TrialDeps {
  player: Player;
  sources: readonly SoundSource[];
  rng: Rng;
  newId(): string;
  state(): State;
  append(body: EventBody): { id: string; ts: number };
  /** Offers recalibration if the audio device changed. */
  boundary(): Promise<Flow>;
  mayResume(): boolean;
}

/** The trial screen: browser implementation of the driver's Host. */
export class TrialScreen implements Host {
  readonly root: HTMLElement;
  readonly rng: Rng;
  readonly sources: readonly SoundSource[];
  readonly stage: Stage;
  private readonly title = h('h1', {});
  private readonly status = h('p.status', { role: 'status', 'aria-live': 'polite' });
  private readonly ring: SVGElement;
  private readonly buttons = new Map<Answer, HTMLButtonElement>();
  private readonly naming: Naming;
  private readonly steppedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private onInput: ((r: RawResponse<Answer>) => void) | null = null;
  private frame = 0;
  private block: { activity: Activity; feedback: boolean } | null = null;

  constructor(private readonly deps: TrialDeps) {
    this.rng = deps.rng;
    this.sources = deps.sources;
    this.naming = deps.state().settings.naming;
    this.stage = new Stage(deps.player, () => deps.mayResume());
    this.ring = svg('circle', {
      cx: 50, cy: 50, r: 24, pathLength: RING_LENGTH, class: 'deadline', visibility: 'hidden',
    });
    const ringBox = h('div.ring', { role: 'group', 'aria-label': 'Answers' });
    ringBox.append(svg('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true' },
      svg('circle', { cx: 50, cy: 50, r: 24, class: 'track' }), this.ring));
    for (let c = 0; c < 12; c++) {
      const angle = (c / 12) * 2 * Math.PI;
      const b = this.button(c, keyLabels[c] as string);
      b.style.left = `${50 + 41.5 * Math.sin(angle)}%`;
      b.style.top = `${50 - 41.5 * Math.cos(angle)}%`;
      ringBox.append(b);
    }
    ringBox.append(this.button('other', 'Space'));
    this.root = h('section.trial', {},
      h('header', {}, this.title, h('button.quiet', { onclick: () => this.stage.abort() }, 'End')),
      this.status, ringBox);
    addEventListener('keydown', this.onKey);
  }

  dispose(): void {
    removeEventListener('keydown', this.onKey);
    cancelAnimationFrame(this.frame);
    this.stage.dispose();
  }

  private button(answer: Answer, key: string): HTMLButtonElement {
    const press = (e: Event): void => this.onInput?.({ answer, at: e.timeStamp });
    const b = h('button.note', {
      disabled: true,
      onpointerdown: press,
      // detail 0: activated from the keyboard or by assistive technology, not by the pointer above.
      onclick: (e: MouseEvent) => e.detail === 0 && press(e),
    }, h('span', {}, answerName(answer, this.naming)), h('kbd', { 'aria-hidden': 'true' }, key));
    if (answer === 'other') b.classList.add('other');
    this.buttons.set(answer, b);
    return b;
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.overlay')) return;
    const answer: Answer = e.code === 'Space' ? 'other' : noteKeys.indexOf(e.code);
    if (answer === -1) return;
    e.preventDefault();
    if (!this.buttons.get(answer)?.disabled) this.onInput?.({ answer, at: e.timeStamp });
  };

  private setActive(k: number): void {
    const active = answersFor(k);
    for (const [a, b] of this.buttons) b.disabled = !active.includes(a);
  }

  private clearMarks(): void {
    for (const b of this.buttons.values()) b.classList.remove('chosen', 'right', 'wrong');
  }

  private animateDeadline(onset: number, ms: number): void {
    cancelAnimationFrame(this.frame);
    const draw = (): void => {
      let left = Math.min(1, Math.max(0, 1 - (performance.now() - onset) / ms));
      if (this.steppedMotion) left = Math.ceil(left * 4) / 4;
      this.ring.setAttribute('stroke-dasharray', `${RING_LENGTH * left} ${2 * RING_LENGTH}`);
      this.ring.setAttribute('visibility', left > 0 ? 'visible' : 'hidden');
      if (left > 0) this.frame = requestAnimationFrame(draw);
    };
    draw();
  }

  private stopDeadline(): void {
    cancelAnimationFrame(this.frame);
    this.ring.setAttribute('visibility', 'hidden');
  }

  private render(s: Stimulus, activity: Activity): Float32Array {
    return renderStimulus(s, activity, this.sources, this.deps.player.sampleRate);
  }

  // Host

  now(): number {
    return Date.now();
  }
  newId(): string {
    return this.deps.newId();
  }
  state(): State {
    return this.deps.state();
  }

  append(body: EventBody): { id: string; ts: number } {
    if (body.type === 'blockStart') {
      this.block = body;
      this.title.textContent = titles[body.activity];
      this.setActive(body.k);
      this.clearMarks();
      this.status.textContent = this.prompt();
    }
    return this.deps.append(body);
  }

  private prompt(): string {
    if (this.block?.activity === 'probe') return 'One tone. Name it.';
    return this.block?.feedback ? 'Name each tone.' : 'Name each tone. No feedback in this block.';
  }

  async shepard(): Promise<Flow> {
    for (;;) {
      if ((await this.stage.ready()) === 'abort') return 'abort';
      this.status.textContent = 'Just listen for 20 seconds. This clears tones from memory.';
      const samples = renderShepard(this.rng, this.deps.player.sampleRate);
      const { end } = this.deps.player.play([{ samples, gapMs: config.interference.silenceMs }]);
      const signal = await this.stage.wait(end);
      if (signal === 'abort') return 'abort';
      if (signal === null) break;
    }
    this.status.textContent = this.prompt();
    return 'ok';
  }

  async present(p: Presentation): Promise<Response | 'void' | 'abort'> {
    if ((await this.stage.ready()) === 'abort') return 'abort';
    const { player } = this.deps;
    const tone = { samples: this.render(p.stimulus, p.activity), gapMs: 150 };
    const segments = p.interference
      ? [{ samples: renderInterference(this.rng, player.sampleRate), gapMs: config.interference.silenceMs }, tone]
      : [tone];
    this.clearMarks();
    this.status.textContent = this.prompt();
    const onset = player.play(segments).onsets.at(-1) as number;
    const onsetAt = Date.now() + onset - performance.now();
    this.animateDeadline(onset, p.deadlineMs);

    const inputs: RawResponse<Answer>[] = [];
    const answered = new Promise<void>((resolve) => {
      this.onInput = (r) => {
        if (r.at < onset) return;
        this.onInput = null;
        inputs.push(r);
        this.buttons.get(r.answer)?.classList.add('chosen');
        resolve();
      };
    });
    // The timer only ends the wait. Whether an answer was in time is decided from its own timestamp.
    const signal = await this.stage.wait(onset + p.deadlineMs + config.ui.timeoutGraceMs, answered);
    this.onInput = null;
    this.stopDeadline();
    if (signal) return signal;
    const scored = scoreResponse(inputs, onset, p.deadlineMs);
    return { onsetAt, answer: scored?.answer ?? null, responseMs: scored?.responseMs ?? null };
  }

  async feedback(trial: TrialEvent, stimulus: Stimulus): Promise<Flow> {
    const right = answerName(stimulus.answer, this.naming);
    this.buttons.get(stimulus.answer)?.classList.add('right');
    if (!trial.correct && trial.answer !== null) this.buttons.get(trial.answer)?.classList.add('wrong');
    this.status.textContent = trial.correct
      ? `✓ Correct: ${right}`
      : `✗ ${trial.answer === null ? 'Too late' : 'Wrong'}. It was ${right}`;
    let until = performance.now();
    if (!trial.correct || trial.activity === 'probe') {
      if ((await this.stage.ready()) === 'abort') return 'abort';
      const samples = this.render(stimulus, trial.activity);
      until = this.deps.player.play([{ samples }], 300).end;
    }
    const signal = await this.stage.wait(until + config.practice.feedbackMs);
    return signal === 'abort' ? 'abort' : 'ok';
  }

  async example(stimulus: Stimulus): Promise<Flow> {
    if ((await this.stage.ready()) === 'abort') return 'abort';
    this.title.textContent = 'New note';
    this.clearMarks();
    this.setActive(this.state().k);
    this.buttons.get(stimulus.chroma)?.classList.add('right');
    this.status.textContent = `New note: ${answerName(stimulus.chroma, this.naming)}. Three examples.`;
    const samples = this.render(stimulus, 'practice');
    const { end } = this.deps.player.play([{ samples, gapMs: config.practice.exampleGapMs }]);
    const signal = await this.stage.wait(end);
    return signal === 'abort' ? 'abort' : 'ok';
  }

  async boundary(): Promise<Flow> {
    if (this.stage.aborted) return 'abort';
    return this.deps.boundary();
  }
}
