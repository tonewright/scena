import { ScenaError } from "../contract/error.ts";
import type { Geometry } from "../gpu/geometry.ts";
import type { Gpu } from "../gpu/gpu.ts";
import type { Program } from "../gpu/program.ts";
import type { Textures } from "../gpu/textures.ts";
import { Kept } from "../gpu/kept.ts";
import { ATTRIBUTES, HEAD, vertexOf } from "../glsl/chunks.ts";
import type { Pass } from "./pass.ts";
import { drawEach, type Stage } from "./stage.ts";

const FRAGMENT = `${HEAD}
in float heat;
uniform vec2 ends;
uniform vec4 low;
uniform vec4 high;
layout(location = 1) out vec4 drawn;

void main() {
  if (heat <= ends.x) discard;
  drawn = mix(low, high, clamp((heat - ends.x) / max(ends.y - ends.x, 1e-6), 0.0, 1.0));
}`;

/** Draws a value per vertex on the surface of its mesh. */
export class Heats implements Pass {
  readonly programs: readonly Program[];
  private readonly program: Program;
  private readonly held: Kept<Float32Array, WebGLBuffer>;

  constructor(private readonly gpu: Gpu) {
    const { gl } = gpu;
    this.program = gpu.compile({ name: "The heat", vertex: vertexOf("heat = scena_a_heat;\n  gl_Position = scena_projection * vec4(scena_eye, 1.0);", `layout(location = ${ATTRIBUTES.heat}) in float scena_a_heat;\nout float heat;`), fragment: FRAGMENT });
    this.programs = [this.program];
    this.held = new Kept((values) => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
      return buffer;
    }, (buffer) => gl.deleteBuffer(buffer));
  }

  draw({ frame, items }: Stage, meshes: ReadonlyMap<string, Geometry>, textures: Textures): void {
    const { gl } = this.gpu;
    for (const heat of frame.over ?? []) {
      const geometry = meshes.get(heat.mesh);
      if (heat.kind !== "heat" || !geometry) continue;
      if (heat.values.length !== geometry.vertices) throw new ScenaError(`The mesh ${heat.mesh} has ${geometry.vertices} vertices, and ${heat.values.length} heat map values were given.`, { code: "INVALID_OVERLAY" });
      const buffer = this.held.get(heat.values);
      geometry.bind();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(ATTRIBUTES.heat);
      gl.vertexAttribPointer(ATTRIBUTES.heat, 1, gl.FLOAT, false, 0, 0);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(false);
      // This is the same surface that was already drawn, so it is moved slightly nearer to avoid z-fighting.
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-1, -1);
      this.gpu.use(this.program);
      this.program.vec2("ends", heat.from.at, heat.to.at);
      this.program.vec4("low", heat.from.colour);
      this.program.vec4("high", heat.to.colour);
      drawEach(this.gpu, textures, this.program, items.filter((item) => item.geometry === geometry));
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.depthMask(true);
      gl.depthFunc(gl.LESS);
      gl.disable(gl.BLEND);
      geometry.bind();
      gl.disableVertexAttribArray(ATTRIBUTES.heat);
    }
    this.held.sweep();
  }

  dispose(): void {
    this.held.clear();
    this.gpu.drop(this.program);
  }
}
