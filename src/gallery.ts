// What the gallery page says about each video: which group it is in, what it shows and how a
// viewer can take part. The videos themselves stay in src/projects.ts. This file is plain data, so
// vite.config.ts can build the shareable pages from it.

export const SITE_NAME = 'Interactive videos';
export const SITE_SENTENCE =
  'Videos built from code that you can click into: pause on a chart bar or a word and see what is behind it.';
export const SITE_URL = 'https://moritzbrantner.github.io/interactive-videos/';
export const REPO_URL = 'https://github.com/moritzbrantner/interactive-videos';

export type GalleryGroupId = 'interactive' | 'format';

export const GALLERY_GROUPS: readonly { id: GalleryGroupId; title: string; summary: string }[] = [
  { id: 'interactive', title: 'Videos you can click into', summary: 'Watch them straight through, or stop and look closer.' },
  {
    id: 'format',
    title: 'Test videos for the short format',
    summary: 'Short upright videos that each check one part of the format, called Moenarch. There is nothing to click inside them.',
  },
];

export type GalleryEntry = {
  group: GalleryGroupId;
  /** One line on what the video shows. */
  summary: string;
  /** How to take part. Absent for videos that only play. */
  hint?: string;
  /** The frame shown in the list, before the first play and in link previews. */
  posterFrame: number;
};

export const GALLERY: Readonly<Record<string, GalleryEntry>> = {
  'latency-explainer': {
    group: 'interactive',
    summary: 'Which requests to an API were slow, shown as a bar chart of one day.',
    hint: 'Click a bar or an underlined word. The video pauses and the panel shows the data behind it.',
    // All bars are up, and no subtitle is showing where the Play button goes.
    posterFrame: 232,
  },
  'interactive-showcase': {
    group: 'interactive',
    summary: 'Four facts about the Moon, each with more detail to open.',
    hint: 'Most scenes have a button in the video. Point at it or click it to read more.',
    posterFrame: 60,
  },
  'council-nicaea-325': {
    group: 'interactive',
    summary: 'What the bishops decided at Nicaea in 325, and why it still matters to churches.',
    hint: 'Click a name for background, or a source to read the text itself. The video keeps playing while you read.',
    posterFrame: 70,
  },
  'moenarch-specimen': {
    group: 'format',
    summary: 'The look of the format: type, colours, transitions and the closing card.',
    posterFrame: 50,
  },
  'moenarch-scene-gallery': {
    group: 'format',
    summary: 'Every kind of scene, such as a quote, a list or a comparison, once short and once at full length.',
    posterFrame: 190,
  },
  'moenarch-narration': {
    group: 'format',
    summary: 'Scenes that last exactly as long as their sound, here a test tone. You can jump between its chapters.',
    posterFrame: 50,
  },
  'moenarch-typography': {
    group: 'format',
    summary: 'The longest and widest text that fits, and accented letters.',
    posterFrame: 420,
  },
  'moenarch-materialized-audio': {
    group: 'format',
    summary: 'Three test sounds, one per scene. Two of them are generated when the site is built.',
    posterFrame: 50,
  },
  'moenarch-character-shots': {
    group: 'format',
    summary: 'A cartoon figure, Nova, presenting, reacting and pointing at a picture.',
    posterFrame: 50,
  },
  'moenarch-mesh-shots': {
    group: 'format',
    summary: 'A 3D jar shown turning, circled by the camera and seen from above.',
    posterFrame: 70,
  },
  'catalog-title-card': {
    group: 'format',
    summary: 'The smallest example: one title for four seconds, drawn by a different format.',
    posterFrame: 60,
  },
};

/** The still of a video, relative to the site root. Written by scripts/posters/capture.ts. */
export function posterPath(id: string): string {
  return `posters/${id}.jpg`;
}

/** The page of a video that carries its own title and picture for link previews. */
export function sharePath(id: string): string {
  return `watch/${id}/`;
}
