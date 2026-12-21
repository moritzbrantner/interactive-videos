// Beat-aware music timing (#22): snap eligible scene boundaries of a VideoSpec to musical beats,
// using tempo/beat/section evidence exported by `audio-analysis`. This module never estimates
// tempo, beats or sections itself; it only reads the exported `audio-analysis-song/v1` document.
//
// Plain TypeScript and pure functions: the same spec, evidence and options always give the same
// plan, and nothing here decodes audio or runs at render time. Snapping is an authoring step: the
// plan is applied to the spec once (`applyMusicTiming`, `scripts/music/snap.ts`) and the result is
// ordinary explicit timing, so rendering stays a function of the spec alone.
//
// Rules (also in the README):
// - Music time `t` (ms on the evidence clock) is video time `musicStartMs + t`. A beat lands on
//   `frameOf(musicStartMs + t)`, the first frame at or after it, like narration times.
// - Boundaries are the scene ends, in order. Moving a boundary by `delta` frames changes only the
//   scene before it; every later scene shifts with it, keeping its own internal timing.
// - Narration is authoritative: a narrated scene's lead-in, audio, holds and cues never change.
//   Its boundary may only move later, by lengthening the lead-out silence. An explicit scene may
//   move either way, but never cuts off its own cues, words or marks. A clip scene only shortens.
//   A locked scene keeps its length.
// - A boundary snaps to the best candidate within `windowMs` of its current position that the
//   scene's bounds allow. Candidates rank: confident section start > confident downbeat > beat,
//   then the smallest move, then the earlier frame, then the earlier evidence entry.
// - Missing, malformed, empty or low-confidence evidence snaps nothing: the plan is the authored
//   timeline with status `unsnapped` and a reason.
import {
  assertVideoSpec,
  frameOfMs,
  narrationAudioFrames,
  resolveTimeline,
  type Narration,
  type NarrationAudio,
  type Scene,
  type VideoSpec,
} from './video-spec';

/** The `audio-analysis` whole-track rhythm contract (`audio.rhythm.analyze`). */
export const SONG_EVIDENCE_SCHEMA = 'audio-analysis-song/v1';

export type MusicBeat = { index: number; ms: number; strength: number; downbeat: boolean };
export type MusicSection = { index: number; startMs: number; confidence: number };

/** The subset of `audio-analysis-song/v1` music timing uses; every time is integer milliseconds. */
export type MusicEvidence = {
  bpm: number;
  confidence: number;
  downbeatConfidence: number;
  beats: MusicBeat[];
  sections: MusicSection[];
};

export type MusicEvidenceResult = { ok: true; evidence: MusicEvidence } | { ok: false; reason: string };

/**
 * Reads exported evidence: the bare `audio-analysis-song/v1` result or the package-surface response
 * that wraps it in `result`. Fields this module does not use are ignored; the ones it uses must be
 * well formed, or the evidence is refused with a reason (and timing falls back to unsnapped).
 */
