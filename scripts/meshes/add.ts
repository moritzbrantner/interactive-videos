// Local, explicit step that adds a resolved mesh to the mesh library (#21).
// NOT part of build, verify or CI: those only verify library files against the VideoSpec locks.
// No GPU, model or network.
//
//   bun scripts/meshes/add.ts <name> --from <asset-tooling|3d-lab|video-to-3d> --format <three-d-mesh-json|obj|glb> \
//     --repository <owner/name> --commit <sha> --source "<what was resolved>" --license <licence> <file>
//   bun scripts/meshes/add.ts --lock <project id>
//
// The file is a mesh its origin already resolved (an asset-tooling operation output, a 3d-lab
// export, a video-to-3d reconstruction). Each origin hands over only the formats listed in
// src/assets/meshes.ts; the explicit adapter for the format (src/assets/mesh-adapters.ts) turns it
// into the `three-d-mesh-json-v1` envelope or fails naming what it cannot read. The envelope is
// written to src/content/meshes/<name>.json and recorded with its geometry and origin.
// Simplify heavy meshes upstream (3d-lab `three-d-lod`, asset-tooling LOD) before adding them: a
// format pack refuses meshes above its triangle budget.
//
// `--lock` locks every mesh slot of the project's spec to its library entry (AssetRef with the
// geometry as metadata).
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { assetRequestsPath, loadAssetRequests } from '../../src/assets/materialize';
import { adaptMesh, serializeMeshDocument } from '../../src/assets/mesh-adapters';
import {
  MESH_DOCUMENTS_PATH,
  MESH_LIBRARY_PATH,
  MESH_LIBRARY_SCHEMA,
  MESH_LIBRARY_SCHEMA_VERSION,
  MESH_ORIGINS,
  loadMeshLibrary,
  measureMeshDocument,
  meshDocumentsModule,
  meshOriginAccepts,
  meshRequestKey,
  parseMeshLibrary,
  type MeshEntry,
  type MeshSourceFormat,
} from '../../src/assets/meshes';
import { assertVideoSpec, MESH_MEDIA_TYPE, serializeVideoSpec } from '../../src/spec/video-spec';

type Json = Record<string, any>;

const ROOT = resolve(import.meta.dirname, '..', '..');
const OUTPUT_DIR = join(ROOT, 'src', 'content', 'meshes');
const specPath = (projectId: string) => join(ROOT, 'src', 'spec', 'fixtures', `${projectId}.videospec.json`);
const repoPath = (absolute: string) => absolute.slice(ROOT.length + 1);
const usage = () => {
  console.error(
    'usage: bun scripts/meshes/add.ts <name> --from <asset-tooling|3d-lab|video-to-3d> --format <three-d-mesh-json|obj|glb> --repository <owner/name> --commit <sha> --source <text> --license <licence> <file>\n' +
      '       bun scripts/meshes/add.ts --lock <project id>',
  );
  process.exit(2);
};

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    lock: { type: 'string' },
    from: { type: 'string' },
    format: { type: 'string' },
    repository: { type: 'string' },
    commit: { type: 'string' },
    source: { type: 'string' },
    license: { type: 'string' },
  },
});

const library = new Map(loadMeshLibrary().entries);

function writeLibrary() {
  const entries: Json = {};
  for (const key of [...library.keys()].sort()) {
    const { file, output, geometry, origin } = library.get(key)!;
    entries[key] = { file, output, geometry, origin };
  }
  const document = { schema: MESH_LIBRARY_SCHEMA, schemaVersion: MESH_LIBRARY_SCHEMA_VERSION, entries };
  writeFileSync(MESH_LIBRARY_PATH, `${JSON.stringify(document, null, 2)}\n`);
  writeFileSync(MESH_DOCUMENTS_PATH, meshDocumentsModule(parseMeshLibrary(document)));
}

if (options.lock) {
  if (positionals.length) usage();
  const projectId = options.lock;
  const manifest = loadAssetRequests(projectId) as Json | undefined;
  if (!manifest) throw new Error(`${projectId} has no request manifest at ${repoPath(assetRequestsPath(projectId))}`);
  const spec = JSON.parse(readFileSync(specPath(projectId), 'utf8')) as Json;
  for (const [id, request] of Object.entries(manifest.slots as Json)) {
    if (!request || typeof request !== 'object' || !('mesh' in request)) continue;
    const key = meshRequestKey(request.mesh);
    const entry = library.get(key);
    if (!entry) throw new Error(`${projectId}/${id}: ${key} is not in the mesh library`);
    const slot = (spec.assets as Json[]).find((candidate) => candidate.id === id);
    if (!slot) throw new Error(`${projectId}: the spec has no slot "${id}"`);
    slot.asset = { schemaVersion: 1, kind: 'mesh', ...entry.output, metadata: { ...entry.geometry } };
  }
  writeFileSync(specPath(projectId), serializeVideoSpec(assertVideoSpec(spec)));
  console.log(`locked ${repoPath(specPath(projectId))}`);
} else {
  const [name, file, ...rest] = positionals;
  if (!name || !file || rest.length) usage();
  const key = meshRequestKey(name);
  const { from, format, repository, commit, source, license } = options;
  if (!from || !format || !meshOriginAccepts(from, format)) {
    throw new Error(
      `name the origin and its format: ${Object.entries(MESH_ORIGINS)
        .map(([kind, formats]) => `--from ${kind} --format ${formats.join('|')}`)
        .join('; ')}`,
    );
  }
  if (!repository || !commit || !source || !license) throw new Error('name the origin: --repository, --commit, --source and --license');
  const bytes = serializeMeshDocument(await adaptMesh(format as MeshSourceFormat, readFileSync(resolve(file))));
  const geometry = measureMeshDocument(bytes);
  mkdirSync(OUTPUT_DIR, { recursive: true });
  const target = join(OUTPUT_DIR, `${key}.json`);
  const entry: MeshEntry = {
    key,
    file: repoPath(target),
    output: { mediaType: MESH_MEDIA_TYPE, sha256: createHash('sha256').update(bytes).digest('hex'), byteLength: bytes.length },
    geometry,
    origin: { kind: from, repository, commit, source, format: format as MeshSourceFormat, license },
  };
  library.set(key, entry);
  writeLibrary();
  writeFileSync(target, bytes);
  console.log(`added ${key}: ${geometry.vertices} vertices, ${geometry.triangles} triangles from ${from} ${format} (${bytes.length} bytes)`);
}
