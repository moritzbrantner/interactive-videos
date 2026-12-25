# interactive-videos

Product intent and unresolved decisions: [Decision Atlas](docs/DECISION-ATLAS.md). Agent instructions: [AGENTS.md](AGENTS.md).

Interactive explainer videos built on Remotion. Viewers can watch straight through, or click a
chart element or an underlined subtitle word to pause the video and inspect the data behind it.

This repository is the consuming app that owns domain content. It combines:

- [`remotion-primitives`](https://github.com/moritzbrantner/remotion-primitives), installed as
  source through its shadcn registry (`src/components/remotion`, `src/lib/remotion`): `Hotspot`,
  `Subtitles` with clickable terms, `Fade`;
- [`@moritzbrantner/charts`](https://github.com/moritzbrantner/charts) for binning and percentiles
  (`density` entry point only);
- [`@moritzbrantner/tables`](https://github.com/moritzbrantner/tables) for the insight panel table.

## Run

```sh
bun install
bun run dev
```

`bun run verify` type-checks, runs the data tests, builds, and runs the render budget tests.

## Player navigation and developer mode

- Click the video background or Tab to the **Video player** region, then press **Space** to
  pause/resume without scrolling or moving keyboard focus. Holding Space toggles once; modified
  Space and native controls/editable fields retain their own behavior.
- The controls sit below the picture, never over it: play/pause, a timeline (arrow keys move by a
  second), sound for videos that have any, and full screen, which includes the insight panel.
- A closed section below the video, **Keyboard and developer tools**, lists the keys. For videos
  with hotspots it has **Focus first clickable**, which pauses and focuses the first *currently
  available* hotspot.
  Use **Tab / Shift+Tab** to move among clickable items, then **Enter / Space** to inspect
  an item, and **Escape** to go back to the video. Focusing a hotspot while the video plays pauses
  it so the target stays put. If nothing is clickable yet, play or seek to a later frame.
- The insight panel steps to the **Previous/Next item**. On touch screens a tap within 24 px of a
  hotspot inspects the nearest one.
- **Developer mode** overlays numbered hitboxes for currently clickable HTML subtitle terms
  and SVG chart elements, with an inspectable list of their accessible labels and IDs.
  Its URL state is `?debug=hotspots` and is preserved on project navigation/reload.
  Hitboxes do not intercept clicks. The overlay lives in the browser Player shell and is
  absent from rendered/exported videos. It is only measured while developer mode is active.

## Gallery text and stills

`src/gallery.ts` says what the page shows about each video: its group, one line on its content, how
to take part, and the frame used as its still. A new project needs an entry there. The still is
shown in the list, over the video before the first play, and in link previews; `bun run posters`
writes them to `public/posters/`. The build also writes `watch/<id>/`, a small page per video with
its own title, description and picture for link previews, which goes on to `?project=<id>`.

## Render budget

`bun run test:budget` (part of `bun run verify`) builds the app with `--mode render-budget`, in
which the video's components call `useRenderCounter` from `react-render-budget`, then steps the
Player frame by frame in Playwright and checks render budgets:

- during the bar reveal, only marks whose reveal progress changes redraw;
- after the reveal, frames redraw no chart marks at all;
- selecting a bar re-renders the composition root once and redraws no chart parts.

Budgets are upper bounds, so each frame scenario also asserts a lower bound: every frame-reading
`Bar` rendered on every stepped frame. Without it, a scenario in which nothing rendered would pass.

The Player re-renders the composition root on every frame, so frame-independent parts must be
memoized to stay out of the per-frame work. `Bar` only reads the frame; `BarMark` is memoized on
the resulting progress, so fully revealed bars stop redrawing. Normal builds contain no counters.

`react-render-budget` is pinned like the other packages. Node cannot strip TypeScript under
`node_modules`, so `bun run build:pins` copies the pinned source into `.cache/pins`, and
`e2e/tsconfig.json` points Playwright at that copy.

## Source pins

`charts` and `tables` are not consumed from npm. `package.json` pins each one to an exact GitHub
commit (`github:moritzbrantner/<repo>#<full sha>`); never replace a pin with a branch. Git installs
contain source but no built `dist/`, so `source-pins.ts` (Vite and Vitest) and `tsconfig.json`
`paths` resolve the entry points to the pinned `src/` files. Keep those two lists in sync.

To move a pin, review the upstream change, then `bun add
"@moritzbrantner/<repo>@github:moritzbrantner/<repo>#<new sha>"` and run `bun run verify`.

The remotion-primitives source in `src/components/remotion` and `src/lib/remotion` is installed
the same way, from an exact commit through the shadcn registry:
`bunx shadcn@4.20.1 add --overwrite "moritzbrantner/remotion-primitives/<item>#<sha>"`.

## Project catalog

The app hosts several videos. `src/projects.ts` lists each project as its VideoSpec (project
content) plus the format pack that renders it; `src/catalog/catalog.ts` validates the specs, keys
them by `project.id` and resolves an id into a composition whose width, height, fps and
`durationInFrames` come from the spec. Unknown ids, a spec registered with a format pack it does
not target, and specs a format cannot render are resolve errors, never a fallback to another video.

- `?project=<id>` selects the project; the catalog nav pushes history entries and back/forward
  restore them. `/` opens the default project, the latency explainer.
- The Player wrapper exposes `data-composition-id`, `data-width`, `data-height`, `data-fps` and
  `data-duration-in-frames`; an unknown id renders a `role="alert"` and no composition.
- Format packs (`src/formats/`, and the latency format in `src/video/latency-format.tsx`) hold the
  reusable rendering code. `title-card` v1 renders `title` scenes and draws the
  `catalog-title-card` fixture (portrait 1080x1920 at 24 fps).
- A format with hotspots supplies `renderInsight`, and only then does the app show the insight
  panel.

## moenarch-short-v1 format pack

`src/formats/moenarch-short/` is a reusable portrait short format (1080x1920 at 30 fps). Its look
is original and deliberately restrained: a warm charcoal ground, off-white serif headlines, a quiet
sans for eyebrows and subtitles, and one accent for rules and the signature mark.

- **Tokens** (`tokens.ts`, `moenarchShortV1Tokens`): every format choice as one deep-frozen data
  object: output profile and safe area, type scale and text density, palette, surfaces, spacing,
  pacing ranges, the transition vocabulary (`cut`, `dissolve`, `lift`, `slide`), easing curves,
  media treatment, scene archetype text styles and densities, subtitle placement,
  intro/outro/signature, reduced motion and the accents.
  Other pack files and `src/projects.ts` restate no colours, fonts or easing curves. A new look is
  a new format version.
- **Plan** (`plan.ts`): `planMoenarchShort(spec)` checks that the spec fits the format (scene
  kinds, the output profile, pacing range, the scene layout) and places one transition on each
  scene boundary, cycling through the vocabulary; `moenarchFrameState(plan, frame)` says what a
  frame shows. Both are plain TypeScript, and the composition only draws that state, so all
  motion comes from `useCurrentFrame()` and token easings.
- **Overrides**: `moenarchShort({ accent: 'verdigris' })` picks one of the named accents in
  `tokens.accents`; every other key or value throws.
- **Reduced motion**: with `prefers-reduced-motion: reduce`, moving transitions become the
  motionless `reducedMotion.transition` over the same window, and the intro/outro only fade.
- **Specimen**: `?project=moenarch-specimen` (`src/spec/fixtures/moenarch-specimen.videospec.json`)
  shows every transition, the intro, outro and subtitles.

### Packaged typography

The format loads bundled Source Serif 4 (600 and italic 400) and variable Source Sans 3
(400/560) before exposing text in either the Player or the headless renderer. Font failures stop
rendering instead of silently substituting an OS font. The original density and sizes remain
unchanged; width bounds are calibrated to the packaged faces. Font sources, checksums and OFL
licenses are in [`public/fonts/moenarch-short/`](public/fonts/moenarch-short/README.md).

`?project=moenarch-typography` opens the real typography specimen: at-capacity headlines, wide
capitals, italic text and English/German/Spanish accents. Browser and headless acceptance check
actual glyph provenance and text boxes, including a cold font load.

### Scene archetypes

The pack draws a small editorial vocabulary, so most house-style shorts are assembled from
semantic VideoSpec payloads instead of a new component per sentence. One renderer per archetype
lives in `scenes/`:

| Archetype | VideoSpec kind | Draws |
| --- | --- | --- |
| hook/title | `title` | eyebrow, serif headline, accent rule |
| statement/emphasis | `statement` | one sentence, its `emphasis` phrase in the accent |
| illustration/media reveal | `mediaReveal` | a content-addressed image slot full frame under the scrim, optional caption |
| comparison | `comparison` | exactly two sides, each a label over its detail |
| quote/callout | `quote` | the quote in serif italic, optional attribution |
| diagram/data point | `dataPoint` | one large figure, what it counts, optional context |
| list/progression | `list` | up to six items; `ordered` numbers them as steps |
| conclusion/outro | `conclusion` | the closing line and an optional takeaway |
| clip insert | `clip` | a short normalized `video` slot in the media reveal's role treatment, trimmed, muted or ducked |
| character shot | `character` | a reusable Flat Stories character sheet as `presenter` (with a line), `reaction`, `pointAt` (beside framed content) or `overlay` (in front of or behind content) |
| 3D shot | `mesh` | a resolved mesh in a `hero`, `inset` or `overhead` framing with a `reveal`, `orbit` or `push` camera, and an optional caption |

- **Layout** (`layout.ts`, plain TypeScript): `layoutMoenarchScene(scene, tokens, assets)` returns
  the scene's visible text blocks in reading order and its media. Each block wraps greedily at the
  characters per line of its archetype's density in `tokens.scenes.archetypes` (the title heading
  uses `typography.density`) and at its box width: the content frame's width (a list item's minus
  its marker), with each line's width estimated by `estimateLineWidth` from the per-glyph advance
  classes in `tokens.scenes.glyphAdvance` plus the style's letter spacing. The estimate is
  conservative and font-independent; nothing is measured in the DOM. The plan calls it once per scene and carries `kind` and `layout`;
  frame code never lays text out.
- **Fit rule**: text is wrapped, never truncated, shrunk or ellipsized. Text over a block's lines, a
  word longer or wider than a line (for example 14 × "W" or a run of CJK without spaces as a
  headline), or more list items than `maxItems` makes the spec unrenderable, and the
  error names the scene. The densities are sized so the fullest scene of each archetype stays inside
  the content frame: the safe area inset by `tokens.scenes.inset`, clear of the signature mark and a
  two-line subtitle.
- **Media**: an `image` slot (VideoSpec v2 AssetRef) is served from its content-addressed path
  `assets/sha256/<digest>`; an image media type the format cannot show is unrenderable.
- **Clips** (#19): a `clip` scene names a `video` slot whose AssetRef metadata holds the clip's
  measured facts (`width`, `height`, `fps`, `durationInFrames`, `hasAudio`). The spec rejects a
  clip at another frame rate than the output; the plan plays it from `trimStartFrames` over the
  scene's whole time on screen (transitions included) and rejects a clip that would run out.
  Clips are requested semantically (`{ "clip": { "style": "moenarch-motion@1", "subject", "aspect",
  "seconds" } }` in the asset-request manifest), normalized into `src/content/clips/library.json`
  with `bun scripts/clips/add.ts` (ffmpeg: style frame size and rate, exact length) as `generated`
  or `footage`, and only verified on materialization; no provider runs in the render path.
- **Characters** (#20): Flat Stories owns the character (scene graph, rig, IK, poses, animation);
  this repository only times and places its *exported frames*. Frames are Flat Stories static SVG
  exports (the editor's Export SVG of the sampled clip, one per frame). `bun scripts/characters/add.ts
  <character>/<animation> --fps <n> [--crop x,y,w,h] [--hold] --repository … --commit … --document …
  --license … <frame.svg>…` validates every frame against the exporter's supported subset
  (`src/assets/flat-stories-export.ts`: unsupported features such as animated SVG, images,
  gradients, styles or scripts fail naming the file), packs them into one SVG sheet in
  `src/content/characters/`, and records it with its facts and Flat Stories origin in
  `src/content/characters/library.json`. A project names it as `{ "character": "nova/hello" }` in its
  asset-request manifest and `--lock <project>` writes the `image` slot's AssetRef (metadata:
  `frameWidth`, `frameHeight`, `frames`, `columns`, `fps`, `loop`); every project naming the same
  entry shares one content-addressed asset. The pack's `character` tokens place the cell per shot
  (mirrored for `side: right`), and the `SpriteSheet` primitive picks the cell from the frame alone,
  starting on the scene's first frame on screen. See `moenarch-character-shots`.
- **3D shots** (#21): asset-tooling, 3d-lab and video-to-3d own reconstruction, mesh processing,
  materials and scene semantics; this repository only frames and moves a *resolved* mesh. `bun
  scripts/meshes/add.ts <name> --from <asset-tooling|3d-lab|video-to-3d> --format
  <three-d-mesh-json|obj|glb> --repository … --commit … --source … --license … <file>` runs the
  explicit adapter for that origin and format (`src/assets/mesh-adapters.ts`: positions and
  triangles only; lines, points, curves, non-triangle primitives and required glTF extensions fail
  naming the record) into the renderer-neutral `three-d-mesh-json-v1` envelope, writes it to
  `src/content/meshes/`, records it with its geometry and origin in
  `src/content/meshes/library.json` and regenerates `src/content/meshes/documents.ts`, which
  bundles the envelopes by digest. A project names it as `{ "mesh": "amphora" }` in its
  asset-request manifest and `--lock <project>` writes the `mesh` slot's AssetRef (metadata:
  `vertices`, `triangles`). Materialization verifies the bytes and re-measures the envelope; the
  plan refuses a mesh without a bundled envelope, with other geometry than its lock, or above the
  pack's triangle budget (`tokens.mesh.maxTriangles`; simplify upstream). The installed
  remotion-primitives `MeshScene` does the projection; the pack's `mesh` tokens map each semantic
  framing to a box and tilt and each camera to a turn rate and a `Scale` move, opening every shot
  at the same three-quarter yaw on its first frame on screen. See `moenarch-mesh-shots`.
- **Motion**: blocks fade in one after another through the installed `Fade` primitive, from the
  first frame their scene is on screen; the pack's token transitions move whole scenes. Scenes read
  no frame, clock or randomness themselves, so a frame renders the same from any previous frame,
  and under reduced motion nothing moves.
- **Render budget**: each text block (`MoenarchTextBlock`) is memoized on plan data and renders once
  when its scene mounts; only the composition root (`MoenarchShortVideo`) and the fade wrappers
  render per frame. `e2e/moenarch-scene-budget.spec.ts` checks this for every long gallery scene.
- **Gallery**: `?project=moenarch-scene-gallery`
  (`src/spec/fixtures/moenarch-scene-gallery.videospec.json`) shows every archetype at a short and
  a long content size. DOM contract: each scene carries `data-moenarch-kind`, each text block is a
  `[data-moenarch-text="<role>"]` element, and the image is `img[data-moenarch-media]`.

## Latency explainer

`src/video/latency-video.tsx` renders one day of synthetic API traffic (200,000 requests from a
seeded generator) as 48 half-hour p95 bars. Clicking a bar shows that bucket's request count,
percentiles, and slowest requests; clicking a subtitle term shows a glossary entry.

## VideoSpec

`src/spec/video-spec.ts` defines `VideoSpec` v1, the versioned data contract for a video's semantic
intent: project identity, format pack id/version, output profile, ordered scenes with a duration
(or narration audio that sets it), narration cues, asset references, interaction terms and a per-kind semantic payload (v1 kinds:
`title`, `binnedChart` and the editorial archetypes `statement`, `mediaReveal`, `comparison`,
`quote`, `dataPoint`, `list`, `conclusion`, the `clip` insert and the `character` shot; see the moenarch-short scene archetypes). The
archetype kinds are additive inside v1: v1 already rejects unknown kinds, so an older reader
refuses them instead of misreading them. Layout pixels, easing, typography and renderer details belong to the
format pack and are not representable in a spec.

- `parseVideoSpec` / `parseVideoSpecJson` validate untrusted input and fail closed: unknown fields,
  unknown scene kinds and other spec versions are diagnostics with a JSON path, not ignored.
- `normalizeVideoSpec` and `serializeVideoSpec` give a canonical form (fixed key order, assets by
  id), so identical specs produce identical data and bytes. `resolveTimeline` derives scene starts
  and the total length.
- The module has no React or Remotion dependency and is tested as plain TypeScript.

The latency explainer's spec is `src/spec/fixtures/latency-explainer.videospec.json`. The video
reads its output profile, length, title, narration and glossary terms from it, and tests check
that the fixture round-trips byte for byte and agrees with the generated dataset.

### Narration timing

Pre-recorded narration is the timing input of a scene that has it. Everything is declared data:
nothing decodes, measures or synthesizes audio at render time, and no LLM, TTS or network service
is involved.

- **Fields** (additive inside v1; an older v1 reader refuses them as unknown):
  `scene.narration = { audio?: { asset, durationMs }, leadInMs?, leadOutMs?, holds?: [{ atMs,
  durationMs }], cues, words?: [{ startMs, endMs, text }], marks?: [{ id, atMs }] }`. `audio.asset`
  is an `audio` asset; `durationMs` is its declared length. `leadInMs`, `leadOutMs` and `holds`
  require audio. `cues` are the subtitles, `words` one word each inside a cue, and `marks` named
  semantic cues that scene state can change at.
- **Length**: a scene with narration audio takes its length from the narration and must omit
  `durationInFrames`; a scene without audio states it. With audio, every narration time is on the
  audio's own clock; without it, times are from the scene start.
- **Frames**: `frameOf(ms) = ceil(ms * fps / 1000)`. A narrated scene is
  `lead-in | audio (split at each hold) | lead-out`. A start time lands after any hold cutting at
  or before it, an end time before a hold cutting at it, so a cue ending at a hold ends where the
  hold starts. Every window is end-exclusive. A cue or word must occupy at least one frame
  under this rule, whether the scene has audio or an explicit length.
- **Schedule**: `src/spec/narration-schedule.ts` exports `narrationSchedule(spec)`, a pure function
  giving each scene's start, length, timing source, audio lead-in/lead-out/hold windows, audio
  segments (`from`, `durationInFrames`, `trimBeforeInFrames`), cue, word and mark frames, all
  absolute. `resolveTimeline` reports the same scene starts and lengths.
- **Validation** fails closed with a JSON path: unknown fields, a length stated twice, unknown or
  non-audio assets, cues or words that overlap, end after the audio or are never on screen, words
  outside every cue, marks out of order or on the frame of the previous mark, and holds outside
  the audio, out of order or inside a cue.
- **moenarch-short** plans on the schedule: the pacing range applies to the derived length,
  `tokens.pacing.maxLeadInMs`/`maxLeadOutMs` bound the silences, and audio must be an
  `audio` slot in a playable media type, served from `assets/sha256/<digest>`. `moenarchFrameState` adds `mark`, the scene's
  latest mark at or before the frame. The composition draws the subtitle through the installed
  `Subtitles` primitive (`[data-moenarch-subtitle]`), marks as `[data-moenarch-mark="<id>"]`, and
  plays each audio segment with Remotion's `Audio` and `trimBefore`.
- Formats that play no audio (`title-card`, the latency explainer) refuse specs with narration
  audio.
- **Fixture**: `?project=moenarch-narration`
  (`src/spec/fixtures/moenarch-narration.videospec.json`, audio in `public/fixtures/narration/`)
  covers lead-in/out, a hold, words, marks and an explicit scene.
- **Materialized audio fixture** (#17): `?project=moenarch-materialized-audio` plays two slots that
  the build generates through asset-tooling (`audio.oscillator@1`, then `audio.adsr@1` of it) and
  one local file, as declared in `src/spec/fixtures/moenarch-materialized-audio.asset-requests.json`.

### Beat-aware music timing

Scene cuts can land on musical beats without anyone choosing each cut (#22). Tempo, beats,
downbeats and sections come from `audio-analysis` (`audio.rhythm.analyze`, the
`audio-analysis-song/v1` result); this repository never estimates them. Snapping is an explicit
authoring step, so rendering still reads only the spec and no audio analysis runs per frame.

- **Run**: `bun scripts/music/snap.ts <spec.videospec.json> <song.json> [--write]
  [--window-ms 250] [--music-start-ms 0] [--min-confidence 0.5] [--lock <scene id>]...` prints the
  plan and, with `--write`, writes the snapped spec in canonical form. A project opts out by not
  running it; `--lock` keeps a scene's explicit length.
- **Module**: `src/spec/music-timing.ts`: `readSongEvidence` (fails closed with a reason),
  `planMusicTiming(spec, evidence, options)` (a pure, deterministic edit-frame schedule:
  boundaries with their anchor and outcome, scene lengths, and beat accents inside scenes) and
  `applyMusicTiming(spec, plan)`.
- **Rules**: music time `t` lands on `frameOf(musicStartMs + t)`. Each scene end, in order, moves
  to the best candidate within the window; later scenes shift with it. Narration is
  authoritative: a narrated scene only grows its lead-out silence (never its lead-in, audio, holds
  or cues); an explicit scene moves either way but keeps its cues, words and marks on screen; a
  clip scene only shortens; a locked scene keeps its length. moenarch-short specs also stay in the
  pack's pacing range and lead-out limit.
- **Tie-breaking**: confident section start (boundary confidence >= 0.5) > confident downbeat
  (downbeat confidence >= 0.5) > beat, then the smallest move, then the earlier frame, then the
  earlier evidence entry.
- **Fallback**: missing, malformed or empty evidence, or tempo confidence below 0.5, snaps nothing
  (`status: "unsnapped"` with a reason).
- **Fixture**: `src/spec/fixtures/moenarch-narration.song.json` is authored 150 BPM evidence for
  `moenarch-narration`; `src/spec/music-timing.test.ts` snaps its three boundaries (two narrated
  lead-outs grow, the explicit closing scene shortens on a tie) and checks narration is unchanged.

## Headless render

```sh
bun run video:render --project <id-or-spec-path> [--out <path>] [--frames <a>-<b>] [--profile social-portrait]
```

renders a catalog project to a video file without the Player, for example
`bun run video:render --project catalog-title-card --frames 0-11 --out out/title.mp4`.

- **Project**: a catalog id, or the path of a project's checked-in spec. A spec file selects the
  catalog project whose registered spec it is (compared in normalized form); a file that is not a
  registered spec is refused, so there is no second way into the renderer.
- **Profile**: `social-portrait` (the default) encodes H.264 in MP4 and accepts only exactly 9:16
  compositions. Profiles live in `src/render/render-job.ts`.
- **Frames**: an inclusive range `a-b` or a single frame; the default is the whole composition.
- **Out**: resolved against the working directory; the default is
  `out/<project>.<profile>.mp4` (ignored by git). The file is rendered under a temporary name and
  moved into place, so a failed render leaves no output file.
- **How**: `src/render/render-job.ts` resolves the project, format, profile, size, fps, length,
  frame range, scene schedule and content-addressed assets before anything is bundled: every slot is
  read from asset-tooling's git-ignored object store
  `.asset-tooling/objects/v1/sha256/<2>/<digest>` under the repository root and checked against its
  AssetRef digest and length (`missing-asset` / `asset-mismatch`). Before that, the CLI materializes
  the selected project (`src/assets/materialize.ts`, #17): slots with a sidecar request
  (`src/spec/fixtures/<id>.asset-requests.json`) run through asset-tooling's `runAssetOperation`,
  which reuses an unchanged request as a verified `hit`; all other slots are imported from the
  checked-in sources. The Vite build does the same for every catalog project and emits the media
  slots at `assets/sha256/<digest>.<ext>`. See `docs/specs/videospec-v2-assets.md` and ADR 0001.
  `src/render/cli.ts` then bundles `src/render/root.tsx` with `@remotion/bundler` (with the
  `source-pins.ts` aliases) and renders it with `@remotion/renderer` (`selectComposition` +
  `renderMedia`, concurrency 1) in Playwright's installed Chromium (`browserExecutable`), so
  Remotion downloads no browser. `bunx playwright install chromium` provides it. The render root is
  the only `<Composition>` list and takes every composition from `catalog.resolve` in
  `src/projects.ts`, the same catalog the Player uses. Nothing in the render path calls a network
  service, model or subprocess.
- `bun run test:render` (part of `bun run verify`) runs the smoke in
  `src/render/render.smoke.test.ts`: 12 frames of `catalog-title-card`, twice, byte-identical.

stdout carries exactly one line, the JSON result; logs and progress go to stderr. Schema v2:

```jsonc
{
  "schema": "interactive-videos/render-result", "schemaVersion": 2, "ok": true,
  "request": { "project": "<selector as given>", "profile": "social-portrait", "frames": "0-11" | null },
  "project": { "id", "title", "specSha256" },          // sha256 of serializeVideoSpec(spec)
  "format": { "id", "version" },
  "profile": { "id": "social-portrait", "codec": "h264", "container": "mp4" },
  "composition": { "id", "width", "height", "fps", "durationInFrames" },
  "frames": { "from", "to", "count" },                  // inclusive range rendered
  "scenes": [{ "id", "kind", "from", "durationInFrames" }],
  "assets": [{ "id", "kind", "src", "sha256", "byteLength", "mediaType",
               "provenance": { "status": "hit" | "miss" | "local", "operation": { "id", "version" } | null,
                               "cacheKey": "<sha256>" | null } }],   // spec slot order
  "output": { "path", "sha256", "bytes" }               // absolute path of the written file
}
```

A failure exits non-zero, prints the message on stderr and writes
`{ "schema", "schemaVersion": 2, "ok": false, "error": { "reason", "message" } }`. Reasons:
`invalid-arguments`, `unknown-profile`, `unknown-project`, `spec-not-found`, `invalid-spec`,
`spec-mismatch`, `format-mismatch`, `unrenderable`, `profile-mismatch`, `missing-asset`,
`asset-mismatch` (also a materialized output that differs from its lock), `frames-out-of-range`
and `render-failed` (also any other materialization failure). Neither object contains timestamps or other
time-dependent values, so the same inputs give the same result and the same bytes.

## Rules

This app follows the performance rules from `remotion-primitives`:

- **Compute once, animate per frame.** Generation, indexing, binning, and bar geometry run once at
  module load (`src/data/latency.ts`). Frames only compute reveal progress.
- **Animate with `transform` and `opacity`.** Bars have fixed layout and reveal with `scaleY`.
- Static chart chrome is memoized and does not read the frame.

Integration notes learned while building this:

- Use the `charts` density index with `backend: "hybrid-js"`. The default progressive backend warms
  up asynchronously, so early frames could differ from later ones.
- Do not use the `charts` animation hooks or Recharts-based components in compositions; they run on
  wall-clock time or measure asynchronously.
- Keep hotspots out of the bottom of the frame. The Player's controls overlay intercepts clicks
  there, even while the controls are hidden.
- Chart marks are SVG inside `SvgHotspot`; HTML content such as subtitle words uses `Hotspot`.
