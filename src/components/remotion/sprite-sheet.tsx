'use client';

import type { CSSProperties } from 'react';
import { Img, useCurrentFrame, useVideoConfig } from 'remotion';

/**
 * The sheet cell shown `localFrame` frames after the animation starts at the composition's
 * `outputFps`: integer arithmetic only, so a frame is the same from any seek. A loop repeats;
 * otherwise the last cell holds. Before the start, the first cell shows.
 */
export function spriteFrameIndex(sheet: { frames: number; fps: number; loop: boolean }, localFrame: number, outputFps: number): number {
  const index = Math.floor((Math.max(localFrame, 0) * sheet.fps) / outputFps);
  return sheet.loop ? index % sheet.frames : Math.min(index, sheet.frames - 1);
}

export type SpriteSheetProps = {
  /** A grid of equally sized cells, read left to right, top to bottom. */
  src: string;
  alt: string;
  frames: number;
  columns: number;
  /** Cells per second; at most the composition's frame rate. */
  fps: number;
  loop: boolean;
  /** The composition frame the first cell shows at. */
  startFrame?: number;
  /** Drawn size of one cell. */
  width: number;
  height: number;
  className?: string;
  style?: CSSProperties;
};

/**
 * Plays a sprite sheet: one cell per sheet frame, chosen from the current frame only. The sheet is
 * one image loaded once; each frame only moves it inside a clipping box.
 */
export function SpriteSheet({ src, alt, frames, columns, fps, loop, startFrame = 0, width, height, className, style }: SpriteSheetProps) {
  const frame = useCurrentFrame();
  const { fps: outputFps } = useVideoConfig();
  const index = spriteFrameIndex({ frames, fps, loop }, frame - startFrame, outputFps);
  const rows = Math.ceil(frames / columns);
  return (
    <div className={className} style={{ ...style, width, height, overflow: 'hidden', position: 'relative' }}>
      <Img
        src={src}
        alt={alt}
        style={{
          position: 'absolute',
          left: -(index % columns) * width,
          top: -Math.floor(index / columns) * height,
          width: width * columns,
          height: height * rows,
          maxWidth: 'none',
        }}
      />
    </div>
  );
}
