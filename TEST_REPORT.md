# Test report

Version 1.0.0, 22 December 2026, Node 22, headless Chromium on Linux.

## Automated: 61 tests, all passing

`npm test`, about 15 seconds.

### Simulated learners (60 days, 20 seeds each; mean [min, max])

| Learner | Cold kappa | Dependence gap | Highest `k` | Stop advice | Completion |
|---|---|---|---|---|---|
| True AP | 0.949 [0.891, 1.000] | 0.004 [−0.055, 0.060] | 12 in all runs | never | all runs |
| Relative pitch only | 0.004 [−0.069, 0.149] | 0.944 [0.791, 1.020] | **12 in all runs** | 90% of runs | never |
| Guesser | 0.018 [−0.240, 0.400] | −0.009 [−0.350, 0.290] | 1 in all runs | 90% of runs | never |
| Always Other | 0.010 [−0.200, 0.200] | −0.008 [−0.220, 0.240] | 1 in all runs | 95% of runs | never |

Simulated schedule: 30-minute sessions on 4 days a week and 3 random probe prompts a day. All learners
except True AP reached 15 hours in every run. True AP completed earlier and trained about 10 hours.

**The relative-pitch learner reaches `k = 12` and passes gates.** The probe that must precede a gate names
one tone, and that is enough to pass by relative pitch. The specification requires this order. The number
of active notes is therefore not evidence of absolute pitch; the cold score, the gap and the stop advice
identify this learner correctly.

### Audio

| | Largest tuning error | Pitches covered (of 48) |
|---|---|---|
| Synthesised (6) | under 5 cents | 48 each |
| Recorded piano | 2.1 cents | 46 |
| Recorded horn | 3.1 cents | 24 |
| Recorded cello | 3.2 cents | 33 |
| Recorded trombone (held out) | 0.6 cents | 19 |
| Recorded violin (held out) | 2.4 cents | 32 |

No clipping and no discontinuities at tone edges, in the interference tones or in the Shepard glissando.
These tests cover the rendered buffers. The limiter and volume stage of the browser were not measured.

## In the browser, scripted

A script recognised each tone from the buffer the app really scheduled and pressed the answers.

| Check | 360 px | Desktop (1200 px) |
|---|---|---|
| Full setup, 15-tap calibration, 36-trial assessment | passed | not run |
| Cold probe with keyboard, 14 hours after the last sound | not run | passed |
| Gate of 24, passed, note added, examples played | not run | passed |
| Reload during a gate (discarded, one restart) and during practice (no trial lost) | not run | passed |
| Practice with feedback: wrong answer | passed | passed |
| Practice with feedback: late answer | passed | not run |
| Practice until the timer ends, then a transfer test with held-out timbres only | not run | passed |
| Changed audio device: prompt before an activity | passed | not run |
| Changed audio device: prompt between practice blocks | not run | passed |
| Export and import lossless (50,809 events), invalid import rejected, delete all | passed | not run |
| Hidden tab and suspended audio void the trial; a hidden probe is discarded | passed | not run |
| Offline reload | passed | not run |

There was no horizontal scrolling at 360 px and the smallest answer button was 54 px. No console errors
and no external requests occurred. The clock was moved forward to reach waiting periods and to end the
30-minute practice timer; a full 30-minute session was not played in real time.
The device prompt before an activity and the message after a second interrupted gate were added after the
other checks; only the practice, gate-interruption and device checks were repeated on the final build.

### Defects found and fixed on the way

- A failed import cleared the stored data instead of rolling back.
- Offline start failed on servers that send a `Vary` header.
- Loading a 60-day log took 8 seconds on the busy test machine; now about 0.3 seconds.
- Hammer knock in the high piano recordings failed the pitch check; it is now filtered out.

## Not checked

- Listening by a person. Whether timbres sound pleasant and equally loud, and whether the glissando sounds
  seamless, is untested.
- Real phones, Safari, Firefox, Bluetooth audio, the iOS silent switch and interruptions by phone calls.
- Installing to a home screen, and importing the `.ics` file into a calendar app (its structure is tested).
- Screen readers.
- Whether the training works. No person has used it.
