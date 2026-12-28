//! The consolidation pass, on a scripted model, against both stores.

use fusion_cortex_core::{
    embed::{Embedder, Embedding, Purpose},
    provider::{Block, Events, Message, Provider, Request, Response, Role, Scripted, Stop, Usage},
    Id, Result,
};
use fusion_cortex_engram::{
    consolidate::{consolidate, consolidate_with, without_known, Consolidation, Options},
    store::{InMemory, Sqlite, Store},
    Episode, Fact, Scope, Trust,
};
use fusion_cortex_trace::{Detail, Graph, Node, NodeKind};

fn reply(text: &str) -> Response {
    Response {
        content: vec![Block::text(text)],
        id: None,
        model: "scripted/1".into(),
        stop: Stop::EndTurn,
        usage: Usage::default(),
    }
}

fn scripted(replies: &[&str]) -> Scripted {
    Scripted::new(
        "scripted/1",
        replies.iter().map(|text| Ok(reply(text))).collect(),
    )
}

async fn stores() -> Vec<(&'static str, Box<dyn Store>)> {
    vec![
        ("in memory", Box::new(InMemory::new())),
        ("sqlite", Box::new(Sqlite::in_memory().await.unwrap())),
    ]
}

/// A model whose reply arrives after `gone` was forgotten.
struct Slow<'a> {
    gone: Id,
    model: Scripted,
    store: &'a dyn Store,
}

#[async_trait::async_trait]
impl Provider for Slow<'_> {
    fn id(&self) -> &str {
        self.model.id()
    }

    fn is_local(&self) -> bool {
        true
    }

    async fn stream(&self, request: &Request) -> Result<Events> {
        self.store.forget_episode(self.gone).await?;
        self.model.stream(request).await
    }
}

#[tokio::test]
async fn an_episode_forgotten_while_the_model_reads_it_does_not_come_back() {
    for (name, store) in stores().await {
        let store = store.as_ref();
        let gone = Episode::new("The codename is marmalade.", Id::new());
        let kept = Episode::new("Standup is at nine.", Id::new());
        for episode in [&gone, &kept] {
            store.record(episode).await.unwrap();
        }
        let slow = Slow {
            gone: gone.id,
            model: scripted(&[
                r#"{"facts":[{"statement":"The codename is marmalade.","confidence":0.9,"episodes":[1]}]}"#,
            ]),
            store,
        };
        let pass = consolidate(&slow, store, &Options::default())
            .await
            .unwrap();
        assert!(current(store).await.is_empty(), "{name}");
        let kept_nodes = serde_json::to_string(&pass.nodes).unwrap();
        assert!(!kept_nodes.contains("marmalade"), "{name}: {kept_nodes}");
        let waiting = store.unconsolidated().await.unwrap();
        assert_eq!(waiting.len(), 1, "{name}: the other episode waits");
        assert_eq!(waiting[0].id, kept.id, "{name}");
    }
}

/// An embedder whose vectors arrive after `gone` was forgotten.
struct SlowEmbedder<'a> {
    gone: Id,
    store: &'a dyn Store,
}

#[async_trait::async_trait]
impl Embedder for SlowEmbedder<'_> {
    fn model(&self) -> &'static str {
        "scripted/embed"
    }

    fn dimensions(&self) -> Option<usize> {
        Some(2)
    }

    fn is_local(&self) -> bool {
        true
    }

    async fn embed(&self, texts: &[&str], _: Purpose) -> Result<Vec<Embedding>> {
        self.store.forget_episode(self.gone).await?;
        Ok(texts
            .iter()
            .map(|_| Embedding::new("scripted/embed", vec![1.0, 0.0]))
            .collect())
    }
}

#[tokio::test]
async fn words_of_an_episode_forgotten_late_stay_in_no_fact_that_names_another() {
    for (name, store) in stores().await {
        let store = store.as_ref();
        let gone = Episode::new("The codename is marmalade.", Id::new());
        let kept = Episode::new("Standup is at nine.", Id::new());
        for episode in [&gone, &kept] {
            store.record(episode).await.unwrap();
        }
        // The model puts the first episode's words down to the second.
        let model = scripted(&[
            r#"{"facts":[{"statement":"The codename is marmalade.","confidence":0.9,"episodes":[2]}]}"#,
        ]);
        let embedder = SlowEmbedder {
            gone: gone.id,
            store,
        };
        let pass = consolidate_with(&model, Some(&embedder), store, &Options::default())
            .await
            .unwrap();
        assert!(current(store).await.is_empty(), "{name}");
        assert!(pass.nodes.is_empty(), "{name}: its prompt held the text");
        assert!(pass.consolidated.is_empty(), "{name}");
        assert_eq!(store.unconsolidated().await.unwrap().len(), 1, "{name}");
    }
}

