// Beat-aware music timing (#22), an explicit authoring step. NOT part of build, verify or render:
// it rewrites a VideoSpec's timing once, from evidence exported by audio-analysis, and the render
// only ever reads the resulting explicit timing.
//
//   bun scripts/music/snap.ts <spec.videospec.json> <song.json> [--write]
//       [--window-ms 250] [--music-start-ms 0] [--min-confidence 0.5] [--lock <scene id>]...
//
// <song.json> is the `audio-analysis-song/v1` result of audio-analysis's `audio.rhythm.analyze`
// (bare, or the CLI's `{ operation, result }` response); no tempo or beat analysis runs here.
// Prints the plan (boundaries, scene lengths, accents) and, with --write, writes the snapped spec
// back in canonical form. Missing or low-confidence evidence changes nothing. A spec for
// moenarch-short v1 is bounded by the pack's pacing (scene length range, longest lead-out).
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { moenarchShortV1Tokens } from '../../src/formats/moenarch-short/tokens';
import { applyMusicTiming, planMusicTiming, readSongEvidence, type MusicTimingOptions } from '../../src/spec/music-timing';
import { assertVideoSpec, serializeVideoSpec } from '../../src/spec/video-spec';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    write: { type: 'boolean', default: false },
    'window-ms': { type: 'string' },
    'music-start-ms': { type: 'string' },
    'min-confidence': { type: 'string' },
    lock: { type: 'string', multiple: true, default: [] },
  },
});
const [specPath, evidencePath] = positionals;
if (!specPath || !evidencePath || positionals.length > 2) {
  console.error('usage: bun scripts/music/snap.ts <spec.videospec.json> <song.json> [--write] [--window-ms N] [--music-start-ms N] [--min-confidence X] [--lock <scene id>]...');
  process.exit(2);
}
const number = (flag: string, text: string | undefined) => {
  if (text === undefined) return undefined;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) throw new Error(`--${flag} must be a number >= 0, not "${text}"`);
  return value;
};

const spec = assertVideoSpec(JSON.parse(readFileSync(specPath, 'utf8')));
const evidence = readSongEvidence(JSON.parse(readFileSync(evidencePath, 'utf8')));
const pack = moenarchShortV1Tokens;
const formatBounds: MusicTimingOptions =
  spec.format.id === pack.id && spec.format.version === pack.version
    ? {
        minSceneFrames: pack.pacing.minSceneDurationInFrames,
        maxSceneFrames: pack.pacing.maxSceneDurationInFrames,
        maxLeadOutMs: pack.pacing.maxLeadOutMs,
      }
    : {};
const unknownLocks = values.lock.filter((id) => !spec.scenes.some((scene) => scene.id === id));
if (unknownLocks.length) throw new Error(`--lock names no scene: ${unknownLocks.join(', ')}`);

const plan = planMusicTiming(spec, evidence, {
  ...formatBounds,
  windowMs: number('window-ms', values['window-ms']),
  musicStartMs: number('music-start-ms', values['music-start-ms']),
  minConfidence: number('min-confidence', values['min-confidence']),
  lockedScenes: values.lock,
});
console.log(JSON.stringify(plan, null, 2));
if (values.write) {
  writeFileSync(specPath, serializeVideoSpec(applyMusicTiming(spec, plan)));
  console.error(plan.status === 'snapped' ? `wrote ${specPath}` : `unsnapped (${plan.reason}); ${specPath} unchanged`);
}
