import { Player } from '../audio/player';
import { renderNoise } from '../audio/render';
import { loadSampledSources } from '../audio/sampled';
import { synthSources } from '../audio/sources';
import type { SoundSource } from '../audio/sources';
import { config } from '../config';
import { Driver } from '../engine/driver';
import type { Flow } from '../engine/driver';
import type { AppEvent, EventBody, Naming } from '../engine/events';
import { coldScore } from '../engine/metrics';
import { initialState, isNewSound, reduce, replay } from '../engine/reducer';
import type { BlockResult, State } from '../engine/reducer';
import { createRng } from '../engine/rng';
import { gateLength, gatePassMark, latencyOffset } from '../engine/rules';
import type { Activity } from '../engine/sampling';
import { gateEligible, nextActivity, probeEligible } from '../engine/schedule';
import { exportBackup, parseBackup } from '../storage/backup';
import type { EventLog } from '../storage/log';
import { remindersIcs } from '../storage/reminders';
import { runCalibration } from './calibrate';
import { download, h } from './dom';
import { answerName } from './names';
import { coldBlock, progressScreen, stopText } from './progress';
import { TrialScreen } from './trial';

const randomSeed = (): number => crypto.getRandomValues(new Uint32Array(1))[0] as number;
const newId = (): string =>
  Array.from(crypto.getRandomValues(new Uint32Array(3)), (n) => n.toString(36).padStart(7, '0')).join('');

