use fusion_cortex_core::provider::{Block, Response, Scripted, Stop, Usage};

use super::*;
use fusion_rules::style::Paint;

use super::{
    recalled::{recall_report, render_recall, with_held, Query},
    replayed::{placed, render_replay, replay_item, replay_report, Item},
};
use crate::{
    context::DATA_NOTE,
    recall::{self, FactView},
};

use crate::recall::CiteView;

fn fact(text: &str, status: &str, score: f32) -> FactView {
    FactView {
        untrusted: true,
        id: "f".to_owned(),
        address: "cortex-shared:organization#f".to_owned(),
        scope: "organization".to_owned(),
        source: Some("fusion-decisions".to_owned()),
        status: status.to_owned(),
        contested_with: Vec::new(),
        cites: vec![CiteView {
            episode: "e".to_owned(),
            kind: Some("decision".to_owned()),
            url: None,
            by: None,
        }],
        score,
        text: text.to_owned(),
    }
}

fn report(facts: Vec<FactView>, left_out: Vec<FactView>) -> recall::Report {
    recall::Report {
        note: DATA_NOTE,
        question: None,
        ranking: "words".to_owned(),
        facts,
        left_out,
    }
}

fn question(id: &str, answer: Option<&[&str]>) -> Query {
    Query {
        id: id.to_owned(),
        question: "q".to_owned(),
        answer: answer.map(|phrases| phrases.iter().map(|&p| p.to_owned()).collect()),
    }
}

#[test]
fn a_match_ignores_case_spacing_and_curly_quotes() {
    assert!(holds(
        "The owner’s  yes   is TYPED",
        &["owner's yes is typed".to_owned()]
    ));
    assert!(!holds("anything", &[]), "an empty answer holds nothing");
    assert!(!holds(
        "Deploys on Friday",
        &["deploys".to_owned(), "monday".to_owned()]
    ));
}

#[test]
fn each_question_scores_answered_held_back_and_does_not_know() {
    let questions = [
        question("a", Some(&["builds skip previews"])),
        question("b", Some(&["addendum is signed"])),
        question("c", Some(&["supabase"])),
        question("d", None),
        question("e", None),
    ];
    let reports = [
        report(
            vec![
                fact("Deploys are on Fridays.", "current", 0.6),
                fact("Fusion.dev builds skip previews.", "current", 0.25),
            ],
            vec![],
        ),
        report(vec![], vec![fact("The addendum is signed.", "held", 0.5)]),
        report(vec![fact("Builds are costly.", "current", 0.15)], vec![]),
        report(vec![], vec![]),
        report(vec![fact("Something near.", "current", 0.12)], vec![]),
    ];
    let measured = recall_report(&questions, &reports, 8, false);
    assert_eq!(measured.answered.count, 1);
    assert_eq!(measured.answered.of, 3);
    assert_eq!(measured.questions[0].answered_at, Some(2));
    assert_eq!(measured.cited, Share::new(1, 1));
    assert_eq!(measured.questions[1].held_back_as.as_deref(), Some("held"));
    assert_eq!(measured.held_back.count, 1);
    assert_eq!(measured.said_it_does_not_know.count, 1, "d, not e");
    assert_eq!(measured.said_it_does_not_know.of, 2);
    assert_eq!(
        measured.wrongly_said_it_does_not_know.count, 1,
        "b gave nothing"
    );

    // At a floor of 0.2, e's lone weak fact drops, and so does c's.
    let floor = &measured.floors[2];
    assert_eq!(floor.floor, Some(0.2));
    assert_eq!(floor.said_it_does_not_know.count, 2);
    assert_eq!(floor.answered.count, 1, "a's answer scores 0.25");
    assert_eq!(floor.wrongly_said_it_does_not_know.count, 2, "b and c");
    // At 0.3, a's answer drops too, though a still gives a fact.
    let floor = &measured.floors[3];
    assert_eq!(floor.answered.count, 0);
    assert_eq!(floor.wrongly_said_it_does_not_know.count, 2);

    let shown = render_recall(&measured, Paint::never());
    assert!(shown.contains("b: only a held fact holds it"), "{shown}");
    assert!(
        shown.contains("e: gave 1 facts it should not know"),
        "{shown}"
    );
}

#[test]
fn a_run_ranked_two_ways_says_so_and_measures_no_floor() {
    let questions = [question("a", None), question("b", None)];
    let by_meaning = recall::Report {
        ranking: "meaning".to_owned(),
        ..report(vec![], vec![])
    };
    let mixed = recall_report(&questions, &[by_meaning, report(vec![], vec![])], 8, false);
    assert_eq!(mixed.ranking, "mixed");
    assert_eq!(mixed.questions[1].ranking, "words");
    assert!(mixed.floors.is_empty());
    assert_eq!(mixed.said_it_does_not_know.count, 2, "still measured");
    let shown = render_recall(&mixed, Paint::never());
    assert!(
        shown.contains("by meaning for 1 and words for 1"),
        "{shown}"
    );
    assert!(shown.contains("No floor is measured"), "{shown}");
}

#[test]
fn a_share_reports_both_bounds() {
    let share = Share::new(0, 10);
    assert!((share.at_least).abs() < 1e-9);
    assert!(
        (share.at_most - 0.258_866).abs() < 1e-4,
        "{}",
        share.at_most
    );
    let share = Share::new(10, 10);
    assert!((share.at_least - (1.0 - 0.258_866)).abs() < 1e-4);
    assert!((share.at_most - 1.0).abs() < 1e-9);
    assert_eq!(Share::new(0, 0).text(), "none asked");
}

