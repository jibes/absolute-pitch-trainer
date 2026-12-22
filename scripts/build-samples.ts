/**
 * Rebuilds public/samples from an unpacked copy of VSCO 2 Community Edition (see LICENSES.md).
 *
 *   node scripts/build-samples.ts <dir>...     each <dir> contains Brass/, Keys/ or Strings/
 *
 * For every instrument: mono 44.1 kHz, high-passed below the note, onset trimmed, true pitch measured, unstable recordings
 * dropped, one recording kept per root note, all concatenated into one 16-bit PCM file.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { centsOff, periodicity } from '../tests/audio-helpers.ts';

const SR = 44_100;
/** 0.9 s played up to 3 semitones faster, plus interpolation margin. */
const LENGTH = Math.ceil(0.9 * 2 ** (3 / 12) * SR) + 8;
const MAX_DRIFT_CENTS = 4;

const instruments = [
  { id: 'rec-piano', heldOut: false, dir: 'Keys/Upright Piano' },
  { id: 'rec-horn', heldOut: false, dir: 'Brass/F Horn/sus' },
  { id: 'rec-cello', heldOut: false, dir: 'Strings/Cello Section/susvib' },
  { id: 'rec-trombone', heldOut: true, dir: 'Brass/Tenor Trombone/sus' },
  { id: 'rec-violin', heldOut: true, dir: 'Strings/Violin Section/susVib' },
];

const hzOf = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** With highPassHz, removes hammer knock and room rumble, which would mark a recording at any repitch. */
function decode(path: string, highPassHz = 0): Float32Array {
  const filter = highPassHz ? ['-af', `highpass=f=${highPassHz},highpass=f=${highPassHz}`] : [];
  const raw = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', path, '-t', '6', ...filter, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'],
    { maxBuffer: 1 << 28 },
  );
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

/** Start where a 5 ms frame first reaches 20% of the loudest frame. */
function trim(x: Float32Array): Float32Array {
  const frame = SR / 200;
  const levels: number[] = [];
  for (let i = 0; i + frame <= x.length; i += frame) {
    levels.push(Math.sqrt(x.subarray(i, i + frame).reduce((s, v) => s + v * v, 0) / frame));
  }
  const max = Math.max(...levels);
  const start = Math.max(0, levels.findIndex((l) => l > 0.2 * max) - 1) * frame;
  return x.subarray(start, start + LENGTH);
}

/** Highest semitone whose period explains the signal almost as well as the best one. */
function nearestMidi(x: Float32Array): { midi: number; fit: number } {
  const body = x.subarray(Math.round(0.1 * SR), Math.round(0.4 * SR));
  const fits = Array.from({ length: 80 }, (_, i) => {
    const midi = 24 + i;
    const fit = Math.max(...[-0.4, -0.2, 0, 0.2, 0.4].map((d) => periodicity(body, hzOf(midi + d), SR)));
    return { midi, fit };
  });
  const best = Math.max(...fits.map((f) => f.fit));
  let top = fits.length - 1;
  while ((fits[top] as { fit: number }).fit < best - 0.06) top--;
  while (top > 0 && (fits[top - 1] as { fit: number }).fit > (fits[top] as { fit: number }).fit) top--;
  return fits[top] as { midi: number; fit: number };
}

const roots = process.argv.slice(2);
mkdirSync('public/samples', { recursive: true });
const manifest: unknown[] = [];
const provenance: string[] = [];

for (const inst of instruments) {
  const files = roots
    .map((r) => join(r, inst.dir))
    .filter(existsSync)
    .flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.wav')).map((f) => ({ f, path: join(d, f) })))
    .sort((a, b) => a.f.localeCompare(b.f));
  const best = new Map<number, { x: Float32Array; pitch: number; drift: number; f: string; path: string }>();
  for (const { f, path } of files) {
    const { midi, fit } = nearestMidi(trim(decode(path)));
    if (midi < 45 || midi > 98) continue;
    const hz = hzOf(midi);
    const x = trim(decode(path, 0.7 * hz));
    if (x.length < LENGTH) continue;
    // Tuning over the shortest and longest stretches that playback can use.
    const cents = [0.42, 0.6, 0.76, 1.07].map((s) => centsOff(x.subarray(0, Math.round(s * SR)), hz, SR));
    const mid = (Math.min(...cents) + Math.max(...cents)) / 2;
    const drift = (Math.max(...cents) - Math.min(...cents)) / 2;
    const ok = drift <= MAX_DRIFT_CENTS && Math.abs(mid) < 60 && fit > 0.6;
    console.log(`${inst.id} ${f}: midi ${midi} fit ${fit.toFixed(2)} tuning ${mid.toFixed(1)} ±${drift.toFixed(1)} ${ok ? '' : 'REJECTED'}`);
    const old = best.get(midi);
    if (ok && (!old || drift < old.drift)) best.set(midi, { x, pitch: midi + mid / 100, drift, f, path });
  }
  const kept = [...best.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  const pcm = new Int16Array(kept.length * LENGTH);
  kept.forEach(({ x, f, path }, i) => {
    const peak = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    x.forEach((v, j) => (pcm[i * LENGTH + j] = Math.round((v / peak) * 32_000)));
    provenance.push(`${createHash('sha256').update(readFileSync(path)).digest('hex')}  ${inst.dir}/${f}`);
  });
  writeFileSync(`public/samples/${inst.id}.pcm`, Buffer.from(pcm.buffer));
  manifest.push({ id: inst.id, heldOut: inst.heldOut, roots: kept.map((k) => Number(k.pitch.toFixed(4))) });
}
writeFileSync('src/audio/samples.json', JSON.stringify({ sampleRate: SR, length: LENGTH, instruments: manifest }, null, 2) + '\n');
writeFileSync('public/samples/SOURCES.sha256', provenance.join('\n') + '\n');
