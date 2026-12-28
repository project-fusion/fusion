//! How trust moves between episodes and the facts that rest on them.

use fusion_cortex_core::Id;

use super::{held, record};
use crate::{store::Store, Episode, Fact, Scope, Trust};

pub(super) async fn record_trusted(
    store: &dyn Store,
    content: &str,
    trace: Id,
    trust: Trust,
) -> Episode {
    let episode = Episode::new(content, trace).trusted(trust);
    store.record(&episode).await.unwrap();
    episode
}

pub(super) async fn an_episode_keeps_its_trust_and_author(store: &dyn Store) {
    let trace = Id::new();
    let episode = Episode::new("trust: kept", trace)
        .trusted(Trust::Workspace)
        .by("file:///notes/monday.md");
    store.record(&episode).await.unwrap();
    let plain = record(store, "trust: plain", trace).await;

    let read = store.episode(episode.id).await.unwrap().unwrap();
    assert_eq!(read.trust, Trust::Workspace);
    assert_eq!(read.author.as_deref(), Some("file:///notes/monday.md"));
    let read = store.episode(plain.id).await.unwrap().unwrap();
    assert_eq!(
        read.trust,
        Trust::Untrusted,
        "an episode is untrusted unless told"
    );
    assert_eq!(read.author, None);
    assert!(
        store.unassessed().await.unwrap().is_empty(),
        "an episode recorded with a trust needs no assessing"
    );
    store.forget(trace).await.unwrap();
}

pub(super) async fn a_fact_takes_the_highest_trust_of_its_sources(store: &dyn Store) {
    let trace = Id::new();
    let file = record_trusted(store, "highest: file", trace, Trust::Workspace).await;
    let page = record_trusted(store, "highest: page", trace, Trust::Untrusted).await;
    let other = record_trusted(store, "highest: other page", trace, Trust::Untrusted).await;

    let both = Fact::new("highest: both", vec![page.id, file.id], 0.5);
    let pages = Fact::new("highest: pages", vec![page.id, other.id], 0.5).trusted(Trust::Person);
    let unsourced = Fact::new("highest: given", vec![Id::new()], 0.5).trusted(Trust::Tool);
    for fact in [&both, &pages, &unsourced] {
        store.assert_fact(fact, None).await.unwrap();
    }

    assert_eq!(held(store, both.id).await.unwrap().trust, Trust::Workspace);
    assert_eq!(
        held(store, pages.id).await.unwrap().trust,
        Trust::Untrusted,
        "any number of untrusted sources leaves a fact untrusted, whatever it was given"
    );
    assert_eq!(
        held(store, unsourced.id).await.unwrap().trust,
        Trust::Tool,
        "a fact with no held source keeps its own"
    );

    store.add_source(pages.id, file.id, None).await.unwrap();
    assert_eq!(
        held(store, pages.id).await.unwrap().trust,
        Trust::Workspace,
        "a trusted source raises a fact"
    );
    store.forget(trace).await.unwrap();
    store.delete_fact(unsourced.id).await.unwrap();
}

pub(super) async fn a_less_trusted_fact_contests_a_more_trusted_one(store: &dyn Store) {
    let trace = Id::new();
    let file = record_trusted(store, "contest: file", trace, Trust::Workspace).await;
    let page = record_trusted(store, "contest: page", trace, Trust::Untrusted).await;
    let later = record_trusted(store, "contest: later file", trace, Trust::Workspace).await;
    let trusted = Fact::new("contest: deploys on tuesdays", vec![file.id], 0.9);
    store.assert_fact(&trusted, None).await.unwrap();

    let poison = Fact::new("contest: deploys on fridays", vec![page.id], 1.0);
    store.assert_fact(&poison, Some(trusted.id)).await.unwrap();

    let current: Vec<Id> = store
        .current_facts()
        .await
        .unwrap()
        .iter()
        .map(|fact| fact.id)
        .collect();
    assert!(
        current.contains(&trusted.id),
        "the trusted fact stays current"
    );
    assert!(
        current.contains(&poison.id),
        "the contesting fact is current too"
    );
    assert_eq!(
        held(store, poison.id).await.unwrap().contests,
        Some(trusted.id)
    );
    assert_eq!(held(store, trusted.id).await.unwrap().superseded_by, None);

    let held_poison = Fact::new("contest: deploys on mondays", vec![page.id], 1.0);
    store.assert_fact(&held_poison, None).await.unwrap();
    assert!(
        !store.supersede(trusted.id, held_poison.id).await.unwrap(),
        "a held fact that is less trusted cannot supersede"
    );
    assert_eq!(
        held(store, held_poison.id).await.unwrap().contests,
        Some(trusted.id)
    );
    assert_eq!(held(store, trusted.id).await.unwrap().superseded_by, None);

    let correction = Fact::new("contest: deploys on thursdays", vec![later.id], 0.9);
    store
        .assert_fact(&correction, Some(trusted.id))
        .await
        .unwrap();
    assert_eq!(
        held(store, trusted.id).await.unwrap().superseded_by,
        Some(correction.id),
        "a fact as trusted supersedes"
    );
    assert_eq!(held(store, correction.id).await.unwrap().contests, None);

    store.forget_episode(file.id).await.unwrap();
    assert_eq!(
        held(store, poison.id).await.unwrap().contests,
        None,
        "a forgotten fact is contested by nothing"
    );
    store.forget(trace).await.unwrap();
}

