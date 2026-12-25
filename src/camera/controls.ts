import type { Camera } from "../contract/frame.ts";
import type { Box } from "../math/box.ts";
import * as orbit from "./orbit.ts";

/** A pointer turning a camera about a box. */
export type Controls = {
  /** Where it stands now; set it to go elsewhere. */
  orbit: orbit.Orbit;
  /** What a frame is drawn from, on a view that many times wider than tall. */
  camera(aspect: number): Camera;
  /** Frame another box, from the same side. */
  focus(box: Box): void;
  /** Stop listening to the pointer. */
  dispose(): void;
};

const TURN = 0.008;
const ZOOM = 0.0012;

/** Drag to turn, scroll to zoom, and drag with Shift or the right button to slide; `changed` is told after each. */
export function controls(canvas: HTMLElement, box: Box, changed: () => void): Controls {
  const size = () => ({ width: canvas.clientWidth || 1, height: canvas.clientHeight || 1 });
  let at = orbit.frame(box, size());
  let whole = box;
  const go = (next: orbit.Orbit) => {
    at = next;
    changed();
  };

  const listening = new AbortController();
  const on = <K extends keyof HTMLElementEventMap>(kind: K, then: (event: HTMLElementEventMap[K]) => void, passive = true) =>
    canvas.addEventListener(kind, then, { signal: listening.signal, passive });
  let sliding = false;
  on("pointerdown", (event) => {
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
    go(orbit.zoom(at, Math.exp(event.deltaY * ZOOM)));
  }, false);
  on("contextmenu", (event) => event.preventDefault(), false);
  const touch = canvas.style.touchAction;
  canvas.style.touchAction = "none";

  return {
    get orbit() {
      return at;
    },
    set orbit(next) {
      go(next);
    },
    camera: (aspect) => orbit.camera(at, aspect, whole),
    focus(next) {
      whole = next;
      go(orbit.focus(at, next, size()));
    },
    dispose() {
      listening.abort();
      canvas.style.touchAction = touch;
    },
  };
}
