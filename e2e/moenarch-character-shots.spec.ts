// Acceptance for issue #20 (Flat Stories character shots) in the Pages app.
//
// `?project=moenarch-character-shots` plays one reusable Flat Stories character (the Nova `hello`
// sheet from src/content/characters/library.json) in the four house-style shots. At a settled frame
// of every scene, the scene is a `character` scene marked with its shot, the character sheet image
// is loaded from its content-addressed path, and the character's clipping box is where the plan
// put it. The animation advances with the frame and is a pure function of it: seeking away and back
// shows the same cell, so headless frames stay seekable.
import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import { planMoenarchShort } from '../src/formats/moenarch-short/plan.ts';
import { assertVideoSpec } from '../src/spec/video-spec.ts';

const PROJECT_ID = 'moenarch-character-shots';
const spec = assertVideoSpec(
  JSON.parse(readFileSync(new URL('../src/spec/fixtures/moenarch-character-shots.videospec.json', import.meta.url), 'utf8')),
);
const plan = planMoenarchShort(spec);
const sheetSha = spec.assets.find((slot) => slot.id === 'nova')!.asset.sha256;

async function open(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`/?project=${PROJECT_ID}`);
  await page.waitForFunction(() => window.__latencyPlayer !== undefined);
  return errors;
}

async function seek(page: Page, frame: number) {
  await page.evaluate(async (target) => {
    const player = window.__latencyPlayer!;
    player.pause();
    player.seekTo(target);
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }, frame);
  await expect.poll(() => page.evaluate(() => window.__latencyPlayer!.getCurrentFrame())).toBe(frame);
  await page.waitForFunction(() =>
    [...document.querySelectorAll('[data-moenarch-root] img')].every((image) => (image as HTMLImageElement).complete),
  );
}

/** The character sheet of a mounted scene: image state, its clipping box and offset, in composition pixels. */
async function character(page: Page, sceneId: string, alt: string) {
  return page.locator('[data-moenarch-root]').evaluate(
    (root, [id, altText, width]) => {
      const rootRect = root.getBoundingClientRect();
      const scale = rootRect.width / (width as number);
      const scene = root.querySelector(`[data-moenarch-scene="${id}"]`);
      const image = [...(scene?.querySelectorAll('img') ?? [])].find((candidate) => candidate.alt === altText);
      if (!scene || !image) return null;
      const clip = image.parentElement!.getBoundingClientRect();
      const picture = image.getBoundingClientRect();
      return {
        kind: scene.getAttribute('data-moenarch-kind'),
        shot: scene.querySelector('[data-moenarch-character-shot]')?.getAttribute('data-moenarch-character-shot') ?? null,
        path: new URL(image.currentSrc || image.src, document.baseURI).pathname,
        loaded: image.complete && image.naturalWidth > 0,
        box: {
          left: Math.round((clip.left - rootRect.left) / scale),
          top: Math.round((clip.top - rootRect.top) / scale),
          width: Math.round(clip.width / scale),
          height: Math.round(clip.height / scale),
        },
        offset: [Math.round((picture.left - clip.left) / scale), Math.round((picture.top - clip.top) / scale)],
      };
    },
    [sceneId, altText(sceneId), spec.output.width] as const,
  );
}

const altText = (sceneId: string) => {
  const scene = spec.scenes.find((candidate) => candidate.id === sceneId)!;
  return scene.kind === 'character' ? scene.payload.alt : '';
};

/** The last frame before the scene's outgoing transition (or the outro). */
function settled(sceneId: string) {
  const scene = plan.scenes.find((candidate) => candidate.id === sceneId)!;
  const outgoing = plan.transitions.find((transition) => transition.fromSceneId === sceneId);
  return Math.min(outgoing ? outgoing.from : scene.from + scene.durationInFrames, plan.outro.from) - 1;
}

test('plays one Flat Stories character in every house-style shot', async ({ page }) => {
  const errors = await open(page);
  for (const scene of plan.scenes) {
    const frame = settled(scene.id);
    await seek(page, frame);
    const state = await character(page, scene.id, altText(scene.id));
    expect(state, scene.id).not.toBeNull();
    const planned = scene.layout.character!;
    expect(state!.kind, scene.id).toBe('character');
    expect(state!.shot, scene.id).toBe(planned.shot);
    expect(state!.loaded, scene.id).toBe(true);
    expect(state!.path, scene.id).toContain(sheetSha);
    expect(state!.box, scene.id).toEqual(planned.box);
  }
  expect(errors).toEqual([]);
});

test('advances the animation with the frame and seeks back to the same cell', async ({ page }) => {
  await open(page);
  const scene = plan.scenes[0];
  const read = async (frame: number) => {
    await seek(page, frame);
    return (await character(page, scene.id, altText(scene.id)))!.offset;
  };
  const early = await read(30);
  const later = await read(40);
  expect(later).not.toEqual(early);
  expect(await read(30)).toEqual(early);
  // Keyboard: playing and pausing from the player keeps the same frame-to-cell mapping.
  await page.locator('[data-moenarch-root]').click();
  await page.keyboard.press('Space');
  await page.keyboard.press('Space');
  expect(await read(30)).toEqual(early);
});
