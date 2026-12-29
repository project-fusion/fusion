//! What forgetting and superseding leave behind.

use fusion_cortex_core::Id;

use super::{held, record, trust::record_trusted};
use crate::{store::Store, Fact, Trust};

pub(super) async fn a_fact_another_episode_supports_outlives_forgetting_one(store: &dyn Store) {
    let trace = Id::new();
    let monday = record(store, "outlives: bun", trace).await;
    let tuesday = record(store, "outlives: bun again", trace).await;
    let fact = Fact::new("outlives: tests run with bun", vec![monday.id], 0.8);
    store.assert_fact(&fact, None).await.unwrap();
    assert!(store.add_source(fact.id, tuesday.id, None).await.unwrap());
    assert!(
        store.add_source(fact.id, tuesday.id, None).await.unwrap(),
        "a source added twice is held once"
    );
    assert!(!store.add_source(Id::new(), tuesday.id, None).await.unwrap());

    assert_eq!(store.forget_episode(monday.id).await.unwrap(), [monday.id]);
    let kept = held(store, fact.id).await.unwrap();
    assert_eq!(
        kept.derived_from,
        [tuesday.id],
        "the edge goes with the episode"
    );

    assert_eq!(
        store.forget_episode(Id::new()).await.unwrap(),
        Vec::<Id>::new()
    );
    assert_eq!(
        store.forget_episode(tuesday.id).await.unwrap(),
        [tuesday.id, fact.id],
        "the last source takes the fact with it"
    );
    assert!(held(store, fact.id).await.is_none());
    store.forget(trace).await.unwrap();
}

pub(super) async fn deleting_a_fact_restores_what_it_superseded(store: &dyn Store) {
    let trace = Id::new();
    let seen = record(store, "deleted: bun", trace).await;
    let wrong = record(store, "deleted: jest", trace).await;
    let old = Fact::new("deleted: tests run with bun", vec![seen.id], 0.8);
    let new = Fact::new("deleted: tests run with jest", vec![wrong.id], 0.9);
    store.assert_fact(&old, None).await.unwrap();
    store.assert_fact(&new, Some(old.id)).await.unwrap();

    assert!(store.delete_fact(new.id).await.unwrap());
    assert!(!store.delete_fact(new.id).await.unwrap());

    let current: Vec<Id> = store
        .current_facts()
        .await
        .unwrap()
        .into_iter()
        .map(|fact| fact.id)
        .collect();
    assert!(current.contains(&old.id) && !current.contains(&new.id));
    let pending: Vec<Id> = store
        .unconsolidated()
        .await
        .unwrap()
        .into_iter()
        .map(|episode| episode.id)
        .collect();
    assert!(
        !pending.contains(&wrong.id),
        "a pass does not distill a deleted fact again"
    );
    store.forget(trace).await.unwrap();
}

pub(super) async fn a_lineage_can_be_superseded_by_a_held_fact(store: &dyn Store) {
    let trace = Id::new();
    let seen = record(store, "linked", trace).await;
    let wrong = Fact::new("linked: jest", vec![seen.id], 0.6);
    let right = Fact::new("linked: bun", vec![seen.id], 0.8);
    store.assert_fact(&wrong, None).await.unwrap();
    store.assert_fact(&right, None).await.unwrap();

    assert!(store.supersede(wrong.id, right.id).await.unwrap());
    assert!(
        !store.supersede(right.id, wrong.id).await.unwrap(),
        "one lineage now"
    );
    assert!(!store.supersede(Id::new(), right.id).await.unwrap());

    let current: Vec<String> = store
        .current_facts()
        .await
        .unwrap()
        .into_iter()
        .map(|fact| fact.content)
        .filter(|content| content.starts_with("linked"))
        .collect();
    assert_eq!(current, ["linked: bun"]);
    let all = store.facts().await.unwrap();
    assert!(all
        .iter()
        .any(|fact| fact.id == wrong.id && fact.superseded_by == Some(right.id)));
    store.forget(trace).await.unwrap();
}

