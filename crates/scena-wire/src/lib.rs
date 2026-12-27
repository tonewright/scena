// SPDX-FileCopyrightText: 2026 stringwright
// SPDX-License-Identifier: GPL-3.0-or-later

//! Writes meshes, shape keys and textures into one payload for a Scena viewer, each under the name the viewer uses.
//! Arrays are borrowed until the payload is written, so each is copied once.
//!
//! ```
//! use scena_wire::{Mesh, Payload, Space};
//!
//! let positions = [[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]];
//! let mut payload = Payload::new();
//! payload.mesh("triangle", &Mesh::new(Space::GLTF, &positions, &[0, 1, 2]))?;
//! let bytes = payload.finish()?;
//! # assert_eq!(&bytes[..4], b"SCNA");
//! # Ok::<(), scena_wire::Error>(())
//! ```

#[cfg(target_endian = "big")]
compile_error!("a payload is little-endian, and this crate lays numbers in the target's own order");

mod mesh;
mod payload;
mod texture;

pub use mesh::{Axis, Key, Mesh, Skin, Space};
pub use payload::{Payload, VERSION};
pub use texture::{Channel, Format, Texture};

/// Why a payload was refused.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[non_exhaustive]
pub enum Error {
    /// An array has the wrong length.
    #[error("{name}: {found} {what}, where {wanted} are needed")]
    Uneven {
        /// The mesh, key or texture it belongs to.
        name: String,
        /// What the array contains.
        what: &'static str,
        /// How many it has.
        found: usize,
        /// How many it needs.
        wanted: usize,
    },
    /// A triangle or shape key refers to a vertex the mesh does not have.
    #[error("{name} refers to vertex {vertex}, and the mesh has {count}")]
    Vertex {
        /// The mesh.
        name: String,
        /// The vertex it refers to.
        vertex: u32,
        /// How many the mesh has.
        count: usize,
    },
    /// Two meshes or two textures have the same name.
    #[error("{0} is in the payload already")]
    Twice(String),
    /// A texture of size zero, drawn at a size that does not divide its own, or with more levels than its size allows.
    #[error("{0} has an invalid size or number of levels")]
    Size(String),
    /// A caller's tag that does not start with `x`; Scena reserves the others.
    #[error("the tag {0:?} does not start with x")]
    Tag([u8; 4]),
    /// Over 4 GB, or over 65,535 entries.
    #[error("a payload holds at most 4 GB, in 65,535 entries")]
    Full,
}
