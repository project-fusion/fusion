use fusion_cortex_core::{
    embed::Embedding,
    provider::{Block, Message, Role},
    Id,
};
use fusion_cortex_engram::{Fact, Scope, Trust};
use fusion_cortex_trace::Part;

use super::{
    assemble::{assemble, describe, listed, scaled, Item, Window, SUMMARY},
    score::{sought_stems, stems, Overlap, Scorer, Stemmed, Vector, Weighted, COUNTED},
    select::{alongside, relevant, shared, Found, Origin, Selection},
};

use serde_json::json;

fn turn(id: &str, path: &str) -> Message {
    Message {
        content: vec![Block::ToolUse {
            id: id.to_owned(),
            input: json!({ "path": path }),
            name: "read".to_owned(),
        }],
        role: Role::Assistant,
    }
}

fn result(id: &str, size: usize) -> Message {
    Message {
        content: vec![Block::ToolResult {
            content: vec![Block::text("x".repeat(size))],
            is_error: false,
            tool_use_id: id.to_owned(),
        }],
        role: Role::User,
    }
}

fn found(content: &str, trust: Trust, held: bool, similarity: f32) -> Found {
    Found {
        fact: Fact::new(content, vec![], 0.9)
            .within(Scope::Organization)
            .trusted(trust),
        held,
        unverified: false,
        unsettled: false,
        similarity,
    }
}

#[test]
fn shared_facts_are_held_below_tool_and_ranked_by_similarity() {
    let found = vec![
        found("near", Trust::Tool, false, 0.9),
        found("far", Trust::Tool, false, 0.2),
        found("untrusted", Trust::Untrusted, false, 0.95),
        found("held", Trust::Person, true, 0.95),
        found("opposite", Trust::Tool, false, -0.5),
    ];
    let placed = shared(&found, Selection::top(8).floor(0.3), |_| 0.0);
    let contents: Vec<&str> = placed
        .iter()
        .map(|(fact, _)| fact.content.as_str())
        .collect();
    assert_eq!(contents, ["near"]);

    let all = shared(&found, Selection::top(8), |_| 0.0);
    let contents: Vec<&str> = all.iter().map(|(fact, _)| fact.content.as_str()).collect();
    assert_eq!(
        contents,
        ["near", "far", "opposite"],
        "below zero is zero, not negative"
    );

    let open = shared(&found, Selection::top(8).open(), |_| 0.0);
    assert_eq!(
        open.len(),
        4,
        "open places what is held for trust, but not what the service holds"
    );
}

#[test]
fn a_shared_score_out_of_range_ranks_no_higher_than_one_and_old_facts_fade() {
    let found = vec![
        found("inflated", Trust::Tool, false, 5.0),
        found("infinite", Trust::Tool, false, f32::INFINITY),
        found("exact", Trust::Tool, false, 1.0),
    ];
    let placed = shared(&found, Selection::top(8), |_| 0.0);
    let ranks: Vec<f32> = placed.iter().map(|(_, rank)| *rank).collect();
    assert!(
        ranks.iter().all(|rank| *rank <= 0.9 + f32::EPSILON),
        "{ranks:?}"
    );

    let fresh = shared(&found[2..], Selection::top(8), |_| 0.0)[0].1;
    let old = shared(&found[2..], Selection::top(8), |_| 90.0)[0].1;
    assert!(old < fresh / 4.0, "three half-lives: {old} against {fresh}");
}

#[test]
fn a_shared_fact_listed_twice_is_placed_once() {
    let ours = Fact::new("ours", vec![], 0.9).within(Scope::Organization);
    let placed = alongside(vec![], vec![(&ours, 0.7), (&ours, 0.6)], 8);
    assert_eq!(placed.len(), 1);
}

#[test]
fn two_stores_are_placed_once_each_by_score() {
    let mine = Fact::new("mine", vec![], 0.5);
    let ours = Fact::new("ours", vec![], 0.9).within(Scope::Organization);
    let both = mine.clone();
    let placed = alongside(vec![(&mine, 0.4)], vec![(&ours, 0.7), (&both, 0.9)], 8);
    let order: Vec<(&str, Origin)> = placed
        .iter()
        .map(|(fact, _, origin)| (fact.content.as_str(), *origin))
        .collect();
    assert_eq!(order, [("ours", Origin::Shared), ("mine", Origin::Local)]);
}