export function readSongEvidence(input: unknown): MusicEvidenceResult {
  const fail = (reason: string): MusicEvidenceResult => ({ ok: false, reason });
  let value = input;
  if (isRecord(value) && value.schemaVersion === undefined && isRecord(value.result)) value = value.result;
  if (!isRecord(value)) return fail('evidence is not an object');
  if (value.schemaVersion !== SONG_EVIDENCE_SCHEMA) {
    return fail(`evidence schemaVersion is ${JSON.stringify(value.schemaVersion)}, not "${SONG_EVIDENCE_SCHEMA}"`);
  }
  if (value.bpm === null) return fail('evidence has no tempo (bpm is null)');
  if (!finitePositive(value.bpm)) return fail('evidence bpm is not a positive number');
  if (!finiteNonNegative(value.confidence)) return fail('evidence confidence is not a number >= 0');
  const downbeatConfidence = value.downbeatConfidence ?? 0;
  if (!finiteNonNegative(downbeatConfidence)) return fail('evidence downbeatConfidence is not a number >= 0');
  if (!Array.isArray(value.beats)) return fail('evidence beats is not an array');
  if (!Array.isArray(value.sections ?? [])) return fail('evidence sections is not an array');

  const beats: MusicBeat[] = [];
  for (const [position, beat] of value.beats.entries()) {
    if (!isRecord(beat) || !nonNegativeInteger(beat.timestampMs)) return fail(`evidence beats[${position}].timestampMs is not an integer >= 0`);
    const strength = beat.strength ?? 0;
    if (!finiteNonNegative(strength)) return fail(`evidence beats[${position}].strength is not a number >= 0`);
    if (beat.downbeat !== undefined && typeof beat.downbeat !== 'boolean') return fail(`evidence beats[${position}].downbeat is not a boolean`);
    const previous = beats.at(-1);
    if (previous && beat.timestampMs <= previous.ms) return fail(`evidence beats[${position}] is not after the previous beat`);
    beats.push({ index: position, ms: beat.timestampMs, strength, downbeat: beat.downbeat === true });
  }
  const sections: MusicSection[] = [];
  for (const [position, section] of ((value.sections ?? []) as unknown[]).entries()) {
    if (!isRecord(section) || !nonNegativeInteger(section.startMs)) return fail(`evidence sections[${position}].startMs is not an integer >= 0`);
    const confidence = section.startBoundaryConfidence ?? 0;
    if (!finiteNonNegative(confidence)) return fail(`evidence sections[${position}].startBoundaryConfidence is not a number >= 0`);
    sections.push({ index: position, startMs: section.startMs, confidence });
  }
  return { ok: true, evidence: { bpm: value.bpm, confidence: value.confidence, downbeatConfidence, beats, sections } };
}

export type MusicTimingOptions = {
  /** Video time of the music's 0 ms, in ms. Default 0: the music starts with the video. */
  musicStartMs?: number;
  /** How far a boundary may move to reach a beat, in ms. Default 250 (half a beat at 120 BPM). */
  windowMs?: number;
  /** Below this tempo/beat-path confidence nothing snaps. Default 0.5. */
  minConfidence?: number;
  /** Below this downbeat confidence downbeats rank as plain beats. Default 0.5. */
  minDownbeatConfidence?: number;
  /** Section starts below this boundary confidence are not candidates. Default 0.5. */
  minSectionConfidence?: number;
  /** Scenes whose length must not change (explicit timing). */
  lockedScenes?: readonly string[];
  /** Format bounds: scene length range and longest lead-out, e.g. from a format pack's pacing. */
  minSceneFrames?: number;
  maxSceneFrames?: number;
  maxLeadOutMs?: number;
};

export const MUSIC_TIMING_DEFAULTS = {
  musicStartMs: 0,
  windowMs: 250,
  minConfidence: 0.5,
  minDownbeatConfidence: 0.5,
  minSectionConfidence: 0.5,
} as const;

export type MusicAnchorKind = 'section' | 'downbeat' | 'beat';
/** A snap target: an evidence entry (beat index or section index) and its video frame. */
export type MusicAnchor = { kind: MusicAnchorKind; index: number; ms: number; frame: number };

export type MusicBoundaryOutcome = 'snapped' | 'on-beat' | 'locked' | 'no-candidate' | 'unsnapped';

export type MusicBoundary = {
  /** The scene this boundary ends; `next` is the scene it starts, or null at the end of the video. */
  after: string;
  next: string | null;
  authoredFrame: number;
  frame: number;
  anchor: MusicAnchor | null;
  outcome: MusicBoundaryOutcome;
};

export type MusicTimedScene = { id: string; from: number; durationInFrames: number; deltaInFrames: number };

/** A beat inside a scene (never on its first frame): where motion accents may land. */
export type MusicAccent = { sceneId: string; frame: number; beat: number; downbeat: boolean };

export type MusicTimingPlan = {
  fps: number;
  status: 'snapped' | 'unsnapped';
  /** Why nothing snapped, when `status` is `unsnapped`. */
  reason: string | null;
  durationInFrames: number;
  scenes: MusicTimedScene[];
  boundaries: MusicBoundary[];
  accents: MusicAccent[];
};

const ANCHOR_RANK: Record<MusicAnchorKind, number> = { section: 0, downbeat: 1, beat: 2 };

/**
 * The beat-aware edit-frame schedule of a parsed spec. `evidence` is a `readSongEvidence` result or
 * null when the project has none; either fallback gives the authored timeline, `unsnapped`.
 */
