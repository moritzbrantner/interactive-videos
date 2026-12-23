import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const frame = vi.hoisted(() => ({ current: 0 }));

vi.mock('remotion', async () => {
  const actual = await vi.importActual<typeof import('remotion')>('remotion');
  return {
    ...actual,
    useCurrentFrame: () => frame.current,
    useVideoConfig: () => ({ fps: 30, width: 1280, height: 720, durationInFrames: 300 }),
  };
});

import { parseSubtitleText } from '@/lib/remotion/subtitle-formats';

import { Subtitles } from './subtitles';

function cueCss(text: string) {
  const ass = `[Script Info]
ScriptType: v4.00+
PlayResX: 1280
PlayResY: 720

[V4+ Styles]
Format: Name, Fontname, Fontsize, ScaleX, ScaleY, Angle, Alignment
Style: Default,Arial,42,120,100,0,2

[Events]
Format: Start, End, Style, Text
Dialogue: 0:00:00.00,0:00:04.00,Default,${text}`;
  const markup = renderToStaticMarkup(<Subtitles subtitleText={ass} format="ass" />);
  return markup.match(/aria-label="[^"]*" style="([^"]*)"/)?.[1] ?? '';
}

it('applies ASS \\fn and \\r<style> overrides', () => {
  const track = parseSubtitleText({
    format: 'ass',
    input: `[V4+ Styles]
Format: Name, Fontname, Fontsize
Style: Default,Arial,20
Style: Alt,Times,50

[Events]
Format: Start, End, Style, Text
Dialogue: 0:00:01.00,0:00:04.00,Default,{\\fnGeorgia}a{\\rAlt}b{\\r}c`,
  });
  expect(track.cues[0].spans.map((span) => [span.text, span.style?.fontFamily, span.style?.fontSize])).toEqual([
    ['a', 'Georgia', 20],
    ['b', 'Times', 50],
    ['c', 'Arial', 20],
  ]);
});

describe('styled ASS cues', () => {
  it('keeps the cue centered on its anchor when the style defines a scale', () => {
    frame.current = 60;
    expect(cueCss('Hello')).toContain('transform:translateX(-50%) scale(1.2, 1) rotate(0deg)');
    expect(cueCss('{\\pos(640,80)}Hello')).toContain(
      'transform:translate(-50%, -100%) scale(1.2, 1) rotate(0deg)',
    );
  });

  it('renders fades', () => {
    frame.current = 15;
    expect(cueCss('{\\fad(1000,0)}Hello')).toContain('opacity:0.5');
    frame.current = 60;
    expect(cueCss('{\\fad(1000,0)}Hello')).toContain('opacity:1');
  });

  it('applies an alpha override once', () => {
    frame.current = 60;
    expect(cueCss('{\\alpha&HFF&}Hello')).toContain('opacity:1');
  });
});
