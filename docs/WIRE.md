# The payload

**Status:** built, 2026-12-26. The bytes `scena-wire` writes and `@tonewright/scena/wire` reads, version 1.

A payload carries meshes, shape keys and textures from a program to a web page, in the layout the GPU uses. The page makes
typed arrays over the received bytes; only names are copied.

All numbers are little-endian. Every array starts at a multiple of 4 bytes.

| Bytes | |
| :--- | :--- |
| 4 | `SCNA` |
| 2 | the version, 1 |
| 2 | how many entries follow |
| 16 each | the entries: a four-letter tag, then three `u32`: the item it belongs to, the offset of its bytes from the start of the payload, and their length |
| | the arrays |

Items are meshes, keys and textures, numbered from 0 in the order they were added. Each has a `NAME` entry, in UTF-8.

| Tag | Of | Holds |
| :--- | :--- | :--- |
| `MESH` | a mesh | its space as a `u32`, then its box as six floats, minimum corner first |
| `POS ` `IDX ` | | positions, 3 floats per vertex; indices, `u32` |
| `NRM ` `TAN ` `COL ` | | normals and tangents, 4 signed bytes per vertex each; colours, 4 bytes per vertex |
| `UV0 ` `UV1 ` | | 2 floats per vertex |
| `JNT ` `WGT ` | | bone indices, 8 `u16` per vertex; weights, 8 `u8` per vertex |
| `KEY ` | a shape key | the name of its mesh, which may be in an earlier payload |
| `KVTX` `KDLT` `KFAC` | | the vertices it moves, `u32`; their offsets, 3 floats each; optionally their new normals and tangents, 8 signed bytes each |
| `TEX ` | a texture | format, width, height, levels, drawn width, drawn height and flags, a `u32` each; then the cut threshold, a float |
| `TXL ` | | its levels, largest first |
| `x…` | a number the caller chooses | the caller's bytes, returned by `Payload.own` |

Only `MESH`, `POS ` and `IDX ` are required for a mesh. `JNT ` and `WGT ` come together.

- **Space**: bits 0 to 3 are up and bits 4 to 7 facing, each an index into `+x -x +y -y +z -z`; bit 8 is left-handed; bit 9 is
  clockwise front faces.
- **Format**: 0 `rgba8`, 1 to 5 `bc1` to `bc5`, 7 `bc7`.
- **Flags**: bit 0 is sRGB; bit 1 is repeat; bits 4 to 6 are the cut's channel plus one, or 0 for no cut.

Readers skip tags they do not know, so new optional entries do not change the version. Changing an entry's contents, or adding
one a reader must understand, does. A reader accepts only its own version. A payload holds at most 4 GB and 65,535 entries.

## Writing one

`Payload` borrows each array until it is written. It returns an error, with the name, for an array of the wrong length or an
index past the mesh's vertices. `write_into` writes to a buffer you provide, such as one shared with a web view; `finish`
allocates one. With the `parallel` feature, large arrays are copied on several cores.

The crate's test writes `tests/wire/payload.bin` and the page's test reads it. After a format change, run `BLESS=1 cargo test`
to rewrite it.
