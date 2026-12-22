# Decisions

Choices made where the specification was silent or left room. Constants are in `src/config.ts`.

## Measurement

- **Confusion targeting runs only in practice blocks with feedback.** Practice without feedback feeds the
  reference-dependence score, so its answers have to stay uniform.
- **No cold probe before setup is finished.** Volume and latency are not known yet. After setup the
  60-minute rule applies.
- **A probe interrupted after its tone started is discarded, not redrawn.** A second tone would not be cold.
- **After "Yes, I heard music"** the user can come back later or go on with the session without a probe.
- **Reference dependence** uses the last 200 no-feedback practice trials and the same probes as the cold score.
- **Stop advice**: if 15 hours are reached before 60 probes exist, it is evaluated as soon as they do.
  The next check follows at the next 5-hour mark. It is hidden from Home once acknowledged, stays on
  the Progress screen, and returns if a later check is also negative.
- **Training hours** are the time between consecutive practice trials, ignoring gaps over 2 minutes.
- **`k` is stored as 12 in assessment trials**, because that is their answer set.
- **Confusion pair**: the tone and the wrong answer, in either order, with at least one of them active. If the
  drawn note is inactive, the correct answer is Other.
- **Feedback for an Other tone** says "Other", not its real name.
- **Confusion matrix and median response time** cover the last 1000 trials of all activities.

## Schedule

- **"Day" means 12 hours** for the gate and assessment rules, so no local dates are compared. A gate needs
  12 hours since practice, since the last completed gate and since the last assessment, and at least one
  earlier practice trial. At most two gate starts are allowed in 12 hours.
- **The first transfer test** is due 7 days after the first practice trial. It follows practice within an hour.
- **The session timer** covers practice only and stops after the current trial.
- **Demotion at `k = 12`** ends maintenance and requires a new passed gate at 12.
- **Maintenance** has no assessments or transfer tests, as the specification lists only probes and a gate.
- **Clock set back by more than a minute**: stored times in the future are reset to the present, so timers
  cannot lock for years. A clock set *forward* cannot be detected and can make a probe eligible early.

## Stimuli

- **The jump rule and the interference tones also apply across blocks and activities.** Only a cold probe
  starts fresh.
- **The Shepard glissando replaces** the five interference tones before the first trial of a block.
- **Recordings that could serve fewer than 4 pitches are not used**, because their sound would narrow
  down the note. Each playback picks at random among the recordings within ±3 semitones; where only one
  exists, that recording still serves at least four different notes.
- **Recordings are high-passed at 0.7 times their pitch.** This removes hammer knock, which would identify a recording.
- **Recordings that drift by more than ±4 cents** over the usable length are dropped.
- **The recorded timbres join the synthesised ones**: 7 for training, 4 held out. Not every recorded
  instrument covers the whole range, but each pool as a whole does.
- **Low-pass cutoff** is capped at 0.45 times the sample rate.
- **All sound is rendered to buffers by pure functions**, so tests check exactly the samples that are played.

## Interface

- **Desktop keys** are the number row (`1`…`0`, `-`, `=` for C to B). Letters would clash with note names.
- **C is at the top of the ring**, going up clockwise.
- **Both naming options show ♯/♭ pairs** for black keys other than A♯.
- **With reduced motion** the deadline ring shrinks in four steps.
- **The volume slider** is in setup and in Settings, together with recalibration.
- **Only one tab can be open at a time** (Web Locks). A second tab would miss sounds played by the first.
- **Importing replaces** all data after confirmation; it does not merge.

## Storage

- **Loading merges single event records into one array record** in the same transaction. Reading tens of
  thousands of separate records took seconds.
- **A sound gets its own event** only if it moves "last sound" by more than 10 seconds; trial events and the
  end of each activity keep it exact otherwise. After a crash the 60-minute rule may be off by 10 seconds.