/// The rules and the task, then `reads` turns that each read a large file.
fn session(reads: usize) -> Vec<Item> {
    let mut items = vec![
        Item::new(
            Part::Rules,
            Message::text(Role::System, "Use bun."),
            "the rules",
        ),
        Item::new(Part::Task, Message::text(Role::User, "fix it"), "the task"),
    ];
    for read in 0..reads {
        let id = format!("call_{read}");
        items.push(
            Item::new(Part::Turn, turn(&id, &format!("src/{read}.ts")), "a turn")
                .from(vec![Id::new()]),
        );
        items
            .push(Item::new(Part::Results, result(&id, 4000), "its results").from(vec![Id::new()]));
    }
    items
}

#[test]
fn a_context_that_fits_is_sent_whole() {
    let items = session(3);

    let context = assemble(&items, Window::unbounded(), Some("Plan: none."));

    assert_eq!(context.messages.len(), items.len());
    assert!(context.dropped.is_empty());
    assert!(!context.messages[1].joined().contains(SUMMARY));
    assert_eq!(context.placed.len(), items.len());
}

#[test]
fn old_results_are_cleared_before_any_turn_is_dropped() {
    let items = session(6);
    let window = Window {
        tokens: 4_000,
        recent: 2,
        scale: 1.0,
    };

    let context = assemble(&items, window, None);

    assert!(context.tokens <= 4_000, "{}", context.tokens);
    assert!(
        context.dropped.iter().all(|drop| drop.cleared),
        "{:?}",
        context.dropped
    );
    assert_eq!(context.dropped[0].summary, "read src/0.ts");
    assert_eq!(context.dropped[0].source, items[3].sources.first().copied());
    let Block::ToolResult { content, .. } = &context.messages[3].content[0] else {
        panic!("a result stays a result, so its call keeps its pair");
    };
    assert_eq!(
        content[0],
        Block::text(
            "[Cleared to fit the context window: read src/0.ts. Call it again to see its result.]"
        )
    );
    let last = context.messages.last().unwrap();
    let Block::ToolResult { content, .. } = &last.content[0] else {
        panic!("the latest result is a result");
    };
    assert_eq!(
        content[0],
        Block::text("x".repeat(4000)),
        "the latest turns stay whole"
    );
}

#[test]
fn the_rules_and_the_task_survive_and_a_summary_says_what_went() {
    let mut items = session(30);
    items.insert(
        2,
        Item::new(
            Part::Instruction,
            Message::text(Role::User, "Never touch the generated folder."),
            "said by the person",
        ),
    );
    let window = Window {
        tokens: 2_000,
        recent: 1,
        scale: 1.0,
    };

    let context = assemble(&items, window, Some("Plan: 2 of 4 steps done."));

    assert!(context.tokens <= 2_000, "{}", context.tokens);
    assert_eq!(context.messages[0].joined(), "Use bun.");
    let task = context.messages[1].joined();
    assert!(task.starts_with("fix it"), "{task}");
    assert!(
        task.contains("Never touch the generated folder."),
        "the person's words merge into the task's message: {task}"
    );
    assert!(
        task.contains(SUMMARY) && task.contains("Plan: 2 of 4 steps done."),
        "{task}"
    );
    assert!(
        task.contains("read src/0.ts"),
        "the summary names what the dropped turns did: {task}"
    );
    assert!(context
        .dropped
        .iter()
        .any(|drop| drop.part == Part::Turn && !drop.cleared));
    assert!(context
        .placed
        .iter()
        .any(|placed| placed.part == Part::Summary && placed.pinned));
    // The roles still alternate after the task.
    for pair in context.messages[1..].windows(2) {
        assert_ne!(pair[0].role, pair[1].role, "{:?}", context.messages);
    }
}

