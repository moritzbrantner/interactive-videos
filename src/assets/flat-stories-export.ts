// The Flat Stories handoff (#20): exported Flat Stories frames in, one character sheet out.
//
// Flat Stories owns the character: its scene graph, rig, IK, poses and animation clips. What
// crosses into this repository is only its stable static SVG export (flat-stories
// `features/editor/svgExport.ts`, the editor's "Export SVG"), one file per sampled animation frame
// (the editor exports the sampled preview of the selected clip at the playhead). Nothing here reads
// a Flat Stories project, rig or editor state, so there is no second rig/IK/vector scene authority.
//
// `parseFlatStoriesSvg` accepts exactly the exporter's output: a root `<svg>` with integer size and
// a `0 0 w h` viewBox, one `<title>`, then nested `<g>` groups (node transform/opacity, or a bone
// attachment transform) around `<rect>`, `<circle>`, `<path>` and `<text>` with flat paint. Any other
// element, attribute, reference (`url(…)`, `href`), comment, entity or markup is refused with a
// message naming it; animated SVG (`<animate…>`), embedded images, gradients, filters, styles and
// scripts are unsupported export features, not things to degrade silently.
//
// `packCharacterSheet` packs validated frames of one size into a single SVG sheet: a grid of nested
// `<svg>` cells, each showing a frame through the same crop. The sheet is an ordinary
// `image/svg+xml` asset; its facts (`CharacterSheet`) go into the slot's AssetRef metadata, and the
// format pack shows one cell per video frame. Plain TypeScript, no I/O.
import type { CharacterSheet } from '../spec/video-spec';

export type FlatStoriesFrame = { width: number; height: number; title: string; body: string };

/** A rectangle of the frame's coordinate space shown by every cell; defaults to the whole frame. */
export type SheetCrop = { x: number; y: number; width: number; height: number };

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

const NUMBER = '-?\\d+(?:\\.\\d+)?';
const NUMBER_PATTERN = new RegExp(`^${NUMBER}$`);
const NODE_TRANSFORM = new RegExp(
  `^translate\\(${NUMBER} ${NUMBER}\\) translate\\(${NUMBER} ${NUMBER}\\) rotate\\(${NUMBER}\\) scale\\(${NUMBER} ${NUMBER}\\) translate\\(${NUMBER} ${NUMBER}\\)$`,
);
const BONE_TRANSFORM = new RegExp(`^translate\\(${NUMBER} ${NUMBER}\\) rotate\\(${NUMBER}\\)$`);
/** SVG path data with absolute/relative commands and numbers only. */
const PATH_DATA = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]*$/;
const LINECAPS = ['butt', 'round', 'square'];
const LINEJOINS = ['miter', 'round', 'bevel'];

type AttributeRule = (value: string) => boolean;
const number: AttributeRule = (value) => NUMBER_PATTERN.test(value);
const paint: AttributeRule = (value) => value !== '' && !/url\(|[<>]/i.test(value);
const PAINT_ATTRIBUTES: Record<string, AttributeRule> = {
  fill: paint,
  stroke: paint,
  'stroke-width': number,
  'stroke-linecap': (value) => LINECAPS.includes(value),
  'stroke-linejoin': (value) => LINEJOINS.includes(value),
};

/** The exporter's elements and, per element, the attributes it writes (required ones first). */
const ELEMENTS: Record<string, { required: string[]; attributes: Record<string, AttributeRule>; leaf: boolean; text: boolean }> = {
  g: {
    required: ['transform'],
    attributes: { id: (value) => value !== '', transform: (value) => NODE_TRANSFORM.test(value) || BONE_TRANSFORM.test(value), opacity: number },
    leaf: false,
    text: false,
  },
  rect: { required: ['x', 'y', 'width', 'height', 'fill'], attributes: { x: number, y: number, width: number, height: number, rx: number, ...PAINT_ATTRIBUTES }, leaf: true, text: false },
  circle: { required: ['cx', 'cy', 'r', 'fill'], attributes: { cx: number, cy: number, r: number, ...PAINT_ATTRIBUTES }, leaf: true, text: false },
  path: { required: ['d', 'fill'], attributes: { d: (value) => PATH_DATA.test(value), ...PAINT_ATTRIBUTES }, leaf: true, text: false },
  text: {
    required: ['x', 'y', 'font-size', 'fill'],
    attributes: { x: number, y: number, 'font-size': number, 'font-weight': number, ...PAINT_ATTRIBUTES },
    leaf: false,
    text: true,
  },
};

const TAG = /<(\/?)([A-Za-z][\w:-]*)((?:\s+[A-Za-z_:][\w:.-]*="[^"<]*")*)\s*(\/?)>/y;
const ATTRIBUTE = /\s+([A-Za-z_:][\w:.-]*)="([^"<]*)"/g;
const ENTITY = /&(?!(?:amp|lt|gt|quot|apos);)/;

