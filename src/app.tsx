import { Player, type PlayerRef } from '@remotion/player';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type SyntheticEvent } from 'react';
import { flushSync } from 'react-dom';

import type { Catalog, ResolvedComposition } from '@/catalog/catalog';
import type { HotspotActivation } from '@/components/remotion/hotspot';
import { GALLERY, posterPath, REPO_URL, sharePath, SITE_NAME, SITE_SENTENCE } from '@/gallery';
import { GalleryNav } from '@/gallery-nav';
import { catalog as defaultCatalog } from '@/projects';
import { ChapterNav } from '@/player/chapter-nav';
import { activateNearestHotspot, focusFirstHotspot, HotspotDebug, stepHotspot } from '@/player/hotspot-debug';
import { Transcript } from '@/player/transcript';
import { Icon, Transport } from '@/player/transport';
import { exposePlayerForBudgetTests } from '@/render-budget';
import type { VideoSpec } from '@/spec/video-spec';

const PROJECT_PARAM = 'project';

// Native controls and hotspot primitives own their Space behavior, including descendant icons.
function ownsKeyboardAction(target: EventTarget): boolean {
  return target instanceof Element && target.closest(
    'button, input, textarea, select, summary, a[href], [contenteditable]:not([contenteditable="false"]), '
    + '[role="button"], [role="checkbox"], [role="radio"], [role="switch"], [role="slider"], '
    + '[role="textbox"], [role="combobox"], [role="spinbutton"], [role="menuitem"], '
    + '[role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="tab"]',
  ) !== null;
}

function projectIdFromLocation(fallback: string) {
  return new URLSearchParams(window.location.search).get(PROJECT_PARAM) ?? fallback;
}

function projectHref(id: string) {
  const url = new URL(window.location.href);
  url.searchParams.set(PROJECT_PARAM, id);
  // "All videos" leaves #videos behind; a link to one video starts at its top.
  url.hash = '';
  return `${url.pathname}${url.search}`;
}

