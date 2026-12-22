export const peak = (x: Float32Array): number => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

export function maxStep(x: Float32Array): number {
  let m = 0;
  for (let i = 1; i < x.length; i++) m = Math.max(m, Math.abs((x[i] as number) - (x[i - 1] as number)));
  return m;
}

/**
 * Offset in cents of the spectral peak nearest the target. The signal is Hann-windowed, shifted so the
 * target sits at 0 Hz and averaged into 1 ms bins, which makes the ±100 cent scan cheap.
 */
export function centsOff(x: Float32Array, hz: number, sampleRate: number, partial = 1): number {
  const target = hz * partial;
  const bin = Math.round(sampleRate / 1000);
  const bins = Math.floor(x.length / bin);
  const re = new Float64Array(bins);
  const im = new Float64Array(bins);
  const w = (2 * Math.PI * target) / sampleRate;
  const h = (2 * Math.PI) / (bins * bin);
  for (let i = 0; i < bins * bin; i++) {
    const v = (x[i] as number) * (1 - Math.cos(h * i));
    const b = Math.floor(i / bin);
    re[b] = (re[b] as number) + v * Math.cos(w * i);
    im[b] = (im[b] as number) - v * Math.sin(w * i);
  }
  const at = (cents: number): number => {
    const d = (2 * Math.PI * target * (2 ** (cents / 1200) - 1) * bin) / sampleRate;
    let [sr, si] = [0, 0];
    for (let b = 0; b < bins; b++) {
      const [c, s] = [Math.cos(d * b), Math.sin(d * b)];
      sr += (re[b] as number) * c + (im[b] as number) * s;
      si += (im[b] as number) * c - (re[b] as number) * s;
    }
    return Math.hypot(sr, si);
  };
  // 1 Hz steps, well inside the main lobe of the window.
  const step = Math.min(8, (1200 * Math.log2(1 + 1 / target)));
  let best = 0;
  let bestM = -1;
  for (let c = -100; c <= 100; c += step) {
    const m = at(c);
    if (m > bestM) [best, bestM] = [c, m];
  }
  const [a, b, c] = [Math.log(at(best - step)), Math.log(bestM), Math.log(at(best + step))];
  return best + (step * (a - c)) / (2 * (a - 2 * b + c));
}

/** Normalised autocorrelation at one period of the target: near 1 if that is really the pitch's period. */
export function periodicity(x: Float32Array, hz: number, sampleRate: number): number {
  const lag = sampleRate / hz;
  const n = Math.floor(lag);
  const f = lag - n;
  let [xy, xx, yy] = [0, 0, 0];
  for (let i = 0; i + n + 1 < x.length; i++) {
    const a = x[i] as number;
    const b = (1 - f) * (x[i + n] as number) + f * (x[i + n + 1] as number);
    xy += a * b;
    xx += a * a;
    yy += b * b;
  }
  return xy / Math.sqrt(xx * yy);
}