pub(super) async fn forgetting_a_trace_that_only_reinforced_a_fact_keeps_the_fact(
    store: &dyn Store,
) {
    let (taught, repeated) = (Id::new(), Id::new());
    let first = record(store, "kept: bun", taught).await;
    let again = record(store, "kept: bun again", repeated).await;
    let fact = Fact::new("kept: tests run with bun", vec![first.id], 0.8);
    store.assert_fact(&fact, None).await.unwrap();
    store.reinforce(fact.id, again.id).await.unwrap();

    let removed = store.forget(repeated).await.unwrap();

    assert_eq!(removed, [again.id], "only the episode goes");
    let kept = store
        .current_facts()
        .await
        .unwrap()
        .into_iter()
        .find(|held| held.id == fact.id)
        .unwrap();
    assert!(kept.reinforced_by.is_empty());
    store.forget(taught).await.unwrap();
}

pub(super) async fn superseding_mid_chain_leaves_one_current_fact(store: &dyn Store) {
    let trace = Id::new();
    let seen = record(store, "chain", trace).await;
    let first = Fact::new("chain a", vec![seen.id], 0.5);
    let second = Fact::new("chain b", vec![seen.id], 0.6);
    let third = Fact::new("chain c", vec![seen.id], 0.7);
    store.assert_fact(&first, None).await.unwrap();
    store.assert_fact(&second, Some(first.id)).await.unwrap();
    // A caller holding the first id supersedes again.
    store.assert_fact(&third, Some(first.id)).await.unwrap();

    let current: Vec<String> = store
        .current_facts()
        .await
        .unwrap()
        .into_iter()
        .map(|fact| fact.content)
        .filter(|content| content.starts_with("chain"))
        .collect();

    assert_eq!(current, ["chain c"]);
    store.forget(trace).await.unwrap();
}

pub(super) async fn a_long_lineage_keeps_one_head_and_forgetting_its_middle_repoints_past_it(
    store: &dyn Store,
) {
    let trace = Id::new();
    let mut episodes = Vec::new();
    let mut facts: Vec<Fact> = Vec::new();
    // Each fact supersedes by the first id, so every write walks the
    // whole lineage to its head.
    let pair = Id::new();
    for n in 0..24 {
        let from = if (12..14).contains(&n) { pair } else { trace };
        let episode = record(store, &format!("lineage {n}"), from).await;
        let fact = Fact::new(format!("lineage fact {n}"), vec![episode.id], 0.5);
        store
            .assert_fact(&fact, facts.first().map(|first| first.id))
            .await
            .unwrap();
        episodes.push(episode);
        facts.push(fact);
    }
    let current = |facts: Vec<Fact>| -> Vec<String> {
        facts
            .into_iter()
            .map(|fact| fact.content)
            .filter(|content| content.starts_with("lineage fact"))
            .collect()
    };
    assert_eq!(
        current(store.current_facts().await.unwrap()),
        ["lineage fact 23"]
    );

    store.forget_episode(episodes[10].id).await.unwrap();
    assert!(store.fact(facts[10].id).await.unwrap().is_none());
    assert_eq!(
        store
            .fact(facts[9].id)
            .await
            .unwrap()
            .unwrap()
            .superseded_by,
        Some(facts[11].id)
    );
    // Two facts in a row forgotten at once: the link skips both.
    store.forget(pair).await.unwrap();
    assert!(store.fact(facts[12].id).await.unwrap().is_none());
    assert_eq!(
        store
            .fact(facts[11].id)
            .await
            .unwrap()
            .unwrap()
            .superseded_by,
        Some(facts[14].id)
    );
    assert!(store.reinforce(facts[0].id, episodes[0].id).await.unwrap());
    assert_eq!(
        store
            .fact(facts[23].id)
            .await
            .unwrap()
            .unwrap()
            .reinforced_by,
        [episodes[0].id]
    );

    assert!(store.delete_fact(facts[23].id).await.unwrap());
    assert_eq!(
        current(store.current_facts().await.unwrap()),
        ["lineage fact 22"]
    );
    assert!(!store.delete_fact(facts[23].id).await.unwrap());
    store.forget(trace).await.unwrap();
}

