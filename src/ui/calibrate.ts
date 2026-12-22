import type { Player } from '../audio/player';
import { renderNoise } from '../audio/render';
import { config } from '../config';
import { uniform } from '../engine/rng';
import type { Rng } from '../engine/rng';
import { median } from '../engine/stats';
import { h } from './dom';
import { Stage } from './stage';

/** Fifteen taps to noise bursts. Resolves to the median reaction time, or null if ended early. */
export async function runCalibration(host: HTMLElement, player: Player, rng: Rng): Promise<number | null> {
  const { taps, burstMs, delayMs, validMs } = config.calibration;
  const [earliest, latest] = validMs;
  const stage = new Stage(player);
  let onTap: ((at: number) => void) | null = null;
  const count = h('p.status', { role: 'status' });
  const pad = h('button.pad', {
    onpointerdown: (e: Event) => onTap?.(e.timeStamp),
    onclick: (e: MouseEvent) => e.detail === 0 && onTap?.(e.timeStamp),
  }, 'Tap here');
  const onKey = (e: KeyboardEvent): void => {
    if (e.code !== 'Space' || e.repeat || document.querySelector('.overlay')) return;
    e.preventDefault();
    onTap?.(e.timeStamp);
  };
  addEventListener('keydown', onKey);
  host.replaceChildren(
    h('section.trial', {},
      h('header', {}, h('h1', {}, 'Calibration'), h('button.quiet', { onclick: () => stage.abort() }, 'End')),
      h('p', {}, 'Tap, or press Space, as soon as you hear each burst of noise. Do not anticipate.'),
      pad, count),
  );
  const times: number[] = [];
  try {
    while (times.length < taps) {
      if ((await stage.ready()) === 'abort') return null;
      count.textContent = `${times.length} of ${taps}`;
      const samples = renderNoise(rng, burstMs, player.sampleRate);
      const onset = player.play([{ samples }], uniform(rng, ...delayMs)).onsets[0] as number;
      let reaction: number | null = null;
      const tapped = new Promise<void>((resolve) => {
        onTap = (at) => {
          if (at < onset) return;
          reaction ??= at - onset;
          resolve();
        };
      });
      const signal = await stage.wait(onset + latest, tapped);
      onTap = null;
      if (signal === 'abort') return null;
      if (signal === null && reaction !== null && reaction >= earliest && reaction <= latest) times.push(reaction);
    }
    return median(times);
  } finally {
    removeEventListener('keydown', onKey);
    stage.dispose();
  }
}
