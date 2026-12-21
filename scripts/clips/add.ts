// Local, explicit normalization of video clips into the clip library (#19). NOT part of build,
// verify or CI: those only verify library files against the VideoSpec locks. Needs ffmpeg and
// ffprobe on PATH; no GPU, model or network.
//
//   bun scripts/clips/add.ts <project id> <slot> <file> --footage "<source>" --license <licence>
//   bun scripts/clips/add.ts <project id> <slot> <file> --generated <provenance.json>
//   bun scripts/clips/add.ts <project id>
//
// With a file, it conforms the file to the slot's clip request through the request's motion style
// (src/assets/motion-styles.ts): the style's frame rate, the aspect's frame size (scaled to cover,
// centre-cropped) and exactly the requested length, H.264/AAC MP4 with stripped metadata. It then
// measures the result with ffprobe, and rejects a clip that is too short, unreadable or otherwise
// does not fit (the library's own check). The clip is written to src/content/clips/<key>.mp4
// (Git LFS) and recorded with its facts and origin: `--footage` for authored or source footage,
// `--generated` for a clip produced by a video generation run, whose provenance file holds
// { "provider", "model", "parameters"?, "receipt"? } (parameters default to the style's
// provider-neutral `video.generate@1` request). The provider never runs here.
//
// Finally, and alone without a file, each clip slot of the project's spec is locked to its library
// entry (AssetRef with the clip's facts as metadata).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { assetRequestsPath, loadAssetRequests } from '../../src/assets/materialize';
import { clipGenerationRequest, expectedClipProfile, motionStyle } from '../../src/assets/motion-styles';
import {
  CLIP_LIBRARY_PATH,
  CLIP_LIBRARY_SCHEMA,
  CLIP_LIBRARY_SCHEMA_VERSION,
  clipKey,
  loadClipLibrary,
  normalizeClipRequest,
  parseClipLibrary,
  type ClipEntry,
  type ClipOrigin,
  type NormalizedClipRequest,
} from '../../src/assets/video-clips';
import { assertVideoSpec, serializeVideoSpec, type ClipMedia } from '../../src/spec/video-spec';

type Json = Record<string, any>;

const ROOT = resolve(import.meta.dirname, '..', '..');
const OUTPUT_DIR = join(ROOT, 'src', 'content', 'clips');
const specPath = (projectId: string) => join(ROOT, 'src', 'spec', 'fixtures', `${projectId}.videospec.json`);
const repoPath = (absolute: string) => absolute.slice(ROOT.length + 1);

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: { footage: { type: 'string' }, license: { type: 'string' }, generated: { type: 'string' } },
});
const [projectId, slotId, file] = positionals;
if (!projectId || (slotId && !file) || positionals.length > 3) {
  console.error('usage: bun scripts/clips/add.ts <project id> [<slot> <file> (--footage <source> --license <licence> | --generated <provenance.json>)]');
  process.exit(2);
}

const manifest = loadAssetRequests(projectId) as Json | undefined;
if (!manifest) throw new Error(`${projectId} has no request manifest at ${repoPath(assetRequestsPath(projectId))}`);
const clipRequests = new Map<string, NormalizedClipRequest>();
for (const [id, entry] of Object.entries(manifest.slots as Json)) {
  if (entry && typeof entry === 'object' && 'clip' in entry) clipRequests.set(id, normalizeClipRequest(entry.clip));
}

const library = new Map(loadClipLibrary().entries);

const run = (command: string, args: string[]) => execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** Conforms `input` to the request's normalized profile; returns the MP4 path. */
function conform(input: string, request: NormalizedClipRequest, directory: string): string {
  const { width, height, fps, durationInFrames } = expectedClipProfile(request);
  const output = join(directory, 'clip.mp4');
  // Pinned codec settings and bit-exact flags keep the bytes stable for one input and ffmpeg build.
  run('ffmpeg', [
    '-nostdin', '-y', '-v', 'error', '-i', input,
    '-map', '0:v:0', '-map', '0:a:0?',
    '-vf', `fps=${fps},scale=${width}:${height}:force_original_aspect_ratio=increase:flags=lanczos,crop=${width}:${height},setsar=1`,
    '-frames:v', String(durationInFrames), '-t', String(request.seconds),
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-threads', '1',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2',
    '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact', '-flags:a', '+bitexact',
    '-movflags', '+faststart', output,
  ]);
  return output;
}

