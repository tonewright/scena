# The payload

**Status:** built, 2026-12-25. The bytes `scena-wire` writes and `@tonewright/scena/wire` reads, version 1.

A payload carries meshes, shape keys and textures from a program to its page. It is laid as the GPU takes it: the page
makes typed arrays over the bytes that came, and copies only the names.

Everything is little-endian. Every array begins on a multiple of four.

| Bytes | |
| :--- | :--- |
| 4 | `SCNA` |
| 2 | the version, 1 |
| 2 | how many entries follow |
| 16 each | an entry: a tag of four letters, which thing it is of, where its bytes begin, how many there are |
| | the arrays |

A thing is a mesh, a key or a texture, numbered from 0 in the order they were added. Each has a `NAME`, in UTF-8.

| Tag | Of | Holds |
| :--- | :--- | :--- |
| `MESH` | a mesh | its space in one word, then its box as six floats, least corner first |
| `POS ` `IDX ` | | positions, 3 floats a vertex; indices, `u32` |
| `NRM ` `TAN ` `COL ` | | 4 signed bytes, 4 signed bytes, 4 bytes a vertex; each may be missing |
| `UV0 ` `UV1 ` | | 2 floats a vertex |
| `JNT ` `WGT ` | | 8 `u16` and 8 `u8` a vertex |
| `KEY ` | a shape key | the name of its mesh, which may have come in a payload before |
| `KVTX` `KDLT` `KFAC` | | the vertices it moves, `u32`; 3 floats each; where it turns them, 8 signed bytes each |
| `TEX ` | a texture | format, width, height, levels, drawn width, drawn height, how it is read: a word each; then the least a cut's channel is, one float |
| `TXL ` | | its levels, largest first |
| `x…` | the caller's own number | the caller's own bytes, which `Payload.own` hands on |

- **A space**: up in bits 0 to 3 and facing in 4 to 7, each `+x -x +y -y +z -z` from 0; bit 8 left-handed; bit 9 front
  faces clockwise.
- **A format**: 0 `rgba8`, 1 to 5 `bc1` to `bc5`, 7 `bc7`.
- **How it is read**: bit 0 sRGB; bit 1 repeats past its edges; bits 4 to 6 the channel kept as a cut, plus one, or 0.

A tag the reader does not know is passed over, so an entry may be added within a version. A change to what one holds, or a
new one a page must understand, moves the version, and a reader refuses any but its own. A payload holds at most 4 GB and
65,535 entries.

## Writing one

`Payload` borrows each array until it is written, and refuses, with its name, one whose length is wrong or a vertex the
mesh does not have. `write_into` writes to memory the caller has, such as a buffer shared with a web view, and `finish` to
a new one. With the `parallel` feature, large arrays are copied on every core.

`tests/wire/payload.bin` is written by the crate's test and read by the page's. After a change of format, `BLESS=1 cargo
test` writes it anew.