export class App {
  private state: State = initialState;
  private readonly rng = createRng(randomSeed());
  private readonly player: Player;
  private sources: Promise<SoundSource[]> | null = null;
  private trial: TrialScreen | null = null;
  private deviceChanged = false;
  private starting = false;
  private soundUntil = 0;
  private prevMidi: number | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly log: EventLog,
  ) {
    this.player = new Player(
      (until) => {
        this.soundUntil = Math.round(until);
        if (isNewSound(this.state, until)) this.logSound();
      },
      () => this.trial?.stage.interrupt(),
    );
    navigator.mediaDevices?.addEventListener('devicechange', () => {
      this.deviceChanged = true;
    });
  }

  async start(): Promise<void> {
    this.state = replay(await this.log.load());
    this.player.setVolume(this.state.settings.volume);
    if (this.state.lastTs - Date.now() > config.clockToleranceMs) this.append({ type: 'clock' });
    void this.loadSources().catch(() => undefined);
    if (this.state.setupDone) this.home();
    else this.setup();
  }

  // State

  private append(body: EventBody): { id: string; ts: number } {
    const stamp = { id: newId(), ts: Date.now(), appVersion: config.appVersion };
    const event = { ...body, ...stamp } as AppEvent;
    this.state = reduce(this.state, event);
    this.log.append(event).catch((e: unknown) => this.banner(`Could not save: ${String(e)}. Export a backup now.`));
    return stamp;
  }

  private logSound(): void {
    if (this.soundUntil > (this.state.lastSoundUntil ?? 0)) this.append({ type: 'sound', until: this.soundUntil });
  }

  private loadSources(): Promise<SoundSource[]> {
    this.sources ??= loadSampledSources(async (file) => {
      const r = await fetch(`samples/${file}`);
      if (!r.ok) throw new Error(`Cannot load ${file}`);
      return r.arrayBuffer();
    }).then((recorded) => [...synthSources, ...recorded]);
    this.sources.catch(() => {
      this.sources = null;
    });
    return this.sources;
  }

  // Navigation

  private show(...children: (Node | null)[]): void {
    this.root.replaceChildren(...children.filter((c) => c !== null));
    scrollTo(0, 0);
    this.root.querySelector<HTMLElement>('h1')?.focus();
  }

  private banner(text: string): void {
    document.querySelector('.banner')?.remove();
    document.body.prepend(
      h('div.banner', { role: 'alert' }, text, h('button.quiet', { onclick: () => document.querySelector('.banner')?.remove() }, 'Close')),
    );
  }

  private page(title: string, ...children: (Node | string | null | false)[]): void {
    this.show(h('section.page', {}, h('header', {}, h('h1', { tabindex: -1 }, title)), ...children));
  }

  private name(chroma: number): string {
    return answerName(chroma, this.state.settings.naming);
  }

  private describe(a: Activity): { title: string; text: string; button: string } {
    const s = this.state;
    switch (a) {
      case 'probe':
        return { title: 'Cold probe', text: 'One tone after a long silence. This is the measurement that counts.', button: 'Take the cold probe' };
      case 'assessment':
        return { title: 'Full assessment', text: '36 tones, all 12 notes, no feedback. Guess when you do not know.', button: 'Start the assessment' };
      case 'gate':
        return { title: 'Gate', text: `${gateLength(s.k)} tones, no feedback. ${gatePassMark(gateLength(s.k))} correct ${s.k < 12 ? 'adds the next note' : 'passes'}.`, button: 'Start the gate' };
      case 'practice':
        return { title: 'Practice', text: `${s.settings.sessionMinutes} minutes, in blocks with and without feedback. Four days a week is recommended. You can end at any time.`, button: 'Start practice' };
      case 'transfer':
        return { title: 'Transfer test', text: '24 tones on instruments you never train with, no feedback. It does not affect your progress.', button: 'Start the transfer test' };
    }
  }

  private nextCard(skipProbe = false): HTMLElement {
    const next = nextActivity(this.state, Date.now(), skipProbe);
    if (next === null) return h('div.card', {}, h('h2', {}, 'Nothing is due'), h('p', {}, 'Come back for a cold probe after an hour of silence from this app.'));
    const d = this.describe(next);
    return h('div.card.next', {},
      h('p.eyebrow', {}, 'Next'), h('h2', {}, d.title), h('p', {}, d.text),
      h('button.primary', { onclick: () => (next === 'probe' ? this.askBeforeProbe() : void this.run(next)) }, d.button));
  }

  private home(): void {
    const s = this.state;
    const active = this.nextCard();
    this.page('Absolute Pitch Trainer',
      s.maintenance && h('p.note-box', {}, 'You met the completion criteria. From now on: cold probes, plus one gate a week.'),
      this.stopNotice(),
      active,
      h('div.card', {}, coldBlock(coldScore(s), s.probes.length)),
      h('nav.row', {},
        h('button', { onclick: () => this.progress() }, 'Progress'),
        h('button', { onclick: () => this.settings() }, 'Settings')));
  }

  private stopNotice(): HTMLElement | null {
    if (!this.state.stop?.advise || this.state.stop.acknowledged) return null;
    return h('div.card.warn', { role: 'note' }, h('h2', {}, 'An honest check'), h('p', {}, stopText),
      h('button', { onclick: () => { this.append({ type: 'stopAcknowledged' }); this.home(); } }, 'I want to continue anyway'));
  }

  private progress(): void {
    this.page('Progress', ...progressScreen(this.state), this.homeButton());
  }

  private homeButton(label = 'Back'): HTMLElement {
    return h('button', { onclick: () => this.home() }, label);
  }

  // Activities

  private askBeforeProbe(): void {
    this.page('Cold probe',
      h('p.large', {}, 'Have you heard music or a musical note in the last 10 minutes?'),
      h('div.row', {},
        h('button', { onclick: () => this.probeDeclined() }, 'Yes'),
        h('button', { onclick: () => this.probeReady() }, 'No')),
      this.homeButton());
  }

  private probeDeclined(): void {
    this.page('Try the probe later',
      h('p', {}, 'A probe now would measure your memory of that music. Come back after at least 10 quiet minutes.'),
      this.homeButton('I will try later'),
      h('p', {}, 'Or go on with your session. The next probe is then possible an hour after it ends.'),
      this.nextCard(true));
  }

  private probeReady(): void {
    const active = [...this.activeNames(), ...(this.state.k < 12 ? ['Other'] : [])].join(', ');
    this.page('Cold probe',
      h('p', {}, `You will hear one tone. Possible answers: ${active}.`),
      h('p', {}, 'Do not hum or play anything first. Answer as soon as you know.'),
      h('button.primary', { onclick: () => void this.run('probe') }, 'Play'),
      this.homeButton());
  }

  private activeNames(): string[] {
    return config.introductionOrder.slice(0, this.state.k).map((c) => this.name(c));
  }

  private async run(activity: Activity): Promise<void> {
    if (this.starting) return;
    // Conditions may have changed since the button was drawn.
    if (activity === 'probe' && !probeEligible(this.state, Date.now())) return this.home();
    this.starting = true;
    let sources: SoundSource[];
    try {
      [sources] = await Promise.all([this.loadSources(), this.player.unlock()]);
      // Nothing may sound before a probe, so a changed device has to wait until after it.
      if (activity !== 'probe') await this.boundary();
    } catch {
      return this.banner('The instrument sounds could not be loaded. Go online once and try again.');
    } finally {
      this.starting = false;
    }
    const screen = new TrialScreen({
      player: this.player, sources, rng: this.rng, newId,
      state: () => this.state,
      append: (b) => this.append(b),
      boundary: () => this.boundary(),
      mayResume: () => activity === 'probe' || !probeEligible(this.state, Date.now()),
    });
    this.trial = screen;
    this.show(screen.root);
    const before = this.state;
    const driver = new Driver(screen, this.prevMidi);
    let flow: Flow = 'abort';
    try {
      flow = await driver.run(activity);
    } finally {
      screen.dispose();
      this.prevMidi = driver.prevMidi;
      document.querySelector('.overlay')?.remove();
      this.trial = null;
      this.logSound();
    }
    this.summary(activity, flow, before);
  }

  private async boundary(): Promise<Flow> {
    if (!this.deviceChanged) return 'ok';
    const recalibrate = await this.ask('Audio device changed', 'Response times depend on the device. Recalibrate now?', 'Recalibrate', 'Not now');
    this.deviceChanged = false;
    if (recalibrate) await this.calibrate();
    if (this.trial) this.show(this.trial.root);
    return 'ok';
  }

  private summary(activity: Activity, flow: Flow, before: State): void {
    const s = this.state;
    const score = (r: BlockResult): string => `${r.correct} of ${r.n} correct`;
    const lines: string[] = [];
    if (activity === 'probe') {
      lines.push(flow === 'ok' ? `Recorded. ${s.probes.length} probes so far.` : 'The probe was interrupted and does not count. The next one is possible in an hour.');
    } else if (activity === 'practice') {
      lines.push('Practice saved.');
    } else if (flow === 'abort') {
      if (activity !== 'gate') lines.push('Interrupted. It stays due.');
      else if (gateEligible(s, Date.now())) lines.push('The gate was interrupted and is discarded. You can restart it once today.');
      else lines.push('The gate was interrupted again and is discarded. The next one is possible tomorrow.');
    } else if (activity === 'gate') {
      const r = s.gates.at(-1) as BlockResult;
      lines.push(`${score(r)}. The pass mark is ${gatePassMark(r.n)}.`);
      if (s.k > before.k) lines.push(`New note: ${this.name(s.pendingExamples as number)}.`);
      else if (s.k < before.k) lines.push('Three low gates in a row: the newest note is removed for now.');
      else if (r.correct >= gatePassMark(r.n)) lines.push('Passed with all 12 notes.');
      else lines.push('Your notes stay the same.');
    } else if (activity === 'transfer') {
      lines.push(`${score(s.transfers.at(-1) as BlockResult)} on unfamiliar instruments.`);
    } else {
      const r = s.assessments.at(-1) as BlockResult;
      lines.push(`${score(r)}. Guessing gives about 3.`);
      if (r.semitoneError !== null) lines.push(`Mean error ${r.semitoneError.toFixed(1)} semitones. Guessing gives about 3.`);
    }
    // After practice only a due transfer test continues the session.
    const next = nextActivity(s, Date.now());
    const goOn = activity !== 'transfer' && !(activity === 'practice' && next === 'practice');
    this.page(this.describe(activity).title, ...lines.map((t) => h('p.large', {}, t)),
      goOn && this.nextCard(), this.homeButton(goOn ? 'Stop here' : 'Done'));
  }

  // Setup

  private setup(): void {
    const s = this.state;
    if (!s.settings.namingChosen) return this.setupIntro();
    if (!s.calibrated) return this.volumeCheck(() => this.finishSetup());
    this.finishSetup();
  }

  private setupIntro(): void {
    const choose = (naming: Naming): void => {
      this.append({ type: 'settings', patch: { naming } });
      this.setup();
    };
    this.page('Absolute Pitch Trainer',
      h('p', {}, 'This app trains you to name single tones with no reference, and measures whether it works. Most adults should expect partial improvement, not genuine absolute pitch.'),
      h('p', {}, 'The training itself requires hearing.'),
      h('h2', {}, 'Which note names do you use?'),
      h('p', {}, 'The key left of C is called:'),
      h('div.stack', {},
        h('button', { onclick: () => choose('english') }, h('strong', {}, 'B'), h('span', {}, 'English: … A, A♯/B♭, B, C')),
        h('button', { onclick: () => choose('german') }, h('strong', {}, 'H'), h('span', {}, 'Scandinavian/German: … A, A♯/B, H, C'))));
  }

  private volumeCheck(then: () => void, back?: () => void): void {
    const { min, max } = config.volume;
    const slider = h('input', { type: 'range', min, max, step: 0.01, id: 'volume', value: this.state.settings.volume,
      oninput: () => this.player.setVolume(Number(slider.value)) });
    const status = h('p', { role: 'status' });
    const save = (): void => {
      this.append({ type: 'settings', patch: { volume: Number(slider.value) } });
    };
    const noise = async (): Promise<void> => {
      if (!(await this.player.unlock())) {
        status.textContent = 'The browser did not start audio. Try again.';
        return;
      }
      this.player.stop();
      this.player.play([{ samples: renderNoise(this.rng, 1500, this.player.sampleRate) }]);
    };
    this.page('Sound check',
      h('p', {}, 'Use the headphones or speaker you will train with. Play the noise and set a comfortable volume, starting low.'),
      h('label', { for: 'volume' }, 'Volume'), slider,
      h('button', { onclick: () => void noise() }, 'Play noise'), status,
      h('p.note-box', {}, 'No sound? The silent switch of a phone may mute this app.'),
      h('h2', {}, 'Then: calibration'),
      h('p', {}, 'Fifteen taps in response to noise. This compensates for Bluetooth and touch delay.'),
      h('button.primary', { onclick: () => {
        save();
        void this.player.unlock().then(() => this.calibrate()).then((ok) => (ok ? then() : back ? back() : this.volumeCheck(then)));
      } }, 'Start calibration'),
      back ? h('button', { onclick: () => { save(); back(); } }, 'Back') : null);
  }

  private async calibrate(): Promise<boolean> {
    const medianMs = await runCalibration(this.root, this.player, this.rng);
    this.logSound();
    if (medianMs === null) return false;
    this.append({ type: 'calibration', medianMs, offsetMs: latencyOffset(medianMs) });
    this.deviceChanged = false;
    return true;
  }

  private finishSetup(): void {
    this.append({ type: 'setupDone' });
    void navigator.storage?.persist?.().catch(() => false);
    this.page('Setup complete',
      h('p', {}, 'Your data stays on this device. Browsers can clear local data, so export a backup from Settings now and then.'),
      h('p', {}, 'First, a baseline assessment of all 12 notes. Expect to guess.'),
      this.nextCard(), this.homeButton('Later'));
  }

  // Settings

  private settings(): void {
    const s = this.state.settings;
    const { min, max, step } = config.practice.sessionMinutes;
    const patch = (p: Extract<EventBody, { type: 'settings' }>['patch']): void => {
      this.append({ type: 'settings', patch: p });
    };
    const minutes = h('output', {}, `${s.sessionMinutes} min`);
    const length = h('input', { type: 'range', id: 'length', min, max, step, value: s.sessionMinutes,
      oninput: () => (minutes.textContent = `${length.value} min`),
      onchange: () => patch({ sessionMinutes: Number(length.value) }) });
    const naming = h('select', { id: 'naming', onchange: () => patch({ naming: naming.value as Naming }) },
      h('option', { value: 'english', selected: s.naming === 'english' }, 'English (A♯/B♭, B)'),
      h('option', { value: 'german', selected: s.naming === 'german' }, 'Scandinavian/German (A♯/B, H)'));
    const from = h('input', { type: 'time', id: 'from', value: '09:00' });
    const to = h('input', { type: 'time', id: 'to', value: '21:00' });
    const message = h('p', { role: 'status' });
    const file = h('input', { type: 'file', id: 'import', accept: 'application/json,.json', onchange: () => void this.importFile(file, message) });

    this.page('Settings',
      h('div.card', {},
        h('label', { for: 'length' }, 'Practice length ', minutes), length,
        h('label', { for: 'naming' }, 'Note names'), naming),
      h('div.card', {}, h('h2', {}, 'Audio'),
        h('p', {}, 'Recalibrate after changing headphones or speaker.'),
        h('button', { onclick: () => this.recalibrate() }, 'Sound check and calibration')),
      h('div.card', {}, h('h2', {}, 'Cold-probe reminders'),
        h('p', {}, 'Creates a calendar file with three random times a day for 28 days.'),
        h('div.row', {}, h('label', { for: 'from' }, 'From', from), h('label', { for: 'to' }, 'To', to)),
        h('button', { onclick: () => this.exportReminders(from.value, to.value, message) }, 'Export calendar file')),
      h('div.card', {}, h('h2', {}, 'Data'),
        h('p', {}, 'Everything is stored only in this browser, which may clear it. Export a backup regularly.'),
        h('button', { onclick: () => void this.exportData() }, 'Export backup'),
        h('label', { for: 'import' }, 'Import backup (replaces current data)'), file,
        h('button.danger', { onclick: () => void this.deleteData() }, 'Delete all data')),
      message, this.homeButton());
  }

  private recalibrate(): void {
    const go = (): void => this.volumeCheck(() => this.settings(), () => this.settings());
    if (!probeEligible(this.state, Date.now())) return go();
    // Calibration makes sound, so an available probe has to come first.
    this.page('Cold probe first',
      h('p', {}, 'Calibration makes sound and would use up the cold probe that is available now.'),
      h('button.primary', { onclick: () => this.askBeforeProbe() }, 'Take the cold probe'),
      h('button', { onclick: go }, 'I have just heard music. Go to calibration'),
      this.homeButton());
  }

  private exportReminders(from: string, to: string, message: HTMLElement): void {
    const minutes = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    try {
      if (!from || !to) throw new Error('Choose both times.');
      download('cold-probes.ics', 'text/calendar', remindersIcs(this.rng, minutes(from), minutes(to), new Date()));
      message.textContent = 'Calendar file exported.';
    } catch (e) {
      message.textContent = (e as Error).message;
    }
  }

  private async exportData(): Promise<void> {
    const date = new Date().toISOString().slice(0, 10);
    download(`absolute-pitch-trainer-${date}.json`, 'application/json', exportBackup(await this.log.load()));
  }

  private async importFile(input: HTMLInputElement, message: HTMLElement): Promise<void> {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const events = parseBackup(await file.text());
      if (await this.ask('Replace all data?', `The backup has ${events.length} events. Your current data will be replaced.`, 'Replace', 'Cancel')) {
        await this.log.replaceAll(events);
        await this.start();
        return;
      }
      message.textContent = 'Import cancelled. Nothing changed.';
    } catch (e) {
      message.textContent = `Import failed. Nothing changed. ${(e as Error).message}`;
    }
    input.value = '';
  }

  private async deleteData(): Promise<void> {
    if (!(await this.ask('Delete all data?', 'All results are deleted for good. Export a backup first if you may want them.', 'Delete everything', 'Cancel'))) return;
    await this.log.replaceAll([]);
    await this.start();
  }

  private ask(title: string, text: string, yes: string, no: string): Promise<boolean> {
    return new Promise((resolve) => {
      const answer = (v: boolean) => (): void => {
        box.remove();
        resolve(v);
      };
      const cancel = h('button', { onclick: answer(false) }, no);
      const box = h('div.overlay', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('div.card', {}, h('h2', {}, title), h('p', {}, text),
          h('div.row', {}, h('button.primary', { onclick: answer(true) }, yes), cancel)));
      document.body.append(box);
      cancel.focus();
    });
  }
}