function attributesOf(source: string, where: string): Map<string, string> {
  const attributes = new Map<string, string>();
  for (const match of source.matchAll(ATTRIBUTE)) {
    if (attributes.has(match[1])) throw new Error(`${where} repeats attribute "${match[1]}"`);
    if (ENTITY.test(match[2])) throw new Error(`${where} attribute "${match[1]}" uses an entity Flat Stories does not export`);
    attributes.set(match[1], match[2]);
  }
  return attributes;
}

/**
 * Validates one exported Flat Stories frame and returns its size, title and drawable body (the
 * markup between `</title>` and `</svg>`). Throws naming the first unsupported feature.
 */
export function parseFlatStoriesSvg(svg: string, name = 'frame'): FlatStoriesFrame {
  const unsupported = (what: string): never => {
    throw new Error(`${name}: ${what} is not part of the Flat Stories static SVG export; export the frame from Flat Stories (Export SVG) instead`);
  };
  const source = svg.replace(/^﻿/, '').replace(/\s+$/, '');
  const stack: string[] = [];
  let position = 0;
  let root: { width: number; height: number } | null = null;
  let title: string | null = null;
  let bodyStart = -1;
  let bodyEnd = -1;
  let done = false;

  while (position < source.length) {
    if (done) unsupported('content after the closing </svg>');
    const next = source.indexOf('<', position);
    const text = source.slice(position, next === -1 ? source.length : next);
    if (text !== '') {
      const parent = stack[stack.length - 1];
      if (parent !== 'title' && parent !== 'text') unsupported(`text outside <title> and <text> (${JSON.stringify(text.slice(0, 24))})`);
      if (ENTITY.test(text)) unsupported(`an entity in ${JSON.stringify(text.slice(0, 24))}`);
      if (parent === 'title') title = (title ?? '') + text;
    }
    if (next === -1) break;
    TAG.lastIndex = next;
    const match = TAG.exec(source);
    if (!match) {
      const snippet = source.slice(next, next + 24);
      unsupported(snippet.startsWith('<!--') ? 'a comment' : snippet.startsWith('<!') || snippet.startsWith('<?') ? `markup ${JSON.stringify(snippet)}` : `the markup ${JSON.stringify(snippet)}`);
    }
    const [whole, closing, tag, rawAttributes, selfClosing] = match!;
    position = next + whole.length;

    if (closing) {
      if (rawAttributes || selfClosing) unsupported(`the closing tag ${JSON.stringify(whole)}`);
      if (stack[stack.length - 1] !== tag) throw new Error(`${name}: </${tag}> does not close <${stack[stack.length - 1] ?? 'nothing'}>`);
      stack.pop();
      if (tag === 'svg') {
        bodyEnd = next;
        done = true;
      }
      continue;
    }

    const where = `<${tag}>`;
    if (stack.length === 0) {
      if (root || tag !== 'svg') unsupported(`a root element other than one <svg> (${where})`);
      const attributes = attributesOf(rawAttributes, where);
      const keys = [...attributes.keys()].sort().join();
      if (keys !== 'height,viewBox,width,xmlns') unsupported(`root <svg> attributes ${[...attributes.keys()].join(', ')}`);
      if (attributes.get('xmlns') !== SVG_NAMESPACE) unsupported(`the namespace ${JSON.stringify(attributes.get('xmlns'))}`);
      const width = Number(attributes.get('width'));
      const height = Number(attributes.get('height'));
      if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) {
        unsupported(`a non-integer document size ${attributes.get('width')} × ${attributes.get('height')}`);
      }
      if (attributes.get('viewBox') !== `0 0 ${width} ${height}`) unsupported(`the viewBox ${JSON.stringify(attributes.get('viewBox'))}`);
      if (selfClosing) unsupported('an empty <svg/>');
      root = { width, height };
      stack.push('svg');
      continue;
    }

    const parent = stack[stack.length - 1];
    if (tag === 'title') {
      if (parent !== 'svg' || title !== null || bodyStart !== -1 || rawAttributes || selfClosing) unsupported('a <title> anywhere but first in <svg>');
      title = '';
      stack.push('title');
      continue;
    }
    if (parent === 'svg' && bodyStart === -1) {
      if (title === null) unsupported(`${where} before the document <title>`);
      bodyStart = next;
    }
    const element = ELEMENTS[tag];
    if (!element) unsupported(`the element ${where}`);
    if (parent !== 'svg' && parent !== 'g') unsupported(`${where} inside <${parent}>`);
    const attributes = attributesOf(rawAttributes, where);
    for (const [attribute, value] of attributes) {
      const rule = element.attributes[attribute];
      if (!rule) unsupported(`the attribute "${attribute}" on ${where}`);
      if (!rule(value)) unsupported(`${attribute}=${JSON.stringify(value)} on ${where}`);
    }
    const missing = element.required.filter((attribute) => !attributes.has(attribute));
    if (missing.length) unsupported(`${where} without ${missing.join(', ')}`);
    if (element.leaf) {
      if (!selfClosing) unsupported(`children of ${where}`);
      continue;
    }
    if (selfClosing) {
      if (element.text) unsupported(`an empty ${where}`);
      continue;
    }
    stack.push(tag);
  }

  if (!root) throw new Error(`${name}: not an SVG document`);
  if (!done || stack.length) throw new Error(`${name}: the document is not closed`);
  if (title === null) unsupported('a document without <title>');
  return {
    width: root.width,
    height: root.height,
    title: title!,
    body: bodyStart === -1 ? '' : source.slice(bodyStart, bodyEnd),
  };
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) throw new Error(`cannot write the non-finite number ${value}`);
  const rounded = Math.round(value * 10_000) / 10_000;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

