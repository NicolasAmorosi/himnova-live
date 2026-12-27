/**
 * What `OutputView` stacks after each push, and what becomes of its video hold: the one decision its layout effect
 * makes, pure so it can be tested without mounting anything. Refs, timers and the animation stay in the component.
 */
import type { ProjectionOutput, SlideEnter } from "@shared/types/projection";
import { isAnimatable, type LayerTransition } from "./transition";

/** One stacked scene, keyed by a local sequence number — NOT by
 *  `output.transition.epoch` directly, so a rapid run of scene changes never
 *  produces key gaps or reuses a stale one. */
export type Layer = {
  seq: number;
  output: ProjectionOutput;
  /** Set only on the outgoing half of a transition away from a video — see
   *  `freezeFrame` in `OutputView`. */
  frozenFrame?: HTMLCanvasElement | null;
};

/** A transition waiting at its first keyframe until what comes in can be drawn: a video's first frame (its epoch), or
 *  a slide or a photo this window has not loaded, or not any more, whole (its `pictureUrl`). `seq` is the layer the room
 *  sees meanwhile: the outgoing one. `durationMs`: 0 for a cut. */
export type LayerHold = { waitsFor: number | string; seq: number; durationMs: number };

export type LayerPush = {
  /** On screen now, oldest first; the last one is the top. Never empty. */
  layers: readonly Layer[];
  hold: LayerHold | null;
  output: ProjectionOutput;
  /** The previous push's `transition.epoch` and slide entry. */
  lastEpoch: number;
  lastEnterSeq: number | null;
  /** The key a new layer takes. */
  nextSeq: number;
  /** The last frame of the video that unmounted with this push, if it drew one. */
  frozenFrame: HTMLCanvasElement | null;
  /** PREVIEW never animates. */
  animate: boolean;
  /** A monitor showing a still mounts no video, so there is no first frame to wait for. */
  videoMounted: boolean;
  /** The video epoch whose first frame already arrived. */
  readyVideoEpoch: number | null;
  /** `pictureUrl(output)` while this window has not loaded it whole: its layer would be an opaque black one. */
  cold: string | null;
};

export type LayerStep =
  /** The same scene while a fade or a hold is in flight: the top layer takes the push in place and the outgoing one
   *  stays, so the fade, its fallback and the hold go on as they were (one that waited for a picture waits
   *  for the one that took its place). */
  | { kind: "patch"; layers: [Layer, Layer]; hold: LayerHold | null }
  /** One layer, nothing in flight: whatever was (its fallback, a hold) is over. */
  | { kind: "steady"; layers: [Layer] }
  /** A new scene over the one leaving. With `hold`, it waits for what comes in to have a picture; without, it runs now. */
  | { kind: "transition"; layers: [Layer, Layer]; transition: LayerTransition; hold: LayerHold | null };

/** The file `output`'s layer waits for: a slide's model or page, a photo. Not the logo: it is a cover, and covers at once. */
export function pictureUrl(output: ProjectionOutput): string | null {
  if (output.kind === "slide") return output.modelUrl ?? output.url;
  return output.kind === "image" ? output.url : null;
}

/** How a slide of the same scene arrives — a deck's slide by its file's own
 *  transition, a song's by its theme's fade. */
export function entryOf(output: ProjectionOutput): SlideEnter | null {
  return output.kind === "slide" || output.kind === "song" ? output.enter : null;
}

/**
 * Serializes everything in an output EXCEPT `transition` — used to tell a
 * genuinely new scene from a push that only bumped `sceneEpoch` while
 * showing the exact same thing (an action re-asserting an overlay that was
 * already up, say). `beginScene()` is called from the action layer based on
 * "did the operator do something", not "did the picture actually change" —
 * that distinction is occasionally wrong at the source (an action forcing an
 * overlay it didn't need to), and re-checking it here, once, means a push
 * like that can never animate a scene fading into an identical copy of
 * itself, no matter which action produced it.
 */
function sceneContentKey(output: ProjectionOutput): string {
  // `plates` is not the scene: putting a name on screen must not cross-fade
  // the stage under it (`PlateLayer` animates each plate on its own).
  return JSON.stringify(output, (key: string, value: unknown) =>
    key === "transition" || key === "plates" ? undefined : value,
  );
}

/** What a push can change without changing the picture: a level, a pause, a resume point, the meters, the outputs, a
 *  plate (drawn above the layers on its own). */
const NOT_PICTURE = new Set(["transition", "plates", "meters", "audioOut", "volume", "paused", "startAtSeconds"]);

function pictureKey(output: ProjectionOutput): string {
  return JSON.stringify(output, (key: string, value: unknown) => (NOT_PICTURE.has(key) ? undefined : value));
}

/**
 * Whether a step leaves the stage drawing what it already draws: one layer before and after, the same one, nothing
 * hung on it, the same scene. Then only `OutputView`'s ref needs the new output; a render would paint the same picture
 * again. PREVIEW's hook builds a new output object on every render, and each one was a second render of the whole
 * scene (2026-11-15 audit, R22).
 */
export function keepsLayers(before: readonly Layer[], step: LayerStep): boolean {
  const [only] = before;
  return (
    step.kind === "steady" &&
    before.length === 1 &&
    only !== undefined &&
    only.seq === step.layers[0].seq &&
    !only.frozenFrame &&
    sceneContentKey(only.output) === sceneContentKey(step.layers[0].output)
  );
}

