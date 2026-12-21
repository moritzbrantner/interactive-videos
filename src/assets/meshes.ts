// Reusable resolved meshes for 3D shots (#21). A project asks for a mesh by name in its sidecar
// asset-request manifest:
//
//   "amphora": { "mesh": "amphora" }
//
// The mesh library, `src/content/meshes/library.json`, maps a name to a checked-in
// `three-d-mesh-json-v1` document (the renderer-neutral position/index envelope the installed
// `MeshScene` primitive draws), its geometry (`geometry`, the slot's AssetRef metadata) and its
// origin: which repository resolved the mesh (asset-tooling, 3d-lab or video-to-3d), at which
// commit, from which source and in which format, before the explicit adapter (mesh-adapters.ts)
// turned it into the envelope. Any number of projects name the same entry and share one
// content-addressed asset. Materialization only reads the library and verifies bytes and geometry
// against the slot lock; adapting happens in the explicit step scripts/meshes/add.ts.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { normalizeThreeDMeshDocument } from '../lib/remotion/media-contracts';
import { MESH_MEDIA_TYPE, meshGeometryOf, type MeshGeometry } from '../spec/video-spec';

const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The library file; entries' `file`s are repository-relative. */
export const MESH_LIBRARY_PATH = join(REPOSITORY_ROOT, 'src', 'content', 'meshes', 'library.json');
export const MESH_LIBRARY_SCHEMA = 'interactive-videos/mesh-library';
export const MESH_LIBRARY_SCHEMA_VERSION = 1;

/** A mesh name, lowercase. */
export const MESH_KEY = /^[a-z0-9][a-z0-9-]*$/;

/** Repositories a resolved mesh may come from, and the formats each one hands over. */
export const MESH_ORIGINS = {
  'asset-tooling': ['three-d-mesh-json', 'obj', 'glb'],
  '3d-lab': ['three-d-mesh-json'],
  'video-to-3d': ['glb'],
} as const;
export type MeshOriginKind = keyof typeof MESH_ORIGINS;
export type MeshSourceFormat = (typeof MESH_ORIGINS)[MeshOriginKind][number];

export type MeshOrigin = {
  kind: MeshOriginKind;
  /** The repository, `owner/name`. */
  repository: string;
  /** The commit that resolved the mesh. */
  commit: string;
  /** What was resolved: an operation and its parameters, an export or a reconstruction. */
  source: string;
  /** The format the adapter read. */
  format: MeshSourceFormat;
  license: string;
};

export type MeshEntry = {
  key: string;
  file: string;
  output: { mediaType: string; sha256: string; byteLength: number };
  geometry: MeshGeometry;
  origin: MeshOrigin;
};

export type MeshLibrary = { entries: ReadonlyMap<string, MeshEntry> };

type Json = Record<string, unknown>;

const isPlainObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;

const SHA256 = /^[0-9a-f]{64}$/;
const COMMIT = /^[0-9a-f]{40}$/;
const REPOSITORY = /^[\w.-]+\/[\w.-]+$/;

/** Validates a mesh request (the manifest value): a library key. */
export function meshRequestKey(value: unknown): string {
  if (typeof value !== 'string' || !MESH_KEY.test(value)) {
    throw new Error(`a mesh request names a mesh in lowercase letters, digits and "-", not ${JSON.stringify(value)}`);
  }
  return value;
}

/** Whether `format` is one `kind` hands over; the adapters are only defined for these pairs. */
export function meshOriginAccepts(kind: string, format: string): kind is MeshOriginKind {
  return Object.hasOwn(MESH_ORIGINS, kind) && (MESH_ORIGINS[kind as MeshOriginKind] as readonly string[]).includes(format);
}

function parseOrigin(value: unknown, where: string): MeshOrigin {
  if (!isPlainObject(value) || typeof value.kind !== 'string' || !Object.hasOwn(MESH_ORIGINS, value.kind)) {
    throw new Error(`${where}: "origin.kind" must be one of ${Object.keys(MESH_ORIGINS).join(', ')}`);
  }
  const fields = ['kind', 'repository', 'commit', 'source', 'format', 'license'];
  const extra = Object.keys(value).filter((key) => !fields.includes(key));
  if (extra.length) throw new Error(`${where}: the origin has unknown fields ${extra.join(', ')}`);
  const { kind, repository, commit, source, format, license } = value;
  if (typeof format !== 'string' || !meshOriginAccepts(kind, format)) {
    throw new Error(`${where}: ${kind} hands over ${MESH_ORIGINS[kind as MeshOriginKind].join(', ')}, not ${JSON.stringify(format)}`);
  }
  if (typeof repository !== 'string' || !REPOSITORY.test(repository)) throw new Error(`${where}: "origin.repository" must be owner/name`);
  if (typeof commit !== 'string' || !COMMIT.test(commit)) throw new Error(`${where}: "origin.commit" must be a full commit hash`);
  for (const [field, text] of Object.entries({ source, license })) {
    if (typeof text !== 'string' || text.trim() === '') throw new Error(`${where}: "origin.${field}" must be non-empty text`);
  }
  return { kind, repository, commit, source: source as string, format: format as MeshSourceFormat, license: license as string };
}

