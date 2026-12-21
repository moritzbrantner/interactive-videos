// House styles for generated illustrations (#18): one versioned, centralized mapping from the
// selected house style to image-provider parameters. Projects only name a style and describe the
// subject (illustrations.ts); the style prose, model, sampler defaults and pixel sizes live here, once.
//
// Plain data and pure functions: no asset-tooling import, no network. The explicit generation step
// (scripts/illustrations/generate.ts) passes `illustrationGenerationParameters` through asset-tooling's
// `resolveImageGenerateParameters` and runs `image.generate@1`; materialization never generates.
// A changed look is a new version of a style, not an edit: every field here is part of the
// generated output's identity, so editing a version would orphan its library entries.
import type { IllustrationAspect, IllustrationFraming, IllustrationRole, NormalizedIllustrationRequest } from './illustrations';

export type HouseStyle = {
  id: string;
  version: number;
  /** The asset-tooling operation the explicit generation step runs. */
  operation: { id: 'image.generate'; version: '1' };
  provider: 'comfyui';
  /** An asset-tooling `IMAGE_GENERATE_MODEL_PROFILES` id. */
  model: string;
  /** Appended once to every prompt; never repeated in projects. */
  style: string;
  roles: Readonly<Record<IllustrationRole, string>>;
  framings: Readonly<Record<IllustrationFraming, string>>;
  /** Pixel size per aspect: multiples of 8, at most 2048 (image.generate@1). */
  sizes: Readonly<Record<IllustrationAspect, { width: number; height: number }>>;
};

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/** Every house style, keyed `id@version`. */
export const HOUSE_STYLES: Readonly<Record<string, HouseStyle>> = deepFreeze({
  // The moenarch-short "slate and ochre" look as a flat editorial illustration.
  'moenarch-illustration@1': {
    id: 'moenarch-illustration',
    version: 1,
    operation: { id: 'image.generate', version: '1' },
    provider: 'comfyui',
    model: 'flux2-klein-4b',
    style:
      'Flat editorial illustration, muted slate and charcoal palette with warm ochre accents, soft paper grain, clean shapes, no text, no lettering, no watermark.',
    roles: {
      hero: 'full-bleed scene with quiet space in the lower third',
      inset: 'single centred subject on a plain ground',
    },
    framings: {
      close: 'close-up',
      medium: 'medium shot',
      wide: 'wide establishing view',
    },
    sizes: {
      '9:16': { width: 768, height: 1360 },
      '4:5': { width: 896, height: 1120 },
      '1:1': { width: 1024, height: 1024 },
      '16:9': { width: 1360, height: 768 },
    },
  },
} satisfies Record<string, HouseStyle>);

export function houseStyle(ref: string): HouseStyle | undefined {
  return Object.hasOwn(HOUSE_STYLES, ref) ? HOUSE_STYLES[ref] : undefined;
}

/** The image.generate@1 parameters of an illustration, before asset-tooling's resolution. */
export type IllustrationGenerationParameters = {
  provider: HouseStyle['provider'];
  model: string;
  prompt: string;
  seed: number;
  width: number;
  height: number;
};

/**
 * Maps a normalized request to provider parameters through its house style. The seed comes from
 * the request key, so one normalized request always asks for the same generation.
 */
export function illustrationGenerationParameters(request: NormalizedIllustrationRequest, key: string): IllustrationGenerationParameters {
  const style = houseStyle(request.style);
  if (!style) throw new Error(`unknown house style "${request.style}"`);
  const constraints = request.constraints.length > 0 ? ` ${request.constraints.map((constraint) => `${constraint}.`).join(' ')}` : '';
  const prompt = `${request.subject}. ${style.framings[request.framing]}, ${style.roles[request.role]}.${constraints} ${style.style}`;
  return {
    provider: style.provider,
    model: style.model,
    prompt,
    seed: Number.parseInt(key.slice(0, 8), 16) % 2 ** 31,
    ...style.sizes[request.aspect],
  };
}
