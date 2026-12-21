// Acceptance for issue #21 (reusable 3D scene shots) in the Pages app.
//
// `?project=moenarch-mesh-shots` shows one resolved mesh (the asset-tooling amphora from
// src/content/meshes/library.json) in the three framings and camera motions. At a settled frame of
// every scene, the scene is a `mesh` scene marked with its framing and camera, the primitive's SVG
// draws every triangle of the locked mesh, and its box is where the plan put it. The camera moves
// with the frame and is a pure function of it: frames reached out of order, by seeking away and
// back or after playing, draw the same geometry.
import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import { planMoenarchShort } from '../src/formats/moenarch-short/plan.ts';
import { assertVideoSpec } from '../src/spec/video-spec.ts';

const PROJECT_ID = 'moenarch-mesh-shots';
const spec = assertVideoSpec(
  JSON.parse(readFileSync(new URL('../src/spec/fixtures/moenarch-mesh-shots.videospec.json', import.meta.url), 'utf8')),
);
const plan = planMoenarchShort(spec);
const triangles = spec.assets.find((slot) => slot.id === 'amphora')!.asset.metadata.triangles as number;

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
}

/** The mesh shot of a mounted scene: its marks, box (composition pixels) and drawn polygons. */
async function shot(page: Page, sceneId: string) {
  return page.locator('[data-moenarch-root]').evaluate(
    (root, [id, width]) => {
      const rootRect = root.getBoundingClientRect();
      const scale = rootRect.width / (width as number);
      const scene = root.querySelector(`[data-moenarch-scene="${id}"]`);
      const marked = scene?.querySelector('[data-moenarch-mesh-shot]');
      const figure = scene?.querySelector('[data-moenarch-mesh]');
      if (!scene || !marked || !figure) return null;
      // The entrance box is the figure's parent; untransformed, so its rect is the planned box.
      const box = figure.parentElement!.getBoundingClientRect();
      return {
        kind: scene.getAttribute('data-moenarch-kind'),
        framing: marked.getAttribute('data-moenarch-mesh-shot'),
        camera: marked.getAttribute('data-moenarch-mesh-camera'),
        label: figure.getAttribute('aria-label'),
        box: {
          left: Math.round((box.left - rootRect.left) / scale),
          top: Math.round((box.top - rootRect.top) / scale),
          width: Math.round(box.width / scale),
          height: Math.round(box.height / scale),
        },
        polygons: [...figure.querySelectorAll('polygon')].map((polygon) => polygon.getAttribute('points')),
      };
    },
    [sceneId, spec.output.width] as const,
  );
}

/** The last frame before the scene's outgoing transition (or the outro). */
function settled(sceneId: string) {
  const scene = plan.scenes.find((candidate) => candidate.id === sceneId)!;
  const outgoing = plan.transitions.find((transition) => transition.fromSceneId === sceneId);
  return Math.min(outgoing ? outgoing.from : scene.from + scene.durationInFrames, plan.outro.from) - 1;
}

test('shows one resolved mesh in every framing and camera', async ({ page }) => {
  const errors = await open(page);
  for (const scene of plan.scenes) {
    await seek(page, settled(scene.id));
    const state = await shot(page, scene.id);
    expect(state, scene.id).not.toBeNull();
    const planned = scene.layout.mesh!;
    expect(state!.kind, scene.id).toBe('mesh');
    expect([state!.framing, state!.camera], scene.id).toEqual([planned.framing, planned.camera]);
    expect(state!.label, scene.id).toBe(planned.alt);
    expect(state!.box, scene.id).toEqual(planned.box);
    expect(state!.polygons, scene.id).toHaveLength(triangles);
  }
  expect(errors).toEqual([]);
});

test('moves the camera with the frame and draws the same geometry out of order', async ({ page }) => {
  await open(page);
  const orbit = plan.scenes.find((scene) => scene.id === 'orbit')!;
  const read = async (frame: number) => {
    await seek(page, frame);
    return (await shot(page, orbit.id))!.polygons;
  };
  const late = await read(orbit.from + 60);
  const early = await read(orbit.from + 20);
  expect(early).not.toEqual(late);
  expect(await read(orbit.from + 60)).toEqual(late);
  // Keyboard: playing and pausing from the player leaves the frame-to-geometry mapping unchanged.
  await page.locator('[data-moenarch-root]').click();
  await page.keyboard.press('Space');
  await page.keyboard.press('Space');
  expect(await read(orbit.from + 20)).toEqual(early);
});
