// Local, explicit step that adds a Flat Stories character animation to the character library (#20).
// NOT part of build, verify or CI: those only verify library files against the VideoSpec locks.
// No GPU, model or network.
//
//   bun scripts/characters/add.ts <character>/<animation> --fps <n> [--hold] [--crop x,y,w,h] [--columns n] \
//     --repository <owner/name> --commit <sha> --document "<document name>" --license <licence> <frame.svg>…
//   bun scripts/characters/add.ts --lock <project id>
//
// The frames are Flat Stories static SVG exports (the editor's Export SVG of the sampled clip at
// each playhead time, or the same exporter called on `sampleAnimation`), given in playback order and
// sampled at `--fps` cells per second. They are validated against the exporter's supported subset
// (src/assets/flat-stories-export.ts) and packed into one SVG sheet; an unsupported feature fails
// here and names the file. `--crop` frames the character inside the document (default: the whole
// document); `--hold` holds the last frame instead of looping. The sheet is written to
// src/content/characters/<character>-<animation>.svg and recorded with its facts and its Flat Stories
// origin.
//
// `--lock` locks every character slot of the project's spec to its library entry (AssetRef with the
// sheet facts as metadata).
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import {
  CHARACTER_LIBRARY_PATH,
  CHARACTER_LIBRARY_SCHEMA,
  CHARACTER_LIBRARY_SCHEMA_VERSION,
  CHARACTER_MEDIA_TYPE,
  characterRequestKey,
  loadCharacterLibrary,
  parseCharacterLibrary,
  type CharacterEntry,
} from '../../src/assets/characters';
import { packCharacterSheet, type SheetCrop } from '../../src/assets/flat-stories-export';
import { assetRequestsPath, loadAssetRequests } from '../../src/assets/materialize';
import { assertVideoSpec, serializeVideoSpec } from '../../src/spec/video-spec';

type Json = Record<string, any>;

const ROOT = resolve(import.meta.dirname, '..', '..');
const OUTPUT_DIR = join(ROOT, 'src', 'content', 'characters');
const specPath = (projectId: string) => join(ROOT, 'src', 'spec', 'fixtures', `${projectId}.videospec.json`);
const repoPath = (absolute: string) => absolute.slice(ROOT.length + 1);
const usage = () => {
  console.error(
    'usage: bun scripts/characters/add.ts <character>/<animation> --fps <n> [--hold] [--crop x,y,w,h] [--columns n] --repository <owner/name> --commit <sha> --document <name> --license <licence> <frame.svg>…\n' +
      '       bun scripts/characters/add.ts --lock <project id>',
  );
  process.exit(2);
};

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    lock: { type: 'string' },
    fps: { type: 'string' },
    hold: { type: 'boolean', default: false },
    crop: { type: 'string' },
    columns: { type: 'string' },
    repository: { type: 'string' },
    commit: { type: 'string' },
    document: { type: 'string' },
    license: { type: 'string' },
  },
});

const library = new Map(loadCharacterLibrary().entries);

function writeLibrary() {
  const entries: Json = {};
  for (const key of [...library.keys()].sort()) {
    const { file, output, sheet, origin } = library.get(key)!;
    entries[key] = { file, output, sheet, origin };
  }
  const document = { schema: CHARACTER_LIBRARY_SCHEMA, schemaVersion: CHARACTER_LIBRARY_SCHEMA_VERSION, entries };
  parseCharacterLibrary(document);
  writeFileSync(CHARACTER_LIBRARY_PATH, `${JSON.stringify(document, null, 2)}\n`);
}

function integer(value: string | undefined, what: string): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error(`${what} must be an integer, not ${value}`);
  return parsed;
}

if (options.lock) {
  if (positionals.length) usage();
  const projectId = options.lock;
  const manifest = loadAssetRequests(projectId) as Json | undefined;
  if (!manifest) throw new Error(`${projectId} has no request manifest at ${repoPath(assetRequestsPath(projectId))}`);
  const spec = JSON.parse(readFileSync(specPath(projectId), 'utf8')) as Json;
  for (const [id, request] of Object.entries(manifest.slots as Json)) {
    if (!request || typeof request !== 'object' || !('character' in request)) continue;
    const key = characterRequestKey(request.character);
    const entry = library.get(key);
    if (!entry) throw new Error(`${projectId}/${id}: ${key} is not in the character library`);
    const slot = (spec.assets as Json[]).find((candidate) => candidate.id === id);
    if (!slot) throw new Error(`${projectId}: the spec has no slot "${id}"`);
    slot.asset = { schemaVersion: 1, kind: 'image', ...entry.output, metadata: { ...entry.sheet } };
  }
  writeFileSync(specPath(projectId), serializeVideoSpec(assertVideoSpec(spec)));
  console.log(`locked ${repoPath(specPath(projectId))}`);
} else {
  const [name, ...files] = positionals;
  if (!name || !files.length) usage();
  const key = characterRequestKey(name);
  const fps = integer(options.fps, '--fps');
  if (fps === undefined) throw new Error('name the sampling rate of the frames with --fps');
  const { repository, commit, document, license } = options;
  if (!repository || !commit || !document || !license) throw new Error('name the origin: --repository, --commit, --document and --license');
  let crop: SheetCrop | undefined;
  if (options.crop) {
    const parts = options.crop.split(',').map(Number);
    if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) throw new Error(`--crop is x,y,width,height, not ${options.crop}`);
    crop = { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
  }
  const frames = files.map((file) => ({ name: basename(file), svg: readFileSync(resolve(file), 'utf8') }));
  const { svg, sheet } = packCharacterSheet(frames, { fps, loop: !options.hold, crop, columns: integer(options.columns, '--columns') });
  const bytes = Buffer.from(svg, 'utf8');
  mkdirSync(OUTPUT_DIR, { recursive: true });
  const target = join(OUTPUT_DIR, `${key.replace('/', '-')}.svg`);
  const entry: CharacterEntry = {
    key,
    file: repoPath(target),
    output: { mediaType: CHARACTER_MEDIA_TYPE, sha256: createHash('sha256').update(bytes).digest('hex'), byteLength: bytes.length },
    sheet,
    origin: { kind: 'flat-stories', repository, commit, document, animation: key.split('/')[1], license },
  };
  library.set(key, entry);
  writeLibrary();
  writeFileSync(target, bytes);
  console.log(`added ${key}: ${sheet.frames} frames of ${sheet.frameWidth}x${sheet.frameHeight} at ${sheet.fps} fps (${bytes.length} bytes)`);
}
