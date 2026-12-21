// Explicit adapters from the mesh formats asset-tooling, 3d-lab and video-to-3d hand over to the
// renderer-neutral `three-d-mesh-json-v1` envelope the installed `MeshScene` primitive draws (#21).
// Used by the explicit step scripts/meshes/add.ts only; never by build, render or materialization.
//
// An adapter keeps positions and triangles and nothing else: materials, textures, normals, UVs,
// skins, animation and scene semantics stay with the mesh's origin. It fails closed on anything it
// cannot turn into triangles (lines, points, curves, compressed buffers, required extensions),
// naming the record or primitive, instead of dropping it silently.
//
// - `three-d-mesh-json`: the envelope itself (asset-tooling processors, 3d-lab's LOD adapter),
//   validated by the primitive's own `normalizeThreeDMeshDocument`.
// - `obj`: Wavefront OBJ as asset-tooling's procedural and TripoSR operations write it: `v` and
//   `f` records (polygons fanned into triangles, negative indices resolved); `vt`, `vn`, groups,
//   objects, smoothing and material records are ignored.
// - `glb`: binary glTF (asset-tooling, video-to-3d reconstructions) read with glTF Transform: every
//   triangle primitive of the default scene, in world space (node transforms applied). Other
//   scenes (video-to-3d's `collision` scene) are not part of the shot.
import { NodeIO, Primitive, type Document } from '@gltf-transform/core';

import { normalizeThreeDMeshDocument, type ThreeDMeshDocument } from '../lib/remotion/media-contracts';
import type { MeshSourceFormat } from './meshes';

type Vec3 = [number, number, number];

/** Positions are kept to a millionth of a unit, so the envelope is compact and stable across runs. */
const round = (value: number) => {
  const rounded = Math.round(value * 1e6) / 1e6;
  return Object.is(rounded, -0) ? 0 : rounded;
};

function envelope(vertices: Vec3[], indices: number[]): ThreeDMeshDocument {
  const document = normalizeThreeDMeshDocument({
    schemaVersion: 1,
    vertices: vertices.map(([x, y, z]) => [round(x), round(y), round(z)]),
    indices,
  });
  if (document.indices.length === 0) throw new Error('the mesh has no triangles');
  return document;
}

/** The envelope as checked-in bytes: canonical key order, no whitespace. */
export function serializeMeshDocument(document: ThreeDMeshDocument): Uint8Array {
  const { schemaVersion, vertices, indices } = document;
  return new TextEncoder().encode(`${JSON.stringify({ schemaVersion, vertices, indices })}\n`);
}

export function adaptMeshJson(bytes: Uint8Array): ThreeDMeshDocument {
  const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  const document = normalizeThreeDMeshDocument(parsed);
  return envelope(document.vertices, document.indices);
}

const OBJ_IGNORED = new Set(['vt', 'vn', 'o', 'g', 's', 'usemtl', 'mtllib']);

export function adaptObj(bytes: Uint8Array): ThreeDMeshDocument {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const vertices: Vec3[] = [];
  const indices: number[] = [];
  text.split(/\r?\n/).forEach((raw, lineIndex) => {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) return;
    const [record, ...fields] = line.split(/\s+/);
    const where = `OBJ line ${lineIndex + 1}`;
    if (record === 'v') {
      if (fields.length < 3 || fields.length > 4) throw new Error(`${where}: a vertex has x y z [w]`);
      const [x, y, z, w = 1] = fields.map(Number);
      if (![x, y, z, w].every(Number.isFinite) || w === 0) throw new Error(`${where}: "${line}" is not a finite position`);
      vertices.push([x / w, y / w, z / w]);
    } else if (record === 'f') {
      if (fields.length < 3) throw new Error(`${where}: a face needs at least 3 vertices`);
      const corners = fields.map((field) => {
        const reference = Number(field.split('/')[0]);
        const index = reference < 0 ? vertices.length + reference : reference - 1;
        if (!Number.isSafeInteger(reference) || reference === 0 || index < 0 || index >= vertices.length) {
          throw new Error(`${where}: "${field}" references no vertex defined before it`);
        }
        return index;
      });
      // A polygon is fanned from its first corner (OBJ faces are planar and convex).
      for (let corner = 1; corner + 1 < corners.length; corner += 1) indices.push(corners[0], corners[corner], corners[corner + 1]);
    } else if (!OBJ_IGNORED.has(record)) {
      throw new Error(`${where}: the "${record}" record is not supported; only triangles and polygons (v, f) become a mesh`);
    }
  });
  return envelope(vertices, indices);
}

function transform(matrix: readonly number[], [x, y, z]: Vec3): Vec3 {
  // glTF matrices are column-major.
  return [
    matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12],
    matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13],
    matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14],
  ];
}

function sceneTriangles(document: Document): { vertices: Vec3[]; indices: number[] } {
  const root = document.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  if (!scene) throw new Error('the GLB has no scene');
  const vertices: Vec3[] = [];
  const indices: number[] = [];
  scene.traverse((node) => {
    const mesh = node.getMesh();
    if (!mesh) return;
    const matrix = node.getWorldMatrix();
    mesh.listPrimitives().forEach((primitive, primitiveIndex) => {
      const where = `GLB mesh "${mesh.getName() || '(unnamed)'}" primitive ${primitiveIndex}`;
      if (primitive.getMode() !== Primitive.Mode.TRIANGLES) {
        throw new Error(`${where}: mode ${primitive.getMode()} is not supported; only TRIANGLES (4) become a mesh`);
      }
      const position = primitive.getAttribute('POSITION');
      if (!position) throw new Error(`${where}: no POSITION attribute`);
      const base = vertices.length;
      for (let index = 0; index < position.getCount(); index += 1) {
        vertices.push(transform(matrix, position.getElement(index, [0, 0, 0]) as Vec3));
      }
      const source = primitive.getIndices();
      const count = source ? source.getCount() : position.getCount();
      if (count % 3 !== 0) throw new Error(`${where}: ${count} indices do not make whole triangles`);
      for (let index = 0; index < count; index += 1) indices.push(base + (source ? source.getScalar(index) : index));
    });
  });
  return { vertices, indices };
}

export async function adaptGlb(bytes: Uint8Array): Promise<ThreeDMeshDocument> {
  const io = new NodeIO();
  const { json } = await io.binaryToJSON(bytes);
  // Compressed geometry (Draco, meshopt) or any other required extension cannot be read here.
  const required = json.extensionsRequired ?? [];
  if (required.length) throw new Error(`the GLB requires ${required.join(', ')}, which this adapter cannot read; export it without them`);
  const { vertices, indices } = sceneTriangles(await io.readBinary(bytes));
  return envelope(vertices, indices);
}

/** Adapts a resolved mesh in `format` into the envelope. */
export async function adaptMesh(format: MeshSourceFormat, bytes: Uint8Array): Promise<ThreeDMeshDocument> {
  switch (format) {
    case 'three-d-mesh-json':
      return adaptMeshJson(bytes);
    case 'obj':
      return adaptObj(bytes);
    case 'glb':
      return adaptGlb(bytes);
  }
}
