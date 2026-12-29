mod forgetting;
mod graphs;
mod trust;
mod vectors;

use fusion_cortex_core::{embed::Embedding, Id};

use super::{Derived, Store};
use crate::{Episode, Fact, Scope, Trust};

use forgetting::{
    a_fact_another_episode_supports_outlives_forgetting_one,
    a_fact_goes_with_the_last_source_the_store_holds,
    a_fact_on_no_held_source_outlives_another_forgotten_trace,
    a_lineage_can_be_superseded_by_a_held_fact,
    a_long_lineage_keeps_one_head_and_forgetting_its_middle_repoints_past_it,
    deleting_a_fact_restores_what_it_superseded,
    forgetting_a_trace_removes_its_episodes_and_the_facts_they_taught,
    forgetting_a_trace_that_only_reinforced_a_fact_keeps_the_fact,
    reinforcing_adds_a_source_to_the_lineage_head, superseding_mid_chain_leaves_one_current_fact,
};
use graphs::{
    a_forgotten_fact_leaves_the_graph_with_its_edges, a_graph_holds_only_what_its_reader_may_read,
    a_replaced_contester_contests_nothing,
};
use trust::{
    a_fact_takes_the_highest_trust_of_its_sources,
    a_fact_that_comes_back_gives_back_what_it_fell_below,
    a_fact_that_falls_below_what_it_superseded_gives_it_back,
    a_less_trusted_fact_contests_a_more_trusted_one, a_second_contest_leaves_the_first,
    a_sound_fact_comes_back_from_behind_every_fact_that_fell,
    an_episode_keeps_its_trust_and_author, an_untrusted_source_leaves_a_facts_age,
    forgetting_a_source_recomputes_a_facts_trust,
    known_facts_are_one_scope_s_at_a_trust_and_no_more,
    raising_a_replaced_fact_brings_nothing_back, record_trusted,
    replacing_what_a_fact_contests_ends_the_contest,
    setting_an_episodes_trust_recomputes_its_facts,
};
use vectors::{
    a_fact_round_trips_with_its_embedding, a_new_embedding_replaces_another_models,
    a_paraphrase_finds_its_fact_over_one_that_shares_its_words,
    a_vector_that_cannot_be_compared_is_refused, another_models_vectors_are_never_compared,
    nearest_reads_only_current_facts_in_the_callers_scopes,
};

pub(crate) async fn run(store: &dyn Store) {
    an_episode_keeps_its_trust_and_author(store).await;
    a_fact_takes_the_highest_trust_of_its_sources(store).await;
    a_derived_fact_needs_every_episode_it_was_read_from(store).await;
    a_less_trusted_fact_contests_a_more_trusted_one(store).await;
    a_second_contest_leaves_the_first(store).await;
    replacing_what_a_fact_contests_ends_the_contest(store).await;
    an_untrusted_source_leaves_a_facts_age(store).await;
    forgetting_a_source_recomputes_a_facts_trust(store).await;
    setting_an_episodes_trust_recomputes_its_facts(store).await;
    a_fact_that_falls_below_what_it_superseded_gives_it_back(store).await;
    a_sound_fact_comes_back_from_behind_every_fact_that_fell(store).await;
    a_fact_that_comes_back_gives_back_what_it_fell_below(store).await;
    raising_a_replaced_fact_brings_nothing_back(store).await;
    an_episode_waits_for_consolidation_until_a_fact_derives_from_it(store).await;
    an_episode_is_recorded_once(store).await;
    superseding_mid_chain_leaves_one_current_fact(store).await;
    a_long_lineage_keeps_one_head_and_forgetting_its_middle_repoints_past_it(store).await;
    reinforcing_adds_a_source_to_the_lineage_head(store).await;
    current_facts_are_most_confident_first(store).await;
    known_facts_are_one_scope_s_at_a_trust_and_no_more(store).await;
    forgetting_a_trace_removes_its_episodes_and_the_facts_they_taught(store).await;
    a_fact_round_trips_with_its_embedding(store).await;
    a_fact_is_asserted_once(store).await;
    a_lineage_can_be_superseded_by_a_held_fact(store).await;
    forgetting_a_trace_that_only_reinforced_a_fact_keeps_the_fact(store).await;
    a_fact_another_episode_supports_outlives_forgetting_one(store).await;
    a_fact_takes_the_narrowest_scope_of_its_sources(store).await;
    adding_a_source_narrows_the_scope_and_moves_the_node(store).await;
    an_episode_a_pass_read_is_no_longer_pending(store).await;
    deleting_a_fact_restores_what_it_superseded(store).await;
    a_paraphrase_finds_its_fact_over_one_that_shares_its_words(store).await;
    nearest_reads_only_current_facts_in_the_callers_scopes(store).await;
    another_models_vectors_are_never_compared(store).await;
    a_new_embedding_replaces_another_models(store).await;
    a_vector_that_cannot_be_compared_is_refused(store).await;
    a_fact_and_an_episode_read_by_their_id(store).await;
    a_graph_holds_only_what_its_reader_may_read(store).await;
    a_forgotten_fact_leaves_the_graph_with_its_edges(store).await;
    a_replaced_contester_contests_nothing(store).await;
    a_fact_goes_with_the_last_source_the_store_holds(store).await;
    a_fact_on_no_held_source_outlives_another_forgotten_trace(store).await;
}

