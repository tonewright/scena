import { load, read } from "../../src/wire/index.ts";
import type { Opener, Part } from "./opened.ts";

/**
 * Opens a payload written by `scena-wire`. Its parts are read as JSON from the tag `xprt`; without it, each mesh is one
 * part.
 */
export const scna: Opener = (bytes) => {
  const payload = read(bytes);
  const told = payload.own("xprt");
  const parts = told ? (JSON.parse(new TextDecoder().decode(told)) as Part[]) : [...payload.meshes.keys()].map((mesh) => ({ mesh }));
  return { meshes: [...payload.meshes.keys()], textures: [...payload.textures.keys()], parts, hand: (viewer) => load(viewer, payload) };
};
