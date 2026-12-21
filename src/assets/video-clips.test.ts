// Generated video clips as bounded scene inserts (#19): semantic clip requests, motion styles with a
// provider-neutral generation request, the normalized clip library, materialization and the clip
// scene's deterministic timing, through a no-generation fixture.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { materializeProject, type MaterializeEnvironment } from '@/assets/materialize';
import { MOTION_STYLES, clipGenerationRequest } from '@/assets/motion-styles';
import {
  CLIP_LIBRARY_PATH,
  clipKey,
  loadClipLibrary,
  normalizeClipRequest,
  parseClipLibrary,
  type ClipLibrary,
} from '@/assets/video-clips';
import { createCatalog } from '@/catalog/catalog';
import { moenarchShort } from '@/formats/moenarch-short';
import { planMoenarchShort } from '@/formats/moenarch-short/plan';
import { parseRenderArgs, resolveRenderJob } from '@/render/render-job';
import { assertVideoSpec, parseVideoSpec, serializeVideoSpec } from '@/spec/video-spec';

type Json = Record<string, any>;

const ROOT = join(import.meta.dirname, '..', '..');
const FIXTURES = join(import.meta.dirname, 'fixtures', 'clip-insert');
const PROJECT = 'clip-insert';
const readJson = (path: string): Json => JSON.parse(readFileSync(path, 'utf8'));
const spec = (): Json => readJson(join(FIXTURES, `${PROJECT}.videospec.json`));
const requests = (): Json => readJson(join(FIXTURES, `${PROJECT}.asset-requests.json`));
const clipRequest = () => requests().slots.harbour.clip;
const fixtureLibrary = () => loadClipLibrary(join(FIXTURES, 'library.json'));
const catalogOf = (document: Json) => createCatalog([{ spec: document, format: moenarchShort() }], PROJECT);

