import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { AppEvent } from '../src/engine/events';
import { replay } from '../src/engine/reducer';
import { createRng } from '../src/engine/rng';
import { learners } from '../src/sim/learners';
import { simulate } from '../src/sim/simulate';
import { exportBackup, parseBackup } from '../src/storage/backup';
import { EventLog } from '../src/storage/log';
import { reminderTimes, remindersIcs } from '../src/storage/reminders';

const { events, state } = await simulate({ learner: learners.trueAP, seed: 3, days: 4, keepEvents: true });

describe('event log', () => {
  it('stores in order and reloads to the same state', async () => {
    const log = await EventLog.open('order');
    for (const e of events.slice(0, 200)) await log.append(e);
    expect(await log.load()).toEqual(events.slice(0, 200));
    await log.replaceAll(events);
    expect(replay(await (await EventLog.open('order')).load())).toEqual(state);
  });
  it('compacts on load without losing or reordering anything', async () => {
    const log = await EventLog.open('compact');
    for (const e of events.slice(0, 600)) await log.append(e);
    expect(await log.load()).toEqual(events.slice(0, 600));
    for (const e of events.slice(600, 1300)) await log.append(e);
    expect(await log.load()).toEqual(events.slice(0, 1300));
    await log.append(events[1300] as AppEvent);
    expect(await log.load()).toEqual(events.slice(0, 1301));
  });
  it('keeps existing data when a replacement fails', async () => {
    const log = await EventLog.open('atomic');
    await log.append(events[0] as AppEvent);
    const uncloneable = { ...events[1], f: () => 0 } as unknown as AppEvent;
    await expect(async () => log.replaceAll([uncloneable])).rejects.toThrow();
    expect(await log.load()).toEqual([events[0]]);
  });
});

describe('backup', () => {
  it('is lossless', () => {
    expect(parseBackup(exportBackup(events))).toEqual(events);
  });
  it('rejects invalid files', () => {
    const i = events.findIndex((e) => e.type === 'trial');
    const broken = (patch: object): string =>
      exportBackup(events.map((e, j) => (j === i ? ({ ...e, ...patch } as AppEvent) : e)));
    expect(() => parseBackup('{')).toThrow(/JSON/);
    expect(() => parseBackup('[]')).toThrow(/not an Absolute/);
    expect(() => parseBackup(exportBackup(events).replace('"version":1', '"version":2'))).toThrow(/version 2/);
    for (const patch of [
      { type: 'nope' }, { type: 'toString' }, { ts: 'x' }, { midi: 47 }, { chroma: 12 }, { k: 0 }, { answer: 'F' }, { extra: 1 },
      { id: events[0]?.id }, { deadlineMs: null }, { activity: 'song' },
    ]) {
      expect(() => parseBackup(broken(patch)), JSON.stringify(patch)).toThrow(`Event ${i + 1}`);
    }
    const t = events[i] as Extract<AppEvent, { type: 'trial' }>;
    expect(() => parseBackup(broken({ correct: !t.correct }))).toThrow(/scored/);
    expect(() => parseBackup(broken({ chroma: (t.chroma + 1) % 12 }))).toThrow(/chroma/);
  });
});

describe('reminders', () => {
  it('draws three times inside the window, at least 90 minutes apart', () => {
    const rng = createRng(1);
    for (let i = 0; i < 2000; i++) {
      const [a, b, c] = reminderTimes(rng, 540, 1260) as [number, number, number];
      expect(a).toBeGreaterThanOrEqual(540);
      expect(c).toBeLessThanOrEqual(1260);
      expect(b - a).toBeGreaterThanOrEqual(90);
      expect(c - b).toBeGreaterThanOrEqual(90);
    }
    expect(reminderTimes(rng, 600, 780)).toEqual([600, 690, 780]);
    expect(() => reminderTimes(rng, 600, 779)).toThrow(/3 hours/);
  });
  it('writes 84 events over 28 days', () => {
    const ics = remindersIcs(createRng(2), 540, 1260, new Date(2026, 1, 20, 12));
    const starts = [...ics.matchAll(/DTSTART:(\d{8})T(\d{6})\r\n/g)];
    expect(starts).toHaveLength(84);
    expect(new Set(starts.map((m) => m[1])).size).toBe(28);
    expect(starts[0]?.[1]).toBe('20260221');
    expect(starts.at(-1)?.[1]).toBe('20260320');
    expect(ics.split('\r\n').every((l) => l.length <= 75)).toBe(true);
    expect(new Set(ics.match(/UID:.*/g)).size).toBe(84);
  });
});
