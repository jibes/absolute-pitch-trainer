import { config } from '../config';

export interface Segment {
  samples: Float32Array;
  /** Silence after this segment. */
  gapMs?: number;
}

export interface Playback {
  /** Onset of each segment and end of the last one, in performance.now() time. */
  onsets: number[];
  end: number;
}

/** Thin Web Audio wrapper. Everything is scheduled on the AudioContext clock. */
export class Player {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private playing = new Set<AudioBufferSourceNode>();
  private busyUntil = 0;
  private volume: number = config.volume.default;

  /** onSound runs before anything is scheduled, with the UTC time at which the sound will end. */
  constructor(
    private readonly onSound: (until: number) => void,
    private readonly onInterrupted: () => void,
  ) {}

  get sampleRate(): number {
    return this.ctx?.sampleRate ?? 44_100;
  }

  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  /** Must be called from a user gesture. */
  async unlock(): Promise<boolean> {
    if (!this.ctx) {
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      const limiter = new DynamicsCompressorNode(ctx, { threshold: -6, knee: 0, ratio: 20, attack: 0.002, release: 0.1 });
      this.master = new GainNode(ctx, { gain: this.volume });
      this.master.connect(limiter).connect(ctx.destination);
      ctx.addEventListener('statechange', () => {
        if (ctx.state !== 'running') this.onInterrupted();
      });
      this.ctx = ctx;
    }
    if (!this.running) {
      // resume() can stay pending for ever while the system holds the audio device.
      await Promise.race([this.ctx.resume().catch(() => undefined), new Promise((r) => setTimeout(r, 1000))]);
    }
    return this.running;
  }

  private toPerformanceTime(contextTime: number): number {
    const ctx = this.ctx as AudioContext;
    const stamp = ctx.getOutputTimestamp?.();
    if (stamp?.contextTime && stamp.performanceTime) {
      return stamp.performanceTime + (contextTime - stamp.contextTime) * 1000;
    }
    return performance.now() + (contextTime - ctx.currentTime + (ctx.outputLatency || ctx.baseLatency || 0)) * 1000;
  }

  /** Plays segments back to back, after anything still sounding and not before `delayMs` from now. */
  play(segments: readonly Segment[], delayMs = 0): Playback {
    const { ctx, master } = this;
    if (!ctx || !master) throw new Error('Audio is not unlocked');
    const start = Math.max(ctx.currentTime + (config.ui.leadInMs + delayMs) / 1000, this.busyUntil);
    const starts: number[] = [];
    let t = start;
    let soundEnd = start;
    for (const { samples, gapMs = 0 } of segments) {
      starts.push(t);
      soundEnd = t + samples.length / ctx.sampleRate;
      t = soundEnd + gapMs / 1000;
    }
    this.onSound(Date.now() + this.toPerformanceTime(soundEnd) - performance.now());
    segments.forEach(({ samples }, i) => {
      const buffer = new AudioBuffer({ length: samples.length, sampleRate: ctx.sampleRate });
      buffer.getChannelData(0).set(samples);
      const node = new AudioBufferSourceNode(ctx, { buffer });
      node.connect(master);
      node.start(starts[i]);
      this.playing.add(node);
      node.onended = () => this.playing.delete(node);
    });
    this.busyUntil = t;
    return { onsets: starts.map((s) => this.toPerformanceTime(s)), end: this.toPerformanceTime(t) };
  }

  stop(): void {
    const { ctx, master } = this;
    if (ctx && master && this.playing.size > 0) {
      // Fade before stopping, so that ending a session does not click.
      const now = ctx.currentTime;
      master.gain.setTargetAtTime(0, now, 0.01);
      for (const node of this.playing) node.stop(now + 0.06);
      master.gain.setTargetAtTime(this.volume, now + 0.07, 0.005);
    }
    this.busyUntil = ctx ? ctx.currentTime + 0.12 : 0;
  }
}
