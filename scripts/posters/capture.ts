// Writes the still of every video in src/gallery.ts to public/posters/<id>.jpg, from the real
// Player. Run `bun run posters` after a change to a video that shows in its still.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { chromium } from '@playwright/test';

import { GALLERY, posterPath } from '../../src/gallery.ts';

const PORT = 4311;
const PUBLIC_DIR = join(import.meta.dirname, '..', '..', 'public');
/** Longest side of a still, in pixels. */
const LONG_SIDE = 960;

const server = spawn(
  'node_modules/.bin/vite',
  ['preview', '--outDir', '.cache/budget-dist', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
  { stdio: ['ignore', 'pipe', 'inherit'] },
);
try {
  await new Promise<void>((resolve, reject) => {
    server.stdout.on('data', (data: Buffer) => data.includes('Local') && resolve());
    server.on('exit', () => reject(new Error('the preview server stopped')));
  });
  mkdirSync(join(PUBLIC_DIR, 'posters'), { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [id, { posterFrame }] of Object.entries(GALLERY)) {
    await page.goto(`http://127.0.0.1:${PORT}/?project=${id}`);
    await page.waitForFunction(() => '__latencyPlayer' in window);
    const [width, height] = await page
      .locator('[data-composition-id]')
      .evaluate((element) => [Number(element.getAttribute('data-width')), Number(element.getAttribute('data-height'))]);
    const scale = LONG_SIDE / Math.max(width, height);
    const size = { width: Math.round(width * scale), height: Math.round(height * scale) };
    await page.setViewportSize(size);
    // Only the composition, at exactly the size of the window.
    await page.addStyleTag({
      content: `
        [data-composition-id] { position: fixed !important; inset: 0; z-index: 9; width: ${size.width}px !important; max-width: none !important; }
        .poster, .context-overlay, .showcase-overlay { display: none !important; }`,
    });
    await page.evaluate((target) => {
      const player = (window as unknown as { __latencyPlayer: { pause(): void; seekTo(frame: number): void } }).__latencyPlayer;
      player.pause();
      player.seekTo(target);
    }, posterFrame);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.waitForLoadState('networkidle');
    // The Player scales its picture to the new window a moment after the resize.
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(PUBLIC_DIR, posterPath(id)), type: 'jpeg', quality: 82 });
    console.log(posterPath(id), size);
  }
  await browser.close();
} finally {
  server.kill();
}
