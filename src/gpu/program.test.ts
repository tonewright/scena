import { expect, it, vi } from "vitest";
import { Program } from "./program.ts";

it("releases the partial program if the second shader cannot be allocated", () => {
  const program = {}, vertex = {};
  const gl = {
    createProgram: () => program, createShader: vi.fn().mockReturnValueOnce(vertex).mockReturnValueOnce(null),
    shaderSource: vi.fn(), compileShader: vi.fn(), attachShader: vi.fn(), isContextLost: () => false,
    deleteShader: vi.fn(), deleteProgram: vi.fn(),
  };
  const make = () => new Program(gl as unknown as WebGL2RenderingContext, { name: "test", vertex: "", fragment: "" });
  expect(make).toThrow(expect.objectContaining({ code: "GPU_LIMIT" }));
  expect(gl.deleteShader).toHaveBeenCalledWith(vertex);
  expect(gl.deleteProgram).toHaveBeenCalledWith(program);
});
