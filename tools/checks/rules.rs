// SPDX-FileCopyrightText: 2026 stringwright
// SPDX-License-Identifier: GPL-3.0-or-later

//! Checks this repository against the rules of CLAUDE.md that a machine can check. `tests/rules.test.ts` checks those of the
//! TypeScript.

use metronome::{crates, rule, sources, tonewright, Check, Fault, Rule};

const ROOT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../..");

fn licence_beside_each_manifest() -> Rule<'static> {
    rule("crate-licence", "copy LICENSE beside the manifest, for the programs that gather notices", |repo| {
        let shipped = repo.packages().iter().filter(|package| package.is_in("crates"));
        shipped.filter(|package| repo.text(&package.file("LICENSE")) != repo.text("LICENSE")).map(|package| Fault::at(package.file("Cargo.toml"), "has no copy of LICENSE")).collect()
    })
}

#[test]
fn the_repository_holds_its_rules() {
    Check::new(ROOT, "tools/checks")
        .rules(tonewright::rules("GPL-3.0-or-later"))
        .rule(crates::order(&["crates/scena-wire"]))
        .rule(crates::named("", &["crates"]))
        .rule(licence_beside_each_manifest())
        // An optional, unshared list of words the repository must not hold, one a line.
        .rule(sources::banned("unsaid", sources::words_in(format!("{ROOT}/local/unsaid.txt"))))
        .hold();
}
