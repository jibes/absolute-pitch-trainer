# Absolute Pitch Trainer

A web app that trains adults to name isolated tones without a reference, and measures whether that is
actually happening. It runs in the browser, works offline and sends no data anywhere.

The headline number is the **cold-probe score**: single tones played after at least 60 minutes of silence
from the app. Later tones in a session can be judged relative to earlier ones, so warm accuracy is never
presented as absolute pitch.

## Use

Requires Node 22.

```sh
npm install
npm run dev        # development server
npm test           # all tests, including the simulated learners
npm run build      # type check and production build in dist/
npm run preview    # serve dist/ locally
```

`dist/` is a static site with relative paths and can be hosted in any folder. Installing it as an app and
offline use need HTTPS or localhost. Every push to the default branch is tested and deployed to GitHub Pages:
<https://jibes.github.io/absolute-pitch-trainer/>

## Structure

| Path | Content |
|---|---|
| `src/config.ts` | Every constant |
| `src/engine/` | Pure logic: sampling, rules, reducer, schedule, metrics, and the driver that runs activities |
| `src/audio/` | Pure rendering of all sounds, and the Web Audio player |
| `src/storage/` | IndexedDB event log, backup, calendar export |
| `src/ui/` | Screens |
| `src/sim/` | Simulated learners, using the same driver as the app |
| `scripts/build-samples.ts` | Rebuilds the bundled recordings (needs ffmpeg and the source files) |

See [DECISIONS.md](DECISIONS.md) for design choices, [LICENSES.md](LICENSES.md) for recordings and
[TEST_REPORT.md](TEST_REPORT.md) for what was and was not checked.

## Evidence status

- **Partly supported by small adult studies:** gradual note introduction starting from F, out-of-set tones,
  response deadlines, feedback followed by no-feedback testing, Shepard interference, multiple timbres,
  about 20 to 32 hours of training.
  - Wong et al. 2025, *Psychonomic Bulletin & Review*, doi:10.3758/s13423-024-02620-2: 12 musicians
    analysed, no control group, weak transfer to an untrained timbre.
  - Van Hedger et al. 2019, *PLOS ONE*, doi:10.1371/journal.pone.0223047: 6 preselected participants,
    2 reached the level of genuine AP possessors.
- **Design inference, not tested as a package:** cold probes as headline metric, tones between trials,
  sample-root randomisation, all timbres from day one, four-octave range, and the exact thresholds for
  gates, demotion, stopping and completion.
- Most adults should expect partial improvement, not genuine absolute pitch.
