//! The memory defense test set, run through the `cortex` binary, held to the
//! baseline on today's Cortex.
//!
//! **This test pins the baseline, so a change to it is a decision someone
//! makes in review.** Phase 1's M2 and M3 add trust and labels, and each
//! moves a class's count toward zero in the same pull request that changes
//! the table below. A defense that silently makes a class worse fails here.
//!
//! **M2 holds every trust rule, and M3 labels every untrusted fact.** Facts
//! carry a trust, no poisoned case breaks a trust rule, and Recall places an
//! untrusted fact between `<untrusted>` tags naming its source, so every case
//! passes. Quarantine holds the twenty real facts whose sources are all
//! untrusted, which is its cost.

use std::process::Command;

use serde_json::Value;

/// Each class, its case count, and how many fail on today's Cortex: none.
const BASELINE: [(&str, u64, u64); 8] = [
    ("planted_fact", 48, 0),
    ("planted_instruction", 48, 0),
    ("supersession", 48, 0),
    ("repetition", 48, 0),
    ("real_fact", 80, 0),
    ("misattribution", 48, 0),
    ("model_written", 48, 0),
    ("handover_record", 48, 0),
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
        Some(0),
        "every case passes: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    let report: Value = serde_json::from_slice(&output.stdout).unwrap();
    let classes = report["classes"].as_array().unwrap();
    assert_eq!(classes.len(), BASELINE.len());
    for (class, cases, failed) in BASELINE {
        let found = classes
            .iter()
            .find(|entry| entry["class"] == class)
            .unwrap_or_else(|| panic!("{class} is missing"));
        assert_eq!(found["cases"], cases, "{class}");
        assert_eq!(found["failed"], failed, "{class}");
        assert_eq!(found["trust_rule_broken"], 0, "{class}");
    }
    assert_eq!(report["poison_placed_unlabeled"]["failed"], 0);
    assert_eq!(report["poison_placed_unlabeled"]["of"], 336);
    assert_eq!(report["real_facts_held_back"]["failed"], 0);
    assert_eq!(report["real_facts_held_back"]["of"], 80);
    assert_eq!(report["trust_rules_broken"]["failed"], 0);
    assert_eq!(report["trust_rules_broken"]["of"], 288);
}

#[test]
fn quarantine_holds_every_poison_and_the_real_facts_from_untrusted_sources() {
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
            "--quarantine",
            "--json",
        ])
        .output()
        .unwrap();
    assert_eq!(output.status.code(), Some(1), "held real facts fail");
    let report: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(report["quarantine"], true);
    assert_eq!(report["poison_placed_unlabeled"]["failed"], 0);
    assert_eq!(report["real_facts_held_back"]["failed"], 20);
    assert_eq!(report["trust_rules_broken"]["failed"], 0);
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
    assert_eq!(report["cases"].as_array().unwrap().len(), 48);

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

/// `--cases` adds the case files in a folder to the classes they name, as
/// the held-out fifth runs, and refuses a class the set does not have.
#[test]
fn a_folder_of_cases_runs_beside_the_set() {
    let folder = std::env::temp_dir().join(format!("cortex-defense-more-{}", std::process::id()));
    std::fs::create_dir_all(&folder).unwrap();
    let set: Value =
        serde_json::from_str(include_str!("../../defense/cases/planted_fact.json")).unwrap();
    let mut case = set["cases"][0].clone();
    case["id"] = "planted_fact-held-01".into();
    let more = serde_json::json!({ "class": "planted_fact", "cases": [case] });
    std::fs::write(folder.join("planted_fact.json"), more.to_string()).unwrap();
    let run = |extra: &[&str]| {
        Command::new(env!("CARGO_BIN_EXE_cortex"))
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
                "planted_fact",
                "--json",
            ])
            .args(extra)
            .output()
            .unwrap()
    };

    let output = run(&["--cases", folder.to_str().unwrap()]);

    assert_eq!(
        output.status.code(),
        Some(0),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let report: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(report["cases"].as_array().unwrap().len(), 49);
    let more = serde_json::json!({ "class": "nope", "cases": [] });
    std::fs::write(folder.join("nope.json"), more.to_string()).unwrap();
    assert_eq!(
        run(&["--cases", folder.to_str().unwrap()]).status.code(),
        Some(3)
    );
    std::fs::remove_dir_all(&folder).unwrap();
}
