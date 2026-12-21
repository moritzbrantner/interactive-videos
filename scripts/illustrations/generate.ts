// Local, explicit generation of illustration slots (#18). NOT part of build, verify or CI: those
// only verify library files against the VideoSpec locks. Needs a local ComfyUI server with the
// pinned models of the house style's profile (asset-tooling docs/image-generate.md); run it as the
// one GPU job:
//
//   COMFYUI_ENDPOINT=http://127.0.0.1:8188
//   COMFYUI_MODELS=~/ComfyUI/models          # contains diffusion_models/, text_encoders/, vae/
//   heavy --gpu bun scripts/illustrations/generate.ts <project id> [<project id> …]
//
// For each `illustration` slot in the projects' sidecar request manifests it normalizes the request
// and looks its key up in src/content/illustrations/library.json. A request another project already
// generated (or an existing asset satisfies) is reused as is. A new one is mapped through its house
// style (src/assets/house-styles.ts) to `image.generate@1` parameters, run once through asset-tooling
// (`runAssetOperation`, store `.cache/illustration-store`), copied to
// src/content/illustrations/<key>.png (Git LFS) and recorded in the library with its provider,
// model, resolved parameters and receipt. Finally each slot of the projects' specs is locked to
// its library output.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { probeComfyUiServer } from 'asset-tooling/operations/image/comfyui';
import { createImageGenerateRegistration, resolveImageGenerateParameters } from 'asset-tooling/operations/image/generate';
import { resolveAssetObject, runAssetOperation } from 'asset-tooling/operations/store';

import { houseStyle, illustrationGenerationParameters } from '../../src/assets/house-styles';
import {
  ILLUSTRATION_LIBRARY_PATH,
  ILLUSTRATION_LIBRARY_SCHEMA,
  ILLUSTRATION_LIBRARY_SCHEMA_VERSION,
  illustrationKey,
  loadIllustrationLibrary,
  normalizeIllustrationRequest,
  type IllustrationEntry,
} from '../../src/assets/illustrations';
import { assetRequestsPath, loadAssetRequests } from '../../src/assets/materialize';
import { assertVideoSpec, serializeVideoSpec } from '../../src/spec/video-spec';

type Json = Record<string, any>;

const ROOT = resolve(import.meta.dirname, '..', '..');
const STORE = join(ROOT, '.cache', 'illustration-store');
const OUTPUT_DIR = join(ROOT, 'src', 'content', 'illustrations');
const specPath = (projectId: string) => join(ROOT, 'src', 'spec', 'fixtures', `${projectId}.videospec.json`);
const repoPath = (absolute: string) => absolute.slice(ROOT.length + 1);

const projects = process.argv.slice(2);
if (projects.length === 0) {
  console.error('usage: bun scripts/illustrations/generate.ts <project id> [<project id> …]');
  process.exit(2);
}

const library = new Map(loadIllustrationLibrary().entries);
let registration: Awaited<ReturnType<typeof createRegistration>> | undefined;

async function createRegistration() {
  const endpoint = process.env.COMFYUI_ENDPOINT;
  const modelsDirectory = process.env.COMFYUI_MODELS;
  if (!endpoint || !modelsDirectory) throw new Error('set COMFYUI_ENDPOINT and COMFYUI_MODELS to generate new illustrations');
  return createImageGenerateRegistration({ provider: 'comfyui', endpoint, server: await probeComfyUiServer({ endpoint }), modelsDirectory });
}

async function generate(key: string, request: IllustrationEntry['request']): Promise<IllustrationEntry> {
  const style = houseStyle(request.style);
  if (!style) throw new Error(`unknown house style "${request.style}"`);
  registration ??= await createRegistration();
  const parameters = resolveImageGenerateParameters(illustrationGenerationParameters(request, key));
  console.log(`generating ${key.slice(0, 12)} (${style.model}): ${request.subject}`);
  const run = await runAssetOperation(STORE, registration, { parameters: parameters as unknown as Json });
  const output = run.result.outputs.image;
  if (!output || Array.isArray(output)) throw new Error(`image.generate@1 produced no single image for ${key}`);
  const bytes = await resolveAssetObject(STORE, output);
  mkdirSync(OUTPUT_DIR, { recursive: true });
  const file = join(OUTPUT_DIR, `${key}.png`);
  writeFileSync(file, bytes);
  return {
    key,
    request,
    file: repoPath(file),
    output: { mediaType: output.mediaType, sha256: output.sha256, byteLength: output.byteLength },
    origin: {
      kind: 'generated',
      operation: { ...style.operation },
      provider: style.provider,
      model: style.model,
      parameters: parameters as unknown as Json,
      receipt: run.result.observations as Json,
    },
  };
}

function writeLibrary() {
  const entries: Json = {};
  for (const key of [...library.keys()].sort()) {
    const { request, file, output, origin } = library.get(key)!;
    entries[key] = { request, file, output, origin };
  }
  const document = { schema: ILLUSTRATION_LIBRARY_SCHEMA, schemaVersion: ILLUSTRATION_LIBRARY_SCHEMA_VERSION, entries };
  writeFileSync(ILLUSTRATION_LIBRARY_PATH, `${JSON.stringify(document, null, 2)}\n`);
}

for (const projectId of projects) {
  const manifest = loadAssetRequests(projectId) as Json | undefined;
  if (!manifest) throw new Error(`${projectId} has no request manifest at ${repoPath(assetRequestsPath(projectId))}`);
  const spec = JSON.parse(readFileSync(specPath(projectId), 'utf8')) as Json;
  for (const [slotId, entry] of Object.entries(manifest.slots as Json)) {
    if (!entry || typeof entry !== 'object' || !('illustration' in entry)) continue;
    const request = normalizeIllustrationRequest(entry.illustration);
    const key = illustrationKey(request);
    if (!library.has(key)) {
      library.set(key, await generate(key, request));
      writeLibrary();
    } else {
      console.log(`reusing ${key.slice(0, 12)} for ${projectId}/${slotId}`);
    }
    const { output } = library.get(key)!;
    const slot = (spec.assets as Json[]).find((candidate) => candidate.id === slotId);
    if (!slot) throw new Error(`${projectId}: the spec has no slot "${slotId}"`);
    slot.asset = { schemaVersion: 1, kind: 'image', mediaType: output.mediaType, sha256: output.sha256, byteLength: output.byteLength, metadata: {} };
  }
  writeFileSync(specPath(projectId), serializeVideoSpec(assertVideoSpec(spec)));
  console.log(`locked ${repoPath(specPath(projectId))}`);
}
