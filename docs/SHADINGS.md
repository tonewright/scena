# Writing a shading

**Status:** built, 2026-12-25. How a look is written: what it declares, what its GLSL is handed, and what goes wrong.

A shading is made by `shading({ … })` and held by `viewer.shading(it)`. A material wears it by name, made with
`it.material({ … })`, whose textures and values are checked as you type.

| It declares | As | Its GLSL reads |
| :--- | :--- | :--- |
| `textures` | names, 11 at most | a `sampler2D` of that name, and `has_<name>`, false where a material leaves it out |
| `values` | `float`, `int`, `vec2` to `vec4`, `ivec2` to `ivec4`, `mat4`, or a row of one: `"vec4[8]"` | `material.<name>`, zero where a material leaves it out |
| `scene` | the same, set once for every draw by `Frame.scene`, with `it.lit({ … })` | `scene.<name>` |
| `until` | another shading's name | that one is worn while this one compiles; without it the frame waits |

Names are lowercase letters, digits and `_`. Colours are linear light: `css("#8c3b2a")` makes one.

## The two functions

```glsl
void surface(inout Surface s)       // optional: what is there
vec3 shade(Surface s, Light l)      // how light meets it, answered in linear light
```

Scena reads the two as one text, `surface` first, so `shade` may call a function written there. `surface` runs first and
may change `s`. The highlight a draw's `tint` asks for is laid over `s.colour` between the two,
and `show: "unlit"` draws `s.colour` alone.

Everything is in the eye's space, right, up and toward the eye, unless it says otherwise.

| `Surface` | |
| :--- | :--- |
| `vec3 colour` | the base colour's texture times the material's `colour` |
| `float opacity` | the material's; what `surface` leaves is how much of the pixel is there |
| `vec3 normal` | unit length and turned to the eye |
| `vec3 facing` | the vertices' normal as it came, neither unit length nor turned |
| `vec4 tangent` | and its hand |
| `vec3 eye`, `vec3 toward` | where the pixel is, and the way from it to the eye |
| `vec3 rest` | where it is in the mesh's own numbers, shape keys applied and no pose |
| `vec2 uv`, `vec2 uv2`, `vec4 vertex_colour` | as the mesh keeps them; a mesh with no colour is white |
| `bool front` | whether its front faces the eye |

| `Light` | |
| :--- | :--- |
| `vec3 key`, `fill`, `back` | the way to each, unit length |
| `vec3 key_colour`, `fill_colour`, `back_colour` | |
| `vec3 up` | Scena's up |
| `vec3 sky`, `ground` | what lights a surface that faces up, and down |

| Function | |
| :--- | :--- |
| `float reaches(float ndl)` | how much of the key light arrives, 0 in shadow; `ndl` is the normal toward the key, for the bias |
| `float closed()` | how closed in the pixel is by what is round it, 0 for open |
| `vec3 mapped(Surface s, vec3 way)` | the normal for a tangent-space `way`, by the tangents or, without them, by the UVs |
| `vec3 to_eye(vec3 point)`, `to_eye_direction(vec3 way)` | from the mesh's own numbers |
| `vec3 srgb_to_linear(vec3)`, `linear_to_srgb(vec3)` | |

A frame whose shadings never name `reaches` draws no shadow map, and one whose shadings never name `closed` no occlusion,
unless its outline draws lines inside the shape, which come of the same pass.

## A normal map

Which channels hold what differs by game, so the shading unpacks it:

```glsl
vec2 way = texture(normal, s.uv).xy * 2.0 - 1.0;
vec3 n = mapped(s, vec3(way, sqrt(max(1.0 - dot(way, way), 0.0))));
```

A map made for DirectX has its green the other way: negate `way.y`.

## When it does not work

| You see | Because |
| :--- | :--- |
| `The shading toon does not compile. ERROR: shade, line 3: …` | the line is counted in your own text, from the backtick |
| `… declares no value glos`, `… no texture rmap` | the material sets what the shading does not declare |
| `No shading is held as toon` | it was not handed to `viewer.shading` or the viewer's `shadings` |
| nothing is drawn, and nothing is said | a shading is still compiling: `await viewer.ready()` tells when, or why not. Or nobody handed the mesh over: `viewer.missing(frame)` lists it |
| the look before stays | the one that replaces it does not compile: the console says why |
| colours washed out | a texture of numbers was held with `srgb: true`, or a colour with `false` |
| two materials that should differ look alike | a material was written to after a frame held it: make another object |

`npm run play` compiles a shading as you type.
