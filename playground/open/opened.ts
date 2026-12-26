import type { Coverage, Mat4, Vec3, Viewer } from "../../src/index.ts";

/** A range of a mesh's triangles and its material, whichever shading draws it. */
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

/** An opened model: a function that adds it to a viewer, and its parts. */
export type Opened = {
  readonly meshes: readonly string[];
  readonly textures: readonly string[];
  readonly parts: readonly Part[];
  hand(viewer: Viewer): void;
};

/** Opens one kind of file. */
export type Opener = (bytes: ArrayBuffer) => Opened | Promise<Opened>;