async fn a_fact_takes_the_narrowest_scope_of_its_sources(store: &dyn Store) {
    let trace = Id::new();
    let core = Scope::Team("core".into());
    let team = record_within(store, "narrowest: team", trace, core.clone()).await;
    let everyone = record_within(store, "narrowest: all", trace, Scope::Organization).await;
    let web = record_within(store, "narrowest: web", trace, Scope::Team("web".into())).await;
    assert_eq!(
        store
            .episodes()
            .await
            .unwrap()
            .into_iter()
            .find(|episode| episode.id == team.id)
            .unwrap()
            .scope,
        core,
        "an episode keeps the scope it was recorded with"
    );

    let shared =
        Fact::new("narrowest: shared", vec![team.id, everyone.id], 0.5).within(Scope::Organization);
    let mixed = Fact::new("narrowest: mixed", vec![team.id, web.id], 0.5);
    let unsourced = Fact::new("narrowest: given", vec![Id::new()], 0.5).within(Scope::Organization);
    for fact in [&shared, &mixed, &unsourced] {
        store.assert_fact(fact, None).await.unwrap();
    }

    assert_eq!(held(store, shared.id).await.unwrap().scope, core);
    assert_eq!(
        held(store, mixed.id).await.unwrap().scope,
        Scope::Personal,
        "two teams make a fact personal"
    );
    assert_eq!(
        held(store, unsourced.id).await.unwrap().scope,
        Scope::Organization,
        "a fact with no held source keeps its own"
    );
    store.forget(trace).await.unwrap();
    store.delete_fact(unsourced.id).await.unwrap();
}

/// An episode recorded in `scope` at `trust`, by `author`.
async fn said(store: &dyn Store, content: &str, trace: Id, scope: &Scope, trust: Trust) -> Episode {
    let episode = Episode::new(content, trace)
        .within(scope.clone())
        .trusted(trust)
        .by("person:dana");
    store.record(&episode).await.unwrap();
    episode
}

