// Reusable 3D scene shots (#21): the explicit adapters from asset-tooling, 3d-lab and video-to-3d
// formats into the `three-d-mesh-json-v1` envelope, the mesh library, materializing mesh slots,
// the `mesh` scene and its plan in the moenarch-short pack.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Document, NodeIO, Primitive } from '@gltf-transform/core';
import { afterAll, describe, expect, it } from 'vitest';

import { materializeProject, type MaterializeEnvironment } from '@/assets/materialize';
import { adaptGlb, adaptMeshJson, adaptObj, serializeMeshDocument } from '@/assets/mesh-adapters';
import {
  MESH_DOCUMENTS_PATH,
  MESH_LIBRARY_PATH,
  loadMeshLibrary,
  measureMeshDocument,
  meshDocumentsModule,
  meshRequestKey,
  parseMeshLibrary,
} from '@/assets/meshes';
import { createCatalog } from '@/catalog/catalog';
import { moenarchShort } from '@/formats/moenarch-short';
import { planMoenarchShort } from '@/formats/moenarch-short/plan';
import { moenarchShortV1Tokens as tokens } from '@/formats/moenarch-short/tokens';
import { assertVideoSpec, parseVideoSpec, serializeVideoSpec } from '@/spec/video-spec';

type Json = Record<string, any>;

const ROOT = join(import.meta.dirname, '..', '..');
const PROJECT = 'moenarch-mesh-shots';
const SPEC_PATH = join(ROOT, 'src', 'spec', 'fixtures', `${PROJECT}.videospec.json`);
const REQUESTS_PATH = join(ROOT, 'src', 'spec', 'fixtures', `${PROJECT}.asset-requests.json`);
const OBJ = join(import.meta.dirname, 'fixtures', 'meshes', 'amphora.obj');
const readJson = (path: string): Json => JSON.parse(readFileSync(path, 'utf8'));
const spec = () => readJson(SPEC_PATH);
const text = (value: string) => new TextEncoder().encode(value);
const diagnostics = (document: unknown) => {
  const result = parseVideoSpec(document);
  return result.ok ? [] : result.diagnostics.map((diagnostic) => `${diagnostic.path}: ${diagnostic.message}`);
};
const catalogOf = (document: Json) => createCatalog([{ spec: document, format: moenarchShort() }], document.project.id);

const tmp = mkdtempSync(join(tmpdir(), 'iv-meshes-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
let count = 0;
const freshRoot = () => join(tmp, `root-${(count += 1)}`);
const environment = (overrides: Partial<MaterializeEnvironment> = {}): MaterializeEnvironment => ({
  catalog: catalogOf(spec()),
  root: freshRoot(),
  sourceRoot: ROOT,
  requests: () => readJson(REQUESTS_PATH),
  ...overrides,
});

/** A GLB with one triangle primitive under a translated node, plus a node outside the scene. */
async function glb(mode: number = Primitive.Mode.TRIANGLES) {
  const document = new Document();
  const buffer = document.createBuffer();
  const position = document
    .createAccessor()
    .setType('VEC3')
    .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]))
    .setBuffer(buffer);
  const indices = document.createAccessor().setType('SCALAR').setArray(new Uint16Array([0, 1, 2, 0, 2, 3])).setBuffer(buffer);
  const primitive = document.createPrimitive().setAttribute('POSITION', position).setIndices(indices).setMode(mode as never);
  const mesh = document.createMesh('wedge').addPrimitive(primitive);
  const node = document.createNode('wedge').setMesh(mesh).setTranslation([10, 0, 0]);
  const scene = document.createScene('main').addChild(node);
  document.getRoot().setDefaultScene(scene);
  document.createScene('collision').addChild(document.createNode('collider').setMesh(document.createMesh('box').addPrimitive(document.createPrimitive().setAttribute('POSITION', position))));
  return new NodeIO().writeBinary(document);
}

describe('mesh adapters', () => {
  it('adapts the asset-tooling OBJ into the checked-in envelope, byte for byte', async () => {
    const library = loadMeshLibrary();
    const entry = library.entries.get('amphora')!;
    const bytes = serializeMeshDocument(adaptObj(readFileSync(OBJ)));
    expect(Buffer.from(bytes).equals(readFileSync(join(ROOT, entry.file)))).toBe(true);
    expect(measureMeshDocument(bytes)).toEqual({ vertices: 290, triangles: 576 });
  });

  it('fans OBJ polygons, resolves negative indices and fails closed on records it cannot draw', () => {
    const quad = adaptObj(text('v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nvn 0 0 1\nusemtl stone\nf -4//1 -3//1 -2//1 -1//1\n'));
    expect(quad.indices).toEqual([0, 1, 2, 0, 2, 3]);
    expect(() => adaptObj(text('v 0 0 0\nv 1 0 0\nl 1 2\n'))).toThrow(/OBJ line 3: the "l" record is not supported/);
    expect(() => adaptObj(text('v 0 0 0\nf 1 2 3\n'))).toThrow(/OBJ line 2: "2" references no vertex/);
    expect(() => adaptObj(text('v 0 0 0\nv 1 0 0\nv 0 1 0\n'))).toThrow(/no triangles/);
  });

  it('reads the default scene of a GLB in world space and refuses non-triangle primitives', async () => {
    const document = await adaptGlb(await glb());
    expect(document.vertices).toEqual([
      [10, 0, 0],
      [11, 0, 0],
      [10, 1, 0],
      [10, 0, 1],
    ]);
    expect(document.indices).toEqual([0, 1, 2, 0, 2, 3]);
    await expect(adaptGlb(await glb(Primitive.Mode.LINES))).rejects.toThrow(/GLB mesh "wedge" primitive 0: mode 1 is not supported/);
  });

  it('validates the envelope itself (3d-lab, asset-tooling processors)', () => {
    const envelope = { schemaVersion: 1, vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], indices: [0, 1, 2] };
    expect(adaptMeshJson(text(JSON.stringify(envelope)))).toEqual(envelope);
    expect(() => adaptMeshJson(text(JSON.stringify({ ...envelope, indices: [0, 1, 3] })))).toThrow(/missing vertex/);
    expect(() => adaptMeshJson(text(JSON.stringify({ ...envelope, normals: [] })))).toThrow(/unknown field 'normals'/);
  });
});

