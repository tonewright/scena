import { areAllReady, type Program } from "../gpu/program.ts";

/** One pass of a frame: the programs it needs, and how to free its resources. */
export interface Pass {
  readonly programs: readonly Program[];
  dispose(): void;
}

/** Whether every one of `passes` can draw. Throws if a program of one failed to compile. */
export function areReady(passes: readonly Pass[]): boolean {
  return areAllReady(passes.flatMap(({ programs }) => programs));
}
