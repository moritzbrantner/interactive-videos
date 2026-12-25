import type { PlayerRef } from '@remotion/player';
import { useEffect, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject, type SyntheticEvent } from 'react';

import { usePlayerFrame } from '@/formats/showcase/overlay';

/** How much of a slider is filled, for its styling. */
const filled = (fraction: number) => ({ '--played': `${fraction * 100}%` }) as CSSProperties;

/** `m:ss` of a frame. */
export function formatTime(frame: number, fps: number): string {
  const seconds = Math.floor(frame / fps);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

const ICONS = {
  play: 'M7 4.5v15l12-7.5z',
  pause: 'M6.5 5h4v14h-4zM13.5 5h4v14h-4z',
  replay: 'M12 5V1.5L6.5 6.5 12 11.5V8a5 5 0 1 1-5 5H4a8 8 0 1 0 8-8z',
  sound: 'M4 9.5v5h3.5L12 19V5L7.5 9.5zM14.5 8a5 5 0 0 1 0 8zM14.5 4.2v2.1a6 6 0 0 1 0 11.4v2.1a8 8 0 0 0 0-15.6z',
  muted: 'M4 9.5v5h3.5L12 19V5L7.5 9.5zM21 9.6 19.6 8.2 17.3 10.5 15 8.2l-1.4 1.4 2.3 2.4-2.3 2.4 1.4 1.4 2.3-2.3 2.3 2.3 1.4-1.4-2.3-2.4z',
  fullscreen: 'M4 4h6v2.5H6.5V10H4zM14 4h6v6h-2.5V6.5H14zM4 14h2.5v3.5H10V20H4zM17.5 14H20v6h-6v-2.5h3.5z',
} as const;

export function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
      <path d={ICONS[name]} fill="currentColor" />
    </svg>
  );
}

function SeekBar({ player, fps, durationInFrames }: { player: RefObject<PlayerRef | null>; fps: number; durationInFrames: number }) {
  const frame = usePlayerFrame(player);
  const last = durationInFrames - 1;
  const seek = (target: number) => player.current?.seekTo(Math.max(0, Math.min(last, target)));
  const onKeyDown = (event: KeyboardEvent) => {
    // The native step is one frame, too small to feel; arrows move by a second.
    const seconds = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -5, PageUp: 5 }[event.key];
    if (seconds === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    seek(frame + seconds * fps);
  };
  const end = formatTime(durationInFrames, fps);
  // The last frame starts just before the end; show it as the end.
  const now = frame >= last ? end : formatTime(frame, fps);
  return (
    <>
      <input
        type="range"
        className="seek-bar"
        aria-label="Position in the video"
        aria-valuetext={`${now} of ${end}`}
        min={0}
        max={last}
        value={frame}
        style={filled(frame / last)}
        onChange={(event) => seek(Number(event.target.value))}
        onKeyDown={onKeyDown}
      />
      <span className="time" aria-hidden="true">
        {now} / {end}
      </span>
    </>
  );
}

function Volume({ player }: { player: RefObject<PlayerRef | null> }) {
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  useEffect(() => {
    const current = player.current;
    if (!current) return;
    const update = () => {
      setVolume(current.getVolume());
      setMuted(current.isMuted());
    };
    update();
    current.addEventListener('volumechange', update);
    current.addEventListener('mutechange', update);
    return () => {
      current.removeEventListener('volumechange', update);
      current.removeEventListener('mutechange', update);
    };
  }, [player]);
  const silent = muted || volume === 0;
  const toggle = () => {
    if (!silent) return player.current?.mute();
    player.current?.unmute();
    if (volume === 0) player.current?.setVolume(1);
  };
  return (
    <>
      <button type="button" className="icon-button" onClick={toggle} aria-label={silent ? 'Turn sound on' : 'Mute'} title={silent ? 'Turn sound on' : 'Mute'}>
        <Icon name={silent ? 'muted' : 'sound'} />
      </button>
      <input
        type="range"
        className="volume-bar"
        aria-label="Volume"
        min={0}
        max={1}
        step={0.05}
        value={silent ? 0 : volume}
        style={filled(silent ? 0 : volume)}
        onChange={(event) => {
          if (muted) player.current?.unmute();
          player.current?.setVolume(Number(event.target.value));
        }}
      />
    </>
  );
}

function FullscreenButton({ target }: { target: RefObject<HTMLElement | null> }) {
  const [active, setActive] = useState(false);
  useEffect(() => {
    const update = () => setActive(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, []);
  // Phones such as the iPhone cannot show a page element in full screen.
  if (!document.fullscreenEnabled) return null;
  const label = active ? 'Leave full screen' : 'Full screen';
  const toggle = () => void (active ? document.exitFullscreen() : target.current?.requestFullscreen())?.catch(() => undefined);
  return (
    <button type="button" className="icon-button" onClick={toggle} aria-label={label} title={label}>
      <Icon name="fullscreen" />
    </button>
  );
}

/**
 * The controls below the video. They replace the Player's own overlay, which covered the lower part
 * of the picture and swallowed taps on it, and whose seek bar could not be used by keyboard.
 */
export function Transport({
  player,
  playing,
  ended,
  hasSound,
  fps,
  durationInFrames,
  fullscreenTarget,
  onToggle,
  children,
}: {
  player: RefObject<PlayerRef | null>;
  playing: boolean;
  ended: boolean;
  hasSound: boolean;
  fps: number;
  durationInFrames: number;
  fullscreenTarget: RefObject<HTMLElement | null>;
  onToggle: (event: SyntheticEvent) => void;
  children?: ReactNode;
}) {
  return (
    <div className="player-toolbar" role="group" aria-label="Video controls">
      <button
        type="button"
        className="icon-button play-button"
        onClick={onToggle}
        aria-label={playing ? 'Pause video' : 'Play video'}
        title={playing ? 'Pause' : ended ? 'Play again' : 'Play'}
      >
        <Icon name={playing ? 'pause' : ended ? 'replay' : 'play'} />
      </button>
      <SeekBar player={player} fps={fps} durationInFrames={durationInFrames} />
      {hasSound ? <Volume player={player} /> : <span className="no-sound">No sound</span>}
      <FullscreenButton target={fullscreenTarget} />
      {children}
    </div>
  );
}
