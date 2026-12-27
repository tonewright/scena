// SPDX-FileCopyrightText: 2026 stringwright
// SPDX-License-Identifier: GPL-3.0-or-later

//! What a payload holds and refuses. `tests/wire/payload.bin` is read by the page's reader too.

use scena_wire::{Axis, Channel, Error, Format, Key, Mesh, Payload, Skin, Space, Texture};

const KEPT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/wire/payload.bin");
const POSITIONS: [[f32; 3]; 4] = [[-1.0, 0.0, 0.0], [1.0, 0.0, 0.0], [1.0, 0.5, 2.0], [-1.0, 0.0, 2.0]];
const INDICES: [u32; 6] = [0, 1, 2, 0, 2, 3];

fn plain() -> Mesh<'static> {
    Mesh::new(Space::GLTF, &POSITIONS, &INDICES)
}

#[test]
fn a_payload_is_the_bytes_the_page_reads() {
    let left = Space { up: Axis::PlusZ, facing: Axis::MinusY, left_handed: true, clockwise: true };
    let full = Mesh {
        normals: Some(&[[0, 127, 0, 0]; 4]),
        tangents: Some(&[[127, 0, 0, -127]; 4]),
        uvs: Some(&[[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]]),
        uvs2: Some(&[[0.5, 0.25]; 4]),
        colours: Some(&[[255, 128, 0, 64]; 4]),
        skin: Some(Skin { joints: &[[1, 2, 0, 0, 0, 0, 0, 300]; 4], weights: &[[200, 50, 0, 0, 0, 0, 0, 5]; 4] }),
        ..Mesh::new(left, &POSITIONS, &INDICES)
    };
    let texels: Vec<u8> = (0..24).collect();
    let pieces = [&texels[..16], &texels[16..]];
    let half = Texture { levels: 2, drawn: Some((4, 4)), keep: Some((Channel::Blue, 0.75)), repeats: true, ..Texture::new(Format::Bc1, 4, 8, false, &pieces) };
    let mut payload = Payload::new();
    payload.mesh("body", &full).unwrap();
    payload.mesh("card ✦", &plain()).unwrap();
    payload.key("body", &Key { name: "smile", vertices: &[1, 3], deltas: &[[0.0, 0.5, 0.0], [0.25, 0.0, 0.0]], facing: Some(&[[0, 0, 127, 0, 0, 127, 0, 127]; 2]) }).unwrap();
    payload.key("card ✦", &Key { name: "wide", vertices: &[2], deltas: &[[1.0, 0.0, 0.0]], facing: None }).unwrap();
    payload.texture("skin", &half).unwrap();
    payload.texture("dot", &Texture::new(Format::Rgba8, 1, 1, true, &[&[1, 2, 3, 4]])).unwrap();
    payload.own(*b"xtra", 7, vec![9, 8, 7]).unwrap();
    let told = payload.finish().unwrap();

    if std::env::var_os("BLESS").is_some() {
        std::fs::write(KEPT, &told).unwrap();
    }
    assert!(std::fs::read(KEPT).unwrap() == told, "the payload changed: a reader of version {} no longer reads it", scena_wire::VERSION);
}

#[test]
fn an_array_of_the_wrong_length_is_refused_by_name() {
    let mesh = Mesh { normals: Some(&[[0, 127, 0, 0]; 3]), ..plain() };
    assert_eq!(Payload::new().mesh("a", &mesh), Err(Error::Uneven { name: "a".into(), what: "normals", found: 3, wanted: 4 }));
    assert_eq!(Payload::new().texture("t", &Texture::new(Format::Bc7, 5, 4, true, &[&[0; 16]])), Err(Error::Uneven { name: "t".into(), what: "bytes", found: 16, wanted: 32 }));
}

#[test]
fn a_vertex_past_the_mesh_is_refused_in_a_triangle_and_in_a_key() {
    let past = |vertex| Err(Error::Vertex { name: "a".into(), vertex, count: 4 });
    assert_eq!(Payload::new().mesh("a", &Mesh::new(Space::GLTF, &POSITIONS, &[0, 1, 4])), past(4));
    let mut payload = Payload::new();
    payload.mesh("a", &plain()).unwrap();
    assert_eq!(payload.key("a", &Key { name: "k", vertices: &[9], deltas: &[[0.0; 3]], facing: None }), past(9));
}

#[test]
fn a_name_is_used_once_and_a_key_may_come_without_its_mesh() {
    let mut payload = Payload::new();
    payload.mesh("a", &plain()).unwrap();
    assert_eq!(payload.mesh("a", &plain()), Err(Error::Twice("a".into())));
    assert_eq!(payload.key("b", &Key { name: "k", vertices: &[9], deltas: &[[0.0; 3]], facing: None }), Ok(()));
    assert_eq!(payload.own(*b"MESH", 0, Vec::new()), Err(Error::Tag(*b"MESH")));
}

#[test]
fn an_impossible_texture_is_refused_before_its_bytes_are_counted() {
    let dot = Texture::new(Format::Rgba8, 4, 4, true, &[]);
    for bad in [Texture { width: 0, ..dot }, Texture { levels: 0, ..dot }, Texture { levels: 4, ..dot }, Texture { drawn: Some((0, 0)), ..dot }, Texture { drawn: Some((8, 4)), ..dot }, Texture { drawn: Some((3, 4)), ..dot }] {
        assert_eq!(Payload::new().texture("t", &bad), Err(Error::Size("t".into())), "{bad:?}");
    }
    for format in [Format::Rgba8, Format::Bc7] {
        let vast = Texture::new(format, u32::MAX, u32::MAX, true, &[]);
        assert!(matches!(Payload::new().texture("t", &vast), Err(Error::Uneven { .. })), "{format:?}");
    }
}
