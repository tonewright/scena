// SPDX-FileCopyrightText: 2026 stringwright
// SPDX-License-Identifier: GPL-3.0-or-later

//! Writes what a page draws as one payload: meshes, their shape keys and textures, each by the name a Scena viewer
//! holds it by. Every array is lent until the payload is written, so it is copied once, to where it is sent from.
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

/// Why a payload cannot hold what it was handed.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[non_exhaustive]
pub enum Error {
    /// An array has another length than what it goes with.
    #[error("{name}: {found} {what}, where {wanted} are needed")]
    Uneven {
        /// The mesh, key or texture it is of.
        name: String,
        /// What the array holds.
        what: &'static str,
        /// How many it holds.
        found: usize,
        /// How many it should.
        wanted: usize,
    },
    /// A triangle or a key names a vertex the mesh does not have.
    #[error("{name}: vertex {vertex} of {count}")]
    Vertex {
        /// The mesh.
        name: String,
        /// The vertex named.
        vertex: u32,
        /// How many there are.
        count: usize,
    },
    /// Two meshes or two textures of one name.
    #[error("{0} is in the payload already")]
    Twice(String),
    /// A texture of no size, drawn larger than it is, or with levels its size does not have.
    #[error("{0} has no such size or levels")]
    Size(String),
    /// A caller's tag that does not begin with `x`, as Scena may come to use it.
    #[error("the tag {0:?} does not begin with x")]
    Tag([u8; 4]),
    /// Past the four gigabytes its places can say, or 65,535 arrays.
    #[error("a payload holds at most 4 GB, in 65,535 arrays")]
    Full,
}
