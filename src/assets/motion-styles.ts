// Motion styles for generated video clips (#19): one versioned, centralized mapping from the
// selected house look to a provider-neutral `video.generate@1` request and to the normalized clip
// profile (frame size per aspect, frame rate, length bounds) every clip of the style is conformed to.
// Projects only name a style and describe the subject (video-clips.ts).
//
// Plain data and pure functions: no asset-tooling import, no network. Generation and conforming
// happen in explicit local steps outside the render path (scripts/clips/add.ts); materialization
// only verifies the library against the VideoSpec locks. A changed look is a new style version,
// not an edit: every field here is part of a clip's identity.
import type { ClipAspect, NormalizedClipRequest } from './video-clips';

export type MotionStyle = {
  id: string;
  version: number;
  /** The provider-neutral asset operation a generated clip of this style is requested from. */
  operation: { id: 'video.generate'; version: '1' };
  /** The model profile the request names; the provider behind it is the asset layer's choice. */
  model: string;
  /** Appended once to every prompt; never repeated in projects. */
  style: string;
  /** What a generated clip must avoid, as one negative prompt. */
  avoid: string;
  /** The normalized clip profile: frame rate and pixel size per aspect, after conforming. */
  fps: number;
  sizes: Readonly<Record<ClipAspect, { width: number; height: number }>>;
  /** Longest clip a request may ask for, in whole seconds. */
  maxSeconds: number;
};

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/** Every motion style, keyed `id@version`. */
export const MOTION_STYLES: Readonly<Record<string, MotionStyle>> = deepFreeze({
  // The moenarch-short "slate and ochre" look as a short, slow, painterly shot.
  'moenarch-motion@1': {
    id: 'moenarch-motion',
    version: 1,
    operation: { id: 'video.generate', version: '1' },
    model: 'wan2.1-t2v-1.3b',
    style:
      'Painterly editorial animation, muted slate and charcoal palette with warm ochre accents, soft film grain, slow steady camera, gentle natural motion, no text, no lettering, no watermark.',
    avoid: 'text, captions, logos, watermark, fast cuts, flicker, distorted faces, extra limbs',
    fps: 30,
    sizes: {
      '9:16': { width: 720, height: 1280 },
      '4:5': { width: 720, height: 900 },
      '1:1': { width: 720, height: 720 },
      '16:9': { width: 1280, height: 720 },
    },
    maxSeconds: 8,
  },
} satisfies Record<string, MotionStyle>);

export function motionStyle(ref: string): MotionStyle | undefined {
  return Object.hasOwn(MOTION_STYLES, ref) ? MOTION_STYLES[ref] : undefined;
}

/** A provider-neutral generation request: the operation and its parameters, nothing provider-specific. */
export type ClipGenerationRequest = {
  operation: MotionStyle['operation'];
  parameters: {
    model: string;
    prompt: string;
    negativePrompt: string;
    seed: number;
    width: number;
    height: number;
    seconds: number;
  };
};

/**
 * Maps a normalized request to its `video.generate@1` request through its motion style. The seed
 * comes from the request key, so one normalized request always asks for the same generation.
 */
export function clipGenerationRequest(request: NormalizedClipRequest, key: string): ClipGenerationRequest {
  const style = motionStyle(request.style);
  if (!style) throw new Error(`unknown motion style "${request.style}"`);
  const constraints = request.constraints.length > 0 ? ` ${request.constraints.map((constraint) => `${constraint}.`).join(' ')}` : '';
  return {
    operation: { ...style.operation },
    parameters: {
      model: style.model,
      prompt: `${request.subject}.${constraints} ${style.style}`,
      negativePrompt: style.avoid,
      seed: Number.parseInt(key.slice(0, 8), 16) % 2 ** 31,
      ...style.sizes[request.aspect],
      seconds: request.seconds,
    },
  };
}

/** The normalized clip a request must resolve to: its style's size and frame rate, exactly its length. */
export function expectedClipProfile(request: NormalizedClipRequest) {
  const style = motionStyle(request.style);
  if (!style) throw new Error(`unknown motion style "${request.style}"`);
  return { ...style.sizes[request.aspect], fps: style.fps, durationInFrames: request.seconds * style.fps };
}
