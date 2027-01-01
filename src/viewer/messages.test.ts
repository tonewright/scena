import { describe, expect, it } from "vitest";
import { STUDIO as studio } from "../shadings/plain.ts";
import type { Frame } from "../contract/frame.ts";
import { SCENA } from "../contract/mesh.ts";
import { Upload } from "./copy.ts";
import { changes } from "./messages.ts";

describe("drawing worker messages", () => {
  it("transfers only the requested ranges and leaves a shared packet intact", () => {
    const packet = new ArrayBuffer(1024);
    const positions = new Float32Array(packet, 128, 9);
    positions[4] = 17;
    const upload = new Upload();
    const mesh = upload.mesh({ space: SCENA, positions, indices: new Uint16Array(packet, 224, 3) });
    expect(upload.buffers.map(bytes => bytes.byteLength)).toEqual([36, 6]);
    const received = structuredClone(mesh, { transfer: upload.buffers });
    expect(received.positions[4]).toBe(17);
    expect(mesh.positions.byteLength).toBe(0);
    expect(positions[4]).toBe(17);
    expect(packet.byteLength).toBe(1024);
  });

  it("preserves stable draws and clears removed frame settings", () => {
    const camera = { view: new Float32Array(16), projection: new Float32Array(16) };
    const previous: Frame = { camera, draws: [], light: studio, show: "unlit" };
    const next = { draws: previous.draws, light: studio, camera: { ...camera } };
    expect(changes(undefined, previous)).toBe(previous);
    expect(changes(previous, next)).toStrictEqual({ camera: next.camera, show: undefined });
  });
});