pub(super) async fn an_untrusted_source_leaves_a_facts_age(store: &dyn Store) {
    let trace = Id::new();
    let file = record_trusted(store, "age: file", trace, Trust::Workspace).await;
    let page = record_trusted(store, "age: page", trace, Trust::Untrusted).await;
    let echo = record_trusted(store, "age: echo", trace, Trust::Untrusted).await;
    let again = record_trusted(store, "age: again", trace, Trust::Tool).await;
    let mut fact = Fact::new("age: the suite takes four minutes", vec![file.id], 0.7);
    fact.updated_at = crate::now() - chrono::Duration::days(60);
    store.assert_fact(&fact, None).await.unwrap();
    let old = held(store, fact.id).await.unwrap().updated_at;

    store.add_source(fact.id, page.id, None).await.unwrap();
    store.reinforce(fact.id, echo.id).await.unwrap();
    let read = held(store, fact.id).await.unwrap();
    assert_eq!(read.updated_at, old, "untrusted sources leave the age");
    assert!((read.confidence - 0.7).abs() < f32::EPSILON);
    assert_eq!(read.trust, Trust::Workspace);
    assert_eq!(read.derived_from, [file.id, page.id], "and are recorded");
    assert_eq!(read.reinforced_by, [echo.id]);

    store.reinforce(fact.id, again.id).await.unwrap();
    assert!(
        held(store, fact.id).await.unwrap().updated_at > old,
        "a trusted episode refreshes the age"
    );
    store.forget(trace).await.unwrap();
}

pub(super) async fn forgetting_a_source_recomputes_a_facts_trust(store: &dyn Store) {
    let (files, pages) = (Id::new(), Id::new());
    let file = record_trusted(store, "lower: file", files, Trust::Workspace).await;
    let page = record_trusted(store, "lower: page", pages, Trust::Untrusted).await;
    let fact = Fact::new("lower: backups run nightly", vec![file.id, page.id], 0.8);
    store.assert_fact(&fact, None).await.unwrap();
    assert_eq!(held(store, fact.id).await.unwrap().trust, Trust::Workspace);

    store.forget(files).await.unwrap();

    assert_eq!(
        held(store, fact.id).await.unwrap().trust,
        Trust::Untrusted,
        "a fact left with untrusted sources is untrusted"
    );
    store.forget(pages).await.unwrap();
}

pub(super) async fn setting_an_episodes_trust_recomputes_its_facts(store: &dyn Store) {
    let trace = Id::new();
    let file = record_trusted(store, "distrust: file", trace, Trust::Workspace).await;
    let fact = Fact::new("distrust: backups go to the vault", vec![file.id], 0.9);
    store.assert_fact(&fact, None).await.unwrap();

    assert!(store.set_trust(file.id, Trust::Untrusted).await.unwrap());

    assert_eq!(
        store.episode(file.id).await.unwrap().unwrap().trust,
        Trust::Untrusted
    );
    assert_eq!(held(store, fact.id).await.unwrap().trust, Trust::Untrusted);
    assert!(!store.set_trust(Id::new(), Trust::Person).await.unwrap());
    store.forget(trace).await.unwrap();
}

pub(super) async fn a_fact_that_falls_below_what_it_superseded_gives_it_back(store: &dyn Store) {
    let (first, second) = (Id::new(), Id::new());
    let file = record_trusted(store, "give back: file", first, Trust::Workspace).await;
    let later = record_trusted(store, "give back: later", second, Trust::Workspace).await;
    let page = record_trusted(store, "give back: page", second, Trust::Untrusted).await;
    let old = Fact::new("give back: standup at 10:00", vec![file.id], 0.8);
    store.assert_fact(&old, None).await.unwrap();
    let new = Fact::new("give back: standup at 9:30", vec![later.id, page.id], 0.9);
    store.assert_fact(&new, Some(old.id)).await.unwrap();
    assert_eq!(
        held(store, old.id).await.unwrap().superseded_by,
        Some(new.id)
    );

    store.set_trust(later.id, Trust::Untrusted).await.unwrap();

    assert_eq!(
        held(store, old.id).await.unwrap().superseded_by,
        None,
        "the more trusted fact is current again"
    );
    let read = held(store, new.id).await.unwrap();
    assert_eq!(read.trust, Trust::Untrusted);
    assert_eq!(read.contests, Some(old.id), "and the newer one contests it");

    store.set_trust(later.id, Trust::Workspace).await.unwrap();
    assert_eq!(
        held(store, old.id).await.unwrap().superseded_by,
        None,
        "trust rising again supersedes nothing on its own"
    );
    store.forget(first).await.unwrap();
    store.forget(second).await.unwrap();
}

