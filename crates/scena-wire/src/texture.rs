// SPDX-FileCopyrightText: 2026 stringwright
// SPDX-License-Identifier: GPL-3.0-or-later

//! A texture's bytes and how they are read.

/// How a texture's bytes are laid out.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
#[allow(missing_docs)]
pub enum Format {
    Rgba8 = 0,
    Bc1 = 1,
    Bc2 = 2,
    Bc3 = 3,
    Bc4 = 4,
    Bc5 = 5,
    Bc7 = 7,
}

impl Format {
    /// How many bytes one level of this size takes.
    pub fn bytes(self, width: u32, height: u32) -> u64 {
        let blocks = u64::from(width.div_ceil(4)) * u64::from(height.div_ceil(4));
        match self {
            // Past what can be counted there is no such texture, and no data as long as this says.
            Self::Rgba8 => (u64::from(width) * u64::from(height)).saturating_mul(4),
            Self::Bc1 | Self::Bc4 => blocks * 8,
            Self::Bc2 | Self::Bc3 | Self::Bc5 | Self::Bc7 => blocks * 16,
        }
    }
}

/// One channel of a texel.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
#[allow(missing_docs)]
pub enum Channel {
    Red = 0,
    Green = 1,
    Blue = 2,
    Alpha = 3,
}

/// A texture's levels, largest first, laid end to end in as many pieces as they lie in.
#[derive(Debug, Clone, Copy)]
pub struct Texture<'p, 'a> {
    /// How the bytes are laid out.
    pub format: Format,
    /// The size of the largest level given.
    pub width: u32,
    /// The size of the largest level given.
    pub height: u32,
    /// How many levels the data holds; the rest are made.
    pub levels: u32,
    /// The levels' bytes: the pieces are lent to the payload, and the list of them only until they are added.
    pub data: &'p [&'a [u8]],
    /// Folded down on the GPU to this size, a whole fraction of its own.
    pub drawn: Option<(u32, u32)>,
    /// Whether its colour is stored as sRGB.
    pub srgb: bool,
    /// Read as a cut: one where this channel is at least so much, 0 to 1, and nothing elsewhere.
    pub keep: Option<(Channel, f32)>,
    /// Whether it goes on past its edges, rather than keep the edge's own colour.
    pub repeats: bool,
}

impl<'p, 'a> Texture<'p, 'a> {
    /// A texture of one level, drawn as large as it is and held at its edges; set the rest on it.
    pub fn new(format: Format, width: u32, height: u32, srgb: bool, data: &'p [&'a [u8]]) -> Self {
        Self { format, width, height, levels: 1, data, drawn: None, srgb, keep: None, repeats: false }
    }

    /// How many bytes its levels take; `None` where it is no texture: no size, or levels its size does not have.
    pub(crate) fn wanted(&self) -> Option<u64> {
        let most = self.width.max(self.height).checked_ilog2()? + 1;
        let (across, down) = self.drawn.unwrap_or((self.width, self.height));
        let sized = self.width.min(self.height) > 0 && (1..=self.width).contains(&across) && (1..=self.height).contains(&down);
        let levels = (1..=most).contains(&self.levels).then_some(self.levels)?;
        sized.then(|| (0..levels).fold(0, |sum: u64, level| sum.saturating_add(self.format.bytes((self.width >> level).max(1), (self.height >> level).max(1)))))
    }

    pub(crate) fn record(&self) -> [u32; 8] {
        let (across, down) = self.drawn.unwrap_or((self.width, self.height));
        let reading = u32::from(self.srgb) | u32::from(self.repeats) << 1 | self.keep.map_or(0, |(channel, _)| (channel as u32 + 1) << 4);
        [self.format as u32, self.width, self.height, self.levels, across, down, reading, self.keep.map_or(0.0, |(_, from)| from).to_bits()]
    }
}
