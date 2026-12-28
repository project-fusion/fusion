//! How facts are found by their embeddings.

use fusion_cortex_core::{embed::Embedding, Id};

use super::{held, record, record_within};
use crate::{store::Store, Fact, Scope};

/// The vectors a scripted model gives the facts and questions below. The
/// question about release notes shares no word with the fact that answers
/// it, and shares four with the distractor.
fn scripted() -> fusion_cortex_core::embed::Scripted {
    fusion_cortex_core::embed::Scripted::new("scripted/1", 4)
        .with("Dana owns the release notes", vec![0.9, 0.1, 0.0, 0.1])
        .with(
            "each version changed what the docs site looks like",
            vec![0.1, 0.9, 0.3, 0.0],
        )
        .with("the suite runs nightly", vec![0.0, 0.2, 0.9, 0.1])
        .with("scoped: organization", vec![0.2, 0.2, 0.2, 0.9])
        .with("scoped: site", vec![0.3, 0.1, 0.2, 0.8])
        .with("scoped: web", vec![0.1, 0.3, 0.1, 0.9])
        .with(
            "who writes up what changed in each version?",
            vec![0.8, 0.3, 0.1, 0.0],
        )
}

async fn embedded(text: &str) -> Embedding {
    use fusion_cortex_core::embed::{Embedder, Purpose};
    scripted().embed_one(text, Purpose::Document).await.unwrap()
}

async fn assert_embedded(store: &dyn Store, fact: &mut Fact) {
    fact.embedding = Some(embedded(&fact.content).await);
    store.assert_fact(fact, None).await.unwrap();
}

pub(super) async fn a_paraphrase_finds_its_fact_over_one_that_shares_its_words(store: &dyn Store) {
    use fusion_cortex_core::embed::{Embedder, Purpose};
    let trace = Id::new();
    let seen = record(store, "paraphrase", trace).await;
    let mut owner = Fact::new("Dana owns the release notes", vec![seen.id], 0.8);
    let mut distractor = Fact::new(
        "each version changed what the docs site looks like",
        vec![seen.id],
        0.8,
    );
    let mut nightly = Fact::new("the suite runs nightly", vec![seen.id], 0.8);
    for fact in [&mut owner, &mut distractor, &mut nightly] {
        assert_embedded(store, fact).await;
    }
    let question = scripted()
        .embed_one(
            "who writes up what changed in each version?",
            Purpose::Query,
        )
        .await
        .unwrap();

    let near = store
        .nearest(&question, &[Scope::Personal], 2)
        .await
        .unwrap();

    let found: Vec<Id> = near.iter().map(|(fact, _)| fact.id).collect();
    assert_eq!(found, [owner.id, distractor.id], "{near:?}");
    let expected = question.cosine(owner.embedding.as_ref().unwrap()).unwrap();
    assert!((near[0].1 - expected).abs() < 1e-4, "{near:?}");
    assert!(near[0].1 > near[1].1);
    assert_eq!(
        near[0].0,
        held(store, owner.id).await.unwrap(),
        "the whole fact"
    );
    store.forget(trace).await.unwrap();
}

pub(super) async fn nearest_reads_only_current_facts_in_the_callers_scopes(store: &dyn Store) {
    let trace = Id::new();
    let core = Scope::Team("core".into());
    let personal = record(store, "scoped: mine", trace).await;
    let team = record_within(store, "scoped: core", trace, core.clone()).await;
    let mut old = Fact::new("Dana owns the release notes", vec![personal.id], 0.8);
    assert_embedded(store, &mut old).await;
    let mut new = Fact::new("the suite runs nightly", vec![personal.id], 0.8);
    new.embedding = Some(embedded("the suite runs nightly").await);
    store.assert_fact(&new, Some(old.id)).await.unwrap();
    let mut theirs = Fact::new(
        "each version changed what the docs site looks like",
        vec![team.id],
        0.8,
    );
    assert_embedded(store, &mut theirs).await;
    let question = embedded("Dana owns the release notes").await;

    let mine: Vec<Id> = store
        .nearest(&question, &[Scope::Personal], 10)
        .await
        .unwrap()
        .into_iter()
        .map(|(fact, _)| fact.id)
        .collect();
    assert_eq!(mine, [new.id], "neither a superseded fact nor a team's");
    let both = store
        .nearest(&question, &[Scope::Personal, core.clone()], 10)
        .await
        .unwrap();
    assert_eq!(both.len(), 2);
    // Every kind of scope, and a team of the same kind but another name.
    let web = Scope::Team("web".into());
    let site = Scope::Project("site".into());
    let mut kept = Vec::new();
    for (content, scope) in [
        ("scoped: organization", Scope::Organization),
        ("scoped: site", site.clone()),
        ("scoped: web", web.clone()),
    ] {
        let seen = record_within(store, content, trace, scope).await;
        let mut fact = Fact::new(content, vec![seen.id], 0.8);
        assert_embedded(store, &mut fact).await;
        kept.push(fact.id);
    }
    let mut read: Vec<Id> = store
        .nearest(&question, &[core.clone(), Scope::Organization, site], 10)
        .await
        .unwrap()
        .into_iter()
        .map(|(fact, _)| fact.id)
        .collect();
    read.sort();
    let mut expected = vec![theirs.id, kept[0], kept[1]];
    expected.sort();
    assert_eq!(read, expected, "every scope asked for, and no other team");
    assert!(store.nearest(&question, &[], 10).await.unwrap().is_empty());
    assert!(store
        .nearest(&question, &[Scope::Personal], 0)
        .await
        .unwrap()
        .is_empty());
    store.forget(trace).await.unwrap();
}