/** Validates a parsed library document. */
export function parseMeshLibrary(document: unknown): MeshLibrary {
  if (!isPlainObject(document)) throw new Error('the mesh library must be a JSON object');
  if (document.schema !== MESH_LIBRARY_SCHEMA || document.schemaVersion !== MESH_LIBRARY_SCHEMA_VERSION) {
    throw new Error(`the mesh library must be ${MESH_LIBRARY_SCHEMA} schemaVersion ${MESH_LIBRARY_SCHEMA_VERSION}`);
  }
  if (!isPlainObject(document.entries)) throw new Error('the mesh library needs an "entries" object');
  const entries = new Map<string, MeshEntry>();
  for (const [key, raw] of Object.entries(document.entries)) {
    const where = `mesh ${key}`;
    if (!MESH_KEY.test(key)) throw new Error(`${where}: keys are lowercase letters, digits and "-"`);
    if (!isPlainObject(raw)) throw new Error(`${where}: an entry must be an object`);
    const extra = Object.keys(raw).filter((field) => !['file', 'output', 'geometry', 'origin'].includes(field));
    if (extra.length > 0) throw new Error(`${where}: unknown fields ${extra.join(', ')}`);
    if (typeof raw.file !== 'string' || raw.file === '') throw new Error(`${where}: "file" must be a repository-relative path`);
    const output = raw.output;
    if (
      !isPlainObject(output) ||
      output.mediaType !== MESH_MEDIA_TYPE ||
      typeof output.sha256 !== 'string' ||
      !SHA256.test(output.sha256) ||
      !Number.isSafeInteger(output.byteLength) ||
      (output.byteLength as number) <= 0
    ) {
      throw new Error(`${where}: "output" needs mediaType ${MESH_MEDIA_TYPE}, a sha256 digest and a byteLength`);
    }
    const geometry = isPlainObject(raw.geometry)
      ? meshGeometryOf({ schemaVersion: 1, kind: 'mesh', mediaType: MESH_MEDIA_TYPE, sha256: output.sha256, byteLength: output.byteLength as number, metadata: raw.geometry })
      : null;
    if (!geometry) throw new Error(`${where}: "geometry" must be { vertices, triangles }`);
    entries.set(key, {
      key,
      file: raw.file,
      output: { mediaType: MESH_MEDIA_TYPE, sha256: output.sha256, byteLength: output.byteLength as number },
      geometry,
      origin: parseOrigin(raw.origin, where),
    });
  }
  return { entries };
}

/** Reads the checked-in library; an absent file is an empty library. */
export function loadMeshLibrary(path = MESH_LIBRARY_PATH): MeshLibrary {
  if (!existsSync(path)) return { entries: new Map() };
  return parseMeshLibrary(JSON.parse(readFileSync(path, 'utf8')));
}

/** The generated `src/content/meshes/documents.ts` the format draws from. */
export const MESH_DOCUMENTS_PATH = join(REPOSITORY_ROOT, 'src', 'content', 'meshes', 'documents.ts');

/**
 * The source of `documents.ts`: every library file imported and keyed by its sha256, so the app
 * and render bundles carry the envelopes (Vite and webpack both import JSON) and a format reads a
 * locked mesh without loading anything at render time.
 */
export function meshDocumentsModule(library: MeshLibrary): string {
  const entries = [...library.entries.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
  const name = (key: string) => `mesh_${key.replace(/-/g, '_')}`;
  const file = (entry: MeshEntry) => `./${entry.file.split('/').at(-1)}`;
  return [
    '// Generated by scripts/meshes/add.ts from library.json: do not edit.',
    '// The mesh envelopes of the mesh library (#21), bundled with the app and the render bundle and',
    '// keyed by the sha256 of their file, so a format draws a locked mesh without loading anything.',
    ...entries.map((entry) => `import ${name(entry.key)} from '${file(entry)}' with { type: 'json' };`),
    '',
    'export const MESH_DOCUMENTS: Readonly<Record<string, unknown>> = {',
    ...entries.map((entry) => `  '${entry.output.sha256}': ${name(entry.key)},`),
    '};',
    '',
  ].join('\n');
}

/**
 * The geometry of `three-d-mesh-json-v1` bytes, or an error naming what is wrong: not the
 * envelope, out-of-range indices, or no triangle at all. Materialization measures the library file
 * with it, so geometry the renderer cannot draw fails before any render.
 */
export function measureMeshDocument(bytes: Uint8Array): MeshGeometry {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (error) {
    throw new Error(`not a JSON mesh document: ${(error as Error).message}`);
  }
  const document = normalizeThreeDMeshDocument(parsed);
  const triangles = document.indices.length / 3;
  if (triangles === 0) throw new Error('the mesh has no triangles');
  return { vertices: document.vertices.length, triangles };
}
