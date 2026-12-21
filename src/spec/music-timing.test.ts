// Beat-aware music timing (#22). The evidence fixture `moenarch-narration.song.json` is an authored
// `audio-analysis-song/v1` document (150 BPM, beats at 20 + 400k ms, downbeats on k ≡ 1 mod 4, a
// second section at 6820 ms): fixed evidence, not an analyzer output, so the expected frames below
// are independent of any beat tracker.
import { describe, expect, it } from 'vitest';

import { moenarchShortV1Tokens } from '@/formats/moenarch-short/tokens';
import { planMoenarchShort } from '@/formats/moenarch-short/plan';

import songFixture from './fixtures/moenarch-narration.song.json';
import narrationFixture from './fixtures/moenarch-narration.videospec.json';
import { applyMusicTiming, planMusicTiming, readSongEvidence, type MusicTimingOptions } from './music-timing';
import { narrationSchedule } from './narration-schedule';
import { assertVideoSpec, serializeVideoSpec, type VideoSpec } from './video-spec';

const spec = assertVideoSpec(narrationFixture);
const evidence = readSongEvidence(songFixture);
const pacing: MusicTimingOptions = {
  minSceneFrames: moenarchShortV1Tokens.pacing.minSceneDurationInFrames,
  maxSceneFrames: moenarchShortV1Tokens.pacing.maxSceneDurationInFrames,
  maxLeadOutMs: moenarchShortV1Tokens.pacing.maxLeadOutMs,
};

/** A song/v1 document with the given beats (ms, downbeat) and overrides. */
function song(beats: [number, boolean][], overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 'audio-analysis-song/v1',
    bpm: 120,
    confidence: 0.9,
    downbeatConfidence: 0.9,
    beats: beats.map(([timestampMs, downbeat], index) => ({ index: index + 1, timestampMs, strength: 0.5, downbeat })),
    sections: [{ index: 1, startMs: 0, startBoundaryConfidence: 1 }],
    ...overrides,
  };
}

/** Scene-relative windows of a narrated scene: what narration authority must keep. */
function narrationShape(value: VideoSpec, id: string) {
  const scene = narrationSchedule(value).scenes.find((candidate) => candidate.id === id)!;
  const relative = <T extends { from: number }>(window: T) => ({ ...window, from: window.from - scene.from });
  return {
    leadIn: scene.audio && relative(scene.audio.leadIn),
    segments: scene.audio?.segments.map(relative),
    holds: scene.audio?.holds.map(relative),
    cues: scene.cues.map(relative),
    words: scene.words.map(relative),
    marks: scene.marks.map((mark) => ({ ...mark, frame: mark.frame - scene.from })),
  };
}

describe('readSongEvidence', () => {
  it('reads the exported song/v1 subset, bare or in the package-surface envelope', () => {
    expect(evidence.ok).toBe(true);
    if (!evidence.ok) return;
    expect(evidence.evidence.bpm).toBe(150);
    expect(evidence.evidence.beats).toHaveLength(28);
    expect(evidence.evidence.beats[1]).toEqual({ index: 1, ms: 420, strength: 0.9, downbeat: true });
    expect(evidence.evidence.sections.map((section) => section.startMs)).toEqual([0, 6820]);
    expect(readSongEvidence({ operation: 'audio.rhythm.analyze', result: songFixture })).toEqual(evidence);
  });

  it('refuses evidence it cannot trust, with a reason', () => {
    expect(readSongEvidence(null)).toEqual({ ok: false, reason: 'evidence is not an object' });
    expect(readSongEvidence({ ...songFixture, schemaVersion: 'audio-analysis-song/v2' }).ok).toBe(false);
    expect(readSongEvidence({ ...songFixture, bpm: null })).toEqual({ ok: false, reason: 'evidence has no tempo (bpm is null)' });
    expect(readSongEvidence(song([[500, false], [400, false]]))).toEqual({ ok: false, reason: 'evidence beats[1] is not after the previous beat' });
    expect(readSongEvidence(song([[500.5, false]])).ok).toBe(false);
  });
});

describe('planMusicTiming on the narration fixture', () => {
  const plan = planMusicTiming(spec, evidence, pacing);

  it('snaps eligible transitions to beats with the documented frames', () => {
    // Authored timeline at 30 fps: hook 0+102, point 102+117, close 219+90 (ends 309).
    expect(plan.status).toBe('snapped');
    expect(plan.boundaries.map(({ after, authoredFrame, frame, outcome, anchor }) => [after, authoredFrame, frame, outcome, anchor?.kind, anchor?.ms])).toEqual([
      // Narrated: the nearer beat at 3220 ms (frame 97) would cut into the narration; it may only
      // grow its lead-out, to the downbeat at 3620 ms.
      ['hook', 102, 109, 'snapped', 'downbeat', 3620],
      ['point', 219, 229, 'snapped', 'beat', 7620],
      // Explicit: beats at 10420 ms (frame 313) and 10820 ms (frame 325) are both 6 frames from
      // 319; the tie goes to the earlier frame.
      ['close', 309, 313, 'snapped', 'beat', 10420],
    ]);
    expect(plan.scenes).toEqual([
      { id: 'hook', from: 0, durationInFrames: 109, deltaInFrames: 7 },
      { id: 'point', from: 109, durationInFrames: 120, deltaInFrames: 3 },
      { id: 'close', from: 229, durationInFrames: 84, deltaInFrames: -6 },
    ]);
    expect(plan.durationInFrames).toBe(313);
    expect(plan.accents.filter((accent) => accent.downbeat).map((accent) => [accent.sceneId, accent.frame])).toEqual([
      ['hook', 13],
      ['hook', 61],
      ['point', 157],
      ['point', 205],
      ['close', 253],
      ['close', 301],
    ]);
  });

  it('is deterministic for fixed evidence', () => {
    const again = planMusicTiming(assertVideoSpec(structuredClone(narrationFixture)), readSongEvidence(structuredClone(songFixture)), pacing);
    expect(JSON.stringify(again)).toBe(JSON.stringify(plan));
    expect(serializeVideoSpec(applyMusicTiming(spec, again))).toBe(serializeVideoSpec(applyMusicTiming(spec, plan)));
  });

  it('writes the plan as explicit timing that keeps narration and the format valid', () => {
    const snapped = applyMusicTiming(spec, plan);
    const hook = snapped.scenes[0].narration!;
    expect(hook.leadOutMs).toBe(734); // 16 -> 23 lead-out frames
    expect(snapped.scenes[1].narration!.leadOutMs).toBe(367); // 9 -> 12
    expect(snapped.scenes[2].durationInFrames).toBe(84);
    for (const id of ['hook', 'point', 'close']) expect(narrationShape(snapped, id)).toEqual(narrationShape(spec, id));
    expect(() => planMoenarchShort(snapped)).not.toThrow();
    // Applying again finds every boundary on its beat and changes nothing.
    const replanned = planMusicTiming(snapped, evidence, pacing);
    expect(replanned.boundaries.map((boundary) => boundary.outcome)).toEqual(['on-beat', 'on-beat', 'on-beat']);
    expect(serializeVideoSpec(applyMusicTiming(snapped, replanned))).toBe(serializeVideoSpec(snapped));
  });
});