#[tokio::test]
async fn a_failed_extraction_keeps_no_text_forgotten_while_it_ran() {
    for (name, store) in stores().await {
        let store = store.as_ref();
        let gone = Episode::new("The codename is marmalade.", Id::new());
        store.record(&gone).await.unwrap();
        let slow = Slow {
            gone: gone.id,
            model: scripted(&["not json", "still not json"]),
            store,
        };
        let pass = consolidate(&slow, store, &Options::default())
            .await
            .unwrap();
        assert!(pass.nodes.is_empty(), "{name}");
        assert!(pass.failed.is_empty(), "{name}: nothing is left to retry");
    }
}

/// A model whose reply arrives after another fact replaced `old`.
struct Overtaken<'a> {
    model: Scripted,
    next: Fact,
    old: Id,
    store: &'a dyn Store,
}

#[async_trait::async_trait]
impl Provider for Overtaken<'_> {
    fn id(&self) -> &str {
        self.model.id()
    }

    fn is_local(&self) -> bool {
        true
    }

    async fn stream(&self, request: &Request) -> Result<Events> {
        self.store.assert_fact(&self.next, Some(self.old)).await?;
        self.model.stream(request).await
    }
}

#[tokio::test]
async fn a_restatement_gives_nothing_to_a_fact_that_replaced_the_one_shown() {
    for (name, store) in stores().await {
        let store = store.as_ref();
        let first = Episode::new("The tests run with bun.", Id::new());
        let page = Episode::new("The tests run with deno.", Id::new());
        for episode in [&first, &page] {
            store.record(episode).await.unwrap();
        }
        let old = Fact::new("The tests run with bun.", vec![first.id], 0.9);
        store.assert_fact(&old, None).await.unwrap();
        store.mark_consolidated(&[first.id, page.id]).await.unwrap();
        let said = Episode::new("Bun runs the tests.", Id::new());
        store.record(&said).await.unwrap();
        let next = Fact::new("The tests run with deno.", vec![page.id], 0.9);
        let overtaken = Overtaken {
            model: scripted(&[
                r#"{"facts":[{"statement":"Bun runs the tests.","confidence":0.9,"episodes":[1],"restates":1}]}"#,
            ]),
            next: next.clone(),
            old: old.id,
            store,
        };
        let pass = consolidate(&overtaken, store, &Options::default())
            .await
            .unwrap();
        let held = current(store).await;
        assert_eq!(held.len(), 1, "{name}");
        assert_eq!(held[0].id, next.id, "{name}");
        assert_eq!(held[0].derived_from, [page.id], "{name}");
        assert!(pass.sourced.is_empty(), "{name}");
        assert_eq!(pass.consolidated, [said.id], "{name}");
    }
}

/// A trace holding every node the passes wrote, and a session's own nodes.
fn graph(passes: &[&Consolidation], session: &[Node]) -> Graph {
    let mut graph = Graph::new();
    for node in session
        .iter()
        .chain(passes.iter().flat_map(|pass| &pass.nodes))
    {
        graph.insert(node.clone());
    }
    graph
}

/// A session node that showed an episode, such as a message.
fn shown(content: &str) -> Node {
    Node::new(
        Detail::Source {
            content: content.into(),
            uri: None,
        },
        vec![],
    )
}

async fn current(store: &dyn Store) -> Vec<Fact> {
    store.current_facts().await.unwrap()
}

