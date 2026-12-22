import { config } from '../config';
import { coldScore, confusionMatrix, medianResponseMs, referenceDependence, showStopAdvice, trainingHours } from '../engine/metrics';
import type { ColdScore } from '../engine/metrics';
import { activeSet } from '../engine/pitch';
import type { BlockResult, State } from '../engine/reducer';
import { h } from './dom';
import { answerName } from './names';

export const stopText =
  'There is no evidence so far that this is working for you. Relative-pitch training is likely a better use of your time.';

const two = (x: number): string => x.toFixed(2).replace('-', '−');
const percent = (r: BlockResult): string => `${Math.round((100 * r.correct) / r.n)}%`;

/** The headline: always the cold-probe score, or a plain statement that there is none yet. */
export function coldBlock(score: ColdScore | null, probes: number): HTMLElement {
  return h('div', {},
    h('h2', {}, 'Cold-probe score'),
    score
      ? h('p.score', {}, h('strong', {}, two(score.kappa)), ` 95% interval ${two(score.low)} to ${two(score.high)}, last ${score.n} probes`)
      : h('p', {}, `Not enough data yet (${probes}/${config.metrics.probeMinimum})`),
    h('p.small', {}, '0 is guessing, 1 is always correct. Only tones after a long silence count.'));
}

const table = (head: string[], rows: string[][]): HTMLElement =>
  h('div.scroll', { tabindex: 0 }, h('table', {},
    h('thead', {}, h('tr', {}, ...head.map((t) => h('th', { scope: 'col' }, t)))),
    h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((t, i) => (i === 0 ? h('th', { scope: 'row' }, t) : h('td', {}, t))))))));

export function progressScreen(s: State): HTMLElement[] {
  const naming = s.settings.naming;
  const gap = referenceDependence(s);
  const gate = s.gates.at(-1);
  const transfer = s.transfers.at(-1);
  const rt = medianResponseMs(s);
  const matrix = confusionMatrix(s);
  const order = Array.from({ length: 12 }, (_, i) => i);
  const short = (c: number): string => answerName(c, naming).split('/')[0] as string;
  return [
    h('div.card', {}, coldBlock(coldScore(s), s.probes.length), showStopAdvice(s) && h('p.note-box', {}, stopText)),
    h('div.card', {}, h('h2', {}, 'Reference dependence'),
      gap === null ? h('p', {}, 'Not enough data yet') : h('p.score', {}, h('strong', {}, two(gap))),
      h('p.small', {}, 'Practice score without feedback, minus cold-probe score. A large gap means you are mostly using relative pitch.')),
    h('div.card', {}, h('h2', {}, 'Transfer to unfamiliar instruments'),
      table(['', 'Correct', 'Notes'], [
        ['Transfer test', transfer ? percent(transfer) : 'none yet', transfer ? String(transfer.k) : ''],
        ['Gate', gate ? percent(gate) : 'none yet', gate ? String(gate.k) : ''],
      ]),
      h('p.small', {}, 'Latest of each. Both follow other tones, so neither shows absolute pitch.')),
    h('div.card', {}, h('h2', {}, 'Full assessments'),
      s.assessments.length === 0
        ? h('p', {}, 'None yet')
        : table(['Date', 'Correct', 'Mean error'], s.assessments.map((a) => [
            new Date(a.ts).toLocaleDateString(), percent(a),
            a.semitoneError === null ? 'no answers' : `${a.semitoneError.toFixed(1)} semitones`,
          ])),
      h('p.small', {}, 'Guessing gives about 8% and 3 semitones. Later tones can be judged relative to earlier ones.')),
    h('div.card', {}, h('h2', {}, 'Training'),
      table(['', ''], [
        ['Active notes', activeSet(s.k).map((c) => answerName(c, naming)).join(', ')],
        ['Median response time', rt === null ? 'none yet' : `${Math.round(rt)} ms`],
        ['Training time', `${trainingHours(s).toFixed(1)} h`],
      ]),
      h('h3', {}, 'Answers given'),
      h('p.small', {}, `Rows are the tones played, columns your answers. Last ${config.metrics.recentWindow} tones at most, all activities.`),
      table(['', ...order.map(short), 'Other', 'Late'], order.map((c) => [
        short(c), ...(matrix[c] as number[]).map((n) => (n === 0 ? '·' : String(n))),
      ]))),
  ];
}
