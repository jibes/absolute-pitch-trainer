# Licences

## Recorded instruments

All recordings come from **VSCO 2 Community Edition** by Versilian Studios / Sam Gossner
(<https://github.com/sgossner/VSCO-2-CE>), released under **CC0 1.0 Universal**.

- Obtained from the npm packages `@minicut/music-samples-1@1.0.0` and `@minicut/music-samples-2@1.0.0`,
  which redistribute parts of the set.
  - `sha512-DIUjmXIgTzib3fxJ4sHPWRfDsabTB/ye+DY3o0rb/wABJPyKmoWFsY6pDMICWDwNq3bVhJx/UpuJ9BViWxrZcg==`
  - `sha512-TETf6WB3y8GYYPDMOE9NWZjXsg4coqSOfr/5USmDjRxztzfD6Kf5obuZlKy5IKbKrjhLwyaWUKr6p9wy3tIeIQ==`
- Verified: both packages contain the set's own licence file, identical in both, with the CC0 1.0 text.
  It is copied to [licenses/VSCO-2-CE.txt](licenses/VSCO-2-CE.txt). Both `package.json` files declare `CC0-1.0`.
- Not verified: the files were not compared with the upstream GitHub repository.
- The exact files used, with their SHA-256, are in [public/samples/SOURCES.sha256](public/samples/SOURCES.sha256).
- Changes: mixed to mono, resampled to 44.1 kHz, high-passed below the note, trimmed, peak-normalised, joined.

| App timbre | VSCO 2 CE folder | Use |
|---|---|---|
| `rec-piano` | Keys/Upright Piano | training |
| `rec-horn` | Brass/F Horn/sus | training |
| `rec-cello` | Strings/Cello Section/susvib | training |
| `rec-trombone` | Brass/Tenor Trombone/sus | held out |
| `rec-violin` | Strings/Violin Section/susVib | held out |

## Everything else

- Synthesised timbres, icons and code were written for this project. No licence has been chosen for the
  project itself; that is for its owner to decide.
- No third-party code is a runtime dependency. Development tools (TypeScript, Vite, Vitest,
  fake-indexeddb, @types/node) are not distributed with the app.
