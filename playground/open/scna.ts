import { load, read } from "../../src/wire/index.ts";
import type { Opener, Part } from "./opened.ts";

/** A payload `scena-wire` wrote. Its parts, where its writer tells them, are JSON under `xprt`; else each mesh is one. */
export const scna: Opener = (bytes) => {
  const payload = read(bytes);
  const told = payload.own("xprt");
  const parts = told ? (JSON.parse(new TextDecoder().decode(told)) as Part[]) : [...payload.meshes.keys()].map((mesh) => ({ mesh }));
  return { meshes: [...payload.meshes.keys()], textures: [...payload.textures.keys()], parts, hand: (viewer) => load(viewer, payload) };
};