pub(super) async fn reinforcing_adds_a_source_to_the_lineage_head(store: &dyn Store) {
    let trace = Id::new();
    let first = record(store, "reinforce", trace).await;
    let again = record(store, "reinforce again", trace).await;
    let old = Fact::new("reinforce a", vec![first.id], 0.5);
    let new = Fact::new("reinforce b", vec![first.id], 0.6);
    store.assert_fact(&old, None).await.unwrap();
    store.assert_fact(&new, Some(old.id)).await.unwrap();

    assert!(store.reinforce(old.id, again.id).await.unwrap());
    assert!(!store.reinforce(Id::new(), again.id).await.unwrap());

    let head = store
        .current_facts()
        .await
        .unwrap()
        .into_iter()
        .find(|fact| fact.id == new.id)
        .unwrap();
    assert_eq!(head.derived_from, [first.id]);
    assert_eq!(head.reinforced_by, [again.id]);
    assert!(head.updated_at >= new.updated_at);
    store.forget(trace).await.unwrap();
}

pub(super) async fn forgetting_a_trace_removes_its_episodes_and_the_facts_they_taught(
    store: &dyn Store,
) {
    let (monday, tuesday) = (Id::new(), Id::new());
    let kept = record(store, "forget bun", monday).await;
    let doomed = record(store, "forget jest", tuesday).await;
    let both = record(store, "forget both", tuesday).await;
    let old = Fact::new("forget: tests run with bun", vec![kept.id], 0.8);
    let wrong = Fact::new("forget: tests run with jest", vec![doomed.id], 0.9);
    let mixed = Fact::new("forget: the suite is slow", vec![kept.id, both.id], 0.7);
    store.assert_fact(&old, None).await.unwrap();
    store.assert_fact(&wrong, Some(old.id)).await.unwrap();
    store.assert_fact(&mixed, None).await.unwrap();

    let removed = store.forget(tuesday).await.unwrap();

    assert_eq!(removed, [doomed.id, both.id, wrong.id]);
    let current: Vec<Id> = store
        .current_facts()
        .await
        .unwrap()
        .into_iter()
        .map(|fact| fact.id)
        .collect();
    assert!(
        current.contains(&old.id),
        "what the forgotten fact replaced is current again"
    );
    assert!(
        current.contains(&mixed.id),
        "a fact another episode supports stays"
    );
    assert_eq!(held(store, mixed.id).await.unwrap().derived_from, [kept.id]);
    let episodes: Vec<Id> = store
        .episodes()
        .await
        .unwrap()
        .into_iter()
        .map(|episode| episode.id)
        .collect();
    assert!(episodes.contains(&kept.id) && !episodes.contains(&doomed.id));
    store.forget(monday).await.unwrap();
}

/// A source the store does not hold supports nothing: the last one it holds
/// takes the fact with it, forgotten by its trace or by itself.
pub(super) async fn a_fact_goes_with_the_last_source_the_store_holds(store: &dyn Store) {
    for whole in [true, false] {
        let (monday, tuesday) = (Id::new(), Id::new());
        let first = record_trusted(store, "last held: first", monday, Trust::Workspace).await;
        let second = record_trusted(store, "last held: second", tuesday, Trust::Workspace).await;
        let sources = vec![first.id, second.id, Id::new()];
        let fact = Fact::new("last held", sources, 0.9);
        store.assert_fact(&fact, None).await.unwrap();
        let forget = async |episode: Id, trace: Id| {
            if whole {
                store.forget(trace).await.unwrap()
            } else {
                store.forget_episode(episode).await.unwrap()
            }
        };

        assert_eq!(forget(first.id, monday).await, [first.id]);
        assert!(held(store, fact.id).await.is_some(), "the second holds it");

        assert_eq!(forget(second.id, tuesday).await, [second.id, fact.id]);
        assert!(held(store, fact.id).await.is_none());
    }
}

/// A fact asserted on sources the store never held rests on nothing that can
/// be forgotten, and stays as it was given until it is deleted.
pub(super) async fn a_fact_on_no_held_source_outlives_another_forgotten_trace(store: &dyn Store) {
    let trace = Id::new();
    let other = record_trusted(store, "never held: other", trace, Trust::Workspace).await;
    let fact = Fact::new("never held", vec![Id::new()], 0.9).trusted(Trust::Tool);
    store.assert_fact(&fact, None).await.unwrap();

    assert_eq!(store.forget(trace).await.unwrap(), [other.id]);

    assert_eq!(held(store, fact.id).await.unwrap().trust, Trust::Tool);
    assert!(store.delete_fact(fact.id).await.unwrap());
}
