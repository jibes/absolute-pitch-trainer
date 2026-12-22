const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Every tunable constant in the app. Times are milliseconds unless the name says otherwise. */
export const config = {
  appVersion: '1.0.0',

  tuning: { a4Hz: 440, a4Midi: 69 },
  range: { low: 48, high: 95 }, // C3..B6
  /** F, E, F#, D#, G, D, G#, C#, A, C, A#, B */
  introductionOrder: [5, 4, 6, 3, 7, 2, 8, 1, 9, 0, 10, 11] as readonly number[],

  stimulus: {
    minJumpExclusive: 12,
    nearOtherProbability: 0.7,
    nearOtherDistance: 2,
    durationMs: [500, 900] as const,
    levelDb: [-6, 6] as const,
    cutoffMultiple: [4, 12] as const,
    attackMs: 10,
    releaseMs: 50,
    /** RMS of a tone at 0 dB, before master volume. */
    rms: 0.12,
    peakCeiling: 0.9,
  },

  samples: {
    maxShiftSemitones: 3,
    /** A recording that could serve fewer pitches than this would give the note away. */
    minTargetsPerRecording: 4,
  },

  confusion: { probability: 0.3, window: 200 },

  interference: {
    count: 5,
    toneMs: 100,
    lowHz: 130,
    highHz: 2000,
    rampMs: 10,
    silenceMs: 500,
  },
  shepard: {
    durationMs: 20 * SECOND,
    lowHz: 20,
    octaves: 9,
    sigmaOctaves: 1,
    octavesPerSecond: 0.15,
    fadeMs: 200,
  },

  deadline: { baseMs: 1200, perNoteMs: 75, practiceMultiplier: 1.5 },
  calibration: {
    taps: 15,
    subtractMs: 250,
    maxMs: 400,
    burstMs: 60,
    delayMs: [1000, 3000] as const,
    /** Taps outside this window after a burst are discarded and the burst repeated. */
    validMs: [80, 1500] as const,
  },

  probe: { silenceMs: 60 * MINUTE, soundResolutionMs: 10 * SECOND },
  gate: {
    restMs: 12 * HOUR,
    shortTrials: 24,
    longTrials: 36,
    shortUpToK: 5,
    passFraction: 0.9,
    lowFraction: 0.6,
    lowGatesToDemote: 3,
    startsPerDay: 2,
    maintenanceIntervalMs: 7 * DAY,
  },
  practice: {
    blockTrials: 24,
    examples: 3,
    exampleGapMs: 600,
    sessionMinutes: { default: 30, min: 15, max: 60, step: 5 },
    feedbackMs: 900,
  },
  transfer: { trials: 24, intervalMs: 7 * DAY, afterPracticeMs: 60 * MINUTE },
  assessment: { perChroma: 3, intervalMs: 28 * DAY },

  metrics: {
    probeWindow: 50,
    probeMinimum: 20,
    noFeedbackWindow: 200,
    recentWindow: 1000,
    z95TwoSided: 1.959964,
    z95OneSided: 1.644854,
    /** A longer pause between practice trials is a break, not training time. */
    trainingGapMs: 2 * MINUTE,
  },
  stop: { firstHours: 15, everyHours: 5, probes: 60 },
  completion: { probes: 40, fraction: 0.8 },

  /** A backwards jump of the system clock larger than this resets stored timers to "now". */
  clockToleranceMs: MINUTE,

  volume: { default: 0.25, min: 0.05, max: 1 },
  ui: { timeoutGraceMs: 60, leadInMs: 80 },
  reminders: { perDay: 3, days: 28, minGapMinutes: 90 },
} as const;