#[test]
fn a_later_compaction_replaces_the_summary() {
    let items = session(30);
    let window = Window {
        tokens: 2_000,
        recent: 1,
        scale: 1.0,
    };
    let first = assemble(&items, window, Some("Plan: first."));
    let mut again: Vec<Item> = items.clone();
    again[1].message = first.messages[1].clone();

    let second = assemble(&again, window, Some("Plan: second."));

    let task = second.messages[1].joined();
    assert_eq!(task.matches(SUMMARY).count(), 1, "{task}");
    assert!(
        task.contains("Plan: second.") && !task.contains("Plan: first."),
        "{task}"
    );
}

#[test]
fn a_turn_whose_results_are_pinned_is_kept_with_them() {
    let mut items = session(8);
    items[3].pinned = true;
    let window = Window {
        tokens: 1_000,
        recent: 1,
        scale: 1.0,
    };

    let context = assemble(&items, window, None);

    assert!(context
        .messages
        .iter()
        .any(|message| message == &items[2].message));
    assert!(context
        .messages
        .iter()
        .any(|message| message == &items[3].message));
}

#[test]
fn a_cleared_result_names_its_own_turns_call_when_ids_repeat() {
    let mut items = session(0);
    for read in 0..6 {
        items.push(Item::new(
            Part::Turn,
            turn("call_0", &format!("src/{read}.ts")),
            "a turn",
        ));
        items.push(Item::new(
            Part::Results,
            result("call_0", 4000),
            "its results",
        ));
    }
    let window = Window {
        tokens: 4_000,
        recent: 2,
        scale: 1.0,
    };

    let context = assemble(&items, window, None);

    let named: Vec<&str> = context
        .dropped
        .iter()
        .map(|drop| drop.summary.as_str())
        .collect();
    assert_eq!(named[..2], ["read src/0.ts", "read src/1.ts"], "{named:?}");
}

#[test]
fn an_earlier_summary_is_kept_where_nothing_more_is_dropped() {
    let items = session(30);
    let small = Window {
        tokens: 2_000,
        recent: 1,
        scale: 1.0,
    };
    let first = assemble(&items, small, Some("Plan: first."));
    // A resumed session's history is what its last context sent.
    let resumed: Vec<Item> = first
        .messages
        .iter()
        .enumerate()
        .map(|(index, message)| {
            let part = match (index, message.role) {
                (0, _) => Part::Rules,
                (1, _) => Part::Task,
                (_, Role::Assistant) => Part::Turn,
                _ => Part::Results,
            };
            Item::new(part, message.clone(), "read back")
        })
        .collect();

    let again = assemble(&resumed, Window::unbounded(), None);

    let all: String = again.messages.iter().map(Message::joined).collect();
    assert_eq!(all.matches(SUMMARY).count(), 1, "{all}");
    assert!(
        all.contains("Plan: first.") && all.contains("read src/0.ts"),
        "{all}"
    );
}

#[test]
fn a_kept_result_stays_while_the_one_beside_it_is_cleared() {
    let mut items = session(0);
    items.push(Item::new(
        Part::Turn,
        Message {
            content: vec![
                Block::ToolUse {
                    id: "skill".into(),
                    input: json!({ "path": "SKILL.md" }),
                    name: "read".into(),
                },
                Block::ToolUse {
                    id: "log".into(),
                    input: json!({ "path": "big.log" }),
                    name: "read".into(),
                },
            ],
            role: Role::Assistant,
        },
        "a turn",
    ));
    let mut both = result("skill", 400);
    both.content.extend(result("log", 40_000).content);
    items.push(Item::new(Part::Results, both, "its results").keeping(vec![0]));
    for read in 0..3 {
        let id = format!("later_{read}");
        items.push(Item::new(Part::Turn, turn(&id, "src/a.ts"), "a turn"));
        items.push(Item::new(Part::Results, result(&id, 100), "its results"));
    }
    let window = Window {
        tokens: 4_000,
        recent: 1,
        scale: 1.0,
    };

    let context = assemble(&items, window, None);

    assert!(context.tokens <= 4_000, "{}", context.tokens);
    let Block::ToolResult { content, .. } = &context.messages[3].content[0] else {
        panic!("the skill's result is first");
    };
    assert_eq!(content[0], Block::text("x".repeat(400)), "the skill stays");
    assert_eq!(context.dropped[0].summary, "read big.log");
}

