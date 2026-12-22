import type { Flow } from '../engine/driver';
import { h } from './dom';

export type Signal = 'void' | 'abort';

/** Interruptible waiting, shared by trials and calibration. */
export class Stage {
  aborted = false;
  private waiter: ((s: Signal) => void) | null = null;
  private readonly onVisibility = (): void => {
    if (document.hidden) this.interrupt();
  };

  constructor(
    private readonly audio: { readonly running: boolean; unlock(): Promise<boolean>; stop(): void },
    /** Returns false if the activity can no longer continue after a pause. */
    private readonly mayResume: () => boolean = () => true,
  ) {
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  dispose(): void {
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  /** Tab hidden or audio taken away. */
  interrupt(): void {
    if (!this.waiter) return;
    this.audio.stop();
    this.signal('void');
  }

  abort(): void {
    this.aborted = true;
    this.audio.stop();
    this.signal('abort');
  }

  private signal(s: Signal): void {
    const w = this.waiter;
    this.waiter = null;
    w?.(s);
  }

  /** Resolves null at `until` (performance.now time) or when `early` resolves; otherwise with the interruption. */
  wait(until: number, early?: Promise<unknown>): Promise<Signal | null> {
    if (this.aborted) return Promise.resolve('abort');
    if (!this.available) {
      this.audio.stop();
      return Promise.resolve('void');
    }
    return new Promise((resolve) => {
      const finish = (s: Signal | null): void => {
        clearTimeout(timer);
        this.waiter = null;
        resolve(s);
      };
      const timer = setTimeout(() => finish(null), Math.max(0, until - performance.now()));
      this.waiter = finish;
      void early?.then(() => finish(null));
    });
  }

  private get available(): boolean {
    return !document.hidden && this.audio.running;
  }

  /** Shows a pause dialog until the tab is visible and audio runs again. */
  async ready(): Promise<Flow> {
    while (!this.aborted && !this.available) {
      await new Promise<void>((resolve) => {
        const close = (): void => {
          box.remove();
          resolve();
        };
        const go = h('button.primary', {
          onclick: () => void this.audio.unlock().then(close),
        }, 'Continue');
        const box = h('div.overlay', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Paused' },
          h('div.card', {},
            h('h2', {}, 'Paused'),
            h('p', {}, 'The sound was interrupted. The current tone does not count.'),
            h('div.row', {}, go, h('button', { onclick: () => { this.abort(); close(); } }, 'End')),
          ));
        document.body.append(box);
        go.focus();
      });
      if (!this.aborted && this.available && !this.mayResume()) this.abort();
    }
    return this.aborted ? 'abort' : 'ok';
  }
}