const tmp = mkdtempSync(join(tmpdir(), 'iv-clips-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
let count = 0;
const freshRoot = () => join(tmp, `root-${(count += 1)}`);

const environment = (root: string, overrides: Partial<MaterializeEnvironment> = {}): MaterializeEnvironment => ({
  catalog: catalogOf(spec()),
  root,
  sourceRoot: ROOT,
  requests: requests,
  clips: fixtureLibrary,
  ...overrides,
});

/** The fixture library with its one entry's origin replaced. */
function withOrigin(origin: Json): ClipLibrary {
  const [entry] = fixtureLibrary().entries.values();
  return { entries: new Map([[entry.key, { ...entry, origin: origin as never }]]) };
}

const diagnostics = (document: Json) => {
  const result = parseVideoSpec(document);
  return result.ok ? [] : result.diagnostics.map((d) => `${d.path}: ${d.message}`);
};

describe('clip requests', () => {
  it('normalizes whitespace and constraint order into one key', () => {
    const request = normalizeClipRequest(clipRequest());
    expect(request).toEqual({
      style: 'moenarch-motion@1',
      subject: 'Merchant ships rocking in a harbour at dusk',
      aspect: '4:5',
      seconds: 4,
      constraints: ['no recognisable faces', 'period-plausible rigging'],
    });
    const reordered = normalizeClipRequest({ ...clipRequest(), subject: 'Merchant ships rocking in a harbour at dusk', constraints: [...request.constraints].reverse() });
    expect(clipKey(reordered)).toBe(clipKey(request));
    expect(clipKey({ ...request, seconds: 5 })).not.toBe(clipKey(request));
  });

  it('rejects prompts, unknown styles and unbounded lengths', () => {
    const base = clipRequest();
    expect(() => normalizeClipRequest({ ...base, prompt: 'cinematic…' })).toThrow(/unknown fields prompt/);
    expect(() => normalizeClipRequest({ ...base, style: 'other-motion@1' })).toThrow(/unknown motion style/);
    expect(() => normalizeClipRequest({ ...base, seconds: 9 })).toThrow(/from 1 to 8/);
    expect(() => normalizeClipRequest({ ...base, seconds: 2.5 })).toThrow(/whole number/);
    expect(() => normalizeClipRequest({ ...base, aspect: '21:9' })).toThrow(/"aspect" must be one of/);
  });
});

describe('motion styles', () => {
  it('map a request to one deterministic, provider-neutral video.generate@1 request', () => {
    const request = normalizeClipRequest(clipRequest());
    const generation = clipGenerationRequest(request, clipKey(request));
    expect(generation).toEqual(clipGenerationRequest(request, clipKey(request)));
    expect(generation.operation).toEqual({ id: 'video.generate', version: '1' });
    expect(Object.keys(generation.parameters).sort()).toEqual(['height', 'model', 'negativePrompt', 'prompt', 'seconds', 'seed', 'width']);
    expect(generation.parameters).toMatchObject({ model: 'wan2.1-t2v-1.3b', width: 720, height: 900, seconds: 4 });
    expect(generation.parameters.prompt.endsWith(MOTION_STYLES['moenarch-motion@1'].style)).toBe(true);
    // The style prose lives once, in the motion style, never in a project's request.
    expect(JSON.stringify(requests())).not.toContain(MOTION_STYLES['moenarch-motion@1'].style.slice(0, 30));
  });

  it('keep frame sizes even, as H.264 4:2:0 requires', () => {
    for (const style of Object.values(MOTION_STYLES)) {
      for (const { width, height } of Object.values(style.sizes)) expect(width % 2 === 0 && height % 2 === 0).toBe(true);
    }
  });
});

describe('the clip library', () => {
  it('starts as a valid checked-in library', () => {
    expect(() => loadClipLibrary(CLIP_LIBRARY_PATH)).not.toThrow();
  });

  it('rejects incompatible media: wrong frame rate, size, length or container', () => {
    const document = readJson(join(FIXTURES, 'library.json'));
    const [key] = Object.keys(document.entries);
    const broken = (edit: (entry: Json) => void) => {
      const copy = structuredClone(document);
      edit(copy.entries[key]);
      return () => parseClipLibrary(copy);
    };
    expect(broken((entry) => (entry.media.fps = 24))).toThrow(/24 fps is not 30 fps/);
    expect(broken((entry) => (entry.media.durationInFrames = 60))).toThrow(/60 frames is not 120 \(4 s\)/);
    expect(broken((entry) => (entry.media.width = 1080))).toThrow(/1080x900 is not 720x900 \(4:5\)/);
    expect(broken((entry) => (entry.output.mediaType = 'video/quicktime'))).toThrow(/media type "video\/quicktime"/);
    expect(broken((entry) => (entry.request.subject = 'Something else'))).toThrow(/not the entry key/);
    expect(broken((entry) => (entry.origin = { kind: 'generated', provider: 'x' }))).toThrow(/needs "operation"/);
  });
});

describe('materializing clip slots', () => {
  it('stores footage as a local slot with its clip provenance, without generation', async () => {
    const root = freshRoot();
    const result = await materializeProject(PROJECT, environment(root));
    if (!result.ok) throw new Error(result.error.message);
    const [slot] = result.slots;
    expect(slot).toMatchObject({ id: 'harbour', kind: 'video', status: 'local', operation: null, clip: { origin: { kind: 'footage' } } });
    expect(slot.clip!.key).toBe(clipKey(normalizeClipRequest(clipRequest())));
    const objects = join(root, '.asset-tooling', 'objects', 'v1', 'sha256');
    expect(existsSync(objects) && readdirSync(objects).length).toBe(1);
  });

  it('substitutes a generated clip for footage with no change to the spec or its scenes', async () => {
    const generated = withOrigin({
      kind: 'generated',
      operation: { id: 'video.generate', version: '1' },
      provider: 'comfyui',
      model: 'wan2.1-t2v-1.3b',
      parameters: { seed: 1 },
    });
    const result = await materializeProject(PROJECT, environment(freshRoot(), { clips: () => generated }));
    if (!result.ok) throw new Error(result.error.message);
    expect(result.slots[0]).toMatchObject({ status: 'committed', operation: { id: 'video.generate', version: '1' }, clip: { origin: { kind: 'generated', provider: 'comfyui' } } });
  });

  it('fails before rendering when no clip satisfies the request', async () => {
    const result = await materializeProject(PROJECT, environment(freshRoot(), { clips: () => ({ entries: new Map() }) }));
    expect(result).toMatchObject({ ok: false, error: { reason: 'materialize-failed', slot: 'harbour' } });
    if (!result.ok) expect(result.error.message).toContain('scripts/clips/add.ts clip-insert harbour');
  });

  it('fails when the lock disagrees with the clip bytes or facts', async () => {
    const wrongFacts = spec();
    wrongFacts.assets[0].asset.metadata.hasAudio = false;
    wrongFacts.scenes[1].payload.audio = 'mute';
    const facts = await materializeProject(PROJECT, environment(freshRoot(), { catalog: catalogOf(wrongFacts) }));
    expect(facts).toMatchObject({ ok: false, error: { reason: 'asset-lock-mismatch', slot: 'harbour' } });

    const wrongBytes = spec();
    wrongBytes.assets[0].asset.sha256 = 'b'.repeat(64);
    const bytes = await materializeProject(PROJECT, environment(freshRoot(), { catalog: catalogOf(wrongBytes) }));
    expect(bytes).toMatchObject({ ok: false, error: { reason: 'asset-lock-mismatch', slot: 'harbour' } });
  });

  it('accepts clip requests only for video slots', async () => {
    const imageSlot = spec();
    imageSlot.assets[0].kind = 'image';
    imageSlot.assets[0].asset = { ...imageSlot.assets[0].asset, kind: 'image', mediaType: 'image/png' };
    imageSlot.scenes.splice(1, 1);
    const result = await materializeProject(PROJECT, environment(freshRoot(), { catalog: catalogOf(imageSlot) }));
    expect(result).toMatchObject({ ok: false, error: { reason: 'invalid-requests', slot: 'harbour' } });
    if (!result.ok) expect(result.error.message).toContain('a clip fills a video slot');
  });
});

describe('the clip scene', () => {
  it('is closed, optional-field canonical and round-trips byte for byte', () => {
    expect(serializeVideoSpec(assertVideoSpec(spec()))).toBe(readFileSync(join(FIXTURES, `${PROJECT}.videospec.json`), 'utf8'));
    const document = spec();
    document.scenes[1].payload.prompt = 'make it cinematic';
    expect(diagnostics(document)).toEqual(['$.scenes[1].payload.prompt: unknown field; v1 allows clip, alt, caption, role, trimStartFrames, audio']);
  });

  it('checks the clip against the output profile and its own facts from the spec alone', () => {
    const fps = spec();
    fps.assets[0].asset.metadata.fps = 24;
    expect(diagnostics(fps)).toContain('$.scenes[1].payload.clip: video asset "harbour" runs at 24 fps, not the output\'s 30 fps');
    const bare = spec();
    bare.assets[0].asset.metadata = {};
    expect(diagnostics(bare)[0]).toMatch(/needs metadata \{ width, height, fps, durationInFrames, hasAudio \}/);
    const silent = spec();
    silent.assets[0].asset.metadata.hasAudio = false;
    expect(diagnostics(silent)).toContain('$.scenes[1].payload.audio: video asset "harbour" has no sound to duck');
    const trimmed = spec();
    trimmed.scenes[1].payload.trimStartFrames = 120;
    expect(diagnostics(trimmed)).toContain('$.scenes[1].payload.trimStartFrames: trims the whole 120-frame clip "harbour"');
  });

  it('plans one deterministic playback window over the scene time on screen', () => {
    const plan = planMoenarchShort(assertVideoSpec(spec()));
    const scene = plan.scenes.find((candidate) => candidate.kind === 'clip')!;
    // Enters with the lift (18 frames centred on 90) and leaves after the dissolve (14 centred on 180).
    expect(scene.layout.media).toEqual({
      assetId: 'harbour',
      staticPath: 'assets/sha256/51fbca4bac5bfa2e0cc9a9950dd30952376fa98f4297b4f0dc301325a9041e51.mp4',
      alt: 'Slate and ochre bands drifting across a dark ground',
      role: 'inset',
      video: { trimBeforeInFrames: 6, clipDurationInFrames: 120, audio: 'duck', window: { from: 81, durationInFrames: 106 } },
    });
    expect(planMoenarchShort(assertVideoSpec(spec()))).toEqual(plan);
  });

  it('rejects a clip that would run out before its scene leaves', () => {
    const document = spec();
    document.scenes[1].payload.trimStartFrames = 20;
    expect(() => planMoenarchShort(assertVideoSpec(document))).toThrow(/clip "harbour" has 120 frames, but the scene needs 126 \(trim 20 \+ 106 on screen\)/);
  });

  it('materializes and resolves a render job from pre-resolved assets only', async () => {
    const root = freshRoot();
    const materialized = await materializeProject(PROJECT, environment(root));
    if (!materialized.ok) throw new Error(materialized.error.message);
    const parsed = parseRenderArgs(['--project', PROJECT]);
    if (!parsed.ok) throw new Error(parsed.error.message);
    const resolved = resolveRenderJob(parsed.args, { catalog: catalogOf(spec()), cwd: ROOT, assetStore: root, materialized: materialized.slots });
    if (!resolved.ok) throw new Error(resolved.error.message);
    expect(resolved.job.assets.map((asset) => asset.sha256)).toEqual([materialized.slots[0].asset.sha256]);
  });
});