/** The selected project id is URL state: links push it, and back/forward restore it. */
function useProjectId(fallback: string) {
  const [id, setId] = useState(() => projectIdFromLocation(fallback));
  useEffect(() => {
    const restore = () => setId(projectIdFromLocation(fallback));
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [fallback]);
  const open = useCallback((next: string) => {
    window.history.pushState(null, '', projectHref(next));
    setId(next);
  }, []);
  return [id, open] as const;
}

function PlayerError() {
  return (
    <div className="player-error" role="alert">
      <p>This video stopped because a part of it did not load.</p>
      <button type="button" onClick={() => window.location.reload()}>
        Load it again
      </button>
    </div>
  );
}
// The Player would draw its fallback inside the scaled picture, too small to read on a phone.
const noFallback = () => null;

function ProjectView({ composition, spec }: { composition: ResolvedComposition; spec: VideoSpec }) {
  const player = useRef<PlayerRef>(null);
  const frame = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLElement>(null);
  const [started, setStarted] = useState(false);
  const [ended, setEnded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [soundFailed, setSoundFailed] = useState(false);
  const [atEdge, setAtEdge] = useState<string>();
  const [activation, setActivation] = useState<HotspotActivation>();
  const [playing, setPlaying] = useState(false);
  const [focusHint, setFocusHint] = useState<string>();
  // Atlas 3.10: the first track is on when the project opens; switching never seeks.
  const [subtitleLanguage, setSubtitleLanguage] = useState<string | null>(() => composition.subtitles?.[0]?.language ?? null);
  const [debugMode, setDebugMode] = useState(
    () => new URLSearchParams(window.location.search).get('debug') === 'hotspots',
  );
  const [toolsOpen, setToolsOpen] = useState(debugMode);
  const { renderInsight, Overlay, width, height, fps, durationInFrames } = composition;
  const hasSound = spec.assets.some((slot) => slot.kind === 'audio');

  const onActivate = useCallback((next: HotspotActivation) => {
    player.current?.pause();
    setAtEdge(undefined);
    setActivation(next);
  }, []);

  const resume = useCallback((event: SyntheticEvent) => {
    // The Resume button goes away with the panel's content, so the video takes over the focus.
    frame.current?.focus();
    setActivation(undefined);
    player.current?.play(event);
  }, []);

  const step = (direction: 1 | -1) => {
    if (activation && !stepHotspot(frame.current, activation.id, direction)) {
      setAtEdge(direction > 0 ? 'That was the last item in this picture.' : 'That was the first item in this picture.');
    }
  };

  useEffect(() => {
    const current = player.current;
    exposePlayerForBudgetTests(current);
    if (!current) return;
    const onPlay = () => {
      setStarted(true);
      setEnded(false);
      setPlaying(true);
      setActivation(undefined);
    };
    const onPause = () => setPlaying(false);
    const onSeek = ({ detail }: { detail: { frame: number } }) => {
      setStarted(true);
      setEnded(detail.frame >= durationInFrames - 1);
    };
    const onEnded = () => {
      setPlaying(false);
      setEnded(true);
    };
    current.addEventListener('play', onPlay);
    current.addEventListener('pause', onPause);
    const onFailure = () => setFailed(true);
    current.addEventListener('error', onFailure);
    current.addEventListener('ended', onEnded);
    current.addEventListener('seeked', onSeek);
    return () => {
      current.removeEventListener('play', onPlay);
      current.removeEventListener('pause', onPause);
      current.removeEventListener('error', onFailure);
      current.removeEventListener('ended', onEnded);
      current.removeEventListener('seeked', onSeek);
    };
  }, [durationInFrames]);

  useEffect(() => {
    // Media errors do not bubble, so listen on the way down.
    const root = frame.current;
    const onError = (event: Event) => {
      if (event.target instanceof HTMLMediaElement) setSoundFailed(true);
    };
    root?.addEventListener('error', onError, true);
    return () => root?.removeEventListener('error', onError, true);
  }, []);

  useEffect(() => {
    const restore = () => setDebugMode(new URLSearchParams(window.location.search).get('debug') === 'hotspots');
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);

  const changeDebugMode = (enabled: boolean) => {
    const url = new URL(window.location.href);
    if (enabled) url.searchParams.set('debug', 'hotspots');
    else url.searchParams.delete('debug');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    setDebugMode(enabled);
  };

  const togglePlayback = (event: SyntheticEvent) => {
    if (playing) player.current?.pause();
    // The event lets browsers that block sound see that the viewer asked for it.
    else player.current?.play(event);
  };

  const focusClickable = () => {
    player.current?.pause();
    setFocusHint(
      focusFirstHotspot(frame.current) ? undefined : 'There is nothing to click at this moment. Play the video or move further on.',
    );
  };

  const hasSubtitleTracks = Boolean(composition.subtitles?.length);
  // The selected track's text (#84: translations carry theirs); only inputProps change on a switch,
  // so the Player keeps its frame and playback state.
  const subtitleTrack = composition.subtitles?.find((track) => track.language === subtitleLanguage);
  const inputProps = useMemo(
    () => ({
      ...(renderInsight ? { onActivate, selectedId: activation?.id } : {}),
      ...(hasSubtitleTracks
        ? { subtitles: subtitleTrack ? { language: subtitleTrack.language, ...(subtitleTrack.text ? { text: subtitleTrack.text } : {}) } : null }
        : {}),
    }),
    [renderInsight, onActivate, activation?.id, hasSubtitleTracks, subtitleTrack],
  );

  return (
    <section ref={stage} aria-label="Video" className={renderInsight ? 'stage' : 'stage stage-solo'}>
      <div className="player-column">
        <div
          ref={frame}
          className="player-frame"
          role="region"
          aria-label="Video player"
          tabIndex={0}
          onPointerDown={(event) => {
            if (!ownsKeyboardAction(event.target)) {
              event.currentTarget.focus({ preventScroll: true });
            }
          }}
          onClick={(event) => {
            const { nativeEvent } = event;
            if (!(nativeEvent instanceof PointerEvent) || nativeEvent.pointerType !== 'touch') return;
            if (!ownsKeyboardAction(event.target)) activateNearestHotspot(event.currentTarget, event.clientX, event.clientY);
          }}
          onKeyDown={(event) => {
            // Leave the clickable items without tabbing past all of them; Space then plays.
            if (event.key === 'Escape' && (event.target as Element).matches('[data-hotspot]')) {
              event.currentTarget.focus();
              return;
            }
            if (
              (event.code !== 'Space' && event.key !== ' ')
              || event.defaultPrevented
              || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
              || ownsKeyboardAction(event.target)
            ) {
              return;
            }
            event.preventDefault();
            if (!event.repeat) {
              togglePlayback(event);
            }
          }}
          data-composition-id={composition.id}
          data-width={width}
          data-height={height}
          data-fps={fps}
          data-duration-in-frames={durationInFrames}
          onFocusCapture={(event) => {
            // Freeze the current frame before Tab navigation or keyboard activation can lose its target.
            if ((event.target as Element).matches('button[data-hotspot], [data-hotspot][role="button"]')) {
              player.current?.pause();
            }
          }}
          style={{
            aspectRatio: `${width} / ${height}`,
            // Fit the frame inside the column and leave room for the title and the controls.
            width: `min(100%, calc(max(var(--player-height), 320px) * ${width} / ${height}))`,
          }}
        >
          <Player
            ref={player}
            component={composition.component}
            inputProps={inputProps}
            durationInFrames={durationInFrames}
            compositionWidth={width}
            compositionHeight={height}
            fps={fps}
            clickToPlay={false}
            // A watch-through ends on its last frame (the outro), not back on the first (#82).
            moveToBeginningWhenEnded={false}
            spaceKeyToPlayOrPause={false}
            errorFallback={noFallback}
            style={{ width: '100%', height: '100%' }}
          />
          {failed ? <PlayerError /> : null}
          {started ? null : (
            // Several videos open on an empty frame, so show a later one until playback starts.
            <div className={width > height ? 'poster poster-wide' : 'poster'}>
              <img src={posterPath(composition.id)} alt="" />
              <button
                type="button"
                aria-label="Play video"
                onClick={(event) => {
                  // This button goes away; keep the keyboard in the video.
                  frame.current?.focus({ preventScroll: true });
                  togglePlayback(event);
                }}
              >
                <Icon name="play" /> Play
              </button>
            </div>
          )}
          {/* #85: until the series language selector (#70), context follows the Subtitles select; Off is English. */}
          {Overlay ? <Overlay player={player} language={subtitleLanguage ?? 'en'} /> : null}
        </div>
        <Transport
          player={player}
          playing={playing}
          ended={ended}
          hasSound={hasSound}
          fps={fps}
          durationInFrames={durationInFrames}
          fullscreenTarget={stage}
          onToggle={togglePlayback}
        >
          {composition.subtitles?.length ? (
            <label className="subtitle-select">
              Subtitles
              <select
                aria-label="Subtitles"
                value={subtitleLanguage ?? 'off'}
                onChange={(event) => setSubtitleLanguage(event.target.value === 'off' ? null : event.target.value)}
              >
                <option value="off">Off</option>
                {composition.subtitles.map((track) => (
                  <option key={track.language} value={track.language}>
                    {track.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </Transport>
        {soundFailed ? (
          <p className="player-hint" role="status">
            The sound did not load, so the video plays without it. Reload the page to try again.
          </p>
        ) : null}
        {composition.chapters ? <ChapterNav chapters={composition.chapters} player={player} /> : null}
        {composition.notes?.map((note) => (
          <p key={note} className="project-note">
            {note}
          </p>
        ))}
        {hasSubtitleTracks ? <Transcript spec={spec} track={subtitleTrack} player={player} /> : null}
        <details className="disclosure" open={toolsOpen} onToggle={(event) => setToolsOpen(event.currentTarget.open)}>
          <summary>Keyboard and developer tools</summary>
          <dl className="keys">
            <div>
              <dt>Space</dt>
              <dd>Play or pause, while the video has the focus</dd>
            </div>
            <div>
              <dt>Tab</dt>
              <dd>Go to the next clickable item; Shift+Tab goes back</dd>
            </div>
            <div>
              <dt>Enter</dt>
              <dd>Open the item</dd>
            </div>
            <div>
              <dt>Esc</dt>
              <dd>Return from an item to the video</dd>
            </div>
            <div>
              <dt>← →</dt>
              <dd>Move by a second, while the timeline has the focus</dd>
            </div>
          </dl>
          <div className="tools">
            {renderInsight ? (
              <button type="button" onClick={focusClickable}>
                Focus first clickable
              </button>
            ) : null}
            <label className="developer-toggle">
              <input type="checkbox" checked={debugMode} onChange={(event) => changeDebugMode(event.target.checked)} />
              Developer mode
            </label>
            <span className="tools-note">Developer mode outlines and lists the clickable items at the current moment.</span>
          </div>
          {focusHint ? <p className="player-hint" role="status">{focusHint}</p> : null}
        </details>
        {debugMode ? <HotspotDebug frame={frame} player={player} /> : null}
      </div>
      {renderInsight ? (
        <aside className="insight" aria-live="polite">
          {activation ? (
            <>
              <p className="insight-moment">Paused at {(activation.frame / fps).toFixed(1)} s</p>
              <div className="insight-actions">
                <button type="button" className="resume" onClick={resume}>
                  Resume
                </button>
                <button type="button" onClick={() => step(-1)}>Previous item</button>
                <button type="button" onClick={() => step(1)}>Next item</button>
              </div>
              {atEdge ? <p>{atEdge}</p> : null}
              {renderInsight(activation)}
            </>
          ) : (
            <p className="empty">
              Nothing selected yet. Click a bar or an underlined word in the video to see its data here.
            </p>
          )}
        </aside>
      ) : null}
    </section>
  );
}

/** Copies the address whose link preview shows this video's own title and picture. */
function CopyLink({ id }: { id: string }) {
  const [message, setMessage] = useState<string>();
  const copy = async () => {
    const url = new URL(sharePath(id), new URL(window.location.pathname, window.location.origin)).href;
    try {
      await navigator.clipboard.writeText(url);
      setMessage('Link copied');
    } catch {
      setMessage(url);
    }
  };
  return (
    <span className="copy-link">
      <button type="button" onClick={() => void copy()}>
        Copy link to this video
      </button>
      <span role="status">{message}</span>
    </span>
  );
}

function setDescription(text: string) {
  document.querySelector('meta[name="description"]')?.setAttribute('content', text);
}

export function App({ catalog = defaultCatalog }: { catalog?: Catalog }) {
  const [projectId, setProjectId] = useProjectId(catalog.defaultId);
  const heading = useRef<HTMLHeadingElement>(null);
  const result = catalog.resolve(projectId);
  const spec = catalog.spec(projectId);
  const title = result.ok ? result.composition.title : 'Video not found';
  const about = result.ok ? GALLERY[projectId] : undefined;

  useEffect(() => {
    document.title = `${title} · ${SITE_NAME}`;
    setDescription(about?.summary ?? SITE_SENTENCE);
  }, [title, about]);

  const openProject = (id: string) => {
    // Show the new title first, so a screen reader reads that one.
    flushSync(() => setProjectId(id));
    // The list sits below the video on a phone: bring the viewer to the video they picked.
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  };

  return (
    <div className="shell">
      <header className="site-header">
        <a className="site-name" href="./">
          {SITE_NAME}
        </a>
        <p>{SITE_SENTENCE}</p>
        <a className="site-link videos-link" href="#videos">
          All {catalog.projects.length} videos
        </a>
        <a className="site-link" href={REPO_URL}>
          Source code
        </a>
      </header>
      <div className="layout">
        <main>
          <h1 ref={heading} tabIndex={-1}>
            {title}
          </h1>
          {about ? (
            <p className="lede">
              {about.summary} {about.hint}
            </p>
          ) : null}
          {result.ok && spec ? (
            // A new project gets a fresh Player and selection state.
            <Fragment key={result.composition.id}>
              <ProjectView composition={result.composition} spec={spec} />
              <CopyLink id={projectId} />
            </Fragment>
          ) : null}
          {result.ok ? null : (
            <p role="alert" className="error">
              {result.message} Pick a video from the list.
            </p>
          )}
        </main>
        <GalleryNav catalog={catalog} currentId={projectId} hrefFor={projectHref} onOpen={openProject} />
      </div>
    </div>
  );
}
