// Generated video clips as bounded scene inserts (#19). A project asks for a short clip with a
// small semantic request in its sidecar asset-request manifest:
//
//   "harbour": { "clip": { "style": "moenarch-motion@1", "subject": "…", "aspect": "4:5", "seconds": 3 } }
//
// The request names a motion style (motion-styles.ts) instead of carrying prompts, and is
// normalized and keyed by the SHA-256 of its canonical JSON, like an illustration request.
//
// The clip library, `src/content/clips/library.json`, maps a key to a checked-in, *normalized*
// clip (Git LFS): conformed to the style's frame size and rate and to exactly the requested length
// (scripts/clips/add.ts), with its measured facts (`media`) and its origin: `generated` (the
// provider-neutral operation, provider, model, parameters and receipt) or `footage` (authored or
// source footage, with its source and licence). A pre-generated clip, a generated clip and footage
// fill the same slot, so swapping one for another never touches scene code. Materialization only
// reads the library and verifies bytes and facts against the slot lock; it never generates.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ClipMedia } from '../spec/video-spec';
import { expectedClipProfile, motionStyle } from './motion-styles';

const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The library file; entries' `file`s are repository-relative. */
export const CLIP_LIBRARY_PATH = join(REPOSITORY_ROOT, 'src', 'content', 'clips', 'library.json');
export const CLIP_LIBRARY_SCHEMA = 'interactive-videos/clip-library';
export const CLIP_LIBRARY_SCHEMA_VERSION = 1;

export const CLIP_ASPECTS = ['9:16', '4:5', '1:1', '16:9'] as const;
export type ClipAspect = (typeof CLIP_ASPECTS)[number];
/** Containers the browser Player and the headless renderer both decode. */
export const CLIP_MEDIA_TYPES = ['video/mp4', 'video/webm'] as const;

/** Bounds that keep requests short: a subject and a few constraints, never a prompt essay. */
export const CLIP_LIMITS = { subject: 200, constraint: 80, constraints: 6 } as const;

export type NormalizedClipRequest = {
  /** A motion style, `id@version`. */
  style: string;
  subject: string;
  aspect: ClipAspect;
  /** Whole seconds, 1 to the style's `maxSeconds`. */
  seconds: number;
  /** Content constraints, deduplicated and sorted. */
  constraints: string[];
};

export type ClipOrigin =
  | {
      kind: 'generated';
      operation: { id: string; version: string };
      provider: string;
      model: string;
      /** The resolved operation parameters the clip was generated with. */
      parameters: Record<string, unknown>;
      /** The operation's receipt (observations), as recorded by the generation step. */
      receipt?: Record<string, unknown>;
    }
  | { kind: 'footage'; source: string; license: string };

export type ClipEntry = {
  key: string;
  request: NormalizedClipRequest;
  /** Repository-relative path of the checked-in, normalized bytes. */
  file: string;
  output: { mediaType: string; sha256: string; byteLength: number };
  /** The normalized clip's measured facts; also the slot lock's AssetRef metadata. */
  media: ClipMedia;
  origin: ClipOrigin;
};

export type ClipLibrary = { entries: ReadonlyMap<string, ClipEntry> };

type Json = Record<string, unknown>;

const isPlainObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;

const STYLE_REF = /^[a-z0-9][a-z0-9-]*@[1-9][0-9]*$/;
const SHA256 = /^[0-9a-f]{64}$/;

const clean = (text: string) => text.normalize('NFC').replace(/\s+/g, ' ').trim();

/**
 * Validates and normalizes a clip request, including that its motion style exists and allows its
 * length. Throws a message naming the problem; the caller adds the slot.
 */
