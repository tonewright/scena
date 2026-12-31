import type { Camera } from "../contract/frame.ts";
import type { Box } from "../math/box.ts";
import * as orbit from "./orbit.ts";

/** Pointer controls that orbit a camera around a box. */
export type Controls = {
  /** The current orbit. Set it to move the camera. */
  orbit: orbit.Orbit;
  /** The camera for a view of this aspect ratio (width over height). */
  camera(aspect: number): Camera;
  /** Frame another box, keeping the angle. */
  focus(box: Box): void;
  /** Stop listening to the pointer. */
  dispose(): void;
};

const TURN = 0.008;
const ZOOM = 0.0012;
const LINE_PX = 16; // Use one standard text line for wheels that report lines.
const ZOOM_MS = 180;

/**
 * Drag to turn, scroll to zoom, drag with Shift or the right button to pan.
 * `changed` runs each time the orbit changes. Zoom is immediate unless
 * `smoothZoom` returns true. The callback can follow a reduced motion preference.
 */
export function controls(canvas: HTMLElement, box: Box, changed: () => void, options: { smoothZoom?: () => boolean } = {}): Controls {
  const size = () => ({ width: canvas.clientWidth || 1, height: canvas.clientHeight || 1 });
  let at = orbit.frame(box, size());
  let whole = box;
  const go = (next: orbit.Orbit) => {
    at = next;
    changed();
  };

  let frame: number | undefined;
  let lastFrame = 0;
  let remaining = 0;
  let goal = at.distance;
  function stopZoom() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  }
  function zoomStep(now: number) {
    // Measure between frames, even if a trackpad delivers new input just before every draw.
    const elapsed = Math.max(0, now - lastFrame);
    lastFrame = now;
    const before = remaining;
    remaining = options.smoothZoom?.() ? Math.max(0, before - elapsed) : 0;
    frame = remaining ? requestAnimationFrame(zoomStep) : undefined;
    // Quadratic ease-out in log distance keeps apparent motion independent of scale.
    const distance = remaining ? goal * Math.pow(at.distance / goal, (remaining / before) ** 2) : goal;
    go({ ...at, distance });
  }

  const listening = new AbortController();
  const on = <K extends keyof HTMLElementEventMap>(kind: K, then: (event: HTMLElementEventMap[K]) => void, passive = true) =>
    canvas.addEventListener(kind, then, { signal: listening.signal, passive });
  let sliding = false;
  on("pointerdown", (event) => {
    stopZoom();
    sliding = event.button === 2 || event.shiftKey;
    canvas.setPointerCapture(event.pointerId);
  });
  on("pointermove", (event) => {
    if (!canvas.hasPointerCapture(event.pointerId)) return;
    if (sliding) go(orbit.pan(at, event.movementX, event.movementY, size().height));
    else go(orbit.turn(at, -event.movementX * TURN, event.movementY * TURN));
  });
  on("wheel", (event) => {
    event.preventDefault();
    const unit = event.deltaMode === 1 ? LINE_PX : event.deltaMode === 2 ? size().height : 1;
    const delta = event.deltaY * unit;
    if (!delta || !Number.isFinite(delta)) return;
    // Keep every notch in a burst. On reversal, discard the untravelled distance.
    const continuing = frame !== undefined && (goal - at.distance) * delta > 0;
    const next = orbit.zoom(continuing ? { ...at, distance: goal } : at, Math.exp(delta * ZOOM));
    if (!options.smoothZoom?.()) {
      stopZoom();
      go(next);
      return;
    }
    if (continuing && goal === next.distance) return;
    goal = next.distance;
    if (at.distance === goal) return stopZoom();
    remaining = ZOOM_MS;
    if (frame === undefined) {
      lastFrame = performance.now();
      frame = requestAnimationFrame(zoomStep);
    }
  }, false);
  on("contextmenu", (event) => event.preventDefault(), false);
  const touch = canvas.style.touchAction;
  canvas.style.touchAction = "none";

  return {
    get orbit() {
      return at;
    },
    set orbit(next) {
      stopZoom();
      go(next);
    },
    camera: (aspect) => orbit.camera(at, aspect, whole),
    focus(next) {
      stopZoom();
      whole = next;
      go(orbit.focus(at, next, size()));
    },
    dispose() {
      stopZoom();
      listening.abort();
      canvas.style.touchAction = touch;
    },
  };
}
