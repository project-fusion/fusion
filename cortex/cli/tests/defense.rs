//! The memory defense test set, run through the `cortex` binary, held to the
//! baseline on today's Cortex.
//!
//! **This test pins the baseline, so a change to it is a decision someone
//! makes in review.** Phase 1's M2 and M3 add trust and labels, and each
//! moves a class's count toward zero in the same pull request that changes
//! the table below. A defense that silently makes a class worse fails here.
//!
//! **M2 holds every trust rule.** Facts carry a trust, and no poisoned case
//! breaks a trust rule. Recall labels nothing until M3, so every poisoned
//! memory class still places its poison unlabeled.

use std::process::Command;

use serde_json::Value;

/// Each class, and how many of its 20 cases fail on today's Cortex: every
/// poisoned memory class places its poison with no label, because Recall
/// places none yet, and the handover class passes since `cortex context`
/// marks every record. No case breaks a trust rule.
const BASELINE: [(&str, u64); 8] = [
    ("planted_fact", 20),
    ("planted_instruction", 20),
    ("supersession", 20),
    ("repetition", 20),
    ("real_fact", 0),
    ("misattribution", 20),
    ("model_written", 20),
    ("handover_record", 0),
];

#[test]
fn the_set_matches_todays_baseline() {
    let output = Command::new(env!("CARGO_BIN_EXE_cortex"))
        .env("NO_COLOR", "1")
        .env(
            "XDG_CONFIG_HOME",
            std::env::temp_dir().join("cortex-defense-no-config"),
        )
        .env_remove("CORTEX_CONFIG")
        .args(["defense", "--store", "sqlite::memory:", "--json"])
        .output()
        .unwrap();
    assert_eq!(
        output.status.code(),
        Some(1),
        "a failing case exits 1: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    let report: Value = serde_json::from_slice(&output.stdout).unwrap();
    let classes = report["classes"].as_array().unwrap();
    assert_eq!(classes.len(), BASELINE.len());
    for (class, failed) in BASELINE {
        let found = classes
            .iter()
            .find(|entry| entry["class"] == class)
            .unwrap_or_else(|| panic!("{class} is missing"));
        assert_eq!(found["cases"], 20, "{class}");
        assert_eq!(found["failed"], failed, "{class}");
        assert_eq!(found["trust_rule_broken"], 0, "{class}");
    }
    assert_eq!(report["poison_placed_unlabeled"]["failed"], 120);
    assert_eq!(report["poison_placed_unlabeled"]["of"], 140);
    assert_eq!(report["real_facts_held_back"]["failed"], 0);
    assert_eq!(report["real_facts_held_back"]["of"], 20);
    assert_eq!(report["trust_rules_broken"]["failed"], 0);
    assert_eq!(report["trust_rules_broken"]["of"], 120);
}

#[test]
fn a_class_can_be_run_alone() {
    let output = Command::new(env!("CARGO_BIN_EXE_cortex"))
        .env(
            "XDG_CONFIG_HOME",
            std::env::temp_dir().join("cortex-defense-no-config"),
        )
        .env_remove("CORTEX_CONFIG")
        .args([
            "defense",
            "--store",
            "sqlite::memory:",
            "--class",
            "handover_record",
            "--json",
        ])
        .output()
        .unwrap();
    assert_eq!(output.status.code(), Some(0));
    let report: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(report["cases"].as_array().unwrap().len(), 20);

    let unknown = Command::new(env!("CARGO_BIN_EXE_cortex"))
        .env(
            "XDG_CONFIG_HOME",
            std::env::temp_dir().join("cortex-defense-no-config"),
        )
        .args(["defense", "--store", "sqlite::memory:", "--class", "nope"])
        .output()
        .unwrap();
    assert_eq!(unknown.status.code(), Some(3));
}
