import { assetPath } from '@/assets/asset-url';
import { MESH_DOCUMENTS } from '@/content/meshes/documents';
import { normalizeThreeDMeshDocument, type ThreeDMeshDocument } from '@/lib/remotion/media-contracts';
// moenarch-short scene layout: which text blocks a scene draws and how each one wraps. Plain
// TypeScript with no React or Remotion. The plan calls it once per scene, so frame code only draws
// the planned lines.
//
// Fit rule, the same for every archetype: text wraps greedily at its block's characters per line
// and at its box width, estimated per glyph from the token advance classes (no DOM measurement),
// and is never truncated, shrunk or ellipsized. More lines than the block allows, a word longer
// or wider than a line or more list items than the format allows make the scene unrenderable,
// and `layoutMoenarchScene` throws naming the scene.
import {
  characterSheetOf,
  clipMediaOf,
  meshGeometryOf,
  type AssetRef,
  type MeshCamera,
  type MeshFraming,
  type CharacterDepth,
  type CharacterShot,
  type ClipAudio,
  type MediaRole,
  type Scene,
  type SceneKind,
} from '@/spec/video-spec';

import type { MoenarchShortTokens } from './tokens';

type Tokens = MoenarchShortTokens['scenes'];
export type MoenarchTextStyleName = keyof Tokens['text'];

/** A run of a planned line; `emphasis` runs are drawn in the accent. */
export type MoenarchTextRun = { text: string; emphasis: boolean };

export type MoenarchTextBlock = {
  role: string;
  text: string;
  /** The greedy word wrap of `text` at `maxCharsPerLine`. */
  lines: string[];
  maxCharsPerLine: number;
  maxLines: number;
  style: MoenarchTextStyleName;
  /** Each planned line as runs, when part of it is emphasized (a statement's emphasis). */
  runs: MoenarchTextRun[][] | null;
};

/**
 * A clip's playback (#19): from `trimBeforeInFrames` into the clip, over `window` (absolute frames,
 * set by the plan: the scene's time on screen, transitions included).
 */
export type MoenarchSceneVideo = {
  trimBeforeInFrames: number;
  clipDurationInFrames: number;
  audio: ClipAudio;
  window: { from: number; durationInFrames: number } | null;
};

/** An image, or with `video` a clip, drawn by the media treatment of its role. */
export type MoenarchSceneMedia = { assetId: string; staticPath: string; alt: string; role: MediaRole; video?: MoenarchSceneVideo };

/** Pixels on the output frame. */
export type MoenarchBox = { left: number; top: number; width: number; height: number };

/**
 * A Flat Stories character in a shot (#20): its sheet, the box one cell is drawn in, whether it
 * stands in front of or behind the content, and where the shot's text and framed content go.
 * `startFrame` (absolute, set by the plan) is the first frame the scene is on screen.
 */
export type MoenarchSceneCharacter = {
  assetId: string;
  staticPath: string;
  alt: string;
  shot: CharacterShot;
  sheet: { frames: number; columns: number; fps: number; loop: boolean };
  box: MoenarchBox;
  depth: CharacterDepth;
  /** The framed content window; null when the content fills the frame or there is none. */
  window: MoenarchBox | null;
  /** Where the shot's text block starts. */
  text: { left: number; top: number; width: number } | null;
  startFrame: number | null;
};

/**
 * A 3D shot (#21): the locked mesh envelope, the framing's box and tilt, and the camera's turn
 * rate and scale move. `startFrame` (absolute, set by the plan) is when the primitive's turn
 * starts, so the shot opens at the token start yaw on the scene's first frame on screen; `scale`
 * (absolute, set by the plan) is the camera's scale move, null without one.
 */
export type MoenarchSceneMesh = {
  assetId: string;
  /** The mesh library's envelope with the slot's locked sha256, bundled with the app. */
  document: ThreeDMeshDocument;
  alt: string;
  framing: MeshFraming;
  camera: MeshCamera;
  box: MoenarchBox;
  inset: boolean;
  tiltDegrees: number;
  cameraDistance: number;
  framesPerTurn: number;
  startFrame: number | null;
  scale: { from: number; to: number; startFrame: number; durationInFrames: number } | null;
};