/** The clip's measured facts: decoded video frames, frame size and rate, and whether it has sound. */
function probe(path: string): ClipMedia {
  const report = JSON.parse(
    run('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,width,height,r_frame_rate,nb_read_frames', '-of', 'json', path]),
  ) as { streams: Json[] };
  const video = report.streams.find((stream) => stream.codec_type === 'video');
  if (!video) throw new Error(`${path} has no video stream`);
  const [numerator, denominator] = String(video.r_frame_rate).split('/').map(Number);
  const fps = numerator / (denominator || 1);
  if (!Number.isInteger(fps)) throw new Error(`${path} runs at a fractional ${video.r_frame_rate} fps`);
  return {
    width: Number(video.width),
    height: Number(video.height),
    fps,
    durationInFrames: Number(video.nb_read_frames),
    hasAudio: report.streams.some((stream) => stream.codec_type === 'audio'),
  };
}

function originFor(request: NormalizedClipRequest, key: string): ClipOrigin {
  if (options.generated !== undefined) {
    if (options.footage !== undefined || options.license !== undefined) throw new Error('--generated excludes --footage and --license');
    const provenance = JSON.parse(readFileSync(resolve(options.generated), 'utf8')) as Json;
    const style = motionStyle(request.style)!;
    return {
      kind: 'generated',
      operation: { ...style.operation },
      provider: provenance.provider,
      model: provenance.model ?? style.model,
      parameters: provenance.parameters ?? clipGenerationRequest(request, key).parameters,
      ...(provenance.receipt ? { receipt: provenance.receipt } : {}),
    };
  }
  if (!options.footage || !options.license) throw new Error('name the origin: --footage <source> --license <licence>, or --generated <provenance.json>');
  return { kind: 'footage', source: options.footage, license: options.license };
}

function writeLibrary() {
  const entries: Json = {};
  for (const key of [...library.keys()].sort()) {
    const { request, file: path, output, media, origin } = library.get(key)!;
    entries[key] = { request, file: path, output, media, origin };
  }
  const document = { schema: CLIP_LIBRARY_SCHEMA, schemaVersion: CLIP_LIBRARY_SCHEMA_VERSION, entries };
  parseClipLibrary(document); // Fails closed on a clip that does not fit its request.
  writeFileSync(CLIP_LIBRARY_PATH, `${JSON.stringify(document, null, 2)}\n`);
}

if (slotId) {
  const request = clipRequests.get(slotId);
  if (!request) throw new Error(`${projectId}: slot "${slotId}" has no clip request`);
  const key = clipKey(request);
  const scratch = mkdtempSync(join(tmpdir(), 'iv-clip-'));
  try {
    const conformed = conform(resolve(file), request, scratch);
    const media = probe(conformed);
    const bytes = readFileSync(conformed);
    mkdirSync(OUTPUT_DIR, { recursive: true });
    const target = join(OUTPUT_DIR, `${key}.mp4`);
    const entry: ClipEntry = {
      key,
      request,
      file: repoPath(target),
      output: { mediaType: 'video/mp4', sha256: createHash('sha256').update(bytes).digest('hex'), byteLength: bytes.length },
      media,
      origin: originFor(request, key),
    };
    library.set(key, entry);
    writeLibrary();
    writeFileSync(target, bytes);
    console.log(`normalized ${key.slice(0, 12)} (${media.width}x${media.height}, ${media.durationInFrames} frames at ${media.fps} fps) for ${projectId}/${slotId}`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

const spec = JSON.parse(readFileSync(specPath(projectId), 'utf8')) as Json;
for (const [id, request] of clipRequests) {
  const entry = library.get(clipKey(request));
  if (!entry) {
    console.log(`skipping ${projectId}/${id}: no library entry yet`);
    continue;
  }
  const slot = (spec.assets as Json[]).find((candidate) => candidate.id === id);
  if (!slot) throw new Error(`${projectId}: the spec has no slot "${id}"`);
  slot.asset = { schemaVersion: 1, kind: 'video', ...entry.output, metadata: { ...entry.media } };
}
writeFileSync(specPath(projectId), serializeVideoSpec(assertVideoSpec(spec)));
console.log(`locked ${repoPath(specPath(projectId))}`);
