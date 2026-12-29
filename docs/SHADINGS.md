# Writing a shading

**Status:** built, 2026-12-26. How to write a shading: what it declares, what its GLSL can read, and common problems.

Create a shading with `const look = shading({ … })`, register it with `viewer.shading(look)`
and bind textures and values with `look.material({ … })`. TypeScript checks the bindings.

Write GLSL ES 3.00. Scena supplies `#version`, `main` and `highp` precision for floats.

| Field | Type | In GLSL |
| :--- | :--- | :--- |
| `textures` | up to 11 names | a `sampler2D` of that name, and `has_<name>`, false if the material does not set it |
| `values` | `float`, `int`, `vec2` to `vec4`, `ivec2` to `ivec4`, `mat4`, or an array of one: `"vec4[8]"` | `material.<name>`, zero if the material does not set it |
| `scene` | the same types, set for the whole frame: `scene: { toon: toon.lit({ … }) }` | `scene.<name>` |
| `facts` | one type each, no arrays | `facts.<name>`, zero until `surface` sets it |
| `until` | the name of a shading to use while this one compiles | without it the frame waits |

Names are lowercase letters, digits and `_`. They start with a letter, and not with `has_` or `scena_`. Colours are linear
light; `css("#8c3b2a")` converts one.

## Its functions

```glsl
void surface(inout Surface s, Light l)       // optional: changes the surface before lighting
vec3 shade(Surface s, Light l)               // returns the lit colour, in linear light
vec3 outline(Surface s, vec3 line)           // optional: returns the outline's colour
```

`surface` runs first and may change `s`. A draw's `tint` is then mixed into `s.colour`, and `shade` runs. `shade` and
`outline` can call functions written with `surface`. With `Frame.show` set to `"unlit"`, the frame shows `s.colour` after the
shading's own `surface` and the tint, without layers or light.

Write `outline` when the line's colour varies within a part. `line` is the colour set by the frame or the draw, and
`surface` has already run. A shading compiles a second program for its line if it has an `outline`, or if its `surface` or a
layer's uses `s.opacity`. Shadows, occlusion, inner lines and picking ignore `s.opacity`.

Vectors are in camera space (right, up, toward the camera) unless stated otherwise.

| `Surface` | |
| :--- | :--- |
| `vec3 colour` | the base colour's texture times the material's `colour` |
| `float opacity` | the material's opacity; the value `surface` leaves sets the coverage |
| `vec3 normal` | unit length, facing the camera |
| `vec3 facing` | the interpolated vertex normal, not normalized or flipped |
| `vec4 tangent` | xyz is the tangent, w its handedness |
| `vec3 eye`, `vec3 toward` | the pixel's position, and the unit vector from it to the camera |
| `vec3 rest` | the position in the mesh's own space, with shape keys but without the pose |
| `vec2 uv`, `vec2 uv2`, `vec4 vertex_colour` | the mesh's values; the colour is white if it has none |
| `bool front` | true on a front face |

| `Light` | |
| :--- | :--- |
| `vec3 key`, `fill`, `back` | unit vectors toward each light |
| `vec3 key_colour`, `fill_colour`, `back_colour` | the lights' colours |
| `vec3 up` | Scena's up axis |
| `vec3 sky`, `ground` | light on surfaces facing up and down |

| Function | |
| :--- | :--- |
| `float reaches(float ndl)` | how much key light arrives, 0 in shadow. Pass the dot product of the normal and `l.key`; it sets the shadow bias |
| `float closed()` | ambient occlusion, 0 where open |
| `float silhouette(vec3 normal, float width)` | fraction of the outward line that falls past a depth edge. Pass the eye-space surface normal and a width in CSS pixels |
| `float contact_shadow(vec3 toward, float reach)` | nearby obstruction along an eye-space direction, from 0 to 1. Reach is a distance in CSS pixels at the surface |
| `float foreground_at(vec2 offset)` | coverage of a visible foreground caster in front of this surface at an offset in CSS pixels, positive right and up |
| `float detail_behind(float reach)` | 1 where a visible foreground covers a detail, 0 elsewhere. A positive reach in CSS pixels fades toward fully hidden areas |
| `vec3 mapped(Surface s, vec3 way)` | the normal for a tangent-space vector, from the tangents, or from the UVs if there are none |
| `vec3 to_eye(vec3 point)`, `to_eye_direction(vec3 way)` | convert from the mesh's space to camera space |
| `vec3 srgb_to_linear(vec3)`, `linear_to_srgb(vec3)` | convert a colour |