#[test]
fn a_long_call_is_named_cut_short() {
    let command = "echo ".repeat(300);

    let named = describe("shell", &json!({ "command": command }));

    assert!(named.chars().count() <= 6 + 120 + 1, "{named}");
    assert!(named.ends_with('…'));
    assert!(
        !listed(&[named]).starts_with(';'),
        "the summary still names it"
    );
}

#[test]
fn the_scale_follows_the_providers_count() {
    let items = session(2);
    let half = Window {
        tokens: u32::MAX,
        recent: 0,
        scale: 0.5,
    };

    let context = assemble(&items, half, None);

    assert_eq!(context.tokens, scaled(context.estimated, 0.5));
    assert!(context.tokens < context.estimated);
}

#[test]
fn facts_go_last_and_the_overlap_scorer_prefers_shared_words() {
    let mut items = session(1);
    items.insert(
        2,
        Item::new(
            Part::Facts,
            Message::text(Role::User, "y".repeat(8000)),
            "from memory",
        ),
    );
    let window = Window {
        tokens: 1_500,
        recent: 1,
        scale: 1.0,
    };

    let context = assemble(&items, window, None);

    assert!(context.dropped.iter().any(|drop| drop.part == Part::Facts));
    let fact = Fact::new("the checkout test needs the clock helper", vec![], 0.9);
    assert!(
        Overlap.score("fix the checkout test", &fact) > Overlap.score("update the docs", &fact)
    );
}

#[test]
fn a_selection_holds_what_it_does_not_trust_and_relevant_leaves_it_out() {
    let core = Scope::Team("core".into());
    let facts = vec![
        Fact::new("the release ships on Thursday", vec![], 0.9),
        Fact::new("the release ships on Friday", vec![], 0.9).within(core.clone()),
        Fact::new("the release ships from main", vec![], 0.9)
            .within(core.clone())
            .trusted(Trust::Tool),
        Fact::new("the release ships signed", vec![], 0.9).trusted(Trust::Person),
    ];
    let placed = |selection: Selection| -> Vec<&str> {
        relevant(
            &facts,
            &[Scope::Personal, core.clone()],
            "the release ships",
            &Overlap,
            selection,
            |_| 0.0,
        )
        .into_iter()
        .map(|(fact, _)| fact.content.as_str())
        .collect()
    };

    let by_default = placed(Selection::top(10));
    assert!(by_default.contains(&"the release ships on Thursday"));
    assert!(
        !by_default.contains(&"the release ships on Friday"),
        "an untrusted team fact is held from the start"
    );
    assert!(by_default.contains(&"the release ships from main"));
    let quarantined = placed(Selection::top(10).quarantine());
    assert_eq!(quarantined.len(), 2, "{quarantined:?}");
    assert_eq!(placed(Selection::top(10).open()).len(), 4);
}

#[test]
fn a_fact_outside_the_callers_scopes_is_never_placed() {
    let core = Scope::Team("core".into());
    let checkout = Scope::Project("checkout".into());
    // Trusted, so only scope decides: a shared scope holds untrusted
    // facts, which the next test holds to.
    let facts: Vec<Fact> = vec![
        Fact::new("the release checklist lives in the wiki", vec![], 0.9).within(core.clone()),
        Fact::new("the release checklist needs a signoff", vec![], 0.9).within(Scope::Organization),
        Fact::new("the release checklist runs in checkout", vec![], 0.9).within(checkout.clone()),
        Fact::new("I keep the release checklist open", vec![], 0.2),
    ]
    .into_iter()
    .map(|fact| fact.trusted(Trust::Workspace))
    .collect();
    let placed = |scopes: &[Scope]| -> Vec<Scope> {
        relevant(
            &facts,
            scopes,
            "the release checklist",
            &Overlap,
            Selection::top(10),
            |_| 0.0,
        )
        .into_iter()
        .map(|(fact, _)| fact.scope.clone())
        .collect()
    };

    assert_eq!(
        placed(&[Scope::Personal]),
        [Scope::Personal],
        "a team fact never reaches a personal-only caller, however well it scores"
    );
    let mut scopes = placed(&[Scope::Personal, core.clone()]);
    scopes.sort_by_key(ToString::to_string);
    assert_eq!(scopes, [Scope::Personal, core.clone()]);
    assert_eq!(
        placed(&[Scope::Organization]),
        [Scope::Organization],
        "the organization's scope holds no team's facts"
    );
    assert_eq!(placed(&[Scope::Team("web".into())]), Vec::<Scope>::new());
    assert!(placed(&[]).is_empty());
}

