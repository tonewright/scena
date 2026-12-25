import { areAllReady, type Program } from "../gpu/program.ts";

/** One step of a picture: what it needs compiled before it draws, and how it lets go of what it holds. */
export interface Pass {
  readonly programs: readonly Program[];
  dispose(): void;
}

/** Whether every one of `passes` can draw; throws why where one never will. */
export function areReady(passes: readonly Pass[]): boolean {
  return areAllReady(passes.flatMap(({ programs }) => programs));
}
