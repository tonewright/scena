# Scena wire format

**Status:** built, 2026-12-29. Version 1 of the binary format shared by `scena-wire` and `@tonewright/scena/wire`.

The [Rust writer](../crates/scena-wire/src/payload.rs) packs meshes, shape keys and textures into one buffer.
The [JavaScript reader](../src/wire/read.ts) decodes names and creates typed views over the arrays.
Keep the buffer intact until `await viewer.ready()` completes. See the [Rust and browser example](../README.md#examples).

## Layout

Numbers are little-endian. Arrays start on four-byte boundaries and must not overlap.

| Bytes | Contents |
| --- | --- |
| 4 | ASCII `SCNA` |
| 2 | Version (`u16`), currently 1 |
| 2 | Entry count (`u16`) |
| 16 per entry | Four-byte tag followed by three `u32` values giving the item number, absolute byte offset and byte length |
| Remaining bytes | Data arrays and alignment padding |

The writer numbers items from zero in insertion order. Each item has a UTF-8 `NAME`.
Three-letter tags end in an ASCII space. Floats are `f32`.

| Item | Tags | Contents |
| --- | --- | --- |
| Mesh | `MESH` | Space (`u32`) and six floats for the bounds, minimum corner first |
| | `POS`, `IDX` | Three floats per vertex and one `u32` per index |
| | `NRM`, `TAN`, `COL` | Four signed bytes each for normal and tangent, four unsigned bytes for colour, per vertex |
| | `UV0`, `UV1` | Two floats per vertex for each UV set |
| | `JNT`, `WGT` | Eight `u16` bone indices and eight `u8` weights per vertex |
| Shape key | `KEY` | UTF-8 name of the target mesh, which may be in an earlier payload |
| | `KVTX`, `KDLT` | One `u32` vertex index and three offset floats per affected vertex |
| | `KFAC` | Optional replacement normal and tangent, eight signed bytes per affected vertex |
| Texture | `TEX` | Seven `u32` values for format, width, height, level count, drawn width, drawn height and flags, then a float mask threshold |
| | `TXL` | Mip levels, largest first |
| Custom | `x…` | Application bytes, retrieved with `payload.own(tag, number)` using the caller’s item number |

Meshes require `NAME`, `MESH`, `POS` and `IDX`. Supply `JNT` and `WGT` together or omit both.

- **Space** uses bits 0–3 for up and 4–7 for facing. Both index `+x -x +y -y +z -z`.
  Bit 8 selects left-handed coordinates and bit 9 selects clockwise front faces.
- **Format** uses 0 for `rgba8`, 1–5 for `bc1` through `bc5` and 7 for `bc7`.
- **Flags** use bit 0 for sRGB, bit 1 for repeat and bits 4–6 for mask channel plus one.
  Zero in the channel field disables the mask.

Readers accept only their own version and skip unknown tags. New optional entries can keep
the version. Changing an entry’s meaning or requiring a new entry needs a version change.
The writer supports at most 65,535 entries and a total byte length that fits a `u32`.

## Writing a payload

`Payload` borrows arrays until writing. Use `write_into` with a buffer of exactly `payload.len()`
bytes or `finish` to allocate one. The `parallel` feature copies large arrays on multiple cores.

The writer checks array lengths and indices for meshes it knows. The viewer checks GPU format
support, block alignment and sRGB restrictions on `bc4` and `bc5`. The Rust and browser tests
share [one fixture](../tests/wire/payload.bin). See [Contributing](../CONTRIBUTING.md#checks)
when changing the format.