export function planMusicTiming(
  spec: VideoSpec,
  evidence: MusicEvidenceResult | null,
  options: MusicTimingOptions = {},
): MusicTimingPlan {
  const fps = spec.output.fps;
  const settings = { ...MUSIC_TIMING_DEFAULTS, ...definedOnly(options) };
  const timeline = resolveTimeline(spec);
  const unsnapped = (reason: string): MusicTimingPlan => ({
    fps,
    status: 'unsnapped',
    reason,
    durationInFrames: timeline.durationInFrames,
    scenes: timeline.scenes.map((scene) => ({ id: scene.id, from: scene.from, durationInFrames: scene.durationInFrames, deltaInFrames: 0 })),
    boundaries: timeline.scenes.map((scene, index) => ({
      after: scene.id,
      next: timeline.scenes[index + 1]?.id ?? null,
      authoredFrame: scene.from + scene.durationInFrames,
      frame: scene.from + scene.durationInFrames,
      anchor: null,
      outcome: 'unsnapped',
    })),
    accents: [],
  });
  if (!evidence) return unsnapped('no music evidence');
  if (!evidence.ok) return unsnapped(evidence.reason);
  const music = evidence.evidence;
  if (music.beats.length === 0) return unsnapped('evidence has no beats');
  if (music.confidence < settings.minConfidence) {
    return unsnapped(`evidence confidence ${music.confidence} is below ${settings.minConfidence}`);
  }

  const frameOfMusic = (ms: number) => frameOfMs(settings.musicStartMs + ms, fps);
  const confidentDownbeats = music.downbeatConfidence >= settings.minDownbeatConfidence;
  const candidates: MusicAnchor[] = [
    ...music.sections
      // The first section starts with the analysis, not at a musical change.
      .filter((section) => section.index > 0 && section.confidence >= settings.minSectionConfidence)
      .map((section): MusicAnchor => ({ kind: 'section', index: section.index, ms: section.startMs, frame: frameOfMusic(section.startMs) })),
    ...music.beats.map(
      (beat): MusicAnchor => ({
        kind: beat.downbeat && confidentDownbeats ? 'downbeat' : 'beat',
        index: beat.index,
        ms: beat.ms,
        frame: frameOfMusic(beat.ms),
      }),
    ),
  ];
  const windowFrames = Math.floor((settings.windowMs * fps) / 1000);
  const locked = new Set(settings.lockedScenes ?? []);

  let shift = 0;
  const scenes: MusicTimedScene[] = [];
  const boundaries: MusicBoundary[] = [];
  spec.scenes.forEach((scene, index) => {
    const authored = timeline.scenes[index];
    const from = authored.from + shift;
    const end = from + authored.durationInFrames;
    const [lo, hi] = locked.has(scene.id) ? [0, 0] : deltaBounds(scene, authored.durationInFrames, fps, windowFrames, settings);
    const best = candidates
      .filter((anchor) => anchor.frame - end >= lo && anchor.frame - end <= hi && anchor.frame > from)
      .sort(
        (a, b) =>
          ANCHOR_RANK[a.kind] - ANCHOR_RANK[b.kind] ||
          Math.abs(a.frame - end) - Math.abs(b.frame - end) ||
          a.frame - b.frame ||
          a.index - b.index,
      )[0];
    const delta = best ? best.frame - end : 0;
    const outcome: MusicBoundaryOutcome = locked.has(scene.id) ? 'locked' : !best ? 'no-candidate' : delta === 0 ? 'on-beat' : 'snapped';
    scenes.push({ id: scene.id, from, durationInFrames: authored.durationInFrames + delta, deltaInFrames: delta });
    boundaries.push({
      after: scene.id,
      next: spec.scenes[index + 1]?.id ?? null,
      authoredFrame: authored.from + authored.durationInFrames,
      frame: end + delta,
      anchor: best ?? null,
      outcome,
    });
    shift += delta;
  });

  const accents: MusicAccent[] = [];
  for (const beat of music.beats) {
    const frame = frameOfMusic(beat.ms);
    const scene = scenes.find((candidate) => frame > candidate.from && frame < candidate.from + candidate.durationInFrames);
    if (scene) accents.push({ sceneId: scene.id, frame, beat: beat.index, downbeat: beat.downbeat && confidentDownbeats });
  }
  return { fps, status: 'snapped', reason: null, durationInFrames: timeline.durationInFrames + shift, scenes, boundaries, accents };
}

