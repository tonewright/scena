import { ScenaError } from "../contract/error.ts";
import type { Frame } from "../contract/frame.ts";
import type { Key, KeyRun, Mesh } from "../contract/mesh.ts";
import type { declaration } from "../contract/shading.ts";
import type { Texture } from "../contract/texture.ts";
import type { Options, Picture } from "./viewer.ts";

export function workerFailure() {
  return new ScenaError("Drawing worker failed.", { code: "WORKER_FAILED" });
}

export type Query =
  | { kind: "ready"; names?: readonly string[] }
  | { kind: "pick"; x: number; y: number }
  | { kind: "capture"; frame?: Frame };

export type Command =
  | { kind: "probe"; canvas: OffscreenCanvas }
  | { kind: "open"; canvas: OffscreenCanvas; options: Omit<Options, "shadings"> }
  | { kind: "size"; width: number; height: number }
  | { kind: "mesh"; name: string; mesh: Mesh }
  | { kind: "keys"; name: string; keys: readonly Key[] }
  | { kind: "rewrite"; mesh: string; name: string; run: KeyRun }
  | { kind: "texture"; name: string; texture: Texture }
  | { kind: "shading"; source: ReturnType<typeof declaration> }
  | { kind: "drop"; meshes: string[]; textures: string[] }
  | { kind: "frame"; changes: Partial<Frame> }
  | (Query & { id: number });

export type Result = Picture | number | null | void;
export type Reply =
  | { kind: "support"; available: boolean }
  | { kind: "result"; id: number; value: Result }
  | { kind: "failure"; id?: number; error: ReturnType<ScenaError["toJSON"]> }
  | { kind: "drawn" | "restored" };

// Preserve identity of unchanged inputs in the renderer's caches.
// Explicitly clear any optional field that disappeared from the new frame.
export function changes(previous: Frame | undefined, next: Frame): Partial<Frame> {
  if (!previous) return next;
  const keys = new Set([...Object.keys(previous), ...Object.keys(next)] as (keyof Frame)[]);
  return Object.fromEntries([...keys].filter(k => previous[k] !== next[k]).map(k => [k, next[k]]));
}