describe('fallback and opt-out', () => {
  const authored = narrationSchedule(spec);
  const unchanged = (plan: ReturnType<typeof planMusicTiming>) => {
    expect(plan.status).toBe('unsnapped');
    expect(plan.scenes.map(({ from, durationInFrames }) => ({ from, durationInFrames }))).toEqual(
      authored.scenes.map(({ from, durationInFrames }) => ({ from, durationInFrames })),
    );
    expect(plan.accents).toEqual([]);
    expect(serializeVideoSpec(applyMusicTiming(spec, plan))).toBe(serializeVideoSpec(spec));
  };

  it('missing, malformed, empty or low-confidence evidence leaves timing unsnapped', () => {
    unchanged(planMusicTiming(spec, null));
    unchanged(planMusicTiming(spec, readSongEvidence({ ...songFixture, beats: 'none' })));
    unchanged(planMusicTiming(spec, readSongEvidence({ ...songFixture, beats: [] })));
    const low = planMusicTiming(spec, readSongEvidence({ ...songFixture, confidence: 0.3 }));
    unchanged(low);
    expect(low.reason).toBe('evidence confidence 0.3 is below 0.5');
  });

  it('locked scenes keep their length; later boundaries still snap', () => {
    const plan = planMusicTiming(spec, evidence, { ...pacing, lockedScenes: ['hook'] });
    expect(plan.boundaries.map((boundary) => [boundary.after, boundary.frame, boundary.outcome])).toEqual([
      ['hook', 102, 'locked'],
      // 219 (7300 ms): the beat at 7220 ms would shorten the narration, 7620 ms is 10 frames away.
      ['point', 219, 'no-candidate'],
      ['close', 313, 'snapped'],
    ]);
    expect(plan.scenes[0].durationInFrames).toBe(102);
  });
});

describe('ranking and bounds', () => {
  // One explicit 90-frame scene at 30 fps: its end is frame 90 (3000 ms), window 7 frames.
  const single = (extra: Partial<VideoSpec['scenes'][number]> = {}) =>
    assertVideoSpec({
      ...narrationFixture,
      scenes: [{ kind: 'statement', id: 'only', durationInFrames: 90, payload: { text: 'Beat.' }, ...extra }],
    });

  it('prefers a confident downbeat over a nearer beat, and a section start over both', () => {
    const plain = planMusicTiming(single(), readSongEvidence(song([[3040, false], [3180, true]])));
    expect(plain.boundaries[0].anchor).toMatchObject({ kind: 'downbeat', ms: 3180, frame: 96 });
    const unsure = planMusicTiming(single(), readSongEvidence(song([[3040, false], [3180, true]], { downbeatConfidence: 0.2 })));
    expect(unsure.boundaries[0].anchor).toMatchObject({ kind: 'beat', ms: 3040, frame: 92 });
    const sectioned = planMusicTiming(
      single(),
      readSongEvidence(
        song([[3040, false], [3180, true]], {
          sections: [
            { startMs: 0, startBoundaryConfidence: 1 },
            { startMs: 2840, startBoundaryConfidence: 0.8 },
          ],
        }),
      ),
    );
    expect(sectioned.boundaries[0].anchor).toMatchObject({ kind: 'section', ms: 2840, frame: 86 });
  });

  it('ignores beats outside the window and never cuts off an explicit scene cue', () => {
    expect(planMusicTiming(single(), readSongEvidence(song([[3300, false]]))).boundaries[0].outcome).toBe('no-candidate');
    const cued = single({ narration: { cues: [{ startMs: 0, endMs: 2950, text: 'Beat.' }] } });
    // The cue ends at frame 89 (2950 ms), so the scene cannot end at frame 86.
    const plan = planMusicTiming(cued, readSongEvidence(song([[2840, false], [3180, false]])));
    expect(plan.boundaries[0]).toMatchObject({ frame: 96, outcome: 'snapped' });
  });

  it('offsets the music clock by musicStartMs', () => {
    const plan = planMusicTiming(single(), readSongEvidence(song([[2900, false]])), { musicStartMs: 200 });
    expect(plan.boundaries[0].anchor).toMatchObject({ ms: 2900, frame: 93 });
  });
});
