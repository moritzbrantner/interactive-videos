// Flat Stories character shots (#20): the export handoff (fail-closed SVG subset, sheet packing),
// the character library, reuse of one character asset across projects, the `character` scene and
// its plan in the moenarch-short pack.
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { CHARACTER_LIBRARY_PATH, characterRequestKey, loadCharacterLibrary, parseCharacterLibrary } from '@/assets/characters';
import { packCharacterSheet, parseFlatStoriesSvg } from '@/assets/flat-stories-export';
import { materializeProject, type MaterializeEnvironment } from '@/assets/materialize';
import { createCatalog } from '@/catalog/catalog';
import { spriteFrameIndex } from '@/components/remotion/sprite-sheet';
import { moenarchShort } from '@/formats/moenarch-short';
import { planMoenarchShort } from '@/formats/moenarch-short/plan';
import { assertVideoSpec, parseVideoSpec, serializeVideoSpec } from '@/spec/video-spec';

type Json = Record<string, any>;

const ROOT = join(import.meta.dirname, '..', '..');
const EXPORTS = join(import.meta.dirname, 'fixtures', 'flat-stories');
const SHOTS = 'moenarch-character-shots';
const REUSE = 'character-reuse';
const readJson = (path: string): Json => JSON.parse(readFileSync(path, 'utf8'));
const specPaths: Record<string, string> = {
  [SHOTS]: join(ROOT, 'src', 'spec', 'fixtures', `${SHOTS}.videospec.json`),
  [REUSE]: join(import.meta.dirname, 'fixtures', REUSE, `${REUSE}.videospec.json`),
};
const requestPaths: Record<string, string> = {
  [SHOTS]: join(ROOT, 'src', 'spec', 'fixtures', `${SHOTS}.asset-requests.json`),
  [REUSE]: join(import.meta.dirname, 'fixtures', REUSE, `${REUSE}.asset-requests.json`),
};
const spec = (id = SHOTS) => readJson(specPaths[id]);
const exported = (name: string) => readFileSync(join(EXPORTS, name), 'utf8');
const diagnostics = (document: unknown) => {
  const result = parseVideoSpec(document);
  return result.ok ? [] : result.diagnostics.map((diagnostic) => `${diagnostic.path}: ${diagnostic.message}`);
};

const catalogOf = (...documents: Json[]) =>
  createCatalog(
    documents.map((document) => ({ spec: document, format: moenarchShort() })),
    documents[0].project.id,
  );

