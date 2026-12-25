import type { PlayerRef } from '@remotion/player';
import { useMemo, type RefObject } from 'react';

import type { SubtitleTrackOption } from '@/catalog/catalog';
import { formatTime } from '@/player/transport';
import { narrationSchedule } from '@/spec/narration-schedule';
import type { VideoSpec } from '@/spec/video-spec';

/** Everything the narrator says, in the language of the subtitles. A line jumps to its moment. */
export function Transcript({ spec, track, player }: { spec: VideoSpec; track?: SubtitleTrackOption; player: RefObject<PlayerRef | null> }) {
  const lines = useMemo(
    () =>
      narrationSchedule(spec).scenes.flatMap((scene) =>
        scene.cues.map((cue, index) => ({ key: `${scene.id}#${index}`, from: cue.from, text: track?.text?.[`${scene.id}#${index}`] ?? cue.text })),
      ),
    [spec, track],
  );
  return (
    <details className="disclosure transcript">
      <summary>Transcript</summary>
      <ol lang={track?.language ?? 'en'}>
        {lines.map((line) => (
          <li key={line.key}>
            <button type="button" onClick={() => player.current?.seekTo(line.from)}>
              <span className="time">{formatTime(line.from, spec.output.fps)}</span>
              <span>{line.text}</span>
            </button>
          </li>
        ))}
      </ol>
    </details>
  );
}
