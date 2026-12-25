import type { Coverage, Mat4, Vec3, Viewer } from "../../src/index.ts";

/** A run of a held mesh and what it wears, whatever shading it is worn in. */
export type Part = {
  readonly mesh: string;
  readonly first?: number;
  readonly count?: number;
  readonly place?: Mat4;
  readonly base?: string;
  readonly normal?: string;
  readonly colour?: Vec3;
  readonly coverage?: Coverage;
};

/** A model a file held: how to hand it to a viewer, and its parts. */
export type Opened = {
  readonly meshes: readonly string[];
  readonly textures: readonly string[];
  readonly parts: readonly Part[];
  hand(viewer: Viewer): void;
};

/** Reads one kind of file. */
export type Opener = (bytes: ArrayBuffer) => Opened | Promise<Opened>;
