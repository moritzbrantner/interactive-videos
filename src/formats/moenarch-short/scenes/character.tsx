import { memo, type CSSProperties, type ReactNode } from 'react';
import { AbsoluteFill, Img } from 'remotion';

import { SpriteSheet } from '@/components/remotion/sprite-sheet';

import { Entrance, TextBlock, type MoenarchSceneProps } from './parts';

/**
 * Flat Stories character shot (#20): a character sheet played from the scene's first frame on
 * screen, in the box the plan placed it in, with the shot's text and content. Content is framed in
 * the shot's window with the `inset` role's matte, border and corners, or fills the frame under the
 * `hero` scrim in a foreground overlay. A background character is drawn behind the framed content.
 */
export const CharacterScene = memo(function CharacterScene({ scene, tokens, enterFrom }: MoenarchSceneProps) {
  const character = scene.layout.character!;
  const media = scene.layout.media;
  const text = scene.layout.blocks.find((block) => block.role === 'text');
  const { fit, focalPoint, scrim, roles } = tokens.media;
  const inset = roles.inset;
  const tint = (opacity: number) => `color-mix(in srgb, ${scrim.color} ${opacity * 100}%, transparent)`;
  const src = (path: string) => `${import.meta.env.BASE_URL}${path}`;
  const picture = (style: CSSProperties) =>
    media ? (
      <Img
        data-moenarch-media=""
        data-moenarch-media-role={media.role}
        src={src(media.staticPath)}
        alt={media.alt}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: fit, objectPosition: `${focalPoint.x * 100}% ${focalPoint.y * 100}%`, ...style }}
      />
    ) : null;

  const box = (value: { left: number; top: number; width: number; height: number }): CSSProperties => ({
    position: 'absolute',
    left: value.left,
    top: value.top,
    width: value.width,
    height: value.height,
  });

  const figure = (
    <Entrance tokens={tokens} enterFrom={enterFrom} step={0} style={box(character.box)}>
      <SpriteSheet
        src={src(character.staticPath)}
        alt={character.alt}
        frames={character.sheet.frames}
        columns={character.sheet.columns}
        fps={character.sheet.fps}
        loop={character.sheet.loop}
        startFrame={character.startFrame ?? enterFrom}
        width={character.box.width}
        height={character.box.height}
      />
    </Entrance>
  );

  let content: ReactNode = null;
  if (media && character.window) {
    content = (
      <Entrance
        tokens={tokens}
        enterFrom={enterFrom}
        step={1}
        style={{ ...box(character.window), overflow: 'hidden', borderRadius: inset.cornerRadius, background: tokens.palette[inset.matte.color] }}
      >
        {picture({})}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: inset.cornerRadius,
            boxShadow: `inset 0 0 0 ${inset.border.width}px ${tokens.palette[inset.border.color]}`,
          }}
        />
      </Entrance>
    );
  } else if (media) {
    content = (
      <>
        <AbsoluteFill>{picture({})}</AbsoluteFill>
        <AbsoluteFill style={{ background: `linear-gradient(to bottom, ${tint(scrim.opacityTop)}, ${tint(scrim.opacityBottom)})` }} />
      </>
    );
  }

  return (
    <div data-moenarch-character-shot={character.shot} style={{ position: 'absolute', inset: 0 }}>
      {media && !character.window ? content : null}
      {character.depth === 'background' ? figure : null}
      {media && character.window ? content : null}
      {character.depth === 'foreground' ? figure : null}
      {text && character.text ? (
        <Entrance
          tokens={tokens}
          enterFrom={enterFrom}
          step={2}
          style={{ position: 'absolute', left: character.text.left, top: character.text.top, width: character.text.width }}
        >
          <TextBlock block={text} tokens={tokens} />
        </Entrance>
      ) : null}
    </div>
  );
});
