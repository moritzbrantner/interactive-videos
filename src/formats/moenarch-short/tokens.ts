// moenarch-short v1: every format choice of the pack as one versioned, deep-frozen data object.
//
// The house style is an editorial "slate and ochre" look: a warm charcoal ground, off-white serif
// headlines, a quiet sans for eyebrows and subtitles, and one accent used sparingly for rules and
// the signature mark. Motion is short and vertical-first; nothing bounces or overshoots.
//
// This module is plain data (JSON-serializable, no React or Remotion), so tests, tooling and a
// headless renderer can read it. Components and the plan read values from here and restate none.
// A new look is a new version, not an edit: change v1 only to fix mistakes.

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/** Projects may pick one of these as the accent; nothing else is overridable. */
const accents = {
  ochre: '#d9a441',
  verdigris: '#5fa79b',
  brick: '#c8664f',
} as const;

const tokens = {
  id: 'moenarch-short',
  version: 1,

  // Portrait short. The safe area keeps text clear of platform chrome: the top bar, the action
  // column on the right and the caption/description block at the bottom.
  output: {
    width: 1080,
    height: 1920,
    fps: 30,
    safeArea: { top: 192, right: 144, bottom: 384, left: 96 },
  },

  typography: {
    // Sans for eyebrows, subtitles and the signature label.
    fontFamily: "'Source Sans 3'",
    // Serif for headlines.
    displayFamily: "'Source Serif 4'",
    // Pixel sizes on the 1080-wide frame: small steps for text, one large jump to the headline.
    scale: { signature: 26, eyebrow: 34, subtitle: 46, display: 96 },
    weight: { regular: 400, medium: 560, display: 600 },
    lineHeight: { display: 1.04, text: 1.3 },
    letterSpacing: { eyebrow: 0.16, display: -0.012, signature: 0.24 },
    // Headlines wrap into at most three short lines; longer headings are unrenderable.
    density: { maxCharsPerLine: 14, maxLines: 3 },
    subtitleMaxCharsPerLine: 32,
  },

  fonts: [
    { family: 'display', path: 'fonts/moenarch-short/SourceSerif4-Semibold.woff2', weight: '600', style: 'normal' },
    { family: 'display', path: 'fonts/moenarch-short/SourceSerif4-Italic.woff2', weight: '400', style: 'italic' },
    { family: 'sans', path: 'fonts/moenarch-short/SourceSans3-Variable.woff2', weight: '200 900', style: 'normal' },
  ],

  palette: {
    background: '#15171b',
    surface: '#1e2127',
    text: '#efebe3',
    muted: '#9b978d',
    rule: '#3a3e46',
    accent: accents.ochre,
  },

  surfaces: {
    subtitle: { background: '#0e0f12d9', radius: 14, paddingX: 26, paddingY: 14 },
    outro: { background: '#1e2127', radius: 0 },
  },

  spacing: {
    unit: 8,
    eyebrowGap: 28,
    ruleGap: 44,
    ruleWidth: 132,
    ruleThickness: 8,
    // Headline block sits slightly above the optical centre of the safe area.
    headlineAnchor: 0.42,
    subtitleOffset: 24,
  },

  pacing: {
    minSceneDurationInFrames: 60,
    defaultSceneDurationInFrames: 90,
    maxSceneDurationInFrames: 180,
    // Narrated scenes: silence before and after the narration audio is bounded, so a scene's
    // length stays the voice's length and not padding. Milliseconds.
    maxLeadInMs: 1000,
    maxLeadOutMs: 1000,
    // Scene boundaries take transitions from this cycle in order, so a plan is deterministic and
    // a short with five boundaries shows the whole vocabulary.
    transitionCycle: ['lift', 'dissolve', 'slide', 'cut'],
  },

  // The whole transition vocabulary. A window is centred on the scene boundary.
  transitions: {
    cut: { durationInFrames: 0, motion: false, easing: 'linear' },
    dissolve: { durationInFrames: 14, motion: false, easing: 'standard' },
    lift: { durationInFrames: 18, motion: true, easing: 'enter', distance: 96 },
    slide: { durationInFrames: 18, motion: true, easing: 'standard', distance: 180 },
  },

  // Cubic-bezier control points (x1, y1, x2, y2), turned into Remotion easing by the pack.
  easing: {
    linear: [0, 0, 1, 1],
    standard: [0.3, 0, 0.1, 1],
    enter: [0.12, 0.7, 0.2, 1],
    exit: [0.4, 0, 0.9, 0.3],
  },

  // Image/video scenes (added with media scene kinds): fill the frame, keep the focal point in
  // the safe area, and darken toward the subtitle band so text stays legible.
  media: {
    fit: 'cover',
    focalPoint: { x: 0.5, y: 0.4 },
    scrim: { color: '#15171b', opacityTop: 0, opacityBottom: 0.72 },
    // Deterministic treatment per composition role (#18), applied to the materialized image here,
    // never asked of an image provider. `hero` is the full-frame reveal above, unchanged. `inset`
    // crops the image (fit/focal point above) into a 4:5 window matted on the surface colour, with
    // a rule-coloured border and a slow push-in over the scene (scale, 1 = no motion). The window
    // (648 × 808) ends above the tallest caption (four body lines at the content frame's bottom).
    roles: {
      hero: { matte: null, border: null, cornerRadius: 0, motion: null },
      inset: {
        matte: { color: 'surface', window: { top: 264, right: 216, bottom: 848, left: 216 } },
        border: { width: 4, color: 'rule' },
        cornerRadius: 12,
        motion: { scaleFrom: 1, scaleTo: 1.06 },
      },
    },
    // Clip inserts (#19) take the same role treatment, cropped the same way, except the push-in:
    // a clip brings its own motion. A `duck`ed clip plays its sound at this constant volume
    // under the narration; a `mute`d one is silent.
    clip: { duckVolume: 0.25 },
  },

  // Flat Stories character shots (#20). Boxes are { left, top, width, height } on the 1080 × 1920
  // frame for a character on the left; `side: right` mirrors every box. The character's sheet cell
  // is fitted inside its box (scaled to fit, whole pixels), standing on the box's bottom and
  // against its outer edge (centred in a reaction). Its feet may reach the subtitle band; text
  // never does. Content is framed like an `inset` media role (matte, border, corners) in its own
  // window, or fills the frame like a `hero` in a foreground overlay. A text box is where the
  // shot's text block starts; its style, density and width bound the wrap like any archetype's.
  character: {
    presenter: {
      character: { left: 48, top: 840, width: 620, height: 696 },
      content: null,
      text: { left: 96, top: 264, width: 840, style: 'statement', maxCharsPerLine: 18, maxLines: 5 },
    },
    reaction: {
      character: { left: 120, top: 600, width: 840, height: 936 },
      content: null,
      text: { left: 96, top: 264, width: 840, style: 'heading', maxCharsPerLine: 22, maxLines: 2 },
    },
    pointAt: {
      character: { left: 24, top: 960, width: 500, height: 576 },
      content: { left: 352, top: 264, width: 584, height: 696 },
      text: { left: 536, top: 1000, width: 400, style: 'body', maxCharsPerLine: 14, maxLines: 4 },
    },
    overlay: {
      foreground: {
        character: { left: 24, top: 968, width: 500, height: 568 },
        content: null,
        text: { left: 536, top: 1060, width: 400, style: 'body', maxCharsPerLine: 14, maxLines: 4 },
      },
      background: {
        character: { left: 24, top: 440, width: 760, height: 864 },
        content: { left: 400, top: 880, width: 536, height: 456 },
        text: { left: 96, top: 264, width: 840, style: 'heading', maxCharsPerLine: 22, maxLines: 2 },
      },
    },
  },

  // 3D shots (#21): a resolved mesh drawn by the installed `MeshScene` primitive, which owns the
  // projection; the pack only picks its parameters. The mesh is drawn in line work in one palette
  // colour (faces at `fillOpacity`, edges at `strokeOpacity`, widths in the primitive's normalized
  // units). Meshes above `maxTriangles` are refused at plan time: every triangle is drawn on every
  // frame. A framing is a box on the 1080 × 1920 frame (3:2, the primitive's view) and a camera
  // tilt; `inset` frames the box like the `inset` media role (matte, border, corners). A camera is
  // a turn rate (`framesPerTurn`) and a scale move (1 = none) over `scaleDurationInFrames`, or over
  // the scene's whole time on screen when null. Every shot opens at `startYawDegrees` (a
  // three-quarter view) on the scene's first frame on screen.
  mesh: {
    maxTriangles: 2000,
    color: 'text',
    fillOpacity: 0.1,
    strokeOpacity: 0.72,
    strokeWidth: 0.005,
    cameraDistance: 3.5,
    startYawDegrees: 30,
    framings: {
      hero: { box: { left: 0, top: 420, width: 1080, height: 720 }, tiltDegrees: -16, inset: false },
      inset: { box: { left: 216, top: 264, width: 648, height: 808 }, tiltDegrees: -16, inset: true },
      overhead: { box: { left: 0, top: 420, width: 1080, height: 720 }, tiltDegrees: -60, inset: false },
    },
    cameras: {
      reveal: { framesPerTurn: 1440, scaleFrom: 0.92, scaleTo: 1, scaleDurationInFrames: 36 },
      orbit: { framesPerTurn: 300, scaleFrom: 1, scaleTo: 1, scaleDurationInFrames: 0 },
      push: { framesPerTurn: 2880, scaleFrom: 1, scaleTo: 1.22, scaleDurationInFrames: null },
    },
  },

  // Editorial scene archetypes. Each archetype draws its payload texts as blocks; a block has a
  // text style and a density (characters per line, lines). Text wraps greedily at the density and
  // is never truncated or shrunk: text over a block's density, or a list longer than `maxItems`,
  // makes the spec unrenderable. The densities are sized so the fullest scene of every archetype
  // fits the content frame on the 1080-wide frame.
  scenes: {
    // The content frame: the safe area, inset further so text clears the signature mark at the
    // top and a two-line subtitle at the bottom.
    inset: { top: 72, bottom: 190 },
    // Blocks fade in from the first frame their scene is on screen, one after another.
    entrance: { durationInFrames: 12, staggerInFrames: 4 },
    gaps: { block: 28, section: 56, item: 24, marker: 24 },
    rule: { width: 96, thickness: 6 },
    // Width bound calibrated to the packaged fonts (issues #38 and #56). Lines render unwrapped, so a
    // line that passes its characters-per-line limit could still be wider than the content
    // frame. Each glyph counts with a conservative advance in em for its class, plus the style's
    // letter spacing; upper case styles measure the upper-cased text. The bounds sit at or above
    // the widest member of each class in the packaged fonts at the pack's weights:
    // `upperNarrow` is B E F J K L P S T X Y Z, `upper` any other ASCII capital/symbol,
    // `latin` extended Latin (including accented W), `lowerWide` m and w, `wide` M W @ % &.
    // `longDash` covers two/three-em dashes. `fullwidth` covers CJK,
    // kana, Hangul and fullwidth forms; `unknown` any other glyph (emoji, other scripts).
    glyphAdvance: {
      space: 0.35,
      narrow: 0.56,
      lower: 0.62,
      digit: 0.66,
      upperNarrow: 0.72,
      upper: 0.86,
      latin: 1.0,
      lowerWide: 0.95,
      wide: 1.12,
      fullwidth: 1.0,
      longDash: 2.35,
      unknown: 1.3,
    },
    // Text styles. `font` names a typography family, `weight` a typography weight and `color` a
    // palette entry; sizes are pixels on the 1080-wide frame.
    text: {
      eyebrow: { font: 'sans', size: 34, weight: 'medium', lineHeight: 1.3, letterSpacing: 0.16, uppercase: true, italic: false, color: 'muted' },
      headline: { font: 'display', size: 96, weight: 'display', lineHeight: 1.04, letterSpacing: -0.012, uppercase: false, italic: false, color: 'text' },
      statement: { font: 'display', size: 72, weight: 'display', lineHeight: 1.08, letterSpacing: -0.01, uppercase: false, italic: false, color: 'text' },
      heading: { font: 'display', size: 60, weight: 'display', lineHeight: 1.12, letterSpacing: -0.008, uppercase: false, italic: false, color: 'text' },
      quote: { font: 'display', size: 60, weight: 'regular', lineHeight: 1.2, letterSpacing: 0, uppercase: false, italic: true, color: 'text' },
      label: { font: 'display', size: 52, weight: 'display', lineHeight: 1.12, letterSpacing: 0, uppercase: false, italic: false, color: 'text' },
      value: { font: 'display', size: 160, weight: 'display', lineHeight: 1, letterSpacing: -0.02, uppercase: false, italic: false, color: 'accent' },
      body: { font: 'sans', size: 46, weight: 'regular', lineHeight: 1.3, letterSpacing: 0, uppercase: false, italic: false, color: 'text' },
      caption: { font: 'sans', size: 34, weight: 'regular', lineHeight: 1.3, letterSpacing: 0, uppercase: false, italic: false, color: 'muted' },
    },
    // Per archetype: each text role with its style and density. The title heading takes its
    // density from `typography.density`.
    archetypes: {
      title: {
        eyebrow: { style: 'eyebrow', maxCharsPerLine: 28, maxLines: 1 },
        heading: { style: 'headline' },
      },
      statement: {
        eyebrow: { style: 'eyebrow', maxCharsPerLine: 28, maxLines: 1 },
        statement: { style: 'statement', maxCharsPerLine: 18, maxLines: 6 },
      },
      mediaReveal: {
        caption: { style: 'body', maxCharsPerLine: 28, maxLines: 4 },
      },
      comparison: {
        heading: { style: 'heading', maxCharsPerLine: 22, maxLines: 2 },
        label: { style: 'label', maxCharsPerLine: 22, maxLines: 2 },
        detail: { style: 'body', maxCharsPerLine: 28, maxLines: 3 },
      },
      quote: {
        quote: { style: 'quote', maxCharsPerLine: 22, maxLines: 6 },
        attribution: { style: 'eyebrow', maxCharsPerLine: 28, maxLines: 1 },
      },
      dataPoint: {
        value: { style: 'value', maxCharsPerLine: 8, maxLines: 1 },
        label: { style: 'body', maxCharsPerLine: 28, maxLines: 2 },
        context: { style: 'caption', maxCharsPerLine: 36, maxLines: 3 },
      },
      list: {
        heading: { style: 'heading', maxCharsPerLine: 22, maxLines: 2 },
        item: { style: 'body', maxCharsPerLine: 24, maxLines: 2 },
        maxItems: 6,
      },
      conclusion: {
        heading: { style: 'statement', maxCharsPerLine: 18, maxLines: 4 },
        takeaway: { style: 'body', maxCharsPerLine: 28, maxLines: 4 },
      },
    },
  },

  subtitles: {
    placement: 'bottom',
    maxLines: 2,
    align: 'center',
  },

  signature: {
    label: 'moenarch',
    // Intro: the accent rule draws in under the label. Outro: the surface closes in over the last
    // scene and the label settles at its centre.
    intro: { durationInFrames: 24, easing: 'enter', rise: 32 },
    outro: { durationInFrames: 36, easing: 'standard', rise: 40 },
    // The recurring mark: three stacked bars of falling width beside the label.
    mark: { barWidths: [36, 26, 16], barHeight: 6, barGap: 6 },
  },

  reducedMotion: {
    // Moving transitions become this motionless one, over the same window.
    transition: 'dissolve',
    // Intro and outro keep their timing but only change opacity.
    signature: 'fade',
  },

  accents,
} as const;

type V1 = typeof tokens;
/** The v1 token shape; a project's accent override only swaps `palette.accent`. */
export type MoenarchShortTokens = Omit<V1, 'palette'> & {
  readonly palette: Omit<V1['palette'], 'accent'> & { readonly accent: string };
};
export type MoenarchTransitionName = keyof MoenarchShortTokens['transitions'];
export type MoenarchEasingName = keyof MoenarchShortTokens['easing'];
export type MoenarchAccentName = keyof MoenarchShortTokens['accents'];

export const moenarchShortV1Tokens: MoenarchShortTokens = deepFreeze(tokens);