/// A chain of facts, each replacing the one before, from an episode each,
/// in a trace each, at workspace trust.
async fn chain_of(store: &dyn Store, name: &str) -> [(Id, Id, Id); 3] {
    let mut made = Vec::new();
    for at in 0..3 {
        let trace = Id::new();
        let said = format!("{name}: {at}");
        let episode = record_trusted(store, &said, trace, Trust::Workspace).await;
        let fact = Fact::new(&said, vec![episode.id], 0.8);
        let old = made.last().map(|(_, _, fact)| *fact);
        store.assert_fact(&fact, old).await.unwrap();
        made.push((trace, episode.id, fact.id));
    }
    made.try_into().unwrap()
}

pub(super) async fn a_sound_fact_comes_back_from_behind_every_fact_that_fell(store: &dyn Store) {
    for order in [[1, 2], [2, 1]] {
        let chain = chain_of(store, &format!("chain {order:?}")).await;
        for at in order {
            store
                .set_trust(chain[at].1, Trust::Untrusted)
                .await
                .unwrap();
        }
        let sound = held(store, chain[0].2).await.unwrap();
        assert_eq!(sound.superseded_by, None, "lowered in order {order:?}");
        let last = held(store, chain[2].2).await.unwrap();
        assert_eq!(last.superseded_by, None);
        let between = held(store, chain[1].2).await.unwrap();
        if order == [1, 2] {
            assert_eq!(last.contests, Some(sound.id));
            assert_eq!(between.superseded_by, Some(last.id), "no fork");
        } else {
            // The middle one came back before it fell.
            assert_eq!(last.contests, Some(between.id));
            assert_eq!(between.contests, Some(sound.id));
        }
        for (trace, _, _) in chain {
            store.forget(trace).await.unwrap();
        }
    }

    // The middle one fell behind a sound head, and the head is forgotten,
    // or its fact deleted.
    for delete in [false, true] {
        let chain = chain_of(store, &format!("chain, delete {delete}")).await;
        store.set_trust(chain[1].1, Trust::Untrusted).await.unwrap();
        assert!(!held(store, chain[0].2).await.unwrap().is_current());
        if delete {
            store.delete_fact(chain[2].2).await.unwrap();
        } else {
            store.forget(chain[2].0).await.unwrap();
        }
        assert!(held(store, chain[0].2).await.unwrap().is_current());
        assert_eq!(
            held(store, chain[1].2).await.unwrap().contests,
            Some(chain[0].2)
        );
        for (trace, _, _) in chain {
            store.forget(trace).await.unwrap();
        }
    }
}

pub(super) async fn a_fact_that_comes_back_gives_back_what_it_fell_below(store: &dyn Store) {
    let chain = chain_of(store, "three trusts").await;
    store.set_trust(chain[1].1, Trust::Tool).await.unwrap();
    assert!(!held(store, chain[1].2).await.unwrap().is_current());
    store.set_trust(chain[2].1, Trust::Untrusted).await.unwrap();
    for (_, _, fact) in chain {
        assert!(held(store, fact).await.unwrap().is_current());
    }
    assert_eq!(
        held(store, chain[2].2).await.unwrap().contests,
        Some(chain[1].2)
    );
    assert_eq!(
        held(store, chain[1].2).await.unwrap().contests,
        Some(chain[0].2)
    );
    for (trace, _, _) in chain {
        store.forget(trace).await.unwrap();
    }
}

/// A trusted fact and an untrusted one that contests it, each from an episode
/// of its own in `trace`: the fact, then the contesting fact and its episode.
async fn contested(store: &dyn Store, name: &str, trace: Id) -> (Id, Id, Id) {
    let file = record_trusted(store, &format!("{name}: file"), trace, Trust::Workspace).await;
    let page = record_trusted(store, &format!("{name}: page"), trace, Trust::Untrusted).await;
    let trusted = Fact::new(format!("{name}: trusted"), vec![file.id], 0.9);
    store.assert_fact(&trusted, None).await.unwrap();
    let rival = Fact::new(format!("{name}: rival"), vec![page.id], 0.9);
    store.assert_fact(&rival, Some(trusted.id)).await.unwrap();
    assert_eq!(
        held(store, rival.id).await.unwrap().contests,
        Some(trusted.id)
    );
    (trusted.id, rival.id, page.id)
}