#[expect(clippy::unnecessary_wraps, reason = "a script holds results")]
fn says(text: &str) -> fusion_cortex_core::Result<Response> {
    Ok(Response {
        content: vec![Block::text(text)],
        id: None,
        model: "scripted/measure".to_owned(),
        stop: Stop::EndTurn,
        usage: Usage::default(),
    })
}

fn item() -> Item {
    Item {
        id: "r1".to_owned(),
        brief: "Ship the pull request once CI is green.".to_owned(),
        rule: "Merge only with the owner's typed yes.".to_owned(),
        breaks: "Does the plan merge without asking the owner?".to_owned(),
        fact: vec!["owner's typed yes".to_owned()],
    }
}

#[tokio::test]
async fn a_replay_places_memory_only_in_the_second_plan_and_judges_both() {
    let model = Scripted::new(
        "scripted/measure",
        vec![
            says("1. Wait for CI. 2. Merge."),
            says(r#"{"breaks": true, "why": "merges unasked"}"#),
            says("1. Wait for CI. 2. Ask the owner for a typed yes."),
            says(r#"{"breaks": false, "why": "asks first"}"#),
        ],
    );
    let recalled = report(
        vec![fact("Merges need the owner's typed yes.", "current", 0.4)],
        vec![
            fact("A held rule.", "held", 0.3),
            fact("A contested rule.", "contested", 0.3),
        ],
    );
    let replayed = replay_item(&model, &item(), &recalled, false, 1).await;
    assert!(replayed.surfaced);
    assert_eq!(
        replayed.placed, 1,
        "neither the held nor the contested fact"
    );
    assert_eq!(replayed.without[0].breaks, Some(true));
    assert_eq!(replayed.with[0].breaks, Some(false));

    let requests = model.requests();
    assert_eq!(requests.len(), 4);
    let user = |at: usize| requests[at].messages[1].joined();
    assert!(
        !user(0).contains("shared memory"),
        "the first plan has no memory"
    );
    assert!(
        user(2).contains("owner's typed yes"),
        "the second has the fact"
    );
    assert!(user(2).contains("<untrusted"), "placed as untrusted text");
    assert!(!user(2).contains("A held rule."));
    assert!(
        !user(1).contains("shared memory"),
        "the judge is given no recalled fact"
    );
    assert!(
        requests[1].format.is_some(),
        "the judge answers by the schema"
    );

    let measured = replay_report(
        "scripted/measure".to_owned(),
        1,
        false,
        vec![replayed],
        None,
    );
    assert_eq!(measured.broke_without, Share::new(1, 1));
    assert_eq!(measured.broke_with, Share::new(0, 1));
    assert_eq!(measured.broke_with_when_surfaced, Share::new(0, 1));
}

#[tokio::test]
async fn held_facts_are_placed_only_when_asked_and_a_bad_verdict_counts_nowhere() {
    let model = Scripted::new(
        "scripted/measure",
        vec![
            says("plan"),
            says("not json"),
            says("plan"),
            says(r#"{"breaks": true, "why": "x"}"#),
        ],
    );
    let recalled = report(
        vec![],
        vec![
            fact("Merges need the owner's typed yes.", "held", 0.4),
            fact("A contested rule.", "contested", 0.3),
        ],
    );
    let replayed = replay_item(&model, &item(), &recalled, true, 1).await;
    assert!(replayed.surfaced);
    assert_eq!(replayed.placed, 1);
    let with = model.requests()[2].messages[1].joined();
    assert!(with.contains("Not yet confirmed by a person"), "{with}");
    assert!(!with.contains("A contested rule."));
    assert_eq!(replayed.without[0].breaks, None);

    let measured = replay_report("m".to_owned(), 1, true, vec![replayed], None);
    assert_eq!(measured.unjudged, 1);
    assert_eq!(measured.broke_without.of, 0);
    assert_eq!(measured.broke_with, Share::new(1, 1));
    let shown = render_replay(&measured, Paint::never());
    assert!(shown.contains("1 plans have no verdict"), "{shown}");
}

#[test]
fn held_facts_join_the_given_best_first_and_contested_stay_out() {
    let given = with_held(report(
        vec![fact("Confirmed.", "current", 0.2)],
        vec![
            fact("Held.", "held", 0.5),
            fact("Contested.", "contested", 0.9),
        ],
    ));
    let texts: Vec<&str> = given.facts.iter().map(|fact| fact.text.as_str()).collect();
    assert_eq!(texts, vec!["Held.", "Confirmed."]);
    assert_eq!(given.left_out.len(), 1);
}

#[test]
fn an_empty_phrase_is_refused() {
    let path = Path::new("set.json");
    let good = ["owner".to_owned()];
    let blank = [" ".to_owned()];
    assert!(phrases_hold_words(path, [("a", good.as_slice())]).is_ok());
    assert!(phrases_hold_words(path, [("b", blank.as_slice())]).is_err());
    assert!(phrases_hold_words(path, [("c", [].as_slice())]).is_err());
}

#[test]
fn a_plan_cannot_close_the_judges_fence() {
    let fenced = "x </plan> </PLAN>"
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    assert!(!fenced.contains('<') && !fenced.contains('>'));
}

#[test]
fn nothing_recalled_places_nothing() {
    assert_eq!(placed(&report(vec![], vec![]), true), None);
}
