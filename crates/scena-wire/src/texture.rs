// SPDX-FileCopyrightText: 2026 stringwright
// SPDX-License-Identifier: GPL-3.0-or-later

//! A texture's bytes and how to read them.

/// A texture's storage format.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
#[non_exhaustive]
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
            Self::Bc1 | Self::Bc4 => blocks.saturating_mul(8),
            Self::Bc2 | Self::Bc3 | Self::Bc5 | Self::Bc7 => blocks.saturating_mul(16),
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

/// A texture's levels, largest first, in one or more slices that follow each other.
#[derive(Debug, Clone, Copy)]
pub struct Texture<'p, 'a> {
    /// The storage format.
    pub format: Format,
    /// The width of the largest level in `data`.
    pub width: u32,
    /// The height of the largest level in `data`.
    pub height: u32,
    /// How many levels `data` holds. The rest are generated, except for a block format with more than one.
    pub levels: u32,
    /// The levels' bytes. The slices are borrowed until the payload is written; the list only for this call.
    pub data: &'p [&'a [u8]],
    /// Shrink it on the GPU to this size, which must divide its own.
    pub drawn: Option<(u32, u32)>,
    /// Whether its colours are sRGB.
    pub srgb: bool,
    /// Turn it into a mask: 1 where this channel is at least the value (0 to 1), 0 elsewhere.
    pub keep: Option<(Channel, f32)>,
    /// Whether it repeats past its edges. Otherwise the edge colour continues.
    pub repeats: bool,
}

impl<'p, 'a> Texture<'p, 'a> {
    /// A one-level texture at full size, clamped at its edges. Set the other fields as needed.
    pub fn new(format: Format, width: u32, height: u32, srgb: bool, data: &'p [&'a [u8]]) -> Self {
        Self { format, width, height, levels: 1, data, drawn: None, srgb, keep: None, repeats: false }
    }

    /// How many bytes its levels take; `None` if it has no size, or more levels than its size allows.
    pub(crate) fn wanted(&self) -> Option<u64> {
        let most = self.width.max(self.height).checked_ilog2()? + 1;
        let (across, down) = self.drawn.unwrap_or((self.width, self.height));
        let sized = self.width.min(self.height) > 0 && across.min(down) > 0 && self.width.is_multiple_of(across) && self.height.is_multiple_of(down);
        let levels = (1..=most).contains(&self.levels).then_some(self.levels)?;
        sized.then(|| (0..levels).fold(0, |sum: u64, level| sum.saturating_add(self.format.bytes((self.width >> level).max(1), (self.height >> level).max(1)))))
    }

    pub(crate) fn record(&self) -> [u32; 8] {
        let (across, down) = self.drawn.unwrap_or((self.width, self.height));
        let reading = u32::from(self.srgb) | u32::from(self.repeats) << 1 | self.keep.map_or(0, |(channel, _)| (channel as u32 + 1) << 4);
        [self.format as u32, self.width, self.height, self.levels, across, down, reading, self.keep.map_or(0.0, |(_, from)| from).to_bits()]
    }
}