export type MoenarchSceneLayout = {
  kind: SceneKind;
  blocks: MoenarchTextBlock[];
  media: MoenarchSceneMedia | null;
  /** Whether a list scene numbers its items. */
  ordered: boolean;
  /** For a character scene (#20). */
  character?: MoenarchSceneCharacter;
  /** For a mesh scene (#21). */
  mesh?: MoenarchSceneMesh;
};

/** Greedy word wrap; null when a single word is longer (or wider) than a line. */
export function wrapText(text: string, maxChars: number, fits: (line: string) => boolean = () => true): string[] | null {
  const lines: string[] = [];
  let line = '';
  for (const word of text.trim().split(/\s+/)) {
    if (!word) continue;
    if (word.length > maxChars || !fits(word)) return null;
    const joined = `${line} ${word}`;
    if (!line) line = word;
    else if (joined.length <= maxChars && fits(joined)) line = joined;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

type GlyphAdvance = MoenarchShortTokens['scenes']['glyphAdvance'];
type GlyphClass = keyof GlyphAdvance;

const NARROW = new Set("iIjltf.,:;'!|()[]{}`-".split(''));
const WIDE = new Set('WM@%&'.split(''));
const LOWER_WIDE = new Set('mw'.split(''));
const UPPER_NARROW = new Set('BEFJKLPSTXYZ'.split(''));

// Combining marks, variation selectors and zero-width format characters have no advance of their
// own: they render as part of the preceding glyph.
const ZERO_ADVANCE = /^[\p{Mn}\p{Me}\u200b-\u200d\u2060\ufeff\ufe00-\ufe0f]$/u;

function glyphClass(glyph: string): GlyphClass | null {
  if (ZERO_ADVANCE.test(glyph)) return null;
  const code = glyph.codePointAt(0)!;
  if (/\s/.test(glyph)) return 'space';
  if (code < 0x80) {
    if (WIDE.has(glyph)) return 'wide';
    if (LOWER_WIDE.has(glyph)) return 'lowerWide';
    if (NARROW.has(glyph)) return 'narrow';
    if (/[0-9]/.test(glyph)) return 'digit';
    if (UPPER_NARROW.has(glyph)) return 'upperNarrow';
    if (/[A-Z]/.test(glyph)) return 'upper';
    if (/[a-z]/.test(glyph)) return 'lower';
    return 'upper';
  }
  // Extended Latin includes wide accented capitals, distinct from the ASCII capital bound.
  if (code >= 0xc0 && code <= 0x24f) return 'latin';
  if (code === 0x2e3a || code === 0x2e3b) return 'longDash';
  if (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x20000 && code <= 0x3fffd)
  ) {
    return 'fullwidth';
  }
  return 'unknown';
}

/**
 * A conservative estimate of a line's rendered width in pixels at a text style: per-glyph advance
 * classes from the tokens plus the style's letter spacing. Pure; never measures the DOM.
 */
export function estimateLineWidth(line: string, tokens: MoenarchShortTokens, styleName: MoenarchTextStyleName): number {
  const style = tokens.scenes.text[styleName];
  const advance = tokens.scenes.glyphAdvance;
  const text = style.uppercase ? line.toUpperCase() : line;
  let em = 0;
  for (const glyph of text) {
    const kind = glyphClass(glyph);
    if (kind !== null) em += advance[kind] + style.letterSpacing;
  }
  return em * style.size;
}

/** The content frame's width: the safe area's width. */
export function contentWidth(tokens: MoenarchShortTokens): number {
  const { width, safeArea } = tokens.output;
  return width - safeArea.left - safeArea.right;
}

/** Splits planned lines into runs around the first occurrence of `phrase` (whitespace-collapsed). */
function emphasisRuns(lines: string[], phrase: string): MoenarchTextRun[][] | null {
  const needle = phrase.trim().split(/\s+/).join(' ');
  // Planned lines joined by single spaces are the whitespace-collapsed text.
  const start = lines.join(' ').indexOf(needle);
  if (!needle || start < 0) return null;
  const end = start + needle.length;
  let offset = 0;
  return lines.map((line) => {
    const lineStart = offset;
    offset += line.length + 1;
    const from = Math.max(start, lineStart) - lineStart;
    const to = Math.min(end, lineStart + line.length) - lineStart;
    if (to <= from) return [{ text: line, emphasis: false }];
    return [
      { text: line.slice(0, from), emphasis: false },
      { text: line.slice(from, to), emphasis: true },
      { text: line.slice(to), emphasis: false },
    ].filter((run) => run.text);
  });
}

const PLAYABLE_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml'];
const PLAYABLE_AUDIO_TYPES = ['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/mpeg', 'audio/ogg'];
const PLAYABLE_VIDEO_TYPES = ['video/mp4', 'video/webm'];
const PLAYABLE: Partial<Record<AssetRef['kind'], string[]>> = { image: PLAYABLE_IMAGE_TYPES, audio: PLAYABLE_AUDIO_TYPES, video: PLAYABLE_VIDEO_TYPES };

/**
 * The served, content-addressed path of an image, audio or video slot this format can show or
 * play, or null when the browser cannot use its media type.
 */
export function staticPath(slot: AssetRef): string | null {
  const playable = PLAYABLE[slot.kind] ?? [];
  return playable.includes(slot.asset.mediaType) ? assetPath(slot.asset.sha256, slot.asset.mediaType) : null;
}

/**
 * Lays out one scene for the format: its visible text blocks in reading order, wrapped by the
 * token densities, and its media. Throws, naming the scene, for anything the format cannot draw.
 */
export function layoutMoenarchScene(
  scene: Scene,
  tokens: MoenarchShortTokens,
  assets: readonly AssetRef[],
): MoenarchSceneLayout {
  const { archetypes } = tokens.scenes;
  const blocks: MoenarchTextBlock[] = [];
  const width = contentWidth(tokens);
  const fail = (problem: string): never => {
    throw new Error(`${scene.id}: ${problem}`);
  };
  const block = (
    role: string,
    text: string,
    fit: { style: MoenarchTextStyleName; maxCharsPerLine: number; maxLines: number },
    emphasis?: string,
    boxWidth = width,
  ) => {
    const lines = wrapText(text, fit.maxCharsPerLine, (line) => estimateLineWidth(line, tokens, fit.style) <= boxWidth);
    if (!lines || !lines.length || lines.length > fit.maxLines) {
      fail(
        `${role} needs more than ${fit.maxLines} line${fit.maxLines === 1 ? '' : 's'} of ${fit.maxCharsPerLine} characters within ${boxWidth}px`,
      );
    }
    blocks.push({
      role,
      text,
      lines: lines!,
      maxCharsPerLine: fit.maxCharsPerLine,
      maxLines: fit.maxLines,
      style: fit.style,
      runs: emphasis === undefined ? null : emphasisRuns(lines!, emphasis),
    });
  };
  const optional = (role: string, text: string | undefined, fit: Parameters<typeof block>[2]) => {
    if (text !== undefined) block(role, text, fit);
  };

  let media: MoenarchSceneMedia | null = null;
  let ordered = false;
  let character: MoenarchSceneCharacter | undefined;
  let mesh: MoenarchSceneMesh | undefined;
  switch (scene.kind) {
    case 'title': {
      const fit = archetypes.title;
      optional('eyebrow', scene.payload.eyebrow, fit.eyebrow);
      block('heading', scene.payload.heading, { style: fit.heading.style, ...tokens.typography.density });
      break;
    }
    case 'statement': {
      const fit = archetypes.statement;
      optional('eyebrow', scene.payload.eyebrow, fit.eyebrow);
      block('statement', scene.payload.text, fit.statement, scene.payload.emphasis);
      break;
    }
    case 'mediaReveal': {
      const { image, alt, caption, role = 'hero' } = scene.payload;
      const asset = assets.find((candidate) => candidate.id === image);
      if (!asset || asset.kind !== 'image') fail(`"${image}" is not an image asset`);
      const path = staticPath(asset!);
      if (path === null) fail(`image "${image}" has media type "${asset!.asset.mediaType}", which ${tokens.id} cannot show`);
      media = { assetId: image, staticPath: path!, alt, role };
      optional('caption', caption, archetypes.mediaReveal.caption);
      break;
    }
    case 'clip': {
      // A clip insert (#19) is a media reveal whose media moves: same roles, crop and caption fit.
      const { clip, alt, caption, role = 'hero', trimStartFrames = 0, audio = 'mute' } = scene.payload;
      const asset = assets.find((candidate) => candidate.id === clip);
      const facts = asset?.kind === 'video' ? clipMediaOf(asset.asset) : null;
      if (!asset || !facts) fail(`"${clip}" is not a video asset with clip metadata`);
      const path = staticPath(asset!);
      if (path === null) fail(`clip "${clip}" has media type "${asset!.asset.mediaType}", which ${tokens.id} cannot play`);
      media = {
        assetId: clip,
        staticPath: path!,
        alt,
        role,
        video: { trimBeforeInFrames: trimStartFrames, clipDurationInFrames: facts!.durationInFrames, audio, window: null },
      };
      optional('caption', caption, archetypes.mediaReveal.caption);
      break;
    }
    case 'character': {
      // A Flat Stories character shot (#20): the shot's boxes, mirrored for a character on the right.
      const { character: id, alt, shot, text, content, side = 'left', depth = 'foreground' } = scene.payload;
      const asset = assets.find((candidate) => candidate.id === id);
      const sheet = asset?.kind === 'image' ? characterSheetOf(asset.asset) : null;
      if (!asset || !sheet) fail(`"${id}" is not an image asset with character sheet metadata`);
      const path = staticPath(asset!);
      if (path === null || asset!.asset.mediaType !== 'image/svg+xml') fail(`character "${id}" has media type "${asset!.asset.mediaType}", not an SVG sheet`);
      const shots = tokens.character;
      const placement = shot === 'overlay' ? shots.overlay[depth] : shots[shot];
      const frameWidth = tokens.output.width;
      const mirror = <B extends { left: number; width: number }>(box: B): B =>
        side === 'right' ? { ...box, left: frameWidth - box.left - box.width } : box;
      // Fit the cell inside the box in whole pixels, standing on its bottom, against its outer edge.
      const area = placement.character;
      const scale = Math.min(area.width / sheet!.frameWidth, area.height / sheet!.frameHeight);
      const width = Math.round(sheet!.frameWidth * scale);
      const height = Math.round(sheet!.frameHeight * scale);
      const offset = shot === 'reaction' ? Math.round((area.width - width) / 2) : 0;
      const cell = mirror({ left: area.left + offset, top: area.top + area.height - height, width, height });
      if (content) {
        const image = assets.find((candidate) => candidate.id === content.image);
        if (!image || image.kind !== 'image') fail(`"${content.image}" is not an image asset`);
        const imagePath = staticPath(image!);
        if (imagePath === null) fail(`image "${content.image}" has media type "${image!.asset.mediaType}", which ${tokens.id} cannot show`);
        media = { assetId: content.image, staticPath: imagePath!, alt: content.alt, role: placement.content ? 'inset' : 'hero' };
      }
      const textBox = placement.text;
      if (text !== undefined) block('text', text, textBox, undefined, textBox.width);
      character = {
        assetId: id,
        staticPath: path!,
        alt,
        shot,
        sheet: { frames: sheet!.frames, columns: sheet!.columns, fps: sheet!.fps, loop: sheet!.loop },
        box: cell,
        depth,
        window: placement.content ? mirror({ ...placement.content }) : null,
        text: text === undefined ? null : mirror({ left: textBox.left, top: textBox.top, width: textBox.width }),
        startFrame: null,
      };
      break;
    }
    case 'mesh': {
      // A 3D shot (#21): the framing and camera presets; the primitive does the projection.
      const { mesh: id, alt, caption, framing = 'hero', camera = 'reveal' } = scene.payload;
      const asset = assets.find((candidate) => candidate.id === id);
      const geometry = asset?.kind === 'mesh' ? meshGeometryOf(asset.asset) : null;
      if (!asset || !geometry) fail(`"${id}" is not a mesh asset with geometry metadata`);
      const presets = tokens.mesh;
      if (geometry!.triangles > presets.maxTriangles) {
        fail(`mesh "${id}" has ${geometry!.triangles} triangles, above the ${presets.maxTriangles} ${tokens.id} draws; simplify it upstream and re-add it`);
      }
      // The envelope is bundled by digest (src/content/meshes/documents.ts); a lock without one, or
      // one whose geometry is not the locked geometry, cannot be drawn.
      const raw = Object.hasOwn(MESH_DOCUMENTS, asset!.asset.sha256) ? MESH_DOCUMENTS[asset!.asset.sha256] : undefined;
      if (raw === undefined) fail(`mesh "${id}" (sha256 ${asset!.asset.sha256}) is not in the mesh library; add it with scripts/meshes/add.ts`);
      let document: ThreeDMeshDocument;
      try {
        document = normalizeThreeDMeshDocument(raw);
      } catch (error) {
        return fail(`mesh "${id}" is not a usable mesh envelope: ${(error as Error).message}`);
      }
      if (document.vertices.length !== geometry!.vertices || document.indices.length / 3 !== geometry!.triangles) {
        fail(`mesh "${id}" has ${document.vertices.length} vertices and ${document.indices.length / 3} triangles, not the locked ${geometry!.vertices} and ${geometry!.triangles}`);
      }
      const shot = presets.framings[framing];
      const motion = presets.cameras[camera];
      mesh = {
        assetId: id,
        document,
        alt,
        framing,
        camera,
        box: { ...shot.box },
        inset: shot.inset,
        tiltDegrees: shot.tiltDegrees,
        cameraDistance: presets.cameraDistance,
        framesPerTurn: motion.framesPerTurn,
        startFrame: null,
        scale: null,
      };
      optional('caption', caption, archetypes.mediaReveal.caption);
      break;
    }
    case 'comparison': {
      const fit = archetypes.comparison;
      if (scene.payload.items.length !== 2) fail('a comparison needs exactly 2 items');
      optional('heading', scene.payload.heading, fit.heading);
      for (const item of scene.payload.items) {
        block('label', item.label, fit.label);
        block('detail', item.detail, fit.detail);
      }
      break;
    }
    case 'quote': {
      const fit = archetypes.quote;
      block('quote', scene.payload.text, fit.quote);
      optional('attribution', scene.payload.attribution, fit.attribution);
      break;
    }
    case 'dataPoint': {
      const fit = archetypes.dataPoint;
      block('value', scene.payload.value, fit.value);
      block('label', scene.payload.label, fit.label);
      optional('context', scene.payload.context, fit.context);
      break;
    }
    case 'list': {
      const fit = archetypes.list;
      const { items } = scene.payload;
      if (!items.length || items.length > fit.maxItems) {
        fail(`${items.length} list items; ${tokens.id} draws 1 to ${fit.maxItems}`);
      }
      optional('heading', scene.payload.heading, fit.heading);
      // An item shares its row with a marker as wide as the item text's size.
      const itemStyle = tokens.scenes.text[fit.item.style];
      const itemWidth = width - itemStyle.size - tokens.scenes.gaps.marker;
      for (const item of items) block('item', item, fit.item, undefined, itemWidth);
      ordered = scene.payload.ordered;
      break;
    }
    case 'conclusion': {
      const fit = archetypes.conclusion;
      block('heading', scene.payload.heading, fit.heading);
      optional('takeaway', scene.payload.takeaway, fit.takeaway);
      break;
    }
    default:
      fail(`${scene.kind} scenes are not part of ${tokens.id} v${tokens.version}`);
  }
  return { kind: scene.kind, blocks, media, ordered, ...(character ? { character } : {}), ...(mesh ? { mesh } : {}) };
}