pub(super) async fn another_models_vectors_are_never_compared(store: &dyn Store) {
    let trace = Id::new();
    let seen = record(store, "models", trace).await;
    let values = vec![0.9, 0.1, 0.0, 0.1];
    let mut ours = Fact::new("models: ours", vec![seen.id], 0.8);
    ours.embedding = Some(Embedding::new("scripted/1", values.clone()));
    let mut theirs = Fact::new("models: theirs", vec![seen.id], 0.8);
    theirs.embedding = Some(Embedding::new("scripted/2", values.clone()));
    let mut longer = Fact::new("models: longer", vec![seen.id], 0.8);
    longer.embedding = Some(Embedding::new("scripted/1", vec![0.9, 0.1, 0.0, 0.1, 0.0]));
    let plain = Fact::new("models: none", vec![seen.id], 0.8);
    for fact in [&ours, &theirs, &longer, &plain] {
        store.assert_fact(fact, None).await.unwrap();
    }

    let near = store
        .nearest(
            &Embedding::new("scripted/1", values),
            &[Scope::Personal],
            10,
        )
        .await
        .unwrap();

    let found: Vec<&str> = near
        .iter()
        .map(|(fact, _)| fact.content.as_str())
        .filter(|content| content.starts_with("models"))
        .collect();
    assert_eq!(found, ["models: ours"], "{near:?}");
    let read = held(store, theirs.id).await.unwrap();
    assert_eq!(
        read.embedding.unwrap().model,
        "scripted/2",
        "the model is kept"
    );
    store.forget(trace).await.unwrap();
}

pub(super) async fn a_new_embedding_replaces_another_models(store: &dyn Store) {
    let trace = Id::new();
    let seen = record(store, "replaced", trace).await;
    let mut fact = Fact::new("Dana owns the release notes", vec![seen.id], 0.8);
    fact.embedding = Some(Embedding::new("retired/1", vec![1.0, 0.0]));
    store.assert_fact(&fact, None).await.unwrap();
    let fresh = embedded("Dana owns the release notes").await;
    let (id, length, every) = (fact.id, Some(fresh.values.len()), usize::MAX);
    let lacking = |model: &'static str, dimensions, most| async move {
        let facts = store.unembedded(model, dimensions, most).await.unwrap();
        facts.iter().any(|one| one.id == id)
    };

    assert!(
        lacking("scripted/1", length, every).await,
        "another model's"
    );
    assert!(lacking("retired/1", Some(3), every).await, "another length");
    assert!(!lacking("retired/1", Some(2), every).await);
    assert!(!lacking("retired/1", None, every).await);
    assert!(!lacking("scripted/1", length, 0).await);
    assert!(store.set_embedding(fact.id, &fresh).await.unwrap());
    assert!(!lacking("scripted/1", length, every).await);
    assert!(!store.set_embedding(Id::new(), &fresh).await.unwrap());

    assert_eq!(
        held(store, fact.id).await.unwrap().embedding,
        Some(fresh.clone())
    );
    let retired = Embedding::new("retired/1", vec![1.0, 0.0]);
    assert!(store
        .nearest(&retired, &[Scope::Personal], 10)
        .await
        .unwrap()
        .is_empty());
    assert_eq!(
        store.nearest(&fresh, &[Scope::Personal], 10).await.unwrap()[0]
            .0
            .id,
        fact.id
    );
    store.forget(trace).await.unwrap();
}

pub(super) async fn a_vector_that_cannot_be_compared_is_refused(store: &dyn Store) {
    let trace = Id::new();
    let seen = record(store, "refused", trace).await;
    let held_fact = Fact::new("refused: held", vec![seen.id], 0.8);
    store.assert_fact(&held_fact, None).await.unwrap();
    for values in [
        vec![],
        vec![0.0, 0.0],
        vec![f32::NAN, 1.0],
        vec![f32::INFINITY],
    ] {
        let bad = Embedding::new("scripted/1", values);
        let mut fact = Fact::new("refused: bad", vec![seen.id], 0.8);
        fact.embedding = Some(bad.clone());

        assert!(store.assert_fact(&fact, None).await.is_err(), "{bad:?}");
        assert!(store.set_embedding(held_fact.id, &bad).await.is_err());
    }
    assert!(held(store, held_fact.id).await.unwrap().embedding.is_none());
    store.forget(trace).await.unwrap();
}

pub(super) async fn a_fact_round_trips_with_its_embedding(store: &dyn Store) {
    let trace = Id::new();
    let seen = record(store, "embedded", trace).await;
    let mut fact = Fact::new("embedded", vec![seen.id], 0.4);
    fact.embedding = Some(Embedding::new("scripted/1", vec![0.25, -1.5, 3.0]));
    store.assert_fact(&fact, None).await.unwrap();

    let read = store
        .current_facts()
        .await
        .unwrap()
        .into_iter()
        .find(|held| held.id == fact.id)
        .unwrap();

    assert_eq!(read.embedding, fact.embedding);
    assert_eq!(read.content, fact.content);
    assert!((read.confidence - fact.confidence).abs() < f32::EPSILON);
    store.forget(trace).await.unwrap();
}
