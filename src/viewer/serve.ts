import { Context } from "../gpu/context.ts";
import { ScenaError } from "../contract/error.ts";
import type { Frame } from "../contract/frame.ts";
import { declared } from "../contract/shading.ts";
import { workerFailure, type Command, type Query, type Reply, type Result } from "./messages.ts";
import { Viewer } from "./viewer.ts";

/** Call once in a dedicated worker paired with a WorkerViewer from this version of Scena. */
export function serveViewer(): void {
  let viewer: Viewer<OffscreenCanvas>;
  let frame: Frame | undefined;
  let pending = false;
  let stopped = false;
  function send(reply: Reply, transfer: Transferable[] = []) {
    self.postMessage(reply, { transfer });
  }
  function failed(reason: unknown, id?: number) {
    if (stopped) return;
    if (id === undefined) stopped = true;
    const error = reason instanceof ScenaError ? reason : workerFailure();
    send({ kind: "failure", id, error: error.toJSON() });
  }
  async function answer(query: Query): Promise<Result> {
    switch (query.kind) {
      case "ready": return viewer.ready(query.names);
      case "pick": return viewer.pick(query.x, query.y);
      case "capture": {
        // A paused source can still read the last submission. Passing no
        // snapshot would acknowledge a frame the page never submitted.
        const snapshot = query.frame ?? frame;
        return snapshot ? viewer.capture(snapshot) : null;
      }
    }
  }
  function receive(command: Command) {
    if (stopped) return;
    switch (command.kind) {
      case "probe": {
        const context = new Context(command.canvas);
        context.dispose();
        return send({ kind: "support", available: typeof requestAnimationFrame === "function" });
      }
      case "open":
        viewer = new Viewer(command.canvas, command.options);
        viewer.frames(() => pending && frame ? frame : null);
        viewer.drawn(() => {
          pending = false;
          send({ kind: "drawn" });
        });
        viewer.restored(() => {
          pending = false;
          send({ kind: "restored" });
        });
        return;
      case "size": return viewer.resize(command.width, command.height);
      case "mesh": return viewer.mesh(command.name, command.mesh);
      case "keys": return viewer.keys(command.name, command.keys);
      case "rewrite": return viewer.rewrite(command.mesh, command.name, command.run);
      case "texture": return viewer.texture(command.name, command.texture);
      case "shading": return viewer.shading(declared(command.source));
      case "drop": return viewer.drop(command);
      case "frame":
        frame = { ...frame, ...command.changes } as Frame;
        pending = true;
        // The page already paced this submission. Wait for a worker
        // animation frame only when textures or shaders need another turn.
        viewer.draw(frame);
        return;
      default:
        void answer(command).then(value => {
          const transfer = value && typeof value === "object" ? [value.data.buffer] : [];
          send({ kind: "result", id: command.id, value }, transfer);
        }).catch(reason => failed(reason, command.id));
    }
  }
  self.onmessage = ({ data }: MessageEvent<Command>) => {
    try { receive(data); } catch (reason) { failed(reason); }
  };
  self.onmessageerror = () => failed(null);
}