The shadow map is drawn only if a shading in the frame calls `reaches`, and relief only for inner lines or calls to
`closed`, `silhouette`, `contact_shadow`, `foreground_at` or `detail_behind`. Silhouettes and contacts read the nearest covered depth at the screen resolution.
A draw with `shadow: false` stays visible to `silhouette` and cannot cast a contact shadow. A caster hidden behind
it is absent from visible depth. When a non-caster is visible, each contact step can also read a caster mask.
Both queries need a perspective camera. They return zero for a nonpositive range and ignore samples outside the view.
A contact ray can miss thin objects and cannot see hidden geometry. Use it with the shadow map for nearby details.

Set `screen: "foreground"` on the covering material and `screen: "detail"` on the surface to reveal.
The nearest surface behind the foreground decides whether a detail is present. Ordinary surfaces block
it. Use `detail_behind` in the covering surface to reduce `s.opacity`. The query returns zero unless
both roles occur. A positive reach estimates exposure from 24 bilinear samples in three rings. A separate visible detail
within that radius can contribute. Masks use geometric coverage before shading. Picking stays unchanged.
A foreground with `shadow: false` can reveal a detail but contributes nothing to `foreground_at`.
Both queries return zero in inspection views.

Set `outline.perspective` to follow the projected normal near the edges of the view. The stroke fades
when the normal points at the camera and its projected direction would flip.

Use `outline.inside: "soft"` for lighter inner strokes that ease across neighbouring pixels as a fold moves. The default keeps the sharp crease
test. The outer line uses the mesh normals in both cases.

## Layers

Use a layer for an effect that goes over any shading, such as oil, snow or a glow. `layer({ … })` makes one.
`layered(base, first, second)` returns a new shading named `base+first+second`, used like any other. They are compiled into
one shader, so a layer needs no extra pass. A layer has one or both of:

```glsl
void surface(inout Surface s, Light l)             // changes the surface
vec3 shade(Surface s, Light l, vec3 under)         // returns the colour, given the colour under it
```

For example:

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

`material` takes the shading's own fields first, then each layer's by the layer's name.

- All `surface` functions run first, the shading's and then each layer's from the bottom up, so `shade` sees every layer's
  changes. Each layer's `shade` then receives the colour under it as `under`.
- Layers have separate names: a shading and two layers can each have a texture `mask` and a function `noise`. A layer's own
  name is lowercase letters and digits. Names built inside a macro (`material.name`, with `name` a macro argument) are not
  renamed.
- Set a layer's frame values under the layer's name: `scene: { frost: frost.lit({ … }) }`. Give a shading and a layer in the
  same viewer different names, because both read `Frame.scene` by name.
- `facts` are shared. If a shading sets `facts.wet`, every layer that declares `wet` reads it. If the shading does not, the
  layer reads zero.
- A shading and its layers can read 11 textures in total. While the combination compiles, the shading alone is used if the
  viewer has it.

## Normal maps

Games store normals in different channels, so the shading unpacks them:

```glsl
vec2 way = texture(normal, s.uv).xy * 2.0 - 1.0;
vec3 n = mapped(s, vec3(way, sqrt(max(1.0 - dot(way, way), 0.0))));
```

DirectX normal maps have the green channel inverted: negate `way.y`.

## Common problems

| You see | Cause |
| :--- | :--- |
| `The shading toon does not compile. ERROR: shade, line 3: …` | the line number counts from the opening backtick of your GLSL; a layer's errors say `frost's shade` |
| `… declares no value glos`, `… no texture rmap` | the material sets something the shading does not declare |
| `The viewer has no shading named toon` | the shading was not passed to `viewer.shading` or to the viewer's `shadings` option |
| nothing is drawn and there is no error | a shading is still compiling or a texture uploading (`await viewer.ready()`), a mesh was not added (`viewer.missing(frame)` lists it), or the canvas has no size |
| the old shading stays | the new one does not compile; the console has the error |
| colours too light | a colour texture was added with `srgb: false` |
| a normal map or mask looks wrong | a data texture was added with `srgb: true` |
| two materials that should differ look alike | a material was changed after use: make a new object |

`npm run play` compiles a shading as you type.
