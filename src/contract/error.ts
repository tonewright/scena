const MAX_LOG_CHARS = 160;

type Code = "SCENA_ERROR" | "WORKER_FAILED" | "CONTEXT_UNAVAILABLE" | "CONTEXT_LOST" | "GPU_LIMIT" | "DISPOSED"
  | "SHADER_COMPILE" | "INVALID_SHADING" | "INVALID_MESH" | "INVALID_TEXTURE" | "TEXTURE_UPLOAD"
  | "INVALID_PAYLOAD" | "INVALID_COLOUR" | "INVALID_FINISH" | "INVALID_SIZE" | "INVALID_OVERLAY";

/** A drawing failure. Use the code for recovery and the message for local diagnostics. */
export class ScenaError extends Error {
  override readonly name = "ScenaError";
  /** Stable category independent of driver wording and resource names. */
  readonly code: Code;

  constructor(message?: string, options?: ErrorOptions & { code?: Code }) {
    super(message, options);
    this.code = options?.code ?? "SCENA_ERROR";
  }

  /** A single log record. The original error retains compiler output, stack and cause. */
  toJSON() {
    const message = this.message.slice(0, MAX_LOG_CHARS).split(/[\r\n]/, 1)[0];
    return { level: "error", source: "scena", code: this.code, message } as const;
  }
}
