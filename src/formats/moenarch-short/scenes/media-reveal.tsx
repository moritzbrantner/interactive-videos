import { memo, type CSSProperties } from 'react';
import { AbsoluteFill, Img } from 'remotion';

import { Scale } from '@/components/remotion/scale';

import { ContentFrame, Entrance, TextBlock, type MoenarchSceneProps } from './parts';

/**
 * Illustration/media reveal. The image's composition role picks the token treatment (#18): a
 * `hero` fills the frame under a scrim; an `inset` is cropped into a matted, bordered window and
 * pushed in slowly over the scene. Either way an optional caption sits at the bottom.
 */
export const MediaRevealScene = memo(function MediaRevealScene({ scene, tokens, enterFrom }: MoenarchSceneProps) {
  const media = scene.layout.media!;
  const { fit, focalPoint, scrim, roles } = tokens.media;
  const treatment = roles[media.role];
  const caption = scene.layout.blocks.find((block) => block.role === 'caption');
  const tint = (opacity: number) => `color-mix(in srgb, ${scrim.color} ${opacity * 100}%, transparent)`;
  const image: CSSProperties = {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: fit,
    objectPosition: `${focalPoint.x * 100}% ${focalPoint.y * 100}%`,
  };
  const picture = <Img data-moenarch-media="" data-moenarch-media-role={media.role} src={`${import.meta.env.BASE_URL}${media.staticPath}`} alt={media.alt} style={image} />;
  const box = treatment.matte?.window;
  const sceneEnd = scene.from + scene.durationInFrames;
  return (
    <>
      {treatment.matte ? <AbsoluteFill style={{ background: tokens.palette[treatment.matte.color] }} /> : null}
      <Entrance
        tokens={tokens}
        enterFrom={enterFrom}
        step={0}
        style={{
          position: 'absolute',
          ...(box ? { top: box.top, right: box.right, bottom: box.bottom, left: box.left } : { inset: 0 }),
          overflow: 'hidden',
          borderRadius: treatment.cornerRadius,
        }}
      >
        {treatment.motion ? (
          <Scale
            startFrame={enterFrom}
            durationInFrames={Math.max(sceneEnd - enterFrom, 1)}
            from={treatment.motion.scaleFrom}
            to={treatment.motion.scaleTo}
            style={{ position: 'absolute', inset: 0 }}
          >
            {picture}
          </Scale>
        ) : (
          picture
        )}
        {treatment.border ? (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              borderRadius: treatment.cornerRadius,
              boxShadow: `inset 0 0 0 ${treatment.border.width}px ${tokens.palette[treatment.border.color]}`,
            }}
          />
        ) : null}
      </Entrance>
      {treatment.matte ? null : (
        <AbsoluteFill
          style={{ background: `linear-gradient(to bottom, ${tint(scrim.opacityTop)}, ${tint(scrim.opacityBottom)})` }}
        />
      )}
      {caption ? (
        <ContentFrame tokens={tokens} align="end">
          <Entrance tokens={tokens} enterFrom={enterFrom} step={2}>
            <TextBlock block={caption} tokens={tokens} />
          </Entrance>
        </ContentFrame>
      ) : null}
    </>
  );
});
