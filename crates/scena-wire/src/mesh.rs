// SPDX-FileCopyrightText: 2026 stringwright
// SPDX-License-Identifier: GPL-3.0-or-later

//! A mesh and its shape keys.

/// An axis and its direction.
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

/// A mesh's coordinate system.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Space {
    /// The up direction.
    pub up: Axis,
    /// The direction the model faces.
    pub facing: Axis,
    /// Whether the axes are left-handed.
    pub left_handed: bool,
    /// Whether a front face's corners are clockwise, seen from the side its normal points to.
    pub clockwise: bool,
}

impl Space {
    /// The space of glTF meshes.
    pub const GLTF: Self = Self { up: Axis::PlusY, facing: Axis::PlusZ, left_handed: false, clockwise: false };

    pub(crate) fn word(self) -> u32 {
        self.up as u32 | (self.facing as u32) << 4 | u32::from(self.left_handed) << 8 | u32::from(self.clockwise) << 9
    }
}

/// Eight bones per vertex and their weights.
#[derive(Debug, Clone, Copy)]
pub struct Skin<'a> {
    /// The bone indices.
    pub joints: &'a [[u16; 8]],
    /// Eight weights per vertex, adding up to 255.
    pub weights: &'a [[u8; 8]],
}

/// A mesh in its own space. Only positions and indices are required.
#[derive(Debug, Clone, Copy)]
pub struct Mesh<'a> {
    /// Its coordinate system.
    pub space: Space,
    /// One per vertex.
    pub positions: &'a [[f32; 3]],
    /// Three per triangle.
    pub indices: &'a [u32],
    /// Signed bytes; the fourth is ignored. A mesh without normals is flat-shaded and gets no outer outline.
    pub normals: Option<&'a [[i8; 4]]>,
    /// Signed bytes: the tangent and its handedness, as in glTF.
    pub tangents: Option<&'a [[i8; 4]]>,
    /// One UV per vertex.
    pub uvs: Option<&'a [[f32; 2]]>,
    /// A second UV set.
    pub uvs2: Option<&'a [[f32; 2]]>,
    /// One colour per vertex.
    pub colours: Option<&'a [[u8; 4]]>,
    /// Its bones and weights.
    pub skin: Option<Skin<'a>>,
}

impl<'a> Mesh<'a> {
    /// A mesh with positions and indices only. Set the other fields as needed.
    pub fn new(space: Space, positions: &'a [[f32; 3]], indices: &'a [u32]) -> Self {
        Self { space, positions, indices, normals: None, tangents: None, uvs: None, uvs2: None, colours: None, skin: None }
    }

    /// The box around its positions, minimum corner first; all zeros if there are none.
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

/// A shape key: the vertices it moves and how far each moves at weight 1.
#[derive(Debug, Clone, Copy)]
pub struct Key<'a> {
    /// The name a frame's `morphs` uses.
    pub name: &'a str,
    /// The vertices it moves.
    pub vertices: &'a [u32],
    /// Each vertex's offset.
    pub deltas: &'a [[f32; 3]],
    /// Replacement normals and tangents.
    pub facing: Option<&'a [[i8; 8]]>,
}
