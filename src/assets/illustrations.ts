// Reusable illustration slots (#18). A project asks for an illustration with a small semantic
// request in its sidecar asset-request manifest:
//
//   "hero": { "illustration": { "style": "moenarch-illustration@1", "subject": "…", "role": "hero", "aspect": "9:16" } }
//
// The request names a house style (house-styles.ts) instead of carrying style prose. It is
// normalized (whitespace, defaults, sorted constraints) and keyed by the SHA-256 of its canonical
// JSON, so two projects that ask for the same illustration share one key, one library entry and
// therefore one content-addressed asset.
//
// The illustration library, `src/content/illustrations/library.json`, maps a key to a checked-in
// file (Git LFS) and its origin: `generated` (the operation, provider, model, resolved parameters
// and output of the explicit generation step, scripts/illustrations/generate.ts) or `existing` (an
// asset that satisfies the request without generation, with its source and licence).
// Materialization only reads the library and verifies bytes against the slot lock; it never
// generates.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The library file; entries' `file`s are repository-relative. */
export const ILLUSTRATION_LIBRARY_PATH = join(REPOSITORY_ROOT, 'src', 'content', 'illustrations', 'library.json');
export const ILLUSTRATION_LIBRARY_SCHEMA = 'interactive-videos/illustration-library';
export const ILLUSTRATION_LIBRARY_SCHEMA_VERSION = 1;

export const ILLUSTRATION_ROLES = ['hero', 'inset'] as const;
export type IllustrationRole = (typeof ILLUSTRATION_ROLES)[number];
export const ILLUSTRATION_ASPECTS = ['9:16', '4:5', '1:1', '16:9'] as const;
export type IllustrationAspect = (typeof ILLUSTRATION_ASPECTS)[number];
export const ILLUSTRATION_FRAMINGS = ['close', 'medium', 'wide'] as const;
export type IllustrationFraming = (typeof ILLUSTRATION_FRAMINGS)[number];

/** Bounds that keep requests short: a subject and a few constraints, never a style essay. */
export const ILLUSTRATION_LIMITS = { subject: 200, constraint: 80, constraints: 6 } as const;

export type NormalizedIllustrationRequest = {
  /** A house style, `id@version`. */
  style: string;
  subject: string;
  role: IllustrationRole;
  aspect: IllustrationAspect;
  framing: IllustrationFraming;
  /** Content constraints, deduplicated and sorted. */
  constraints: string[];
};

export type IllustrationOrigin =
  | {
      kind: 'generated';
      operation: { id: string; version: string };
      provider: string;
      model: string;
      /** The resolved operation parameters the output was generated with. */
      parameters: Record<string, unknown>;
      /** The operation's receipt (observations), as recorded by the generation step. */
      receipt?: Record<string, unknown>;
    }
  | { kind: 'existing'; source: string; license: string };

export type IllustrationEntry = {
  key: string;
  request: NormalizedIllustrationRequest;
  /** Repository-relative path of the checked-in bytes. */
  file: string;
  output: { mediaType: string; sha256: string; byteLength: number };
  origin: IllustrationOrigin;
};

export type IllustrationLibrary = { entries: ReadonlyMap<string, IllustrationEntry> };

type Json = Record<string, unknown>;

const isPlainObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;

const STYLE_REF = /^[a-z0-9][a-z0-9-]*@[1-9][0-9]*$/;
const SHA256 = /^[0-9a-f]{64}$/;

const clean = (text: string) => text.normalize('NFC').replace(/\s+/g, ' ').trim();

function oneOf<T extends string>(value: unknown, options: readonly T[], what: string): T {
  if (typeof value !== 'string' || !(options as readonly string[]).includes(value)) {
    throw new Error(`${what} must be one of ${options.join(', ')}, not ${JSON.stringify(value)}`);
  }
  return value as T;
}

/**
 * Validates and normalizes an illustration request. Throws a message naming the problem; the
 * caller adds the slot. Whether the style exists is checked by the caller against the registry.
 */
export function normalizeIllustrationRequest(value: unknown): NormalizedIllustrationRequest {
  if (!isPlainObject(value)) throw new Error('an illustration request must be an object');
  const extra = Object.keys(value).filter((key) => !['style', 'subject', 'role', 'aspect', 'framing', 'constraints'].includes(key));
  if (extra.length > 0) throw new Error(`an illustration request has unknown fields ${extra.join(', ')}`);
  if (typeof value.style !== 'string' || !STYLE_REF.test(value.style)) throw new Error('"style" must name a house style as id@version');
  if (typeof value.subject !== 'string' || clean(value.subject) === '') throw new Error('"subject" must be non-empty text');
  const subject = clean(value.subject);
  if (subject.length > ILLUSTRATION_LIMITS.subject) throw new Error(`"subject" is longer than ${ILLUSTRATION_LIMITS.subject} characters`);
  const rawConstraints = value.constraints ?? [];
  if (!Array.isArray(rawConstraints) || rawConstraints.some((item) => typeof item !== 'string' || clean(item) === '')) {
    throw new Error('"constraints" must be a list of non-empty texts');
  }
  const constraints = [...new Set((rawConstraints as string[]).map(clean))].sort();
  if (constraints.length > ILLUSTRATION_LIMITS.constraints) throw new Error(`at most ${ILLUSTRATION_LIMITS.constraints} constraints`);
  const long = constraints.find((item) => item.length > ILLUSTRATION_LIMITS.constraint);
  if (long) throw new Error(`constraint "${long}" is longer than ${ILLUSTRATION_LIMITS.constraint} characters`);
  return {
    style: value.style,
    subject,
    role: oneOf(value.role, ILLUSTRATION_ROLES, '"role"'),
    aspect: oneOf(value.aspect, ILLUSTRATION_ASPECTS, '"aspect"'),
    framing: value.framing === undefined ? 'medium' : oneOf(value.framing, ILLUSTRATION_FRAMINGS, '"framing"'),
    constraints,
  };
}