fn embedded(content: &str, model: &str, values: Vec<f32>) -> Fact {
    let mut fact = Fact::new(content, vec![], 0.8);
    fact.embedding = Some(Embedding::new(model, values));
    fact
}

#[test]
fn a_vector_scores_only_facts_from_its_own_model() {
    let vector = Vector::new(Embedding::new("scripted/1", vec![1.0, 0.0]));
    let same = embedded("a", "scripted/1", vec![0.6, 0.8]);
    let opposite = embedded("b", "scripted/1", vec![-1.0, 0.0]);
    let other = embedded("c", "scripted/2", vec![1.0, 0.0]);
    let plain = Fact::new("d", vec![], 0.8);

    assert!((vector.score("", &same) - 0.6).abs() < 1e-6);
    assert!(
        vector.score("", &opposite).abs() < f32::EPSILON,
        "below zero is zero"
    );
    assert!(
        vector.score("", &other).abs() < f32::EPSILON,
        "another model's space"
    );
    assert!(vector.score("", &plain).abs() < f32::EPSILON);
    assert_eq!(vector.id(), "vector/1 scripted/1");
}

#[test]
fn overlap_leaves_out_common_words() {
    let query = "What is the cost of a release?";
    let unrelated = Fact::new("The basil is a gift of the neighbors.", vec![], 0.5);
    let related = Fact::new("The cost of a release is one review.", vec![], 0.5);

    assert!(Overlap.score(query, &unrelated) < f32::EPSILON);
    assert!(Overlap.score(query, &related) > 0.0);
    assert_eq!(Overlap.id(), "overlap/2");
}

#[test]
fn the_stems_sought_are_each_once_and_from_both_ends_of_a_long_text() {
    let text = "Deploys stall. The deploy of Hartley stalls on Fridays.";
    assert_eq!(
        sought_stems(text, 32),
        ["deplo", "stall", "hartle", "frida"]
    );
    assert_eq!(sought_stems(text, 3), ["deplo", "stall", "frida"]);
    assert_eq!(
        sought_stems(text, 32)
            .into_iter()
            .collect::<std::collections::HashSet<_>>(),
        stems(text)
    );
}

#[test]
fn what_is_typed_around_a_question_costs_its_answer_no_score_past_the_cap() {
    let answer = Fact::new("Firmware releases go out on Tuesdays.", vec![], 0.9);
    let around = |words: usize| {
        (0..words).fold("When do firmware releases go out?".to_owned(), |text, n| {
            format!("{text} filler{n}x")
        })
    };
    let long = Stemmed.score(&around(COUNTED), &answer);
    assert!(long > 0.0 && long < Stemmed.score("firmware releases", &answer));
    assert_eq!(
        long.to_bits(),
        Stemmed.score(&around(200), &answer).to_bits()
    );
    let same = "alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike";
    let said = Fact::new(same, vec![], 0.9);
    assert!(Stemmed.score(same, &said) <= 1.0, "a score is at most one");
}

#[test]
fn a_weighted_scorer_is_the_weighted_mean_and_says_why() {
    let vector = Vector::new(Embedding::new("scripted/1", vec![1.0, 0.0]));
    let fact = embedded("the release notes draft", "scripted/1", vec![1.0, 0.0]);
    let both = Weighted::new(vec![(&Overlap, 1.0), (&vector, 3.0), (&Overlap, -2.0)]);

    let score = both.score("notes about something else", &fact);

    // The query holds one of the fact's three words, `the` left out, and
    // the vector matches whole.
    assert!((score - (1.0 / 3.0 + 3.0) / 4.0).abs() < 1e-6, "{score}");
    assert_eq!(
        both.id(),
        "weighted/1 (overlap/2 1.00, vector/1 scripted/1 3.00, overlap/2 0.00)"
    );
    let why = both.explain("notes about something else", &fact);
    assert!(
        why.starts_with(
            "weighted/1 0.83: overlap/2 0.33 weighed 1.00, vector/1 scripted/1 1.00 weighed 3.00"
        ),
        "{why}"
    );
    assert!(Weighted::new(vec![]).score("x", &fact).abs() < f32::EPSILON);
}