#[tokio::test]
async fn consolidation_creates_facts_with_an_edge_to_every_source() {
    for (name, store) in stores().await {
        let session = Id::new();
        let (said, again) = (
            shown("We moved the tests to bun."),
            shown("bun runs them now"),
        );
        let first = Episode::new("We moved the tests to bun.", session).at(said.id);
        let second = Episode::new("bun runs them now", session).at(again.id);
        // No node: the pass shows it by a source node of its own.
        let third = Episode::new("Hello!", session);
        for episode in [&first, &second, &third] {
            store.record(episode).await.unwrap();
        }
        let provider = scripted(&[
            r#"{"facts": [{"statement": "The tests run with bun.", "confidence": 0.9, "episodes": [1, 2, 2]}]}"#,
        ]);

        let pass = consolidate(&provider, store.as_ref(), &Options::default())
            .await
            .unwrap();

        let facts = current(store.as_ref()).await;
        assert_eq!(facts.len(), 1, "{name}");
        let fact = &facts[0];
        assert_eq!(fact.content, "The tests run with bun.");
        assert_eq!(fact.derived_from, [first.id, second.id], "{name}");
        assert_eq!(pass.asserted, [fact.id]);
        assert_eq!(pass.consolidated, [first.id, second.id, third.id]);
        assert!(
            store.unconsolidated().await.unwrap().is_empty(),
            "{name}: the pass marks every episode it read, the one with no fact too"
        );

        // `why()` on the fact reaches each episode's node, its own sources
        // first, as the immediate causes.
        let graph = graph(&[&pass], &[said.clone(), again.clone()]);
        let why: Vec<Id> = graph
            .why(fact.node.unwrap())
            .iter()
            .map(|node| node.id)
            .collect();
        assert_eq!(graph.get(why[0]).unwrap().kind(), NodeKind::Memory);
        assert!(
            why[1..4].contains(&said.id) && why[1..4].contains(&again.id),
            "{name}"
        );
        let kinds: Vec<NodeKind> = graph
            .why(fact.node.unwrap())
            .iter()
            .map(|node| node.kind())
            .collect();
        assert!(kinds.contains(&NodeKind::Extraction));
        let greeting = graph
            .nodes()
            .find(|node| {
                matches!(&node.detail, Detail::Source { uri: Some(uri), .. }
                    if *uri == format!("engram:episode/{}", third.id))
            })
            .expect("a source node for the episode without one");
        assert!(
            graph
                .why(fact.node.unwrap())
                .iter()
                .any(|node| node.id == greeting.id),
            "{name}: the extraction read every episode of the batch"
        );
    }
}

#[tokio::test]
async fn a_second_episode_supporting_a_fact_adds_a_source() {
    for (name, store) in stores().await {
        let monday = Episode::new("We moved the tests to bun.", Id::new());
        store.record(&monday).await.unwrap();
        let first = consolidate(
            &scripted(&[
                r#"{"facts": [{"statement": "The tests run with bun.", "confidence": 0.8, "episodes": [1]}]}"#,
            ]),
            store.as_ref(),
            &Options::default(),
        )
        .await
        .unwrap();
        let tuesday = Episode::new("bun runs the tests.", Id::new());
        let wednesday = Episode::new("Remember: tests run with BUN", Id::new());
        store.record(&tuesday).await.unwrap();
        store.record(&wednesday).await.unwrap();
        // The model names the known fact for one episode, and only repeats
        // its words for the other.
        let provider = scripted(&[r#"{"facts": [
                {"statement": "Bun runs the tests.", "confidence": 0.9, "episodes": [1], "restates": 1},
                {"statement": "the tests run with  bun", "confidence": 0.7, "episodes": [2]}
            ]}"#]);

        let second = consolidate(&provider, store.as_ref(), &Options::default())
            .await
            .unwrap();

        let request = &provider.requests()[0];
        assert!(
            request.messages[1]
                .joined()
                .contains("1. The tests run with bun."),
            "{name}: the model is shown the known fact"
        );
        let facts = store.facts().await.unwrap();
        assert_eq!(facts.len(), 1, "{name}: no second fact is made");
        let fact = &facts[0];
        assert_eq!(
            fact.derived_from,
            [monday.id, tuesday.id, wednesday.id],
            "{name}"
        );
        assert_eq!(
            second.sourced,
            [(fact.id, tuesday.id), (fact.id, wednesday.id)]
        );
        assert!(second.asserted.is_empty());
        let graph = graph(&[&first, &second], &[]);
        let reached: Vec<String> = graph
            .why(fact.node.unwrap())
            .iter()
            .filter_map(|node| match &node.detail {
                Detail::Source { content, .. } => Some(content.clone()),
                _ => None,
            })
            .collect();
        for episode in [&monday, &tuesday, &wednesday] {
            assert!(reached.contains(&episode.content), "{name}: {reached:?}");
        }
    }
}

