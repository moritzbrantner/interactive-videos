import { memo, type CSSProperties } from 'react';
import { AbsoluteFill } from 'remotion';

import { MeshScene } from '@/components/remotion/mesh-scene';
import { Scale } from '@/components/remotion/scale';

import { ContentFrame, Entrance, TextBlock, type MoenarchSceneProps } from './parts';

/**
 * 3D shot (#21): a resolved mesh drawn by the installed `MeshScene` primitive with the framing's
 * box and tilt and the camera's turn rate, scaled by the `Scale` primitive for the camera's move.
 * An `inset` framing is matted, bordered and cornered like the `inset` media role. The plan sets
 * every frame number, so the shot is the same from any seek. An optional caption sits at the bottom.
 */
export const MeshShotScene = memo(function MeshShotScene({ scene, tokens, enterFrom }: MoenarchSceneProps) {
  const shot = scene.layout.mesh!;
  const caption = scene.layout.blocks.find((block) => block.role === 'caption');
  const presets = tokens.mesh;
  const inset = tokens.media.roles.inset;
  const box: CSSProperties = {
    position: 'absolute',
    left: shot.box.left,
    top: shot.box.top,
    width: shot.box.width,
    height: shot.box.height,
    ...(shot.inset ? { overflow: 'hidden', borderRadius: inset.cornerRadius, background: tokens.palette[inset.matte.color] } : {}),
  };
  const drawing = (
    <MeshScene
      mesh={shot.document}
      startFrame={shot.startFrame ?? enterFrom}
      framesPerTurn={shot.framesPerTurn}
      tiltDegrees={shot.tiltDegrees}
      cameraDistance={shot.cameraDistance}
      fillOpacity={presets.fillOpacity}
      strokeOpacity={presets.strokeOpacity}
      strokeWidth={presets.strokeWidth}
      style={{ color: tokens.palette[presets.color], position: 'absolute', inset: 0 }}
    />
  );
  return (
    <div data-moenarch-mesh-shot={shot.framing} data-moenarch-mesh-camera={shot.camera} style={{ position: 'absolute', inset: 0 }}>
      <Entrance tokens={tokens} enterFrom={enterFrom} step={0} style={box}>
        <div role="img" aria-label={shot.alt} data-moenarch-mesh={shot.assetId} style={{ position: 'absolute', inset: 0 }}>
          {shot.scale ? (
            <Scale
              startFrame={shot.scale.startFrame}
              durationInFrames={shot.scale.durationInFrames}
              from={shot.scale.from}
              to={shot.scale.to}
              style={{ position: 'absolute', inset: 0 }}
            >
              {drawing}
            </Scale>
          ) : (
            drawing
          )}
        </div>
        {shot.inset ? (
          <AbsoluteFill
            style={{
              borderRadius: inset.cornerRadius,
              boxShadow: `inset 0 0 0 ${inset.border.width}px ${tokens.palette[inset.border.color]}`,
            }}
          />
        ) : null}
      </Entrance>
      {caption ? (
        <ContentFrame tokens={tokens} align="end">
          <Entrance tokens={tokens} enterFrom={enterFrom} step={2}>
            <TextBlock block={caption} tokens={tokens} />
          </Entrance>
        </ContentFrame>
      ) : null}
    </div>
  );
});