/**
 * Packs exported frames (in playback order) into one SVG character sheet. Every frame must be a
 * valid Flat Stories export of the same document size; the crop must have integer size.
 */
export function packCharacterSheet(
  frames: readonly { name: string; svg: string }[],
  options: { fps: number; loop: boolean; crop?: SheetCrop; columns?: number },
): { svg: string; sheet: CharacterSheet } {
  if (!frames.length) throw new Error('a character sheet needs at least one frame');
  if (!Number.isSafeInteger(options.fps) || options.fps <= 0) throw new Error(`the sheet frame rate must be a positive integer, not ${options.fps}`);
  const parsed = frames.map(({ name, svg }) => parseFlatStoriesSvg(svg, name));
  const [first] = parsed;
  const other = parsed.findIndex((frame) => frame.width !== first.width || frame.height !== first.height);
  if (other !== -1) {
    throw new Error(`${frames[other].name} is ${parsed[other].width} × ${parsed[other].height}, not ${first.width} × ${first.height} like ${frames[0].name}`);
  }
  const crop = options.crop ?? { x: 0, y: 0, width: first.width, height: first.height };
  if (!Number.isSafeInteger(crop.width) || !Number.isSafeInteger(crop.height) || crop.width <= 0 || crop.height <= 0) {
    throw new Error(`the crop size must be positive integers, not ${crop.width} × ${crop.height}`);
  }
  // Square-ish grid by default, so a long animation does not become one very wide image.
  const columns = options.columns ?? Math.ceil(Math.sqrt(frames.length));
  if (!Number.isSafeInteger(columns) || columns <= 0 || columns > frames.length) throw new Error(`columns must be 1 to ${frames.length}, not ${columns}`);
  const rows = Math.ceil(frames.length / columns);
  const width = crop.width * columns;
  const height = crop.height * rows;
  const viewBox = [crop.x, crop.y, crop.width, crop.height].map(formatNumber).join(' ');
  const cells = parsed.map((frame, index) => {
    const x = (index % columns) * crop.width;
    const y = Math.floor(index / columns) * crop.height;
    return `<svg x="${x}" y="${y}" width="${crop.width}" height="${crop.height}" viewBox="${viewBox}">${frame.body}</svg>`;
  });
  const svg = `<svg xmlns="${SVG_NAMESPACE}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><title>${first.title}</title>${cells.join('')}</svg>\n`;
  return {
    svg,
    sheet: { frameWidth: crop.width, frameHeight: crop.height, frames: frames.length, columns, fps: options.fps, loop: options.loop },
  };
}