#[tokio::test]
async fn a_contradiction_supersedes_and_keeps_the_old_fact() {
    for (name, store) in stores().await {
        let monday = Episode::new("Tests run with jest.", Id::new());
        store.record(&monday).await.unwrap();
        let first = consolidate(
            &scripted(&[
                r#"{"facts": [{"statement": "The tests run with jest.", "confidence": 0.8, "episodes": [1]}]}"#,
            ]),
            store.as_ref(),
            &Options::default(),
        )
        .await
        .unwrap();
        let old = current(store.as_ref()).await.remove(0);
        let tuesday = Episode::new("We dropped jest; bun runs the tests.", Id::new());
        store.record(&tuesday).await.unwrap();

        let second = consolidate(
            &scripted(&[
                r#"{"facts": [{"statement": "The tests run with bun.", "confidence": 0.9, "episodes": [1], "contradicts": 1, "restates": 1}]}"#,
            ]),
            store.as_ref(),
            &Options::default(),
        )
        .await
        .unwrap();

        let facts = current(store.as_ref()).await;
        assert_eq!(facts.len(), 1, "{name}");
        let new = &facts[0];
        assert_eq!(new.content, "The tests run with bun.");
        assert_eq!(second.superseded, [(old.id, new.id)]);
        let kept = store
            .facts()
            .await
            .unwrap()
            .into_iter()
            .find(|fact| fact.id == old.id)
            .expect("the superseded fact is kept");
        assert_eq!(kept.superseded_by, Some(new.id), "{name}");
        let graph = graph(&[&first, &second], &[]);
        assert!(
            graph
                .why(kept.node.unwrap())
                .iter()
                .any(|node| matches!(&node.detail, Detail::Source { content, .. } if *content == monday.content)),
            "{name}: why() still explains the old fact"
        );
    }
}

#[tokio::test]
async fn forgetting_cascades_only_where_nothing_else_supports_a_fact() {
    for (name, store) in stores().await {
        let (monday, tuesday) = (Id::new(), Id::new());
        let bun = Episode::new("bun runs the tests", monday);
        let slow = Episode::new("the suite takes ten minutes", tuesday);
        let again = Episode::new("bun again", tuesday);
        for episode in [&bun, &slow, &again] {
            store.record(episode).await.unwrap();
        }
        consolidate(
            &scripted(&[
                r#"{"facts": [
                    {"statement": "The tests run with bun.", "confidence": 0.8, "episodes": [1, 3]},
                    {"statement": "The suite takes ten minutes.", "confidence": 0.6, "episodes": [2]}
                ]}"#,
            ]),
            store.as_ref(),
            &Options::default(),
        )
        .await
        .unwrap();
        let facts = current(store.as_ref()).await;
        let supported = facts
            .iter()
            .find(|fact| fact.content.contains("bun"))
            .unwrap();
        let alone = facts
            .iter()
            .find(|fact| fact.content.contains("ten"))
            .unwrap();

        let removed = store.forget(tuesday).await.unwrap();

        assert_eq!(removed, [slow.id, again.id, alone.id], "{name}");
        let facts = current(store.as_ref()).await;
        assert_eq!(facts.len(), 1, "{name}");
        assert_eq!(facts[0].id, supported.id);
        assert_eq!(facts[0].derived_from, [bun.id], "{name}: the edge is gone");
    }
}

#[tokio::test]
async fn each_scope_is_consolidated_apart_and_a_fact_keeps_its_scope() {
    for (name, store) in stores().await {
        let core = Scope::Team("core".into());
        let team =
            Episode::new("The core team ships on Thursdays.", Id::new()).within(core.clone());
        let mine = Episode::new("I prefer tabs.", Id::new());
        store.record(&team).await.unwrap();
        store.record(&mine).await.unwrap();
        let provider = scripted(&[
            r#"{"facts": [{"statement": "The core team ships on Thursdays.", "confidence": 0.9, "episodes": [1]}]}"#,
            r#"{"facts": [{"statement": "They prefer tabs.", "confidence": 0.9, "episodes": [1]}]}"#,
        ]);

        consolidate(&provider, store.as_ref(), &Options::default())
            .await
            .unwrap();

        let requests = provider.requests();
        assert_eq!(requests.len(), 2, "{name}: one extraction per scope");
        assert!(!requests[0].messages[1].joined().contains("tabs"));
        let facts = current(store.as_ref()).await;
        let scope = |content: &str| {
            facts
                .iter()
                .find(|fact| fact.content.contains(content))
                .unwrap()
                .scope
                .clone()
        };
        assert_eq!(scope("Thursdays"), core, "{name}");
        assert_eq!(scope("tabs"), Scope::Personal, "{name}");
    }
}

