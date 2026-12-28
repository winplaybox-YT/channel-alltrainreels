# channel-alltrainreels

AllTrainReels Train Battle Shorts, migrated from Winplaybox/Remotion at the ref in `versions.json`.
The slot is **18:45 IST / 13:15 UTC** daily and numbering starts November 18, 2026. The pinned source supplies
14 episodes; future slots are skipped by the publish planner, and an unwritten day cannot pass shadow.

`channel.json` holds the channel settings, `src/battle-data.ts` contains the authored episodes, and `src/battles.ts`
resolves the episode and platform copy. `public/commons/` contains only the pinned Wikimedia train photos;
`src/commons-photos.json` records their licenses and attribution. The composition comes from the private style package.

## Local checks

```sh
npm ci && npm run private && npm run check && ./scripts/golden.sh
```

`npm run private` uses sibling checkouts of video-core and style-rail-doc. Trusted CI packs the revisions in
`versions.json` at runtime. Neither their code nor their staged fonts and sounds are committed here.

The public tests run without private packages. Full parity checks timing for posts 1–60, compares authored copy
byte-for-byte for posts 1–14, and requires matching missing-episode errors for posts 15–60. Regenerate fixtures
using `npx tsx scripts/reference.ts <pinned legacy snapshot>` from the repo root.

`./scripts/golden.sh` renders posts 1, 4, 7, 10, and 14 with the pinned legacy Studio and the channel Studio.
It stages identical silent narration WAVs unless `GOLDEN_REAL_VOICE=1` is set and prepared WAVs are available.
It uses the pinned Commons assets and legacy channel resolver directly: the old `post.ts --dry` photo lookup
expects a `query` field the authored train photos do not have. Results are in `output/golden/results.json`;
the script exits nonzero on a parity or loudness gate failure. Loudness is measured before any normalization.

## Dry publish and shadow

`npm run post -- --n 1` generates a narrated preview and runs QA, without uploading. Install ffmpeg,
`kokoro-onnx==0.4.9`, `soundfile==0.13.1` and `edge-tts==7.4.2` for the free Kokoro and Edge voice paths.
The narration profile also supports the legacy Gemini fallback if its secret is configured. Do not enable live
mode until the lead approves the seven-day shadow result and the style PR has merged.