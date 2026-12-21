import { memo, type CSSProperties } from 'react';
import { AbsoluteFill, Img, OffthreadVideo, Sequence } from 'remotion';

import { Scale } from '@/components/remotion/scale';

import { ContentFrame, Entrance, TextBlock, type MoenarchSceneProps } from './parts';

/**
 * Illustration/media reveal, and clip insert (#19). The media's composition role picks the token
 * treatment (#18): a `hero` fills the frame under a scrim; an `inset` is cropped into a matted,
 * bordered window and (for an image) pushed in slowly over the scene. A clip plays from its trim
 * point over the scene's planned window, cropped by the same treatment; it brings its own motion.
 * Either way an optional caption sits at the bottom.
 */
export const MediaRevealScene = memo(function MediaRevealScene({ scene, tokens, enterFrom }: MoenarchSceneProps) {
  const media = scene.layout.media!;
  const { fit, focalPoint, scrim, roles, clip } = tokens.media;
  const treatment = roles[media.role];
  const caption = scene.layout.blocks.find((block) => block.role === 'caption');
  const tint = (opacity: number) => `color-mix(in srgb, ${scrim.color} ${opacity * 100}%, transparent)`;
  const style: CSSProperties = {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: fit,
    objectPosition: `${focalPoint.x * 100}% ${focalPoint.y * 100}%`,
  };
  const src = `${import.meta.env.BASE_URL}${media.staticPath}`;
  const video = media.video;
  const picture = video?.window ? (
    <Sequence from={video.window.from} durationInFrames={video.window.durationInFrames} layout="none">
      <OffthreadVideo
        data-moenarch-media=""
        data-moenarch-media-role={media.role}
        data-moenarch-clip=""
        src={src}
        aria-label={media.alt}
        trimBefore={video.trimBeforeInFrames}
        muted={video.audio === 'mute'}
        volume={video.audio === 'duck' ? clip.duckVolume : 0}
        style={style}
      />
    </Sequence>
  ) : (
    <Img data-moenarch-media="" data-moenarch-media-role={media.role} src={src} alt={media.alt} style={style} />
  );
  const box = treatment.matte?.window;
  const sceneEnd = scene.from + scene.durationInFrames;
  const motion = video ? null : treatment.motion;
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
        {motion ? (
          <Scale
            startFrame={enterFrom}
            durationInFrames={Math.max(sceneEnd - enterFrom, 1)}
            from={motion.scaleFrom}
            to={motion.scaleTo}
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
