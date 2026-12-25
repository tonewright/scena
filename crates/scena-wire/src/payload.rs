// SPDX-FileCopyrightText: 2026 stringwright
// SPDX-License-Identifier: GPL-3.0-or-later

//! The payload: a header, a table of where each array lies, then the arrays.

use std::borrow::Cow;
use std::collections::HashSet;

use bytemuck::{cast_slice, Pod};

use crate::{Error, Key, Mesh, Texture};

/// The payload's version, which a reader of another refuses.
pub const VERSION: u16 = 1;

const MAGIC: &[u8; 4] = b"SCNA";
const HEAD: usize = 8;
const ENTRY: usize = 16;

/// The least an array takes to be worth a core of its own.
#[cfg(feature = "parallel")]
const SPREAD: usize = 1 << 20;

enum Piece<'a> {
    Own(Vec<u8>),
    Lent(&'a [u8]),
}

impl Piece<'_> {
    fn bytes(&self) -> &[u8] {
        match self {
            Piece::Own(bytes) => bytes,
            Piece::Lent(bytes) => bytes,
        }
    }
}

struct Entry {
    tag: [u8; 4],
    /// Which thing of the payload it is of.
    of: u32,
    at: usize,
    length: usize,
}

/// Meshes, shape keys and textures, gathered to be written once.
#[derive(Default)]
pub struct Payload<'a> {
    entries: Vec<Entry>,
    pieces: Vec<Piece<'a>>,
    length: usize,
    things: u32,
    meshes: Vec<(String, usize)>,
    textures: HashSet<String>,
}

impl<'a> Payload<'a> {
    /// An empty payload.
    pub fn new() -> Self {
        Self::default()
    }

    /// Add a mesh by the name a viewer is to hold it by.
    pub fn mesh(&mut self, name: &str, mesh: &Mesh<'a>) -> Result<(), Error> {
        if self.meshes.iter().any(|(held, _)| held == name) {
            return Err(Error::Twice(name.into()));
        }
        let count = mesh.positions.len();
        let even = |what, found: Option<usize>| match found {
            Some(found) if found != count => Err(Error::Uneven { name: name.into(), what, found, wanted: count }),
            _ => Ok(()),
        };
        even("normals", mesh.normals.map(<[_]>::len))?;
        even("tangents", mesh.tangents.map(<[_]>::len))?;
        even("UVs", mesh.uvs.map(<[_]>::len))?;
        even("second UVs", mesh.uvs2.map(<[_]>::len))?;
        even("colours", mesh.colours.map(<[_]>::len))?;
        even("vertices of bones", mesh.skin.map(|skin| skin.joints.len()))?;
        even("vertices of weights", mesh.skin.map(|skin| skin.weights.len()))?;
        if !mesh.indices.len().is_multiple_of(3) {
            return Err(Error::Uneven { name: name.into(), what: "indices", found: mesh.indices.len(), wanted: mesh.indices.len().next_multiple_of(3) });
        }
        within(name, mesh.indices, count)?;

        let of = self.thing(name);
        self.meshes.push((name.into(), count));
        let mut record = mesh.space.word().to_le_bytes().to_vec();
        record.extend_from_slice(cast_slice(&mesh.bounds()));
        self.section(b"MESH", of, [Piece::Own(record)]);
        self.lent(b"POS ", of, Some(mesh.positions));
        self.lent(b"IDX ", of, Some(mesh.indices));
        self.lent(b"NRM ", of, mesh.normals);
        self.lent(b"TAN ", of, mesh.tangents);
        self.lent(b"UV0 ", of, mesh.uvs);
        self.lent(b"UV1 ", of, mesh.uvs2);
        self.lent(b"COL ", of, mesh.colours);
        self.lent(b"JNT ", of, mesh.skin.map(|skin| skin.joints));
        self.lent(b"WGT ", of, mesh.skin.map(|skin| skin.weights));
        Ok(())
    }

    /// Add a shape key of a mesh, which this payload holds or one before it did.
    pub fn key(&mut self, mesh: &str, key: &Key<'a>) -> Result<(), Error> {
        let wanted = key.vertices.len();
        for (what, found) in [("moves", key.deltas.len()), ("turns", key.facing.map_or(wanted, <[_]>::len))] {
            if found != wanted {
                return Err(Error::Uneven { name: key.name.into(), what, found, wanted });
            }
        }
        if let Some(&(_, count)) = self.meshes.iter().find(|(name, _)| name == mesh) {
            within(mesh, key.vertices, count)?;
        }
        let of = self.thing(key.name);
        self.section(b"KEY ", of, [Piece::Own(mesh.as_bytes().to_vec())]);
        self.lent(b"KVTX", of, Some(key.vertices));
        self.lent(b"KDLT", of, Some(key.deltas));
        self.lent(b"KFAC", of, key.facing);
        Ok(())
    }

    /// Add a texture by the name a viewer is to hold it by.
    pub fn texture(&mut self, name: &str, texture: &Texture<'_, 'a>) -> Result<(), Error> {
        let Some(wanted) = texture.wanted() else {
            return Err(Error::Size(name.into()));
        };
        let found: usize = texture.data.iter().map(|piece| piece.len()).sum();
        if found as u64 != wanted {
            return Err(Error::Uneven { name: name.into(), what: "bytes", found, wanted: usize::try_from(wanted).unwrap_or(usize::MAX) });
        }
        if !self.textures.insert(name.into()) {
            return Err(Error::Twice(name.into()));
        }
        let of = self.thing(name);
        self.section(b"TEX ", of, [Piece::Own(cast_slice(&texture.record()).to_vec())]);
        self.section(b"TXL ", of, texture.data.iter().map(|piece| Piece::Lent(piece)));
        Ok(())
    }

