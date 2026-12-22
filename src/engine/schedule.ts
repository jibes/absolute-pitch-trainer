import { config } from '../config';
import type { State } from './reducer';
import type { Activity } from './sampling';

const elapsed = (now: number, since: number | null, atLeast: number): boolean =>
  since === null || now - since >= atLeast;

export const probeEligible = (s: State, now: number): boolean =>
  s.setupDone && elapsed(now, s.lastSoundUntil, config.probe.silenceMs);

export function gateEligible(s: State, now: number): boolean {
  const { restMs, startsPerDay, maintenanceIntervalMs } = config.gate;
  return (
    s.lastPracticeAt !== null &&
    elapsed(now, s.lastPracticeAt, restMs) &&
    elapsed(now, s.lastAssessmentAt, restMs) &&
    elapsed(now, s.lastGateAt, s.maintenance ? maintenanceIntervalMs : restMs) &&
    s.gateStarts.filter((t) => now - t < restMs).length < startsPerDay
  );
}

export const assessmentDue = (s: State, now: number): boolean =>
  !s.maintenance && elapsed(now, s.lastAssessmentAt, config.assessment.intervalMs);

/** The first transfer test falls due one interval after training began. */
export const transferDue = (s: State, now: number): boolean =>
  !s.maintenance &&
  s.firstPracticeAt !== null &&
  elapsed(now, s.lastTransferAt ?? s.firstPracticeAt, config.transfer.intervalMs);

/** The single next step in the prescribed session order; null only when maintenance has nothing due. */
export function nextActivity(s: State, now: number, skipProbe = false): Activity | null {
  if (!skipProbe && probeEligible(s, now)) return 'probe';
  if (assessmentDue(s, now)) return 'assessment';
  if (gateEligible(s, now)) return 'gate';
  if (s.maintenance) return null;
  const justPractised =
    s.lastPracticeAt !== null && now - s.lastPracticeAt < config.transfer.afterPracticeMs;
  return justPractised && transferDue(s, now) ? 'transfer' : 'practice';
}
