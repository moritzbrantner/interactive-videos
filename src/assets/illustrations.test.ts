// Reusable generated-illustration slots (#18): semantic requests, centralized house styles, library
// reuse across projects, and a no-generation fixture through materialize → render job → format plan.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { resolveImageGenerateParameters } from 'asset-tooling/operations/image/generate';
import { afterAll, describe, expect, it } from 'vitest';

import { HOUSE_STYLES, illustrationGenerationParameters } from '@/assets/house-styles';
import {
  ILLUSTRATION_LIBRARY_PATH,
  illustrationKey,
  loadIllustrationLibrary,
  normalizeIllustrationRequest,
  parseIllustrationLibrary,
  type IllustrationLibrary,
} from '@/assets/illustrations';
import { materializeProject, type MaterializeEnvironment } from '@/assets/materialize';
import { createCatalog } from '@/catalog/catalog';
import { moenarchShort } from '@/formats/moenarch-short';
import { planMoenarchShort } from '@/formats/moenarch-short/plan';
import { parseRenderArgs, resolveRenderJob } from '@/render/render-job';
import { assertVideoSpec, parseVideoSpec, serializeVideoSpec } from '@/spec/video-spec';

type Json = Record<string, any>;

const ROOT = join(import.meta.dirname, '..', '..');
const FIXTURES = join(import.meta.dirname, 'fixtures', 'illustration-reuse');
const PROJECTS = ['illustration-reuse-a', 'illustration-reuse-b'] as const;
const readJson = (path: string): Json => JSON.parse(readFileSync(path, 'utf8'));
const specOf = (id: string) => readJson(join(FIXTURES, `${id}.videospec.json`));
const requestsOf = (id: string) => readJson(join(FIXTURES, `${id}.asset-requests.json`));
const firstIllustration = (id: string) => Object.values(requestsOf(id).slots as Json)[0].illustration;
const fixtureLibrary = () => loadIllustrationLibrary(join(FIXTURES, 'library.json'));

const catalog = createCatalog(
  PROJECTS.map((id) => ({ spec: specOf(id), format: moenarchShort() })),
  PROJECTS[0],
);