const tmp = mkdtempSync(join(tmpdir(), 'iv-characters-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
let count = 0;
const freshRoot = () => join(tmp, `root-${(count += 1)}`);
const environment = (root: string, overrides: Partial<MaterializeEnvironment> = {}): MaterializeEnvironment => ({
  catalog: catalogOf(spec(SHOTS), spec(REUSE)),
  root,
  sourceRoot: ROOT,
  requests: (id) => readJson(requestPaths[id]),
  ...overrides,
});

describe('the Flat Stories export handoff', () => {
  it('accepts frames written by the Flat Stories static SVG exporter', () => {
    const frame = parseFlatStoriesSvg(exported('hello-000.svg'));
    expect(frame).toMatchObject({ width: 900, height: 600, title: 'Nova character study' });
    expect(frame.body.startsWith('<g id="nova"')).toBe(true);
    expect(frame.body.endsWith('</g>')).toBe(true);
  });

  it('refuses export features outside the supported static subset, naming them', () => {
    const base = exported('hello-000.svg');
    const inject = (markup: string) => base.replace('<g id="nova"', `${markup}<g id="nova"`);
    const cases: [string, RegExp][] = [
      [inject('<animate attributeName="opacity" dur="1s"/>'), /the element <animate>/],
      [inject('<image x="0" y="0" width="10" height="10"/>'), /the element <image>/],
      [inject('<linearGradient id="g"></linearGradient>'), /the element <linearGradient>/],
      [inject('<script>alert(1)</script>'), /the element <script>/],
      [inject('<!-- editor note -->'), /a comment/],
      [base.replace('fill="#5b7cfa"', 'fill="url(#g)"'), /fill="url\(#g\)" on <path>/],
      [base.replace('<g id="nova"', '<g id="nova" style="filter:blur(2px)"'), /the attribute "style" on <g>/],
      [base.replace('width="900"', 'width="900.5"'), /non-integer document size/],
      [base.replace('viewBox="0 0 900 600"', 'viewBox="10 0 900 600"'), /the viewBox/],
      [base.replace('</title>', '</title>loose text'), /text outside <title> and <text>/],
    ];
    for (const [svg, message] of cases) {
      expect(() => parseFlatStoriesSvg(svg, 'broken.svg'), String(message)).toThrow(message);
    }
    expect(() => parseFlatStoriesSvg(inject('<animate/>'), 'broken.svg')).toThrow(/^broken\.svg: .*export the frame from Flat Stories/);
    expect(() => parseFlatStoriesSvg(base.replace(/<\/svg>$/, ''))).toThrow(/not closed/);
  });

  it('packs frames into one deterministic sheet with its facts', () => {
    const frames = ['hello-000.svg', 'hello-006.svg'].map((name) => ({ name, svg: exported(name) }));
    const packed = packCharacterSheet(frames, { fps: 12, loop: true, crop: { x: 240, y: 120, width: 440, height: 500 } });
    expect(packed.sheet).toEqual({ frameWidth: 440, frameHeight: 500, frames: 2, columns: 2, fps: 12, loop: true });
    expect(packCharacterSheet(frames, { fps: 12, loop: true, crop: { x: 240, y: 120, width: 440, height: 500 } }).svg).toBe(packed.svg);
    expect(packed.svg).toContain('<svg x="440" y="0" width="440" height="500" viewBox="240 120 440 500">');
    // The sheet is itself plain SVG, and a cell holds the exported frame body unchanged.
    expect(packed.svg).toContain(parseFlatStoriesSvg(frames[1].svg).body);
    expect(() => packCharacterSheet(frames, { fps: 0, loop: true })).toThrow(/positive integer/);
    expect(() => packCharacterSheet([frames[0], { name: 'wide.svg', svg: frames[1].svg.replaceAll('900', '960') }], { fps: 12, loop: true })).toThrow(
      /wide\.svg is 960 × 600, not 900 × 600/,
    );
  });

  it('the checked-in sheet holds exactly those exported frames', () => {
    const library = loadCharacterLibrary();
    const entry = library.entries.get('nova/hello')!;
    const sheet = readFileSync(join(ROOT, entry.file), 'utf8');
    expect(entry.sheet).toEqual({ frameWidth: 440, frameHeight: 500, frames: 24, columns: 5, fps: 12, loop: true });
    expect(entry.origin).toMatchObject({ kind: 'flat-stories', repository: 'moritzbrantner/flat-stories', animation: 'hello' });
    const cells = [...sheet.matchAll(/<svg x="\d+" y="\d+" width="440" height="500" viewBox="240 120 440 500">(.*?)<\/svg>(?=<svg x=|<\/svg>)/g)].map((match) => match[1]);
    expect(cells).toHaveLength(24);
    expect(cells[0]).toBe(parseFlatStoriesSvg(exported('hello-000.svg')).body);
    expect(cells[6]).toBe(parseFlatStoriesSvg(exported('hello-006.svg')).body);
  });
});

describe('the sprite sheet primitive', () => {
  it('picks a cell from the frame alone: loop, hold and the frame-rate ratio', () => {
    const loop = { frames: 24, fps: 12, loop: true };
    expect([0, 1, 2, 3, 4, 5].map((frame) => spriteFrameIndex(loop, frame, 30))).toEqual([0, 0, 0, 1, 1, 2]);
    expect(spriteFrameIndex(loop, 60, 30)).toBe(0);
    expect(spriteFrameIndex(loop, 62, 30)).toBe(0);
    expect(spriteFrameIndex(loop, 63, 30)).toBe(1);
    expect(spriteFrameIndex(loop, -10, 30)).toBe(0);
    expect(spriteFrameIndex({ ...loop, loop: false }, 600, 30)).toBe(23);
  });
});

describe('the character library', () => {
  it('is a valid checked-in library', () => {
    expect([...loadCharacterLibrary(CHARACTER_LIBRARY_PATH).entries.keys()]).toEqual(['nova/hello']);
  });

  it('rejects malformed keys, facts and origins', () => {
    const document = readJson(CHARACTER_LIBRARY_PATH);
    const broken = (edit: (entry: Json, copy: Json) => void) => {
      const copy = structuredClone(document);
      edit(copy.entries['nova/hello'], copy);
      return () => parseCharacterLibrary(copy);
    };
    expect(broken((entry, copy) => (copy.entries['Nova Hello'] = entry))).toThrow(/keys are "<character>\/<animation>"/);
    expect(broken((entry) => (entry.sheet.columns = 30))).toThrow(/"sheet" must be/);
    expect(broken((entry) => (entry.output.mediaType = 'image/png'))).toThrow(/mediaType image\/svg\+xml/);
    expect(broken((entry) => (entry.origin.commit = 'main'))).toThrow(/full commit hash/);
    expect(broken((entry) => (entry.origin.rig = {}))).toThrow(/unknown fields rig/);
    expect(() => characterRequestKey('nova')).toThrow(/<character>\/<animation>/);
  });
});

describe('materializing character slots', () => {
  it('two projects naming one character share one content-addressed asset', async () => {
    const root = freshRoot();
    const results = [await materializeProject(SHOTS, environment(root)), await materializeProject(REUSE, environment(root))];
    const slots = results.map((result) => {
      if (!result.ok) throw new Error(result.error.message);
      return result.slots.find((slot) => slot.character)!;
    });
    expect(slots.map((slot) => slot.id)).toEqual(['nova', 'host']);
    expect(slots[1].asset).toEqual(slots[0].asset);
    expect(slots[0]).toMatchObject({ status: 'local', character: { key: 'nova/hello', origin: { kind: 'flat-stories' } } });
    // Both projects' character and the shots' content image: two objects in the store.
    const objects = join(root, '.asset-tooling', 'objects', 'v1', 'sha256');
    expect(existsSync(objects) && readdirSync(objects).flatMap((prefix) => readdirSync(join(objects, prefix))).length).toBe(2);
  });

  it('fails before rendering when the character is missing or the lock disagrees', async () => {
    const missing = await materializeProject(REUSE, environment(freshRoot(), { characters: () => ({ entries: new Map() }) }));
    expect(missing).toMatchObject({ ok: false, error: { reason: 'materialize-failed', slot: 'host' } });
    if (!missing.ok) expect(missing.error.message).toContain('bun scripts/characters/add.ts nova/hello');

    const facts = spec(REUSE);
    facts.assets[0].asset.metadata.fps = 24;
    const wrongFacts = await materializeProject(REUSE, environment(freshRoot(), { catalog: catalogOf(facts) }));
    expect(wrongFacts).toMatchObject({ ok: false, error: { reason: 'asset-lock-mismatch', slot: 'host' } });

    const bytes = spec(REUSE);
    bytes.assets[0].asset.sha256 = 'b'.repeat(64);
    const wrongBytes = await materializeProject(REUSE, environment(freshRoot(), { catalog: catalogOf(bytes) }));
    expect(wrongBytes).toMatchObject({ ok: false, error: { reason: 'asset-lock-mismatch', slot: 'host' } });

    const unnamed = await materializeProject(REUSE, environment(freshRoot(), { requests: () => ({ ...readJson(requestPaths[REUSE]), slots: { host: { character: 'nova' } } }) }));
    expect(unnamed).toMatchObject({ ok: false, error: { reason: 'invalid-requests', slot: 'host' } });
  });
});

describe('the character scene', () => {
  it('is canonical and round-trips byte for byte', () => {
    for (const id of [SHOTS, REUSE]) expect(serializeVideoSpec(assertVideoSpec(spec(id)))).toBe(readFileSync(specPaths[id], 'utf8'));
  });

  it('takes exactly the fields each shot draws', () => {
    const edit = (index: number, change: (payload: Json) => void) => {
      const document = spec();
      change(document.scenes[index].payload);
      return diagnostics(document);
    };
    expect(edit(0, (payload) => delete payload.text)).toEqual(['$.scenes[0].payload.text: a presenter shot needs text']);
    expect(edit(0, (payload) => (payload.content = { image: 'exhibit', alt: 'x' }))).toEqual(['$.scenes[0].payload.content: a presenter shot shows no content']);
    expect(edit(1, (payload) => (payload.side = 'right'))).toEqual(['$.scenes[1].payload.side: a reaction shot centres the character']);
    expect(edit(2, (payload) => delete payload.content)).toEqual(['$.scenes[2].payload.content: a pointAt shot needs content']);
    expect(edit(2, (payload) => (payload.depth = 'background'))).toEqual(['$.scenes[2].payload.depth: only an overlay shot has a depth']);
    expect(edit(0, (payload) => (payload.shot = 'dance'))[0]).toMatch(/unknown character shot "dance"; v1 supports presenter, reaction, pointAt, overlay/);
    expect(edit(0, (payload) => (payload.rig = 'nova'))[0]).toMatch(/payload\.rig: unknown field/);
    expect(edit(2, (payload) => (payload.content.image = 'nova'))).toEqual([]);
    expect(edit(0, (payload) => (payload.character = 'exhibit'))[0]).toMatch(/image asset "exhibit" needs metadata \{ frameWidth, frameHeight, frames, columns, fps, loop \}/);
  });

  it('refuses a sheet faster than the output', () => {
    const document = spec();
    document.assets.find((slot: Json) => slot.id === 'nova').asset.metadata.fps = 60;
    expect(diagnostics(document)).toContain('$.scenes[0].payload.character: character sheet "nova" runs at 60 fps, above the output\'s 30 fps');
  });

  it('plans each shot: boxes from tokens, mirrored sides, the start frame and the depth', () => {
    const plan = planMoenarchShort(assertVideoSpec(spec()));
    expect(planMoenarchShort(assertVideoSpec(spec()))).toEqual(plan);
    const byId = Object.fromEntries(plan.scenes.map((scene) => [scene.id, scene.layout]));
    const sheet = { frames: 24, columns: 5, fps: 12, loop: true };
    expect(byId.presenter.character).toEqual({
      assetId: 'nova',
      staticPath: 'assets/sha256/a55ee68fee6c27f469b0d40f5256cadaf926f79d15cad1df85d9044476d72eb5.svg',
      alt: 'Nova waves hello',
      shot: 'presenter',
      sheet,
      // 440 × 500 fitted into 620 × 696: 612 × 696, standing on the box bottom (1536).
      box: { left: 48, top: 840, width: 612, height: 696 },
      depth: 'foreground',
      window: null,
      text: { left: 96, top: 264, width: 840 },
      startFrame: 0,
    });
    expect(byId.presenter.blocks.map((block) => block.lines)).toEqual([['Nova walks you', 'through it']]);
    // Centred in the reaction box; starts with the incoming lift (18 frames centred on 90).
    expect(byId.reaction.character).toMatchObject({ box: { left: 128, top: 600, width: 824, height: 936 }, startFrame: 81 });
    expect(byId['point-at'].character).toMatchObject({ window: { left: 352, top: 264, width: 584, height: 696 }, depth: 'foreground' });
    expect(byId['point-at'].media).toMatchObject({ assetId: 'exhibit', role: 'inset' });
    // `side: right` mirrors the foreground overlay; the content fills the frame as a hero.
    expect(byId['overlay-front'].character).toMatchObject({ box: { left: 556, width: 500 }, window: null, text: { left: 144, top: 1060, width: 400 } });
    expect(byId['overlay-front'].media).toMatchObject({ role: 'hero' });
    expect(byId['overlay-back'].character).toMatchObject({ depth: 'background', window: { left: 400, top: 880, width: 536, height: 456 } });
  });

  it('refuses text the shot cannot fit', () => {
    const document = spec();
    document.scenes[2].payload.text = 'A caption far too long to sit beside the framed exhibit in four short lines';
    expect(() => planMoenarchShort(assertVideoSpec(document))).toThrow(/point-at: text needs more than 4 lines of 14 characters within 400px/);
  });
});