export function normalizeClipRequest(value: unknown): NormalizedClipRequest {
  if (!isPlainObject(value)) throw new Error('a clip request must be an object');
  const extra = Object.keys(value).filter((key) => !['style', 'subject', 'aspect', 'seconds', 'constraints'].includes(key));
  if (extra.length > 0) throw new Error(`a clip request has unknown fields ${extra.join(', ')}`);
  if (typeof value.style !== 'string' || !STYLE_REF.test(value.style)) throw new Error('"style" must name a motion style as id@version');
  const style = motionStyle(value.style);
  if (!style) throw new Error(`unknown motion style "${value.style}"`);
  if (typeof value.subject !== 'string' || clean(value.subject) === '') throw new Error('"subject" must be non-empty text');
  const subject = clean(value.subject);
  if (subject.length > CLIP_LIMITS.subject) throw new Error(`"subject" is longer than ${CLIP_LIMITS.subject} characters`);
  if (typeof value.aspect !== 'string' || !(CLIP_ASPECTS as readonly string[]).includes(value.aspect)) {
    throw new Error(`"aspect" must be one of ${CLIP_ASPECTS.join(', ')}, not ${JSON.stringify(value.aspect)}`);
  }
  if (!Number.isSafeInteger(value.seconds) || (value.seconds as number) < 1 || (value.seconds as number) > style.maxSeconds) {
    throw new Error(`"seconds" must be a whole number from 1 to ${style.maxSeconds}`);
  }
  const rawConstraints = value.constraints ?? [];
  if (!Array.isArray(rawConstraints) || rawConstraints.some((item) => typeof item !== 'string' || clean(item) === '')) {
    throw new Error('"constraints" must be a list of non-empty texts');
  }
  const constraints = [...new Set((rawConstraints as string[]).map(clean))].sort();
  if (constraints.length > CLIP_LIMITS.constraints) throw new Error(`at most ${CLIP_LIMITS.constraints} constraints`);
  const long = constraints.find((item) => item.length > CLIP_LIMITS.constraint);
  if (long) throw new Error(`constraint "${long}" is longer than ${CLIP_LIMITS.constraint} characters`);
  return { style: value.style, subject, aspect: value.aspect as ClipAspect, seconds: value.seconds as number, constraints };
}

/** The request's key: SHA-256 of its canonical JSON (fixed key order). */
export function clipKey(request: NormalizedClipRequest): string {
  const { style, subject, aspect, seconds, constraints } = request;
  return createHash('sha256').update(JSON.stringify({ style, subject, aspect, seconds, constraints })).digest('hex');
}

/**
 * Why a clip's media type and measured facts do not fit its request, or null when they do. A clip
 * fits when it is exactly its style's normalized profile: frame size for the aspect, frame rate,
 * and the requested length in frames.
 */
export function clipMismatch(request: NormalizedClipRequest, mediaType: string, media: ClipMedia): string | null {
  if (!(CLIP_MEDIA_TYPES as readonly string[]).includes(mediaType)) return `media type "${mediaType}" is not one of ${CLIP_MEDIA_TYPES.join(', ')}`;
  const expected = expectedClipProfile(request);
  const problems: string[] = [];
  if (media.width !== expected.width || media.height !== expected.height) {
    problems.push(`${media.width}x${media.height} is not ${expected.width}x${expected.height} (${request.aspect})`);
  }
  if (media.fps !== expected.fps) problems.push(`${media.fps} fps is not ${expected.fps} fps`);
  if (media.durationInFrames !== expected.durationInFrames) {
    problems.push(`${media.durationInFrames} frames is not ${expected.durationInFrames} (${request.seconds} s)`);
  }
  return problems.length > 0 ? problems.join('; ') : null;
}

function parseMedia(value: unknown, where: string): ClipMedia {
  if (!isPlainObject(value)) throw new Error(`${where}: "media" must be an object`);
  const extra = Object.keys(value).filter((key) => !['width', 'height', 'fps', 'durationInFrames', 'hasAudio'].includes(key));
  if (extra.length > 0) throw new Error(`${where}: "media" has unknown fields ${extra.join(', ')}`);
  const { width, height, fps, durationInFrames, hasAudio } = value;
  const positive = (field: unknown): field is number => Number.isSafeInteger(field) && (field as number) > 0;
  if (!positive(width) || !positive(height) || !positive(fps) || !positive(durationInFrames) || typeof hasAudio !== 'boolean') {
    throw new Error(`${where}: "media" needs positive integer width, height, fps and durationInFrames and a boolean hasAudio`);
  }
  return { width, height, fps, durationInFrames, hasAudio };
}