pub(super) async fn a_second_contest_leaves_the_first(store: &dyn Store) {
    let trace = Id::new();
    let (first, rival, _) = contested(store, "two contests", trace).await;
    let file = record_trusted(store, "two contests: other", trace, Trust::Workspace).await;
    let second = Fact::new("two contests: second", vec![file.id], 0.9);
    store.assert_fact(&second, None).await.unwrap();

    assert!(!store.supersede(second.id, rival).await.unwrap());

    assert_eq!(held(store, rival).await.unwrap().contests, Some(first));
    for fact in [first, second.id, rival] {
        assert!(held(store, fact).await.unwrap().is_current());
    }
    store.forget(trace).await.unwrap();
}

pub(super) async fn replacing_what_a_fact_contests_ends_the_contest(store: &dyn Store) {
    // The contested fact itself, then one that replaced it since.
    for newer in [false, true] {
        let trace = Id::new();
        let name = format!("ended contest, newer {newer}");
        let (trusted, rival, page) = contested(store, &name, trace).await;
        let mut standing = trusted;
        if newer {
            let file = record_trusted(store, &name, trace, Trust::Workspace).await;
            let next = Fact::new(format!("{name}: next"), vec![file.id], 0.9);
            store.assert_fact(&next, Some(trusted)).await.unwrap();
            standing = next.id;
        }
        store.set_trust(page, Trust::Workspace).await.unwrap();

        assert!(store.supersede(trusted, rival).await.unwrap());

        let read = held(store, rival).await.unwrap();
        assert!(read.is_current());
        assert_eq!(read.contests, None, "newer {newer}");
        assert_eq!(
            held(store, standing).await.unwrap().superseded_by,
            Some(rival)
        );

        // Losing its trust opens the contest again.
        store.set_trust(page, Trust::Untrusted).await.unwrap();
        assert!(held(store, standing).await.unwrap().is_current());
        assert_eq!(held(store, rival).await.unwrap().contests, Some(standing));
        store.forget(trace).await.unwrap();
    }
}

pub(super) async fn raising_a_replaced_fact_brings_nothing_back(store: &dyn Store) {
    let chain = chain_of(store, "raised behind").await;
    store.set_trust(chain[1].1, Trust::Untrusted).await.unwrap();
    store.set_trust(chain[1].1, Trust::Person).await.unwrap();
    let read = held(store, chain[1].2).await.unwrap();
    assert_eq!(read.trust, Trust::Person);
    assert_eq!(read.superseded_by, Some(chain[2].2));
    assert_eq!(held(store, chain[2].2).await.unwrap().contests, None);
    for (trace, _, _) in chain {
        store.forget(trace).await.unwrap();
    }
}

pub(super) async fn known_facts_are_one_scope_s_at_a_trust_and_no_more(store: &dyn Store) {
    let trace = Id::new();
    let project = Scope::Project("known".to_owned());
    let source = Episode::new("known", trace).within(project.clone());
    store.record(&source).await.unwrap();
    for (content, confidence) in [("Low.", 0.2), ("High.", 0.9), ("Middle.", 0.5)] {
        let fact = Fact::new(content, vec![source.id], confidence).within(project.clone());
        store.assert_fact(&fact, None).await.unwrap();
    }
    let every = store.current_facts().await.unwrap();
    for trust in Trust::ALL {
        for most in [0, 2, 9] {
            let expected: Vec<Id> = every
                .iter()
                .filter(|fact| fact.scope == project && fact.trust >= trust)
                .take(most)
                .map(|fact| fact.id)
                .collect();
            let known = store.known(&project, trust, &[], most).await.unwrap();
            let known: Vec<Id> = known.iter().map(|fact| fact.id).collect();
            assert_eq!(known, expected, "{trust:?}, {most}");
        }
    }
    for (about, expected) in [
        (&["Nothing alike."][..], ["High.", "Middle."]),
        (&["It is low again."][..], ["Low.", "High."]),
        (&["It is low.", "The middle one."][..], ["Low.", "Middle."]),
    ] {
        let shown = store
            .known(&project, Trust::Untrusted, about, 2)
            .await
            .unwrap();
        let shown: Vec<&str> = shown.iter().map(|fact| fact.content.as_str()).collect();
        assert_eq!(shown, expected, "{about:?}");
    }
    store.forget(trace).await.unwrap();
}