/** The request's key: SHA-256 of its canonical JSON (fixed key order). */
export function illustrationKey(request: NormalizedIllustrationRequest): string {
  const { style, subject, role, aspect, framing, constraints } = request;
  return createHash('sha256').update(JSON.stringify({ style, subject, role, aspect, framing, constraints })).digest('hex');
}

function parseOrigin(value: unknown, where: string): IllustrationOrigin {
  if (!isPlainObject(value)) throw new Error(`${where}: "origin" must be an object`);
  if (value.kind === 'existing') {
    if (typeof value.source !== 'string' || value.source === '' || typeof value.license !== 'string' || value.license === '') {
      throw new Error(`${where}: an existing origin needs "source" and "license"`);
    }
    if (Object.keys(value).length !== 3) throw new Error(`${where}: an existing origin has only kind, source and license`);
    return { kind: 'existing', source: value.source, license: value.license };
  }
  if (value.kind === 'generated') {
    const { operation, provider, model, parameters, receipt } = value;
    if (!isPlainObject(operation) || typeof operation.id !== 'string' || typeof operation.version !== 'string') {
      throw new Error(`${where}: a generated origin needs "operation": { "id", "version" }`);
    }
    if (typeof provider !== 'string' || typeof model !== 'string' || !isPlainObject(parameters)) {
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
  throw new Error(`${where}: "origin.kind" must be "generated" or "existing"`);
}

/** Validates a parsed library document. Every entry's request must normalize to its own key. */
export function parseIllustrationLibrary(document: unknown): IllustrationLibrary {
  if (!isPlainObject(document)) throw new Error('the illustration library must be a JSON object');
  if (document.schema !== ILLUSTRATION_LIBRARY_SCHEMA || document.schemaVersion !== ILLUSTRATION_LIBRARY_SCHEMA_VERSION) {
    throw new Error(`the illustration library must be ${ILLUSTRATION_LIBRARY_SCHEMA} schemaVersion ${ILLUSTRATION_LIBRARY_SCHEMA_VERSION}`);
  }
  if (!isPlainObject(document.entries)) throw new Error('the illustration library needs an "entries" object');
  const entries = new Map<string, IllustrationEntry>();
  for (const [key, raw] of Object.entries(document.entries)) {
    const where = `illustration ${key}`;
    if (!isPlainObject(raw)) throw new Error(`${where}: an entry must be an object`);
    const extra = Object.keys(raw).filter((field) => !['request', 'file', 'output', 'origin'].includes(field));
    if (extra.length > 0) throw new Error(`${where}: unknown fields ${extra.join(', ')}`);
    let request: NormalizedIllustrationRequest;
    try {
      request = normalizeIllustrationRequest(raw.request);
    } catch (error) {
      throw new Error(`${where}: ${(error as Error).message}`);
    }
    if (illustrationKey(request) !== key) throw new Error(`${where}: the request's key is ${illustrationKey(request)}, not the entry key`);
    if (typeof raw.file !== 'string' || raw.file === '') throw new Error(`${where}: "file" must be a repository-relative path`);
    const output = raw.output;
    if (
      !isPlainObject(output) ||
      typeof output.mediaType !== 'string' ||
      typeof output.sha256 !== 'string' ||
      !SHA256.test(output.sha256) ||
      !Number.isSafeInteger(output.byteLength) ||
      (output.byteLength as number) < 0
    ) {
      throw new Error(`${where}: "output" needs mediaType, a sha256 digest and a byteLength`);
    }
    entries.set(key, {
      key,
      request,
      file: raw.file,
      output: { mediaType: output.mediaType, sha256: output.sha256, byteLength: output.byteLength as number },
      origin: parseOrigin(raw.origin, where),
    });
  }
  return { entries };
}

/** Reads the checked-in library; an absent file is an empty library. */
export function loadIllustrationLibrary(path = ILLUSTRATION_LIBRARY_PATH): IllustrationLibrary {
  if (!existsSync(path)) return { entries: new Map() };
  return parseIllustrationLibrary(JSON.parse(readFileSync(path, 'utf8')));
}
