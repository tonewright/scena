// SPDX-FileCopyrightText: 2026 stringwright
// SPDX-License-Identifier: GPL-3.0-or-later

//! The rules of CLAUDE.md that a program can check. `tests/rules.test.ts` checks those of the TypeScript.

use metronome::{House, Order};

const CRATES: [&str; 1] = ["scena-wire"];
/// Names of games and modding tools. Scena is not written for any of them, so its code must not mention them.
const UNSAID: [&str; 11] = ["overtone_", "overtone-", "Overtone", "Timbre", "WWMI", "XXMI", "Kuro", "Wuthering", "wuthering", "Zenless", "zenless"];
const HOUSE: House = House { root: concat!(env!("CARGO_MANIFEST_DIR"), "/../.."), checks: "tools/checks", order: Order::Row(&CRATES), prefix: Some("scena-"), unsaid: &UNSAID };

#[test]
fn the_repository_holds_its_rules() {
    HOUSE.hold();
}

#[test]
fn every_crate_carries_the_licence_beside_its_manifest_for_the_programs_that_gather_notices() {
    let repo = HOUSE.read();
    let without: Vec<&str> = CRATES.into_iter().filter(|one| repo.text(&format!("crates/{one}/LICENSE")) != repo.text("LICENSE")).collect();
    assert!(without.is_empty(), "{without:?}");
}
