import { describe, expect, it } from 'vitest';
import { renderInterference, renderShepard, renderStimulus, interferenceFrequencies } from '../src/audio/render';
import { synthSources } from '../src/audio/sources';
import { createRng } from '../src/engine/rng';
import { centsOff, maxStep, peak } from './audio-helpers';
import { stim } from './timbre-helpers';

const SR = 44_100;
describe('pitch measurement', () => {
  it('recovers a known detuning', () => {
    for (const hz of [130.8, 440, 1975])
      for (const cents of [-40, -6, 0, 3, 25]) {
        const f = hz * 2 ** (cents / 1200);
        const x = Float32Array.from({ length: SR / 2 }, (_, i) => Math.sin((2 * Math.PI * f * i) / SR));
        expect(centsOff(x, hz, SR)).toBeCloseTo(cents, 0);
      }
  });
});

describe('synthesised timbres', () => {
  it('has four training and two held-out timbres', () => {
    expect(synthSources.filter((s) => !s.heldOut)).toHaveLength(4);
    expect(synthSources.filter((s) => s.heldOut)).toHaveLength(2);
  });

  it('refuses to render a held-out timbre outside the transfer test', () => {
    for (const a of ['probe', 'gate', 'practice', 'assessment'] as const) {
      expect(() => renderStimulus(stim(60, 'synth-bowed'), a, synthSources, SR)).toThrow(/Held-out/);
    }
  });
});

describe('interference', () => {
  it('draws log-uniform, unquantised frequencies between 130 and 2000 Hz', () => {
    const rng = createRng(5);
    const fs = Array.from({ length: 4000 }, () => interferenceFrequencies(rng)).flat();
    expect(Math.min(...fs)).toBeGreaterThanOrEqual(130);
    expect(Math.max(...fs)).toBeLessThanOrEqual(2000);
    const mid = Math.sqrt(130 * 2000);
    expect(fs.filter((f) => f < mid).length / fs.length).toBeCloseTo(0.5, 1);
    const cents = fs.map((f) => (1200 * Math.log2(f / 440)) % 100).map((c) => (c + 100) % 100);
    for (let q = 0; q < 4; q++) {
      expect(cents.filter((c) => c >= q * 25 && c < (q + 1) * 25).length / fs.length).toBeCloseTo(0.25, 1);
    }
  });
  it('lasts 500 ms without clipping or clicks', () => {
    const x = renderInterference(createRng(1), SR);
    expect(x.length).toBe(SR / 2);
    expect(peak(x)).toBeLessThanOrEqual(0.9);
    // Largest step of a 2 kHz sine at this level.
    expect(maxStep(x)).toBeLessThan(peak(x) * 2 * Math.PI * 2000 / SR * 1.05);
  });
});

describe('Shepard glissando', () => {
  it('has no clipping, steps or wrap clicks, and falls continuously', () => {
    for (const seed of [1, 2, 3]) {
      const x = renderShepard(createRng(seed), SR);
      expect(x.length).toBe(20 * SR);
      expect(peak(x)).toBeLessThanOrEqual(0.9001);
      expect(Math.abs(x[0] as number) + Math.abs(x[x.length - 1] as number)).toBeLessThan(1e-6);
      // Second difference exposes any discontinuity: compare each 50 ms frame's peak with its neighbours.
      const frame = SR / 20;
      const peaks: number[] = [];
      for (let f = 0; f + frame <= x.length; f += frame) {
        let m = 0;
        for (let i = Math.max(2, f); i < f + frame; i++) {
          m = Math.max(m, Math.abs((x[i] as number) - 2 * (x[i - 1] as number) + (x[i - 2] as number)));
        }
        peaks.push(m);
      }
      const inner = peaks.slice(10, -10);
      const sorted = [...inner].sort((a, b) => a - b);
      expect(Math.max(...inner) / (sorted[sorted.length >> 1] as number)).toBeLessThan(2.5);
    }
  });
});