/** The frames a scene's end may move by: [lo, hi], with lo <= 0 <= hi. */
function deltaBounds(
  scene: Scene,
  length: number,
  fps: number,
  windowFrames: number,
  settings: MusicTimingOptions,
): [number, number] {
  const maxLength = settings.maxSceneFrames ?? Number.POSITIVE_INFINITY;
  const minLength = Math.max(1, settings.minSceneFrames ?? 1);
  const narration = scene.narration;
  if (narration?.audio) {
    // Only the lead-out silence grows; the narration itself is untouched.
    const leadOut = frameOfMs(narration.leadOutMs ?? 0, fps);
    const maxLeadOut = settings.maxLeadOutMs === undefined ? Number.POSITIVE_INFINITY : frameOfMs(settings.maxLeadOutMs, fps);
    return [0, Math.max(0, Math.min(windowFrames, maxLeadOut - leadOut, maxLength - length))];
  }
  // An explicit scene keeps every cue, word and mark on screen (the parser's rule for explicit scenes).
  // A cue needs its end inside the scene and its first frame on screen; a mark its frame.
  const frameOf = (ms: number) => frameOfMs(ms, fps);
  const needed = [
    ...[...(narration?.cues ?? []), ...(narration?.words ?? [])].flatMap((cue) => [frameOf(cue.endMs), frameOf(cue.startMs) + 1]),
    ...(narration?.marks ?? []).map((mark) => frameOf(mark.atMs) + 1),
  ];
  const keep = Math.max(minLength, ...needed);
  const lo = Math.min(0, Math.max(-windowFrames, keep - length));
  // A clip only shortens, so it never runs past its media.
  const hi = scene.kind === 'clip' ? 0 : Math.max(0, Math.min(windowFrames, maxLength - length));
  return [lo, hi];
}

/**
 * The spec with the plan's timing written as explicit timing: a changed explicit scene gets its new
 * `durationInFrames`, a changed narrated scene the shortest `leadOutMs` giving its new length.
 * Returns the spec unchanged (normalized) for an unsnapped plan; throws when the plan was made for
 * a different spec.
 */
export function applyMusicTiming(spec: VideoSpec, plan: MusicTimingPlan): VideoSpec {
  const fps = spec.output.fps;
  if (plan.fps !== fps || plan.scenes.length !== spec.scenes.length) throw new Error('music timing plan was made for another spec');
  const scenes = spec.scenes.map((scene, index): Scene => {
    const planned = plan.scenes[index];
    if (planned.id !== scene.id) throw new Error(`music timing plan scene ${planned.id} is not spec scene ${scene.id}`);
    if (planned.deltaInFrames === 0) return scene;
    const narration = scene.narration;
    if (!narration?.audio) return { ...scene, durationInFrames: planned.durationInFrames };
    const parts = narrationAudioFrames(narration as Narration & { audio: NarrationAudio }, fps);
    const leadOutMs = shortestMsFor(parts.leadOut + planned.deltaInFrames, fps);
    return { ...scene, narration: { ...narration, leadOutMs } };
  });
  const result = assertVideoSpec({ ...spec, scenes });
  const timeline = resolveTimeline(result);
  timeline.scenes.forEach((scene, index) => {
    const planned = plan.scenes[index];
    if (scene.from !== planned.from || scene.durationInFrames !== planned.durationInFrames) {
      throw new Error(`music timing: ${scene.id} resolves to ${scene.from}+${scene.durationInFrames}, planned ${planned.from}+${planned.durationInFrames}`);
    }
  });
  return result;
}

/** The smallest whole ms with frameOf(ms) === frames. */
function shortestMsFor(frames: number, fps: number): number {
  if (frames <= 0) return 0;
  let ms = Math.floor(((frames - 1) * 1000) / fps) + 1;
  while (frameOfMs(ms, fps) < frames) ms += 1;
  while (ms > 0 && frameOfMs(ms - 1, fps) >= frames) ms -= 1;
  return ms;
}

function definedOnly<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as Partial<T>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finitePositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function finiteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function nonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