describe('the mesh library', () => {
  it('is a valid checked-in library whose bundled documents module is generated from it', () => {
    const library = loadMeshLibrary(MESH_LIBRARY_PATH);
    expect([...library.entries.keys()]).toEqual(['amphora']);
    expect(readFileSync(MESH_DOCUMENTS_PATH, 'utf8')).toBe(meshDocumentsModule(library));
    for (const entry of library.entries.values()) expect(measureMeshDocument(readFileSync(join(ROOT, entry.file)))).toEqual(entry.geometry);
  });

  it('rejects malformed keys, geometry and origins, and formats an origin does not hand over', () => {
    const document = readJson(MESH_LIBRARY_PATH);
    const broken = (edit: (entry: Json, copy: Json) => void) => {
      const copy = structuredClone(document);
      edit(copy.entries.amphora, copy);
      return () => parseMeshLibrary(copy);
    };
    expect(broken((entry, copy) => (copy.entries['Amphora Jar'] = entry))).toThrow(/keys are lowercase/);
    expect(broken((entry) => (entry.geometry.triangles = 0))).toThrow(/"geometry" must be/);
    expect(broken((entry) => (entry.output.mediaType = 'model/obj'))).toThrow(/mediaType application\/vnd\.moritzbrantner\.three-d\.mesh\+json/);
    expect(broken((entry) => (entry.origin.kind = 'blender'))).toThrow(/"origin.kind" must be one of asset-tooling, 3d-lab, video-to-3d/);
    expect(broken((entry) => Object.assign(entry.origin, { kind: 'video-to-3d', format: 'obj' }))).toThrow(/video-to-3d hands over glb, not "obj"/);
    expect(broken((entry) => (entry.origin.commit = 'main'))).toThrow(/full commit hash/);
    expect(() => meshRequestKey('amphora/v1')).toThrow(/lowercase letters, digits and "-"/);
  });
});

describe('materializing mesh slots', () => {
  it('stores the library envelope under the slot lock with its origin', async () => {
    const result = await materializeProject(PROJECT, environment());
    if (!result.ok) throw new Error(result.error.message);
    expect(result.slots).toHaveLength(1);
    expect(result.slots[0]).toMatchObject({ id: 'amphora', kind: 'mesh', status: 'local', mesh: { key: 'amphora', origin: { kind: 'asset-tooling', format: 'obj' } } });
  });

  it('fails before rendering for a missing mesh, a disagreeing lock or unusable geometry', async () => {
    const missing = await materializeProject(PROJECT, environment({ meshes: () => ({ entries: new Map() }) }));
    expect(missing).toMatchObject({ ok: false, error: { reason: 'materialize-failed', slot: 'amphora' } });
    if (!missing.ok) expect(missing.error.message).toContain('bun scripts/meshes/add.ts amphora');

    const facts = spec();
    facts.assets[0].asset.metadata.triangles = 575;
    const wrongFacts = await materializeProject(PROJECT, environment({ catalog: catalogOf(facts) }));
    expect(wrongFacts).toMatchObject({ ok: false, error: { reason: 'asset-lock-mismatch', slot: 'amphora' } });

    // A library entry whose file is locked correctly but is not drawable geometry.
    const garbage = text(JSON.stringify({ schemaVersion: 1, vertices: [[0, 0, 0]], indices: [] }));
    writeFileSync(join(tmp, 'empty.json'), garbage);
    const { createHash } = await import('node:crypto');
    const sha256 = createHash('sha256').update(garbage).digest('hex');
    const empty = spec();
    Object.assign(empty.assets[0].asset, { sha256, byteLength: garbage.length });
    const library = loadMeshLibrary();
    const entry = { ...library.entries.get('amphora')!, file: join(tmp, 'empty.json'), output: { ...library.entries.get('amphora')!.output, sha256, byteLength: garbage.length } };
    const unusable = await materializeProject(
      PROJECT,
      environment({ catalog: catalogOf(empty), sourceRoot: tmp, meshes: () => ({ entries: new Map([['amphora', entry]]) }) }),
    );
    expect(unusable).toMatchObject({ ok: false, error: { reason: 'materialize-failed', slot: 'amphora' } });
    if (!unusable.ok) expect(unusable.error.message).toMatch(/unusable geometry: the mesh has no triangles/);

    const wrongSlot = spec();
    wrongSlot.assets[0] = { id: 'amphora', kind: 'image', asset: { schemaVersion: 1, kind: 'image', mediaType: 'image/png', sha256: 'a'.repeat(64), byteLength: 1, metadata: {} } };
    wrongSlot.scenes = [{ kind: 'mediaReveal', id: 'still', durationInFrames: 90, payload: { image: 'amphora', alt: 'x' } }];
    const notMesh = await materializeProject(PROJECT, environment({ catalog: catalogOf(wrongSlot) }));
    expect(notMesh).toMatchObject({ ok: false, error: { reason: 'invalid-requests', slot: 'amphora' } });
  });
});

