# Writing a shading

**Status** · Built, 2026-12-31. GLSL inputs, screen queries, layers and troubleshooting.

Start with the [toon example](../README.md#examples). Create a shading with `shading({ … })`,
register it with `viewer.shading(look)` and bind textures and values with `look.material({ … })`.
TypeScript checks the bindings. Write GLSL ES 3.00. Scena supplies `#version`, `main` and
`highp` precision for floats.

## Declarations

| Field | Type | In GLSL |
| :--- | :--- | :--- |
| `textures` | up to 11 names | a `sampler2D` of that name, and `has_<name>`, false if the material does not set it |
| `values` | `float`, `int`, `vec2` to `vec4`, `ivec2` to `ivec4`, `mat4`, or an array such as `"vec4[8]"` | `material.<name>`, zero if the material does not set it |
| `scene` | same types as `values`, set per frame with `scene: { toon: toon.lit({ … }) }` | `scene.<name>` |
| `facts` | one type each, no arrays | `facts.<name>`, zero until `surface` sets it |
| `until` | the name of a shading to use while this one compiles | without it the frame waits |

Field names start with a lowercase letter and may contain lowercase letters, digits and
underscores. The prefixes `has_` and `scena_` are reserved. Use linear colours.
`css("#8c3b2a")` converts an sRGB colour to linear RGB.

## Functions

```glsl
void surface(inout Surface s, Light l)       // optional: changes the surface before lighting
vec3 shade(Surface s, Light l)               // returns the lit colour, in linear light
vec3 outline(Surface s, vec3 line)           // optional: returns the outline's colour
```

`surface` runs first and may change `s`. A draw's `tint` is then mixed into `s.colour`, and `shade` runs. `shade` and
`outline` can call functions written with `surface`. With `Frame.show` set to `"unlit"`, the frame shows `s.colour` after the
shading's own `surface` and the tint, without layers or light.

Write `outline` when the line's colour varies within a part. `line` is the colour set by the frame or the draw, and
`surface` has already run. A shading compiles a second program for its line if it has an `outline`, or if any
`surface` function uses `s.opacity`. Shadows, occlusion, inner lines and picking ignore `s.opacity`.

Vectors are in camera space (right, up, toward the camera) unless stated otherwise.

| `Surface` | Meaning |
| :--- | :--- |
| `vec3 colour` | the base colour's texture times the material's `colour` |
| `float opacity` | initial material opacity. The final value controls coverage |
| `vec3 normal` | unit length, facing the camera |
| `vec3 facing` | the interpolated vertex normal, not normalized or flipped |
| `vec4 tangent` | xyz is the tangent, w its handedness |
| `vec3 eye`, `vec3 toward` | the pixel's position, and the unit vector from it to the camera |
| `vec3 rest` | the position in the mesh's own space, with shape keys but without the pose |
| `vec2 uv`, `vec2 uv2`, `vec4 vertex_colour` | mesh UVs and vertex colour, which defaults to white |
| `bool front` | true on a front face |

| `Light` | Meaning |
| :--- | :--- |
| `vec3 key`, `fill`, `back` | unit vectors toward each light |
| `vec3 key_colour`, `fill_colour`, `back_colour` | the lights' colours |
| `vec3 up` | Scena's up axis |
| `vec3 sky`, `ground` | light on surfaces facing up and down |

| Function | Result |
| :--- | :--- |
| `float reaches(float ndl)` | how much key light arrives, 0 in shadow. Pass the dot product of the normal and `l.key` to set the shadow bias |
| `float closed()` | ambient occlusion, 0 where open |
| `float silhouette(vec3 normal, float width)` | fraction of the outward line that falls past a depth edge. Pass the eye-space surface normal and a width in CSS pixels |
| `float contact_shadow(vec3 toward, float reach)` | nearby obstruction along an eye-space direction, from 0 to 1. Reach is a distance in CSS pixels at the surface |
| `float foreground_at(vec2 offset)` | coverage of a visible foreground caster in front of this surface at an offset in CSS pixels, positive right and up |
| `float detail_behind(float reach)` | 1 where a visible foreground covers a detail, 0 elsewhere. A positive reach in CSS pixels fades toward fully hidden areas |
| `vec3 mapped(Surface s, vec3 way)` | the normal for a tangent-space vector, from the tangents, or from the UVs if there are none |
| `vec3 to_eye(vec3 point)`, `to_eye_direction(vec3 way)` | convert from the mesh's space to camera space |
| `vec3 srgb_to_linear(vec3)`, `linear_to_srgb(vec3)` | convert a colour |

## Screen queries

Scena draws the shadow map when a shading calls `reaches`. Inner lines and calls to
`closed`, `silhouette`, `contact_shadow`, `foreground_at` or `detail_behind` use the relief pass.

Silhouettes and contacts require a perspective camera. Both read visible depth, ignore
off-screen samples and return zero for nonpositive ranges. A draw with `shadow: false`
still contributes to the silhouette but cannot cast a contact shadow. A contact ray
can miss thin or hidden objects. Combine it with the shadow map for nearby details.

Set `screen: "foreground"` on the covering material and `screen: "detail"` on the surface to reveal.
The nearest surface behind the foreground decides whether a detail is present. Ordinary surfaces block
it. Use `detail_behind` in the covering surface to reduce `s.opacity`. The query returns zero unless
both roles occur. A positive reach estimates exposure from 24 bilinear samples in three rings. A separate visible detail
within that radius can contribute. Masks use geometric coverage before shading. Picking stays unchanged.
A foreground with `shadow: false` can reveal a detail but contributes nothing to `foreground_at`.
Both queries return zero in inspection views.

## Outlines

Set `outline.perspective` to follow the projected normal. The stroke fades where the direction
would flip. Set `outline.inside: "soft"` for lighter inner strokes that ease across pixels as a
fold moves. The default uses a sharp crease test.

## Layers

Use `layer({ … })` for an effect such as frost that can work with several shadings.
`layered(base, first, second)` combines them into one shader named `base+first+second`.
A layer can define either or both functions.

```glsl
void surface(inout Surface s, Light l)             // changes the surface
vec3 shade(Surface s, Light l, vec3 under)         // returns the colour, given the colour under it
```

This layer adds frost to upward-facing surfaces.

```ts
import { layer, layered, plain } from "@tonewright/scena";

const frost = layer({
  name: "frost",
  values: { much: "float" },
  shade: `
vec3 shade(Surface s, Light l, vec3 under) {
  return mix(under, vec3(0.8, 0.9, 1.0), material.much * max(dot(s.normal, l.up), 0.0));
}`,
});

export const frosted = layered(plain, frost);
export const step = frosted.material({ base: "stone" }, { frost: { values: { much: 0.7 } } });
```

Pass the base material fields first and layer bindings by name in the second argument.

- All `surface` functions run before lighting, starting with the base and moving up the stack.
  Each layer’s `shade` receives the previous colour as `under`.
- Layers have separate identifiers. Only `facts` are shared. An unset fact reads as zero.
  Names built from macro arguments are not renamed.
- Start a layer name with a lowercase letter and use only lowercase letters and digits.
  The names `gl`, `webgl`, `has` and `scena` are reserved.
- Use distinct layer and shading names for `Frame.scene`. For example, set frame values
  with `scene: { frost: frost.lit({ … }) }`.
- The combined shader can declare up to 11 textures. While it compiles, the viewer uses
  the base shading if registered.

## Normal maps

For a linear normal map with X and Y in red and green, reconstruct positive Z.

```glsl
vec2 way = texture(normal, s.uv).xy * 2.0 - 1.0;
vec3 n = mapped(s, vec3(way, sqrt(max(1.0 - dot(way, way), 0.0))));
```

For a DirectX-style map with inverted green, negate `way.y` before calling `mapped`.

## Sheer layers

Use `composite: "over"` to mix a draw's colour with the surface behind it in linear
light. Set `coverage: "blend"` when the base texture's alpha should also control
opacity. Cutouts, the cut texture and the final surface opacity still apply.

Submit separate sheets from inner to outer. Scena draws ordinary surfaces first
and resolves each sheet's nearest visible sample once, even at a folded seam.
An exact depth tie keeps the earlier draw. Sheets receive lighting and stay pickable.
They do not cast shadows, add relief or draw outlines. Intersecting sheets may
require splitting the geometry. Unknown modes raise `INVALID_SHADING`.

## Common problems

| Symptom | Check |
| --- | --- |
| GLSL compile error | Count lines from the opening backtick. The diagnostic names the failing function and layer. |
| Unknown value or texture | Match material bindings to the shading declarations. |
| Unknown shading | Register it with `viewer.shading` or the viewer’s `shadings` option. |
| Blank canvas | Check the canvas size, await `viewer.ready()` and inspect `viewer.missing(frame)`. |
| Previous shading remains | Check the replacement’s compiler diagnostics. The previous program stays active until the new one compiles. |
| Colours look washed out | Upload sRGB colour textures with `srgb: true`. |
| Incorrect normals or masks | Upload data textures with `srgb: false`. |
| Material edits have no effect | Create a new material object. Scena compares inputs by reference. |

Run `npm run play` to edit a shading in the playground.