const tmp = mkdtempSync(join(tmpdir(), 'iv-illustrations-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
let count = 0;
const freshRoot = () => join(tmp, `root-${(count += 1)}`);

const environment = (root: string, overrides: Partial<MaterializeEnvironment> = {}): MaterializeEnvironment => ({
  catalog,
  root,
  sourceRoot: ROOT,
  requests: requestsOf,
  illustrations: fixtureLibrary,
  ...overrides,
});

function storedDigests(root: string): string[] {
  const dir = join(root, '.asset-tooling', 'objects', 'v1', 'sha256');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((prefix) => readdirSync(join(dir, prefix))).sort();
}

describe('illustration requests', () => {
  it('normalizes whitespace, defaults and constraint order into one key', () => {
    const [a, b] = PROJECTS.map((id) => normalizeIllustrationRequest(firstIllustration(id)));
    expect(b).toEqual(a);
    expect(a).toEqual({
      style: 'moenarch-illustration@1',
      subject: 'Bishops gathered in a lamplit basilica hall',
      role: 'inset',
      aspect: '4:5',
      framing: 'medium',
      constraints: ['no recognisable faces', 'period-plausible clothing'],
    });
    expect(illustrationKey(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(illustrationKey(b)).toBe(illustrationKey(a));
    expect(illustrationKey({ ...a, aspect: '9:16' })).not.toBe(illustrationKey(a));
    expect(illustrationKey({ ...a, style: 'moenarch-illustration@2' })).not.toBe(illustrationKey(a));
  });

  it('rejects style prose, prompts and oversized text in projects', () => {
    const base = firstIllustration(PROJECTS[0]);
    expect(() => normalizeIllustrationRequest({ ...base, prompt: 'Flat editorial illustration, muted slate…' })).toThrow(/unknown fields prompt/);
    expect(() => normalizeIllustrationRequest({ ...base, subject: 'x'.repeat(201) })).toThrow(/longer than 200/);
    expect(() => normalizeIllustrationRequest({ ...base, constraints: Array.from({ length: 7 }, (_, i) => `c${i}`) })).toThrow(/at most 6/);
    expect(() => normalizeIllustrationRequest({ ...base, role: 'background' })).toThrow(/"role" must be one of hero, inset/);
    expect(() => normalizeIllustrationRequest({ ...base, style: 'moenarch-illustration' })).toThrow(/id@version/);
    // The style prose lives once, in the house style, never in a project's request.
    for (const id of PROJECTS) {
      expect(JSON.stringify(requestsOf(id))).not.toContain(HOUSE_STYLES['moenarch-illustration@1'].style.slice(0, 30));
    }
  });
});

describe('house styles', () => {
  it('maps a request to fully resolvable image.generate@1 parameters, deterministically', () => {
    const request = normalizeIllustrationRequest(firstIllustration(PROJECTS[0]));
    const key = illustrationKey(request);
    const parameters = illustrationGenerationParameters(request, key);
    expect(parameters).toEqual(illustrationGenerationParameters(request, key));
    expect(parameters).toMatchObject({ provider: 'comfyui', model: 'flux2-klein-4b', width: 896, height: 1120 });
    expect(parameters.prompt.startsWith('Bishops gathered in a lamplit basilica hall. medium shot, single centred subject on a plain ground.')).toBe(true);
    expect(parameters.prompt.endsWith(HOUSE_STYLES['moenarch-illustration@1'].style)).toBe(true);
    // asset-tooling accepts them and fills the profile defaults.
    expect(resolveImageGenerateParameters(parameters)).toMatchObject({ ...parameters, steps: 4, sampler: 'euler', guidance: 1 });
  });

  it('keeps every size a multiple of 8 within 2048 and resolvable', () => {
    for (const style of Object.values(HOUSE_STYLES)) {
      for (const { width, height } of Object.values(style.sizes)) {
        expect(width % 8 === 0 && height % 8 === 0 && width <= 2048 && height <= 2048).toBe(true);
      }
    }
  });
});

describe('the illustration library', () => {
  it('starts as a valid checked-in library', () => {
    expect(() => loadIllustrationLibrary(ILLUSTRATION_LIBRARY_PATH)).not.toThrow();
  });

  it('rejects an entry whose request does not normalize to its key', () => {
    const document = readJson(join(FIXTURES, 'library.json'));
    const [key] = Object.keys(document.entries);
    document.entries[key].request.subject = 'Something else';
    expect(() => parseIllustrationLibrary(document)).toThrow(/not the entry key/);
  });
});

describe('materializing illustration slots', () => {
  it('two projects with the same normalized request reuse one asset, without generation', async () => {
    const root = freshRoot();
    const results = [];
    for (const id of PROJECTS) results.push(await materializeProject(id, environment(root)));
    for (const result of results) if (!result.ok) throw new Error(result.error.message);
    const [a, b] = results.map((result) => (result as Extract<typeof result, { ok: true }>).slots[0]);
    expect(a.id).toBe('council-hall');
    expect(b.id).toBe('assembly');
    expect(b.asset).toEqual(a.asset);
    expect(b.illustration).toEqual(a.illustration);
    expect(a.illustration).toMatchObject({ key: illustrationKey(normalizeIllustrationRequest(firstIllustration(PROJECTS[0]))), origin: { kind: 'existing' } });
    expect(a).toMatchObject({ status: 'local', operation: null, cacheKey: null });
    expect(storedDigests(root)).toEqual([a.asset.sha256]);
  });

  it('reports a generated entry as committed with its operation', async () => {
    const library = fixtureLibrary();
    const [entry] = library.entries.values();
    const generated: IllustrationLibrary = {
      entries: new Map([
        [
          entry.key,
          {
            ...entry,
            origin: { kind: 'generated', operation: { id: 'image.generate', version: '1' }, provider: 'comfyui', model: 'flux2-klein-4b', parameters: {} },
          },
        ],
      ]),
    };
    const result = await materializeProject(PROJECTS[0], environment(freshRoot(), { illustrations: () => generated }));
    if (!result.ok) throw new Error(result.error.message);
    expect(result.slots[0]).toMatchObject({ status: 'committed', operation: { id: 'image.generate', version: '1' } });
  });

  it('fails naming the slot when no library entry satisfies the request', async () => {
    const result = await materializeProject(PROJECTS[0], environment(freshRoot(), { illustrations: () => ({ entries: new Map() }) }));
    expect(result).toMatchObject({ ok: false, error: { reason: 'materialize-failed', slot: 'council-hall' } });
    if (!result.ok) expect(result.error.message).toContain('scripts/illustrations/generate.ts illustration-reuse-a');
  });

  it('rejects unknown house styles and non-image slots', async () => {
    const unknownStyle = (id: string) => {
      const manifest = requestsOf(id);
      manifest.slots['council-hall'].illustration.style = 'unknown-style@1';
      return manifest;
    };
    const result = await materializeProject(PROJECTS[0], environment(freshRoot(), { requests: unknownStyle }));
    expect(result).toMatchObject({ ok: false, error: { reason: 'invalid-requests', slot: 'council-hall' } });
    if (!result.ok) expect(result.error.message).toContain('unknown house style "unknown-style@1"');
  });

  it('fails on a slot lock that differs from the library output', async () => {
    const spec = specOf(PROJECTS[0]);
    spec.assets[0].asset.sha256 = 'b'.repeat(64);
    const locked = createCatalog([{ spec, format: moenarchShort() }], PROJECTS[0]);
    const result = await materializeProject(PROJECTS[0], environment(freshRoot(), { catalog: locked }));
    expect(result).toMatchObject({ ok: false, error: { reason: 'asset-lock-mismatch', slot: 'council-hall' } });
  });
});

describe('the mediaReveal composition role', () => {
  it('is optional, closed and kept in canonical form', () => {
    const spec = specOf(PROJECTS[0]);
    expect(serializeVideoSpec(assertVideoSpec(spec))).toBe(readFileSync(join(FIXTURES, `${PROJECTS[0]}.videospec.json`), 'utf8'));
    spec.scenes[1].payload.role = 'background';
    const result = parseVideoSpec(spec);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.diagnostics).toEqual([{ path: '$.scenes[1].payload.role', message: 'unknown media role "background"; v1 supports hero, inset' }]);
  });
});

describe('the no-generation fixture through the composition path', () => {
  it('materializes, resolves a render job and plans both treatments from pre-resolved assets', async () => {
    const root = freshRoot();
    for (const id of PROJECTS) {
      const materialized = await materializeProject(id, environment(root));
      if (!materialized.ok) throw new Error(materialized.error.message);
      const parsed = parseRenderArgs(['--project', id]);
      if (!parsed.ok) throw new Error(parsed.error.message);
      const resolved = resolveRenderJob(parsed.args, { catalog, cwd: ROOT, assetStore: root, materialized: materialized.slots });
      if (!resolved.ok) throw new Error(resolved.error.message);
      expect(resolved.job.assets).toHaveLength(1);
      expect(resolved.job.assets[0].sha256).toBe(materialized.slots[0].asset.sha256);
      expect(catalog.resolve(id).ok).toBe(true);
    }
    const roles = PROJECTS.map((id) => planMoenarchShort(assertVideoSpec(specOf(id))).scenes.find((scene) => scene.kind === 'mediaReveal')!.layout.media!.role);
    expect(roles).toEqual(['inset', 'hero']);
  });
});