/** Drops the outgoing half of a finished transition, leaving one "steady"
 *  layer (`role` is derived from `layers.length`, so this is also what takes
 *  the survivor off its keyframe and back to a plain opacity). */
export function withoutOutgoing(layers: Layer[], seq: number): Layer[] {
  return layers.length > 1 && layers[0]?.seq === seq ? layers.slice(1) : layers;
}

/**
 * The rule that keeps the room from seeing black (audit A2): while a hold is pending, the layer the room sees is the
 * outgoing one, and nothing but the video's first frame (or the hold's cap) may take it down. A push of the same
 * scene (the LIVE fader, a pause, a plate) patches the top in place; a new scene replaces the video that never drew,
 * not the picture held on screen. The same patch in place keeps a fade running instead of cutting it.
 */
export function nextLayers(push: LayerPush): LayerStep {
  const { layers, output, hold } = push;
  const top = layers[layers.length - 1]!;
  // With a hold pending, `layers[0]` is the picture on screen and the top has nothing to draw yet.
  const onScreen = hold !== null ? layers[0] : undefined;
  const sameEpoch = push.lastEpoch === output.transition.epoch;
  const sameContent = sceneContentKey(top.output) === sceneContentKey(output);
  // Within a scene, a slide the deck moved forward onto plays its own way
  // in (`enter`); a new scene plays the scene fade, whatever slide it opens.
  const enter = entryOf(output);
  const slideEntered =
    sameEpoch && enter !== null && enter.seq !== push.lastEnterSeq && top.output.kind === output.kind;
  const layerTransition: LayerTransition | null = !sameEpoch ? output.transition : slideEntered ? enter : null;

  // A new video waits for its first frame with the previous picture on, cut or fade (owner, 2026-11-12: never
  // black in between) — see the video hold in `OutputView`.
  const incomingVideoEpoch = output.kind === "video" ? output.videoUnderlay?.epoch : undefined;
  const holdsForVideo =
    push.videoMounted &&
    incomingVideoEpoch !== undefined &&
    incomingVideoEpoch !== top.output.videoUnderlay?.epoch &&
    push.readyVideoEpoch !== incomingVideoEpoch;
  // The same for a slide or a photo never loaded here (sent live straight away): cut in, a heavy slide was 60 to 100 ms
  // of black, 10 times of 10, and a photo after a deck about 40, 8 of 10 (2026-12-25).
  const waitsFor = holdsForVideo ? incomingVideoEpoch : push.cold;

  const sameScene = sameContent || !layerTransition;
  const outgoingInFlight = layers.length === 2 ? layers[0] : undefined;
  // A hold only goes on while what it waits for is still what is coming in, or another picture not loaded either.
  const comingIn = output.kind === "video" ? output.videoUnderlay?.epoch : pictureUrl(output);
  const holdStands = hold === null || comingIn === hold.waitsFor || push.cold !== null;
  // In a fade, only a push that leaves the picture as it is (a level, a pause, a plate) lets it run: one that moves the
  // slide, the verse or the song's line is the cut it always was, as going back must be (owner, 2026-10-26). Through
  // black, a step back mid-fade dipped the slide it went back to into black.
  const keepsPicture = hold !== null || pictureKey(top.output) === pictureKey(output);
  if (push.animate && sameScene && outgoingInFlight && holdStands && keepsPicture) {
    return {
      kind: "patch",
      layers: [outgoingInFlight, { seq: top.seq, output }],
      hold: hold && push.cold ? { ...hold, waitsFor: push.cold } : hold,
    };
  }

  if (!push.animate || sameScene || (!isAnimatable(layerTransition) && waitsFor === null)) {
    // Content-only refresh: same layer, same key, no animation. This is
    // what keeps navigating within a live deck/verse, a pause toggle, or
    // an overlay's own `covered` prop an instant, un-keyed swap — exactly
    // like before transitions existed. `sameContent` catches the case a
    // changed epoch alone can't: an action that begins a new scene without
    // the picture actually changing (see `sceneContentKey`).
    return { kind: "steady", layers: [{ seq: top.seq, output }] };
  }

  // A genuinely new scene: the current top becomes the outgoing layer, a
  // fresh one enters on top of it. Only two layers are ever kept — a
  // transition that arrives mid-flight replaces the pair outright (the
  // older of the two is dropped without waiting for its own animation),
  // rather than growing a queue. During a hold the one that leaves is the
  // picture still on screen, as it is: what was coming in never drew, so
  // this push's frame of it is nothing.
  // The frame only belongs to a layer that WAS the video: the element also
  // unmounts when an overlay's own scene is replaced, and that layer paints
  // its own content.
  const outgoing: Layer = onScreen ?? {
    ...top,
    frozenFrame: top.output.kind === "video" ? push.frozenFrame : null,
  };
  return {
    kind: "transition",
    layers: [outgoing, { seq: push.nextSeq, output }],
    transition: layerTransition,
    hold: waitsFor === null ? null : { waitsFor, seq: outgoing.seq, durationMs: isAnimatable(layerTransition) ? layerTransition.durationMs : 0 },
  };
}