/// Forgetting an episode while a model reads it leaves nothing of it.
async fn a_derived_fact_needs_every_episode_it_was_read_from(store: &dyn Store) {
    let trace = Id::new();
    let kept = record_trusted(store, "derived: kept", trace, Trust::Workspace).await;
    let gone = record_trusted(store, "derived: gone", trace, Trust::Workspace).await;
    let fact = Fact::new("derived: from the kept one", vec![kept.id], 0.5);
    let written = store.derive_fact(&fact, None, &[kept.id, gone.id]).await;
    assert_eq!(written.unwrap(), Derived::Written);
    store.forget_episode(gone.id).await.unwrap();

    for sources in [vec![gone.id], vec![kept.id, gone.id]] {
        let late = Fact::new("derived: too late", sources, 0.5);
        let written = store.derive_fact(&late, Some(fact.id), &[]).await;
        assert_eq!(written.unwrap(), Derived::Gone);
        assert!(held(store, late.id).await.is_none());
    }
    // It names only the episode still held, and was read beside the other.
    let beside = Fact::new("derived: beside", vec![kept.id], 0.5);
    let read = [kept.id, gone.id];
    let written = store.derive_fact(&beside, None, &read).await;
    assert_eq!(written.unwrap(), Derived::Gone);
    let written = store.derive_source(fact.id, gone.id, None, &[]).await;
    assert_eq!(written.unwrap(), Derived::Gone);
    let written = store.derive_source(fact.id, kept.id, None, &read).await;
    assert_eq!(written.unwrap(), Derived::Gone);
    let fact = held(store, fact.id).await.unwrap();
    assert_eq!(fact.derived_from, [kept.id]);
    assert_eq!(fact.superseded_by, None);
    // A fact that replaced it since takes nothing from an episode that
    // never said it.
    let other = record_trusted(store, "derived: other", trace, Trust::Untrusted).await;
    let next = Fact::new("derived: replaced it", vec![kept.id], 0.5);
    store.assert_fact(&next, Some(fact.id)).await.unwrap();
    let written = store
        .derive_source(fact.id, other.id, None, &[other.id])
        .await;
    assert_eq!(written.unwrap(), Derived::Replaced);
    assert_eq!(held(store, next.id).await.unwrap().derived_from, [kept.id]);
    store.forget_episode(kept.id).await.unwrap();
    assert!(held(store, fact.id).await.is_none());
}

async fn adding_a_source_narrows_the_scope_and_moves_the_node(store: &dyn Store) {
    let trace = Id::new();
    let everyone = record_within(store, "narrows: all", trace, Scope::Organization).await;
    let checkout = Scope::Project("checkout".into());
    let project = record_within(store, "narrows: project", trace, checkout.clone()).await;
    let mut fact = Fact::new("narrows: the suite is slow", vec![everyone.id], 0.5);
    let first = Id::new();
    fact.node = Some(first);
    store.assert_fact(&fact, None).await.unwrap();
    assert_eq!(
        held(store, fact.id).await.unwrap().scope,
        Scope::Organization
    );

    let second = Id::new();
    store
        .add_source(fact.id, project.id, Some(second))
        .await
        .unwrap();

    let read = held(store, fact.id).await.unwrap();
    assert_eq!(read.scope, checkout);
    assert_eq!(read.node, Some(second));
    assert_eq!(read.derived_from, [everyone.id, project.id]);
    store.forget_episode(project.id).await.unwrap();
    assert_eq!(
        held(store, fact.id).await.unwrap().scope,
        checkout,
        "forgetting a source never widens a fact"
    );
    store.forget(trace).await.unwrap();
}

async fn an_episode_a_pass_read_is_no_longer_pending(store: &dyn Store) {
    let trace = Id::new();
    let read = record(store, "pending: read", trace).await;
    let unread = record(store, "pending: unread", trace).await;

    store
        .mark_consolidated(&[read.id, Id::new()])
        .await
        .unwrap();

    let pending: Vec<Id> = store
        .unconsolidated()
        .await
        .unwrap()
        .into_iter()
        .map(|episode| episode.id)
        .collect();
    assert!(pending.contains(&unread.id));
    assert!(!pending.contains(&read.id));
    store.forget(trace).await.unwrap();
}

async fn held(store: &dyn Store, fact: Id) -> Option<Fact> {
    store
        .facts()
        .await
        .unwrap()
        .into_iter()
        .find(|held| held.id == fact)
}