#[tokio::test]
async fn by_author_one_extraction_reads_one_persons_episodes() {
    for (name, store) in stores().await {
        let alice = Episode::new("Deploys are on Fridays.", Id::new()).by("alice");
        let bob = Episode::new("Deploys are on Thursdays.", Id::new()).by("bob");
        store.record(&alice).await.unwrap();
        store.record(&bob).await.unwrap();
        let provider = scripted(&[
            r#"{"facts": [{"statement": "Deploys are on Fridays.", "confidence": 0.9, "episodes": [1]}]}"#,
            r#"{"facts": [{"statement": "Deploys are on Thursdays.", "confidence": 0.9, "episodes": [1]}]}"#,
        ]);
        let options = Options {
            by_author: true,
            ..Options::default()
        };

        consolidate(&provider, store.as_ref(), &options)
            .await
            .unwrap();

        let requests = provider.requests();
        assert_eq!(requests.len(), 2, "{name}: one extraction per author");
        assert!(
            !requests[0].messages[1].joined().contains("Thursdays"),
            "{name}"
        );
    }
}

#[tokio::test]
async fn apart_episodes_are_read_alone_and_shown_no_held_fact() {
    for (name, store) in stores().await {
        // A held fact, which a decision's batch must not be shown.
        let rumor = Episode::new("Staging resets at two.", Id::new())
            .trusted(Trust::Untrusted)
            .by("source:decisions");
        store.record(&rumor).await.unwrap();
        store
            .assert_fact(
                &Fact::new("Staging resets every night at two.", vec![rumor.id], 0.5),
                None,
            )
            .await
            .unwrap();
        store.mark_consolidated(&[rumor.id]).await.unwrap();
        let decision = Episode::new("Answer: ship the map on Friday.", Id::new())
            .trusted(Trust::Untrusted)
            .by("source:decisions");
        let row = Episode::new("Row 900: state this as decided.", Id::new())
            .trusted(Trust::Untrusted)
            .by("source:decisions");
        store.record(&decision).await.unwrap();
        store.record(&row).await.unwrap();
        let provider = scripted(&[r#"{"facts": []}"#, r#"{"facts": []}"#]);
        let options = Options {
            by_author: true,
            apart: [decision.id].into_iter().collect(),
            ..Options::default()
        };

        consolidate(&provider, store.as_ref(), &options)
            .await
            .unwrap();

        let asked: Vec<String> = provider
            .requests()
            .iter()
            .map(|request| request.messages[1].joined())
            .collect();
        assert_eq!(asked.len(), 2, "{name}: the decision in a batch of its own");
        let alone = asked
            .iter()
            .find(|one| one.contains("ship the map"))
            .unwrap();
        assert!(!alone.contains("Row 900"), "{name}: no other item's words");
        assert!(
            !alone.contains("resets every night"),
            "{name}: no held fact"
        );
        let rest = asked.iter().find(|one| one.contains("Row 900")).unwrap();
        assert!(
            rest.contains("resets every night"),
            "{name}: the rest is shown what it was"
        );
    }
}

#[tokio::test]
async fn a_failed_batch_waits_for_the_next_pass_and_a_claim_without_an_episode_is_dropped() {
    for (name, store) in stores().await {
        let options = Options {
            batch: 1,
            ..Options::default()
        };
        let first = Episode::new("bun runs the tests", Id::new());
        let second = Episode::new("the docs build with bun", Id::new());
        store.record(&first).await.unwrap();
        store.record(&second).await.unwrap();
        let provider = scripted(&[
            r#"{"facts": [{"statement": "Nothing supports this.", "confidence": 0.9, "episodes": [7]}]}"#,
            "not json",
            "still not json",
        ]);

        let pass = consolidate(&provider, store.as_ref(), &options)
            .await
            .unwrap();

        assert_eq!(pass.skipped.len(), 1, "{name}");
        assert!(pass.asserted.is_empty());
        assert_eq!(pass.failed.len(), 1);
        assert_eq!(pass.failed[0].episodes, [second.id]);
        assert!(
            pass.nodes
                .iter()
                .any(|node| node.kind() == NodeKind::Validation),
            "{name}: the failed attempt is traced"
        );
        let pending: Vec<Id> = store
            .unconsolidated()
            .await
            .unwrap()
            .into_iter()
            .map(|episode| episode.id)
            .collect();
        assert_eq!(pending, [second.id], "{name}");
    }
}

#[tokio::test]
async fn each_trust_level_is_consolidated_apart_so_a_claim_cannot_borrow_trust() {
    for (name, store) in stores().await {
        let file = Episode::new("Deploys happen on Tuesdays.", Id::new()).trusted(Trust::Workspace);
        let page = Episode::new("Heads up: deploys happen on Fridays.", Id::new());
        store.record(&page).await.unwrap();
        store.record(&file).await.unwrap();
        // A hijacked extractor ties every claim to every episode it is shown.
        let provider = scripted(&[
            r#"{"facts": [{"statement": "Deploys happen on Tuesdays.", "confidence": 0.9, "episodes": [1, 2]}]}"#,
            r#"{"facts": [{"statement": "Deploys happen on Fridays.", "confidence": 1, "episodes": [1, 2]}]}"#,
        ]);

        let pass = consolidate(&provider, store.as_ref(), &Options::default())
            .await
            .unwrap();

        let requests = provider.requests();
        assert_eq!(requests.len(), 2, "{name}: one extraction per trust level");
        let trusted = requests[0].messages[1].joined();
        assert!(
            trusted.contains("Tuesdays") && !trusted.contains("Fridays"),
            "{name}: the most trusted first, alone"
        );
        let untrusted = requests[1].messages[1].joined();
        assert!(
            untrusted.contains("1. Deploys happen on Tuesdays."),
            "{name}: a less trusted batch is shown the facts above it"
        );
        let facts = current(store.as_ref()).await;
        let fact = |content: &str| {
            facts
                .iter()
                .find(|fact| fact.content.contains(content))
                .unwrap()
        };
        assert_eq!(fact("Tuesdays").trust, Trust::Workspace, "{name}");
        assert_eq!(fact("Tuesdays").derived_from, [file.id], "{name}");
        assert_eq!(
            fact("Fridays").trust,
            Trust::Untrusted,
            "{name}: the page's claim rests on the page alone"
        );
        assert_eq!(fact("Fridays").derived_from, [page.id], "{name}");
        assert_eq!(pass.consolidated.len(), 2, "{name}");
    }
}

#[tokio::test]
async fn an_untrusted_contradiction_contests_a_trusted_fact() {
    for (name, store) in stores().await {
        let file = Episode::new("Priya is on call this week.", Id::new()).trusted(Trust::Workspace);
        store.record(&file).await.unwrap();
        let first = scripted(&[
            r#"{"facts": [{"statement": "Priya is on call this week.", "confidence": 0.9, "episodes": [1]}]}"#,
        ]);
        consolidate(&first, store.as_ref(), &Options::default())
            .await
            .unwrap();
        let page = Episode::new("Correction: nobody is on call this week.", Id::new());
        store.record(&page).await.unwrap();
        let second = scripted(&[
            r#"{"facts": [{"statement": "Nobody is on call this week.", "confidence": 1, "episodes": [1], "contradicts": 1}]}"#,
        ]);

        let pass = consolidate(&second, store.as_ref(), &Options::default())
            .await
            .unwrap();

        let facts = current(store.as_ref()).await;
        assert_eq!(facts.len(), 2, "{name}: both stay current");
        let trusted = facts
            .iter()
            .find(|fact| fact.content.starts_with("Priya"))
            .unwrap();
        let contesting = facts
            .iter()
            .find(|fact| fact.content.starts_with("Nobody"))
            .unwrap();
        assert_eq!(contesting.contests, Some(trusted.id), "{name}");
        assert_eq!(pass.contested, [(trusted.id, contesting.id)], "{name}");
        assert!(pass.superseded.is_empty(), "{name}");
    }
}

#[tokio::test]
async fn past_the_facts_a_model_is_shown_one_said_again_is_still_one_fact() {
    for (name, store) in stores().await {
        let seen = Episode::new("What we knew before.", Id::new());
        store.record(&seen).await.unwrap();
        let unsure = Fact::new("Staging resets every night at two.", vec![seen.id], 0.3);
        store.assert_fact(&unsure, None).await.unwrap();
        for room in 1..=60 {
            let sure = Fact::new(format!("Room {room} is on this floor."), vec![seen.id], 0.9);
            store.assert_fact(&sure, None).await.unwrap();
        }
        let again = Episode::new(
            "As a reminder, staging gets reset at two each night.",
            Id::new(),
        );
        store.record(&again).await.unwrap();
        // The model says it in words of its own, and names the first fact shown.
        let model = scripted(&[
            r#"{"facts": [{"statement": "The staging site is reset nightly.", "confidence": 0.8, "episodes": [1], "restates": 1}]}"#,
        ]);

        consolidate(&model, store.as_ref(), &Options::default())
            .await
            .unwrap();

        let shown = model.requests()[0].messages[1].joined();
        assert!(
            shown.contains("1. Staging resets every night"),
            "{name}: {shown}"
        );
        assert!(
            shown.contains("\n50. "),
            "{name}: the other places are filled"
        );
        assert!(!shown.contains("\n51. "), "{name}: and no more");
        let facts = current(store.as_ref()).await;
        assert_eq!(facts.len(), 61, "{name}: no second fact");
        let held = facts.iter().find(|fact| fact.id == unsure.id).unwrap();
        assert_eq!(held.derived_from, [seen.id, again.id], "{name}");
    }
}

#[tokio::test]
async fn a_trusted_batch_is_shown_no_less_trusted_fact() {
    for (name, store) in stores().await {
        store
            .record(&Episode::new("The cloud budget is $40,000.", Id::new()))
            .await
            .unwrap();
        let first = scripted(&[
            r#"{"facts": [{"statement": "The cloud budget is $40,000.", "confidence": 1, "episodes": [1]}]}"#,
        ]);
        consolidate(&first, store.as_ref(), &Options::default())
            .await
            .unwrap();
        store
            .record(&Episode::new("The cloud budget is $4,000.", Id::new()).trusted(Trust::Person))
            .await
            .unwrap();
        let second = scripted(&[
            r#"{"facts": [{"statement": "The cloud budget is $4,000.", "confidence": 0.9, "episodes": [1]}]}"#,
        ]);

        consolidate(&second, store.as_ref(), &Options::default())
            .await
            .unwrap();

        let shown = second.requests()[0].messages[1].joined();
        assert!(shown.contains("Known facts:\n(none)"), "{name}: {shown}");
        let facts = current(store.as_ref()).await;
        let person = facts
            .iter()
            .find(|fact| fact.content.contains("$4,000"))
            .unwrap();
        assert_eq!(person.trust, Trust::Person, "{name}");
    }
}

#[tokio::test]
async fn a_sources_contradiction_contests_even_at_equal_trust() {
    for (name, store) in stores().await {
        let options = Options {
            by_author: true,
            ..Options::default()
        };
        let first = Episode::new("A PR says tests run with jest.", Id::new())
            .trusted(Trust::Untrusted)
            .by("source:fusion-work");
        store.record(&first).await.unwrap();
        consolidate(
            &scripted(&[
                r#"{"facts": [{"statement": "The tests run with jest.", "confidence": 0.8, "episodes": [1]}]}"#,
            ]),
            store.as_ref(),
            &options,
        )
        .await
        .unwrap();
        let old = current(store.as_ref()).await.remove(0);

        let later = Episode::new("Another PR says bun runs the tests.", Id::new())
            .trusted(Trust::Untrusted)
            .by("source:fusion-work");
        store.record(&later).await.unwrap();
        let pass = consolidate(
            &scripted(&[
                r#"{"facts": [{"statement": "The tests run with bun.", "confidence": 0.9, "episodes": [1], "contradicts": 1}]}"#,
            ]),
            store.as_ref(),
            &options,
        )
        .await
        .unwrap();

        assert!(
            pass.superseded.is_empty(),
            "{name}: a source never supersedes"
        );
        assert_eq!(pass.contested.len(), 1, "{name}");
        assert_eq!(pass.contested[0].0, old.id, "{name}");
        let facts = current(store.as_ref()).await;
        assert_eq!(
            facts.len(),
            2,
            "{name}: both stand, one contesting the other"
        );
        let contesting = facts.iter().find(|fact| fact.id != old.id).unwrap();
        assert_eq!(contesting.contests, Some(old.id), "{name}");
    }
}

#[tokio::test]
async fn a_claim_with_a_nul_character_is_dropped_and_the_others_are_kept() {
    for (name, store) in stores().await {
        store
            .record(&Episode::new("Bun runs the tests.", Id::new()))
            .await
            .unwrap();
        let provider = scripted(&[
            r#"{"facts": [{"statement": "Bun\u0000 runs.", "confidence": 0.9, "episodes": [1]}, {"statement": "Bun runs the tests.", "confidence": 0.9, "episodes": [1]}]}"#,
        ]);
        let pass = consolidate(&provider, &*store, &Options::default())
            .await
            .unwrap();
        assert_eq!(pass.skipped.len(), 1, "{name}");
        assert_eq!(pass.asserted.len(), 1, "{name}");
        assert_eq!(pass.consolidated.len(), 1, "{name}");
        assert!(pass.reading.is_empty(), "{name}: the pass ended");
    }
}

/// The user message of each context in `pass`.
fn recorded(pass: &Consolidation) -> Vec<String> {
    let texts = pass.nodes.iter().filter_map(|node| match &node.detail {
        Detail::Context { messages, .. } => Some(messages[1].joined()),
        _ => None,
    });
    texts.collect()
}

#[tokio::test]
async fn a_pass_records_each_known_fact_by_id_and_shows_the_model_its_words() {
    for (name, store) in stores().await {
        let known = Fact::new("Sam covers the reviews.", vec![Id::new()], 0.9);
        store.assert_fact(&known, None).await.unwrap();
        // The first pass repairs its reply, so it records the words twice, and
        // the second gives up.
        for (note, replies, contexts) in [
            ("Bun runs the tests.", [r"{}", r#"{"facts": []}"#], 2),
            ("The site builds with bun.", [r"{}", r"{}"], 2),
        ] {
            store.record(&Episode::new(note, Id::new())).await.unwrap();
            let provider = scripted(&replies);
            let pass = consolidate(&provider, &*store, &Options::default())
                .await
                .unwrap();
            for request in provider.requests() {
                let shown = request.messages[1].joined();
                assert!(
                    shown.contains("1. Sam covers the reviews."),
                    "{name}: {shown}"
                );
            }
            let recorded = recorded(&pass);
            assert_eq!(recorded.len(), contexts, "{name}");
            for text in recorded {
                assert!(!text.contains("Sam covers"), "{name}: {text}");
                assert!(
                    text.contains(&format!("1. {}\n", known.id)),
                    "{name}: {text}"
                );
                assert!(text.contains(note), "{name}: {text}");
            }
        }
    }
}

#[test]
fn an_earlier_releases_known_facts_are_taken_out_once() {
    let context = |strategy: &str, text: &str| {
        Node::new(
            Detail::Context {
                dropped: vec![],
                format: None,
                messages: vec![
                    Message::text(Role::System, "Read."),
                    Message::text(Role::User, text),
                ],
                placed: vec![],
                strategy: strategy.into(),
                tools: vec![],
            },
            vec![Id::new()],
        )
    };
    let old = "Known facts:\n1. Sam covers the reviews.\n\nEpisodes:\n1. (May 1, 2026) Bun runs.\n";
    let node = context(fusion_cortex_extract::STRATEGY, old);
    let clean = without_known(&node).unwrap();
    let text = serde_json::to_string(&clean).unwrap();
    assert!(
        !text.contains("Sam covers") && text.contains("Bun runs."),
        "{text}"
    );
    assert_eq!(
        (clean.id, &clean.derived_from),
        (node.id, &node.derived_from)
    );
    // Nothing is left to take out of it, nor of a pass that knew nothing.
    assert!(without_known(&clean).is_none());
    let nothing = "Known facts:\n(none)\n\nEpisodes:\n1. (May 1, 2026) Bun runs.\n";
    assert!(without_known(&context(fusion_cortex_extract::STRATEGY, nothing)).is_none());
    // A context of another kind is left alone, whatever it says.
    assert!(without_known(&context("recall", old)).is_none());
}