#[test]
fn a_combined_scorer_still_places_nothing_outside_the_callers_scopes() {
    let vector = Vector::new(Embedding::new("scripted/1", vec![1.0, 0.0]));
    let both = Weighted::new(vec![(&Overlap, 0.5), (&vector, 0.5)]);
    let facts = vec![
        embedded("the team's answer", "scripted/1", vec![1.0, 0.0])
            .within(Scope::Team("core".into())),
        embedded("my answer", "scripted/1", vec![0.0, 1.0]),
    ];

    let placed = relevant(
        &facts,
        &[Scope::Personal],
        "answer",
        &both,
        Selection::top(10),
        |_| 0.0,
    );

    assert_eq!(placed.len(), 1);
    assert_eq!(placed[0].0.content, "my answer");
}

/// The content of each fact `relevant` places for the release question.
fn placed_for_release<'a>(
    facts: &'a [Fact],
    scorer: &dyn Scorer,
    selection: Selection,
) -> Vec<&'a str> {
    relevant(
        facts,
        &[Scope::Personal],
        "who reviews the schema migration in the release?",
        scorer,
        selection,
        |_| 0.0,
    )
    .into_iter()
    .map(|(fact, _)| fact.content.as_str())
    .collect()
}

#[test]
fn a_floor_leaves_out_an_unrelated_fact_and_keeps_the_related_ones() {
    let facts = vec![
        Fact::new("Priya reviews every schema migration", vec![], 0.8),
        Fact::new("standup moves to 9:30 next week", vec![], 0.9),
        Fact::new("the 0.12 release ships on Thursday", vec![], 0.8),
    ];

    let without = placed_for_release(&facts, &Overlap, Selection::top(3));
    let with = placed_for_release(&facts, &Overlap, Selection::top(3).floor(0.1));

    assert_eq!(
        without.last(),
        Some(&"standup moves to 9:30 next week"),
        "with no floor, it fills the last place"
    );
    assert_eq!(
        with,
        [
            "Priya reviews every schema migration",
            "the 0.12 release ships on Thursday"
        ]
    );
}

#[test]
fn a_floor_keeps_a_fact_related_by_meaning_alone() {
    let vector = Vector::new(Embedding::new("scripted/1", vec![1.0, 0.0]));
    let both = Weighted::new(vec![(&Overlap, 0.3), (&vector, 0.7)]);
    let facts = vec![
        embedded("Priya is out on Thursday", "scripted/1", vec![0.6, 0.8]),
        embedded(
            "Priya reviews every schema migration",
            "scripted/1",
            vec![0.9, 0.44],
        ),
        embedded(
            "the basil needs water every two days",
            "scripted/1",
            vec![0.3, 0.95],
        ),
    ];

    let placed = placed_for_release(&facts, &both, Selection::top(8).floor(0.3));

    // No word in common and a cosine of 0.6 scores 0.42. The basil shares
    // only "the", which Overlap leaves out, and with a cosine of 0.3
    // scores 0.21.
    assert_eq!(
        placed,
        [
            "Priya reviews every schema migration",
            "Priya is out on Thursday"
        ]
    );
    assert_eq!(
        placed_for_release(&facts, &both, Selection::top(8).floor(0.0)).len(),
        3,
        "a floor of zero places every fact"
    );
}

#[test]
fn a_deleted_fact_is_never_placed() {
    use fusion_cortex_engram::{Episode, Memory};

    let mut memory = Memory::new();
    let seen = memory.record(Episode::new("tests run with jest", Id::new()));
    let wrong = memory.assert_fact(Fact::new("tests run with jest", vec![seen], 0.9), None);
    let placed = |memory: &Memory| -> usize {
        relevant(
            memory.facts(),
            &[Scope::Personal],
            "how do tests run",
            &Overlap,
            Selection::top(10),
            |_| 0.0,
        )
        .len()
    };
    assert_eq!(placed(&memory), 1);

    memory.delete_fact(wrong);

    assert_eq!(placed(&memory), 0);
}