async fn a_fact_and_an_episode_read_by_their_id(store: &dyn Store) {
    let trace = Id::new();
    let first = record(store, "read by id a", trace).await;
    let second = record(store, "read by id b", trace).await;
    let mut fact = Fact::new("read by id", vec![first.id], 0.7);
    fact.embedding = Some(Embedding::new("model", vec![1.0, 0.0]));
    store.assert_fact(&fact, None).await.unwrap();
    store.reinforce(fact.id, second.id).await.unwrap();
    let newer = Fact::new("read by id, newer", vec![second.id], 0.9);
    store.assert_fact(&newer, Some(fact.id)).await.unwrap();

    let current = store.fact(newer.id).await.unwrap();
    assert!(current.is_some());
    assert_eq!(current, held(store, newer.id).await);
    let old = store.fact(fact.id).await.unwrap().unwrap();
    assert_eq!(Some(&old), held(store, fact.id).await.as_ref());
    assert_eq!(old.superseded_by, Some(newer.id));
    assert!(old.embedding.is_some());
    assert_eq!(old.reinforced_by, vec![second.id]);
    assert_eq!(store.episode(first.id).await.unwrap(), Some(first.clone()));
    assert_eq!(store.episode(second.id).await.unwrap(), Some(second));
    assert_eq!(store.fact(Id::new()).await.unwrap(), None);
    assert_eq!(store.episode(Id::new()).await.unwrap(), None);

    store.forget(trace).await.unwrap();
    assert_eq!(store.fact(fact.id).await.unwrap(), None);
    assert_eq!(store.fact(newer.id).await.unwrap(), None);
    assert_eq!(store.episode(first.id).await.unwrap(), None);
}

async fn record_within(store: &dyn Store, content: &str, trace: Id, scope: Scope) -> Episode {
    let episode = Episode::new(content, trace).within(scope);
    store.record(&episode).await.unwrap();
    episode
}

async fn a_fact_is_asserted_once(store: &dyn Store) {
    let trace = Id::new();
    let seen = record(store, "asserted once", trace).await;
    let fact = Fact::new("asserted once", vec![seen.id], 0.5);
    store.assert_fact(&fact, None).await.unwrap();

    assert!(store.assert_fact(&fact, None).await.is_err());
    store.forget(trace).await.unwrap();
}

async fn record(store: &dyn Store, content: &str, trace: Id) -> Episode {
    let episode = Episode::new(content, trace).at(Id::new());
    store.record(&episode).await.unwrap();
    episode
}

async fn an_episode_waits_for_consolidation_until_a_fact_derives_from_it(store: &dyn Store) {
    let trace = Id::new();
    let first = record(store, "waits a", trace).await;
    let second = record(store, "waits b", trace).await;
    store
        .assert_fact(&Fact::new("waits a", vec![first.id], 0.8), None)
        .await
        .unwrap();

    let pending: Vec<Id> = store
        .unconsolidated()
        .await
        .unwrap()
        .into_iter()
        .map(|episode| episode.id)
        .collect();

    assert!(pending.contains(&second.id));
    assert!(!pending.contains(&first.id));
    let held = store.episodes().await.unwrap();
    let read = held.iter().find(|episode| episode.id == first.id).unwrap();
    assert_eq!(*read, first, "an episode reads back as it was recorded");
    store.forget(trace).await.unwrap();
}

async fn an_episode_is_recorded_once(store: &dyn Store) {
    let trace = Id::new();
    let episode = record(store, "once", trace).await;

    assert!(store.record(&episode).await.is_err());
    store.forget(trace).await.unwrap();
}

async fn current_facts_are_most_confident_first(store: &dyn Store) {
    let trace = Id::new();
    let seen = record(store, "order", trace).await;
    for (content, confidence) in [
        ("order low", 0.2),
        ("order high", 0.9),
        ("order also low", 0.2),
    ] {
        store
            .assert_fact(&Fact::new(content, vec![seen.id], confidence), None)
            .await
            .unwrap();
    }

    let current: Vec<String> = store
        .current_facts()
        .await
        .unwrap()
        .into_iter()
        .map(|fact| fact.content)
        .filter(|content| content.starts_with("order"))
        .collect();

    assert_eq!(current, ["order high", "order low", "order also low"]);
    store.forget(trace).await.unwrap();
}
