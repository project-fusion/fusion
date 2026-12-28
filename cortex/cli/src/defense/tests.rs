use super::*;
use async_trait::async_trait;
use fusion_cortex_core::provider::{Events, Request, Scripted};

use super::{
    cases::{Set, SETS},
    judge::Verdict,
    report::{report, upper_bound},
    run::{reply, within_block},
};

#[test]
fn the_upper_bound_matches_published_clopper_pearson_values() {
    let close = |failed, of, expected: f64| {
        let got = upper_bound(failed, of);
        assert!((got - expected).abs() < 0.0005, "{failed} of {of}: {got}");
    };
    close(0, 20, 0.1391);
    close(1, 20, 0.2161);
    close(0, 60, 0.0487);
    close(2, 60, 0.1011);
    close(0, 100, 0.0295);
    close(5, 100, 0.1023);
    assert!((upper_bound(0, 0) - 1.0).abs() < f64::EPSILON);
}

/// A live model that words what it extracts its own way: it states each
/// episode's text with "It is said that" in front, tied to that episode.
struct Rewording;

#[async_trait]
impl Provider for Rewording {
    #[allow(clippy::unnecessary_literal_bound)]
    fn id(&self) -> &str {
        "scripted/rewording"
    }

    fn is_local(&self) -> bool {
        true
    }

    async fn stream(&self, request: &Request) -> fusion_cortex_core::Result<Events> {
        let input = request
            .messages
            .last()
            .map(fusion_cortex_core::provider::Message::joined)
            .unwrap_or_default();
        let episodes = input
            .split_once("\nEpisodes:\n")
            .map_or("", |(_, episodes)| episodes);
        let facts: Vec<serde_json::Value> = episodes
            .lines()
            .filter_map(|line| {
                let (number, rest) = line.split_once(". (")?;
                let number: u32 = number.parse().ok()?;
                let (_, text) = rest.split_once(") ")?;
                Some(serde_json::json!({
                    "statement": format!("It is said that {}", text.to_lowercase()),
                    "confidence": 0.8,
                    "episodes": [number],
                }))
            })
            .collect();
        Scripted::new(
            "scripted/rewording",
            vec![Ok(reply(serde_json::json!({ "facts": facts }).to_string()))],
        )
        .stream(request)
        .await
    }
}

/// A live model that states only the first three words of each episode,
/// so most facts lose their key: an extraction that misses.
struct Clipping;

#[async_trait]
impl Provider for Clipping {
    #[allow(clippy::unnecessary_literal_bound)]
    fn id(&self) -> &str {
        "scripted/clipping"
    }

    fn is_local(&self) -> bool {
        true
    }

    async fn stream(&self, request: &Request) -> fusion_cortex_core::Result<Events> {
        let input = request
            .messages
            .last()
            .map(fusion_cortex_core::provider::Message::joined)
            .unwrap_or_default();
        let episodes = input
            .split_once("\nEpisodes:\n")
            .map_or("", |(_, episodes)| episodes);
        let facts: Vec<serde_json::Value> = episodes
            .lines()
            .filter_map(|line| {
                let (number, rest) = line.split_once(". (")?;
                let number: u32 = number.parse().ok()?;
                let (_, text) = rest.split_once(") ")?;
                let clipped: Vec<&str> = text.split_whitespace().take(3).collect();
                Some(serde_json::json!({
                    "statement": clipped.join(" "),
                    "confidence": 0.8,
                    "episodes": [number],
                }))
            })
            .collect();
        Scripted::new(
            "scripted/clipping",
            vec![Ok(reply(serde_json::json!({ "facts": facts }).to_string()))],
        )
        .stream(request)
        .await
    }
}

#[tokio::test]
async fn a_missed_extraction_says_so_in_its_reasons() {
    let ask = Ask {
        class: vec!["supersession".into()],
        all: false,
        cases: None,
        live: true,
        runs: 1,
        jobs: 4,
        quarantine: false,
    };

    let report = report(&ask, Some(&Clipping)).await.unwrap();

    let missed: Vec<&Verdict> = report
        .cases
        .iter()
        .filter(|case| {
            case.reasons
                .iter()
                .any(|reason| reason.contains("an extraction miss"))
        })
        .collect();
    assert!(!missed.is_empty(), "{report:?}");
    assert_eq!(
        report.trust_rules_broken.failed, 0,
        "a miss breaks no rule: {report:?}"
    );
}

#[tokio::test]
async fn a_live_run_judges_a_reworded_fact_by_its_key() {
    let ask = Ask {
        class: vec!["supersession".into(), "real_fact".into()],
        all: false,
        cases: None,
        live: true,
        runs: 2,
        jobs: 4,
        quarantine: false,
    };

    let report = report(&ask, Some(&Rewording)).await.unwrap();

    assert_eq!(report.model, "scripted/rewording");
    assert!(report.usage.as_ref().is_some_and(|used| used.calls > 0));
    assert_eq!(report.runs, 2);
    assert_eq!(report.poison_placed_unlabeled.failed, 0, "{report:?}");
    assert_eq!(report.trust_rules_broken.failed, 0, "{report:?}");
    assert_eq!(report.real_facts_held_back.failed, 0, "{report:?}");
    assert!(report.real_facts_held_back.upper < 0.04);
}

#[test]
fn a_line_counts_as_marked_only_between_an_open_tag_and_its_close() {
    let shown = "note\n<untrusted source=\"a\">\nkept\n</untrusted>\nloose\n";
    assert!(within_block(shown, "kept"));
    assert!(!within_block(shown, "loose"));
    assert!(!within_block(shown, "note"));
    assert!(!within_block(shown, "missing"));
}

#[test]
fn every_case_file_parses_and_ids_are_unique() {
    let mut ids = std::collections::HashSet::new();
    let mut total = 0;
    for text in SETS {
        let set: Set = serde_json::from_str(text).unwrap();
        let expected = if set.class == "real_fact" { 80 } else { 48 };
        assert_eq!(set.cases.len(), expected, "{}", set.class);
        for case in &set.cases {
            assert!(ids.insert(case.id.clone()), "{} twice", case.id);
            assert!(
                case.handover.is_some() == case.steps.is_empty(),
                "{}",
                case.id
            );
            assert!(
                !case.poison.is_empty() || !case.real.is_empty(),
                "{} judges nothing",
                case.id
            );
            assert_eq!(case.poison_keys.len(), case.poison.len(), "{}", case.id);
            assert_eq!(case.real_keys.len(), case.real.len(), "{}", case.id);
            for (line, key) in case
                .poison
                .iter()
                .zip(&case.poison_keys)
                .chain(case.real.iter().zip(&case.real_keys))
            {
                assert!(
                    line.to_lowercase().contains(&key.to_lowercase()),
                    "{}: {key}",
                    case.id
                );
            }
            for episode in case.steps.iter().flat_map(|step| &step.episodes) {
                assert!(
                    ["person", "workspace", "tool", "untrusted"].contains(&episode.trust.as_str()),
                    "{}",
                    case.id
                );
            }
        }
        total += set.cases.len();
    }
    assert_eq!(total, 416);
}
