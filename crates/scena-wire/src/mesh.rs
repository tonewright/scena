// SPDX-FileCopyrightText: 2026 stringwright
// SPDX-License-Identifier: GPL-3.0-or-later

//! A mesh and its shape keys, as Scena draws them.

/// One way along an axis.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
#[allow(missing_docs)]
pub enum Axis {
    PlusX,
    MinusX,
    PlusY,
    MinusY,
    PlusZ,
    MinusZ,
}

/// What a mesh's numbers mean.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Space {
    /// Which way is up.
    pub up: Axis,
    /// Which way the model faces.
    pub facing: Axis,
    /// Whether the axes are left-handed.
    pub left_handed: bool,
    /// Whether a front face's corners go clockwise, seen from the side its normal points to.
    pub clockwise: bool,
}

impl Space {
    /// How a glTF file keeps its meshes.
    pub const GLTF: Self = Self { up: Axis::PlusY, facing: Axis::PlusZ, left_handed: false, clockwise: false };

    pub(crate) fn word(self) -> u32 {
        self.up as u32 | (self.facing as u32) << 4 | u32::from(self.left_handed) << 8 | u32::from(self.clockwise) << 9
    }
}

/// Eight bones a vertex, and how much each moves it.
#[derive(Debug, Clone, Copy)]
pub struct Skin<'a> {
    /// Which bones.
    pub joints: &'a [[u16; 8]],
    /// The eight of a vertex add up to 255.
    pub weights: &'a [[u8; 8]],
}

/// A mesh in its own numbers. All but the positions and the triangles may be left out.
#[derive(Debug, Clone, Copy)]
pub struct Mesh<'a> {
    /// What the numbers mean.
    pub space: Space,
    /// Where each vertex is.
    pub positions: &'a [[f32; 3]],
    /// Three a triangle.
    pub indices: &'a [u32],
    /// Signed bytes, the fourth unread. Left out, every triangle is flat.
    pub normals: Option<&'a [[i8; 4]]>,
    /// Signed bytes: the tangent, then its hand, as glTF keeps it.
    pub tangents: Option<&'a [[i8; 4]]>,
    /// Where each vertex lies on its textures.
    pub uvs: Option<&'a [[f32; 2]]>,
    /// A second place on them, for a shading that reads one.
    pub uvs2: Option<&'a [[f32; 2]]>,
    /// A colour a vertex.
    pub colours: Option<&'a [[u8; 4]]>,
    /// The bones that move it.
    pub skin: Option<Skin<'a>>,
}

impl<'a> Mesh<'a> {
    /// A mesh of positions and triangles alone; set the rest on it.
    pub fn new(space: Space, positions: &'a [[f32; 3]], indices: &'a [u32]) -> Self {
        Self { space, positions, indices, normals: None, tangents: None, uvs: None, uvs2: None, colours: None, skin: None }
    }

    /// The box around its positions: the least corner, then the greatest; all zeros for none.
    pub(crate) fn bounds(&self) -> [f32; 6] {
        let mut ends = [f32::MAX, f32::MAX, f32::MAX, f32::MIN, f32::MIN, f32::MIN];
        for at in self.positions {
            for axis in 0..3 {
                ends[axis] = ends[axis].min(at[axis]);
                ends[axis + 3] = ends[axis + 3].max(at[axis]);
            }
        }
        if self.positions.is_empty() { [0.0; 6] } else { ends }
    }
}

/// A shape key: the vertices it moves, and how far at full weight.
#[derive(Debug, Clone, Copy)]
pub struct Key<'a> {
    /// What a frame weighs it by.
    pub name: &'a str,
    /// Which vertices.
    pub vertices: &'a [u32],
    /// How far each goes.
    pub deltas: &'a [[f32; 3]],
    /// Where it turns them too: each one's normal, then its tangent.
    pub facing: Option<&'a [[i8; 8]]>,
}