describe('the mesh scene', () => {
  it('is canonical and round-trips byte for byte', () => {
    expect(serializeVideoSpec(assertVideoSpec(spec()))).toBe(readFileSync(SPEC_PATH, 'utf8'));
  });

  it('takes a mesh slot with geometry and only the semantic framing and camera', () => {
    const edit = (change: (document: Json) => void) => {
      const document = spec();
      change(document);
      return diagnostics(document);
    };
    expect(edit((document) => (document.scenes[0].payload.framing = 'closeup'))[0]).toMatch(/unknown mesh framing "closeup"; v1 supports hero, inset, overhead/);
    expect(edit((document) => (document.scenes[0].payload.camera = 'dolly'))[0]).toMatch(/unknown mesh camera "dolly"; v1 supports reveal, orbit, push/);
    expect(edit((document) => (document.scenes[0].payload.tiltDegrees = -30))[0]).toMatch(/payload\.tiltDegrees: unknown field/);
    expect(edit((document) => (document.assets[0].asset.metadata = {}))).toEqual([
      ...[0, 1, 2].map((index) => `$.scenes[${index}].payload.mesh: mesh asset "amphora" needs metadata { vertices, triangles }, recorded when the mesh is added to the mesh library`),
    ]);
    expect(edit((document) => (document.assets[0].asset.mediaType = 'model/gltf-binary'))[0]).toMatch(/media type "model\/gltf-binary" does not fit a mesh slot/);
  });

  it('plans the framing and camera presets from tokens, opening each shot on its first frame on screen', () => {
    const plan = planMoenarchShort(assertVideoSpec(spec()));
    expect(planMoenarchShort(assertVideoSpec(spec()))).toEqual(plan);
    const byId = Object.fromEntries(plan.scenes.map((scene) => [scene.id, scene.layout.mesh!]));
    const yaw = (framesPerTurn: number) => Math.round((tokens.mesh.startYawDegrees / 360) * framesPerTurn);
    expect(byId.reveal).toMatchObject({
      framing: 'hero',
      camera: 'reveal',
      box: tokens.mesh.framings.hero.box,
      inset: false,
      tiltDegrees: tokens.mesh.framings.hero.tiltDegrees,
      framesPerTurn: 1440,
      startFrame: 0 - yaw(1440),
      scale: { from: 0.92, to: 1, startFrame: 0, durationInFrames: 36 },
    });
    expect(byId.reveal.document.indices).toHaveLength(576 * 3);
    // The orbit enters with the 18-frame lift centred on frame 90; it has no scale move.
    expect(byId.orbit).toMatchObject({ framing: 'inset', inset: true, framesPerTurn: 300, startFrame: 81 - yaw(300), scale: null });
    // The push scales over its whole time on screen: from the dissolve (14 frames centred on 210)
    // to the end of the video.
    expect(byId.push).toMatchObject({ framing: 'overhead', tiltDegrees: -60, scale: { from: 1, to: 1.22, startFrame: 203, durationInFrames: 97 } });
    expect(plan.scenes.find((scene) => scene.id === 'orbit')!.layout.blocks.map((block) => block.role)).toEqual(['caption']);
  });

  it('refuses geometry the format cannot draw before rendering', () => {
    const over = spec();
    over.assets[0].asset.metadata.triangles = tokens.mesh.maxTriangles + 1;
    expect(() => planMoenarchShort(assertVideoSpec(over))).toThrow(/reveal: mesh "amphora" has 2001 triangles, above the 2000 moenarch-short draws/);

    const unknown = spec();
    unknown.assets[0].asset.sha256 = 'c'.repeat(64);
    expect(() => planMoenarchShort(assertVideoSpec(unknown))).toThrow(/reveal: mesh "amphora" \(sha256 c{64}\) is not in the mesh library/);

    const disagreeing = spec();
    disagreeing.assets[0].asset.metadata.vertices = 291;
    expect(() => planMoenarchShort(assertVideoSpec(disagreeing))).toThrow(/has 290 vertices and 576 triangles, not the locked 291 and 576/);
  });
});
