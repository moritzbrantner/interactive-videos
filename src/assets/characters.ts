// Reusable Flat Stories characters (#20). A project asks for a character animation by name in its
// sidecar asset-request manifest:
//
//   "nova": { "character": "nova/hello" }
//
// The character library, `src/content/characters/library.json`, maps `<character>/<animation>` to
// a checked-in character sheet (flat-stories-export.ts: exported Flat Stories frames packed into
// one SVG), its facts (`sheet`, the slot's AssetRef metadata) and its origin: the Flat Stories
// repository and commit, the document and the animation clip the frames were exported from. Any
// number of projects name the same entry and therefore share one content-addressed asset.
// Materialization only reads the library and verifies bytes and facts against the slot lock; the
// sheet is made in the explicit step scripts/characters/add.ts.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { characterSheetOf, type CharacterSheet } from '../spec/video-spec';

const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The library file; entries' `file`s are repository-relative. */
export const CHARACTER_LIBRARY_PATH = join(REPOSITORY_ROOT, 'src', 'content', 'characters', 'library.json');
export const CHARACTER_LIBRARY_SCHEMA = 'interactive-videos/character-library';
export const CHARACTER_LIBRARY_SCHEMA_VERSION = 1;
export const CHARACTER_MEDIA_TYPE = 'image/svg+xml';

/** `<character>/<animation>`, lowercase. */
export const CHARACTER_KEY = /^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/;

export type CharacterOrigin = {
  kind: 'flat-stories';
  /** The Flat Stories repository, `owner/name`. */
  repository: string;
  /** The commit whose exporter wrote the frames. */
  commit: string;
  /** The exported document. */
  document: string;
  /** The animation clip the frames sample. */
  animation: string;
  license: string;
};

export type CharacterEntry = {
  key: string;
  file: string;
  output: { mediaType: string; sha256: string; byteLength: number };
  sheet: CharacterSheet;
  origin: CharacterOrigin;
};

export type CharacterLibrary = { entries: ReadonlyMap<string, CharacterEntry> };

type Json = Record<string, unknown>;

const isPlainObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;

const SHA256 = /^[0-9a-f]{64}$/;
const COMMIT = /^[0-9a-f]{40}$/;
const REPOSITORY = /^[\w.-]+\/[\w.-]+$/;

/** Validates a character request (the manifest value): a library key. */
export function characterRequestKey(value: unknown): string {
  if (typeof value !== 'string' || !CHARACTER_KEY.test(value)) {
    throw new Error(`a character request names "<character>/<animation>" in lowercase letters, digits and "-", not ${JSON.stringify(value)}`);
  }
  return value;
}

function parseOrigin(value: unknown, where: string): CharacterOrigin {
  if (!isPlainObject(value) || value.kind !== 'flat-stories') throw new Error(`${where}: "origin.kind" must be "flat-stories"`);
  const fields = ['kind', 'repository', 'commit', 'document', 'animation', 'license'];
  const extra = Object.keys(value).filter((key) => !fields.includes(key));
  if (extra.length) throw new Error(`${where}: the origin has unknown fields ${extra.join(', ')}`);
  const { repository, commit, document, animation, license } = value;
  if (typeof repository !== 'string' || !REPOSITORY.test(repository)) throw new Error(`${where}: "origin.repository" must be owner/name`);
  if (typeof commit !== 'string' || !COMMIT.test(commit)) throw new Error(`${where}: "origin.commit" must be a full commit hash`);
  for (const [field, text] of Object.entries({ document, animation, license })) {
    if (typeof text !== 'string' || text.trim() === '') throw new Error(`${where}: "origin.${field}" must be non-empty text`);
  }
  return { kind: 'flat-stories', repository, commit, document: document as string, animation: animation as string, license: license as string };
}

/** Validates a parsed library document. */
export function parseCharacterLibrary(document: unknown): CharacterLibrary {
  if (!isPlainObject(document)) throw new Error('the character library must be a JSON object');
  if (document.schema !== CHARACTER_LIBRARY_SCHEMA || document.schemaVersion !== CHARACTER_LIBRARY_SCHEMA_VERSION) {
    throw new Error(`the character library must be ${CHARACTER_LIBRARY_SCHEMA} schemaVersion ${CHARACTER_LIBRARY_SCHEMA_VERSION}`);
  }
  if (!isPlainObject(document.entries)) throw new Error('the character library needs an "entries" object');
  const entries = new Map<string, CharacterEntry>();
  for (const [key, raw] of Object.entries(document.entries)) {
    const where = `character ${key}`;
    if (!CHARACTER_KEY.test(key)) throw new Error(`${where}: keys are "<character>/<animation>" in lowercase letters, digits and "-"`);
    if (!isPlainObject(raw)) throw new Error(`${where}: an entry must be an object`);
    const extra = Object.keys(raw).filter((field) => !['file', 'output', 'sheet', 'origin'].includes(field));
    if (extra.length > 0) throw new Error(`${where}: unknown fields ${extra.join(', ')}`);
    if (typeof raw.file !== 'string' || raw.file === '') throw new Error(`${where}: "file" must be a repository-relative path`);
    const output = raw.output;
    if (
      !isPlainObject(output) ||
      output.mediaType !== CHARACTER_MEDIA_TYPE ||
      typeof output.sha256 !== 'string' ||
      !SHA256.test(output.sha256) ||
      !Number.isSafeInteger(output.byteLength) ||
      (output.byteLength as number) <= 0
    ) {
      throw new Error(`${where}: "output" needs mediaType ${CHARACTER_MEDIA_TYPE}, a sha256 digest and a byteLength`);
    }
    const sheet = isPlainObject(raw.sheet) ? characterSheetOf({ schemaVersion: 1, kind: 'image', mediaType: CHARACTER_MEDIA_TYPE, sha256: output.sha256, byteLength: output.byteLength as number, metadata: raw.sheet }) : null;
    if (!sheet) throw new Error(`${where}: "sheet" must be { frameWidth, frameHeight, frames, columns, fps, loop }`);
    entries.set(key, {
      key,
      file: raw.file,
      output: { mediaType: CHARACTER_MEDIA_TYPE, sha256: output.sha256, byteLength: output.byteLength as number },
      sheet,
      origin: parseOrigin(raw.origin, where),
    });
  }
  return { entries };
}

/** Reads the checked-in library; an absent file is an empty library. */
export function loadCharacterLibrary(path = CHARACTER_LIBRARY_PATH): CharacterLibrary {
  if (!existsSync(path)) return { entries: new Map() };
  return parseCharacterLibrary(JSON.parse(readFileSync(path, 'utf8')));
}
