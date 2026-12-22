import { config } from '../config';
import type { Rng } from '../engine/rng';

const pad = (n: number): string => String(n).padStart(2, '0');

/** Uniform over all sets of times in [from, to] whose gaps are at least the minimum. Minutes since midnight. */
export function reminderTimes(rng: Rng, from: number, to: number): number[] {
  const { perDay, minGapMinutes } = config.reminders;
  const slack = to - from - (perDay - 1) * minGapMinutes;
  if (slack < 0) throw new Error(`The window must be at least ${((perDay - 1) * minGapMinutes) / 60} hours long.`);
  return Array.from({ length: perDay }, () => Math.floor(rng() * (slack + 1)))
    .sort((a, b) => a - b)
    .map((t, i) => from + t + i * minGapMinutes);
}

/** Times are floating local times, so reminders keep their clock time across daylight saving. */
export function remindersIcs(rng: Rng, from: number, to: number, now: Date): string {
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Absolute Pitch Trainer//EN', 'CALSCALE:GREGORIAN'];
  for (let d = 1; d <= config.reminders.days; d++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d);
    const date = `${day.getFullYear()}${pad(day.getMonth() + 1)}${pad(day.getDate())}`;
    for (const t of reminderTimes(rng, from, to)) {
      const start = `${date}T${pad(Math.floor(t / 60))}${pad(t % 60)}00`;
      lines.push(
        'BEGIN:VEVENT',
        `UID:${start}-${stamp}@absolute-pitch-trainer`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${start}`,
        'DURATION:PT5M',
        'SUMMARY:Cold pitch probe',
        'DESCRIPTION:One tone. Skip it if you have just heard music.',
        'TRANSP:TRANSPARENT',
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        'DESCRIPTION:Cold pitch probe',
        'TRIGGER:PT0S',
        'END:VALARM',
        'END:VEVENT',
      );
    }
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