function parseOrigin(value: unknown, where: string): ClipOrigin {
  if (!isPlainObject(value)) throw new Error(`${where}: "origin" must be an object`);
  if (value.kind === 'footage') {
    if (typeof value.source !== 'string' || value.source === '' || typeof value.license !== 'string' || value.license === '') {
      throw new Error(`${where}: a footage origin needs "source" and "license"`);
    }
    if (Object.keys(value).length !== 3) throw new Error(`${where}: a footage origin has only kind, source and license`);
    return { kind: 'footage', source: value.source, license: value.license };
  }
  if (value.kind === 'generated') {
    const { operation, provider, model, parameters, receipt } = value;
    if (!isPlainObject(operation) || typeof operation.id !== 'string' || typeof operation.version !== 'string') {
      throw new Error(`${where}: a generated origin needs "operation": { "id", "version" }`);
    }
    if (typeof provider !== 'string' || provider === '' || typeof model !== 'string' || model === '' || !isPlainObject(parameters)) {
      throw new Error(`${where}: a generated origin needs "provider", "model" and "parameters"`);
    }
    if (receipt !== undefined && !isPlainObject(receipt)) throw new Error(`${where}: "receipt" must be an object`);
    return {
      kind: 'generated',
      operation: { id: operation.id, version: operation.version },
      provider,
      model,
      parameters,
      ...(receipt ? { receipt } : {}),
    };
  }
  throw new Error(`${where}: "origin.kind" must be "generated" or "footage"`);
}

/**
 * Validates a parsed library document. Every entry's request must normalize to its own key, and its
 * recorded clip must be the normalized profile the request asks for.
 */
export function parseClipLibrary(document: unknown): ClipLibrary {
  if (!isPlainObject(document)) throw new Error('the clip library must be a JSON object');
  if (document.schema !== CLIP_LIBRARY_SCHEMA || document.schemaVersion !== CLIP_LIBRARY_SCHEMA_VERSION) {
    throw new Error(`the clip library must be ${CLIP_LIBRARY_SCHEMA} schemaVersion ${CLIP_LIBRARY_SCHEMA_VERSION}`);
  }
  if (!isPlainObject(document.entries)) throw new Error('the clip library needs an "entries" object');
  const entries = new Map<string, ClipEntry>();
  for (const [key, raw] of Object.entries(document.entries)) {
    const where = `clip ${key}`;
    if (!isPlainObject(raw)) throw new Error(`${where}: an entry must be an object`);
    const extra = Object.keys(raw).filter((field) => !['request', 'file', 'output', 'media', 'origin'].includes(field));
    if (extra.length > 0) throw new Error(`${where}: unknown fields ${extra.join(', ')}`);
    let request: NormalizedClipRequest;
    try {
      request = normalizeClipRequest(raw.request);
    } catch (error) {
      throw new Error(`${where}: ${(error as Error).message}`);
    }
    if (clipKey(request) !== key) throw new Error(`${where}: the request's key is ${clipKey(request)}, not the entry key`);
    if (typeof raw.file !== 'string' || raw.file === '') throw new Error(`${where}: "file" must be a repository-relative path`);
    const output = raw.output;
    if (
      !isPlainObject(output) ||
      typeof output.mediaType !== 'string' ||
      typeof output.sha256 !== 'string' ||
      !SHA256.test(output.sha256) ||
      !Number.isSafeInteger(output.byteLength) ||
      (output.byteLength as number) <= 0
    ) {
      throw new Error(`${where}: "output" needs mediaType, a sha256 digest and a positive byteLength`);
    }
    const media = parseMedia(raw.media, where);
    const mismatch = clipMismatch(request, output.mediaType, media);
    if (mismatch) throw new Error(`${where}: the clip does not fit its request: ${mismatch}`);
    entries.set(key, {
      key,
      request,
      file: raw.file,
      output: { mediaType: output.mediaType, sha256: output.sha256, byteLength: output.byteLength as number },
      media,
      origin: parseOrigin(raw.origin, where),
    });
  }
  return { entries };
}

/** Reads the checked-in library; an absent file is an empty library. */
export function loadClipLibrary(path = CLIP_LIBRARY_PATH): ClipLibrary {
  if (!existsSync(path)) return { entries: new Map() };
  return parseClipLibrary(JSON.parse(readFileSync(path, 'utf8')));
}