    /// Add bytes of the caller's own, lent or handed over, which Scena hands on unread: `tag` begins with `x`, and `of` is the
    /// caller's.
    pub fn own(&mut self, tag: [u8; 4], of: u32, bytes: impl Into<Cow<'a, [u8]>>) -> Result<(), Error> {
        if tag[0] != b'x' {
            return Err(Error::Tag(tag));
        }
        self.section(&tag, of, [match bytes.into() {
            Cow::Owned(bytes) => Piece::Own(bytes),
            Cow::Borrowed(bytes) => Piece::Lent(bytes),
        }]);
        Ok(())
    }

    /// How many bytes [`Self::write_into`] writes.
    #[allow(clippy::len_without_is_empty)]
    pub fn len(&self) -> usize {
        self.head() + self.length
    }

    /// Write the payload into `out`, which is exactly [`Self::len`] bytes: shared memory, or the body of a reply.
    ///
    /// # Panics
    /// Where `out` is of another size.
    pub fn write_into(&self, out: &mut [u8]) -> Result<(), Error> {
        assert_eq!(out.len(), self.len(), "a payload is written into exactly its own size");
        self.fits()?;
        let (head, mut rest) = out.split_at_mut(self.head());
        head.copy_from_slice(&self.table());
        let mut copies = Vec::with_capacity(self.pieces.len());
        for piece in &self.pieces {
            let bytes = piece.bytes();
            let (into, after) = std::mem::take(&mut rest).split_at_mut(bytes.len());
            rest = after;
            copies.push((into, bytes));
        }
        copy(copies);
        Ok(())
    }

    /// The payload in a buffer of its own.
    pub fn finish(self) -> Result<Vec<u8>, Error> {
        self.fits()?;
        let mut out = vec![0; self.len()];
        self.write_into(&mut out)?;
        Ok(out)
    }

    fn fits(&self) -> Result<(), Error> {
        if u32::try_from(self.len()).is_err() || u16::try_from(self.entries.len()).is_err() {
            return Err(Error::Full);
        }
        Ok(())
    }

    fn head(&self) -> usize {
        HEAD + self.entries.len() * ENTRY
    }

    fn table(&self) -> Vec<u8> {
        let head = self.head();
        let mut out = Vec::with_capacity(head);
        out.extend_from_slice(MAGIC);
        out.extend_from_slice(&VERSION.to_le_bytes());
        out.extend_from_slice(&(self.entries.len() as u16).to_le_bytes());
        for Entry { tag, of, at, length } in &self.entries {
            out.extend_from_slice(tag);
            for word in [*of, (head + at) as u32, *length as u32] {
                out.extend_from_slice(&word.to_le_bytes());
            }
        }
        out
    }

    fn thing(&mut self, name: &str) -> u32 {
        let of = self.things;
        self.things += 1;
        self.section(b"NAME", of, [Piece::Own(name.as_bytes().to_vec())]);
        of
    }

    fn lent<T: Pod>(&mut self, tag: &[u8; 4], of: u32, values: Option<&'a [T]>) {
        if let Some(values) = values {
            self.section(tag, of, [Piece::Lent(cast_slice(values))]);
        }
    }

    fn section(&mut self, tag: &[u8; 4], of: u32, pieces: impl IntoIterator<Item = Piece<'a>>) {
        let at = self.length;
        for piece in pieces {
            self.length += piece.bytes().len();
            self.pieces.push(piece);
        }
        self.entries.push(Entry { tag: *tag, of, at, length: self.length - at });
        // A typed array begins on a multiple of its number's size.
        let pad = self.length.next_multiple_of(4) - self.length;
        if pad > 0 {
            self.pieces.push(Piece::Own(vec![0; pad]));
            self.length += pad;
        }
    }
}

#[cfg(feature = "parallel")]
fn copy(copies: Vec<(&mut [u8], &[u8])>) {
    use rayon::prelude::*;
    let (large, small): (Vec<_>, Vec<_>) = copies.into_iter().partition(|(_, bytes)| bytes.len() >= SPREAD);
    for (into, bytes) in small {
        into.copy_from_slice(bytes);
    }
    let runs = large.into_par_iter().flat_map(|(into, bytes)| into.par_chunks_mut(SPREAD).zip(bytes.par_chunks(SPREAD)));
    runs.for_each(|(into, bytes)| into.copy_from_slice(bytes));
}

#[cfg(not(feature = "parallel"))]
fn copy(copies: Vec<(&mut [u8], &[u8])>) {
    for (into, bytes) in copies {
        into.copy_from_slice(bytes);
    }
}

fn within(name: &str, vertices: &[u32], count: usize) -> Result<(), Error> {
    // The greatest alone, as a loop with a way out of it is several times slower over a mesh.
    match vertices.iter().copied().max() {
        Some(vertex) if vertex as usize >= count => Err(Error::Vertex { name: name.into(), vertex, count }),
        _ => Ok(()),
    }
}
