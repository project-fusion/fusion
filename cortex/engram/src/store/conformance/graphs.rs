//! What a graph holds, and for whom.

use std::collections::HashSet;

use fusion_cortex_core::Id;

use super::said;
use crate::{
    graph::{Edge, Graph, Kind, Node, Reading, Role},
    store::Store,
    Fact, Scope, Trust,
};

fn edge(from: Id, to: Id, kind: Kind) -> Edge {
    Edge { from, to, kind }
}

fn ids<'a>(nodes: impl IntoIterator<Item = &'a Node>) -> HashSet<Id> {
    nodes.into_iter().map(|node| node.id).collect()
}

/// A project and a team no other case writes to, so a graph of them
/// holds this case's memory alone.
fn own_scopes() -> (Scope, Scope) {
    let tag = Id::new().0.simple().to_string();
    (
        Scope::Project(format!("graph-web-{tag}")),
        Scope::Team(format!("graph-core-{tag}")),
    )
}

/// What the graph cases below read: a lineage of three facts in `web`,
/// the newest reinforced and contested by an untrusted fact, an episode
/// no fact rests on, and a fact in `core`.
struct Seeded {
    first: Id,
    said_again: Id,
    page: Id,
    echo: Id,
    waiting: Id,
    team: Id,
    oldest: Id,
    current: Id,
    poison: Id,
    reviews: Id,
}

async fn seed(store: &dyn Store, web: &Scope, core: &Scope, trace: Id) -> Seeded {
    let first = said(
        store,
        "graph: deploys on mondays",
        trace,
        web,
        Trust::Person,
    )
    .await;
    let said_again = said(
        store,
        "graph: deploys on tuesdays",
        trace,
        web,
        Trust::Person,
    )
    .await;
    let page = said(
        store,
        "graph: deploys on fridays",
        trace,
        web,
        Trust::Untrusted,
    )
    .await;
    let echo = said(
        store,
        "graph: tuesdays, as before",
        trace,
        web,
        Trust::Person,
    )
    .await;
    let waiting = said(
        store,
        "graph: nothing distilled yet",
        trace,
        web,
        Trust::Tool,
    )
    .await;
    let team = said(
        store,
        "graph: the core team reviews",
        trace,
        core,
        Trust::Workspace,
    )
    .await;

    let oldest = Fact::new("graph: deploys on mondays", vec![first.id], 0.9);
    store.assert_fact(&oldest, None).await.unwrap();
    let current = Fact::new("graph: deploys on tuesdays", vec![said_again.id], 0.9);
    store.assert_fact(&current, Some(oldest.id)).await.unwrap();
    store.reinforce(current.id, echo.id).await.unwrap();
    let poison = Fact::new("graph: deploys on fridays", vec![page.id], 1.0);
    store.assert_fact(&poison, Some(current.id)).await.unwrap();
    let reviews = Fact::new("graph: the core team reviews", vec![team.id], 0.8);
    store.assert_fact(&reviews, None).await.unwrap();
    store
        .mark_consolidated(&[first.id, said_again.id, page.id, echo.id, team.id])
        .await
        .unwrap();

    Seeded {
        first: first.id,
        said_again: said_again.id,
        page: page.id,
        echo: echo.id,
        waiting: waiting.id,
        team: team.id,
        oldest: oldest.id,
        current: current.id,
        poison: poison.id,
        reviews: reviews.id,
    }
}

async fn a_web_graph_holds_its_lineage_and_edges(store: &dyn Store, web: &Scope, seeded: &Seeded) {
    let graph = store.graph(&Reading::new([web.clone()])).await.unwrap();
    assert_eq!(
        ids(&graph.facts),
        HashSet::from([seeded.current, seeded.poison])
    );
    assert_eq!(ids(&graph.superseded), HashSet::from([seeded.oldest]));
    let episodes: HashSet<Id> = graph.episodes.iter().map(|moment| moment.id).collect();
    assert_eq!(
        episodes,
        HashSet::from([
            seeded.first,
            seeded.said_again,
            seeded.page,
            seeded.echo,
            seeded.waiting
        ]),
        "another scope's episode is left out"
    );
    let mut edges = vec![
        edge(seeded.current, seeded.said_again, Kind::Derived),
        edge(seeded.current, seeded.echo, Kind::Reinforced),
        edge(seeded.current, seeded.oldest, Kind::Supersedes),
        edge(seeded.oldest, seeded.first, Kind::Derived),
        edge(seeded.poison, seeded.page, Kind::Derived),
        edge(seeded.poison, seeded.current, Kind::Contests),
    ];
    edges.sort();
    assert_eq!(graph.edges, edges);

    let node = |id: Id| {
        graph
            .facts
            .iter()
            .chain(&graph.superseded)
            .find(|node| node.id == id)
            .unwrap()
    };
    assert!(node(seeded.current).contested);
    assert_eq!(node(seeded.current).trust, Trust::Person);
    assert_eq!(node(seeded.poison).trust, Trust::Untrusted);
    assert_eq!(node(seeded.poison).contests, Some(seeded.current));
    assert!(
        !node(seeded.poison).held,
        "a project places an untrusted fact, labeled"
    );
    assert_eq!(node(seeded.oldest).superseded_by, Some(seeded.current));
    assert_eq!(
        node(seeded.current)
            .sources
            .iter()
            .map(|source| (source.episode, source.role))
            .collect::<Vec<_>>(),
        [
            (seeded.said_again, Role::Derived),
            (seeded.echo, Role::Reinforced)
        ]
    );
    assert_eq!(
        node(seeded.current).sources[0].author.as_deref(),
        Some("person:dana")
    );
    let moment = |id: Id| {
        graph
            .episodes
            .iter()
            .find(|moment| moment.id == id)
            .unwrap()
    };
    assert!(moment(seeded.waiting).pending);
    assert!(!moment(seeded.first).pending);
    assert_eq!(moment(seeded.page).trust, Trust::Untrusted);
    assert_eq!(moment(seeded.page).summary, "graph: deploys on fridays");

    let why = graph.why();
    assert_eq!(
        ids(&why[&seeded.current].supersedes),
        HashSet::from([seeded.oldest])
    );
    assert_eq!(why[&seeded.current].contested_by, [seeded.poison]);
    assert_eq!(
        why[&seeded.current].sources[1].summary,
        "graph: tuesdays, as before"
    );
    assert!(
        !why.contains_key(&seeded.oldest),
        "a replaced fact is in its successor's lineage"
    );
}

pub(super) async fn a_graph_holds_only_what_its_reader_may_read(store: &dyn Store) {
    let (web, core) = own_scopes();
    let trace = Id::new();
    let seeded = seed(store, &web, &core, trace).await;
    a_web_graph_holds_its_lineage_and_edges(store, &web, &seeded).await;

    let quarantined = store
        .graph(&Reading::new([web.clone()]).quarantine())
        .await
        .unwrap();
    let held: Vec<Id> = quarantined
        .facts
        .iter()
        .filter(|node| node.held)
        .map(|node| node.id)
        .collect();
    assert_eq!(
        held,
        [seeded.poison],
        "quarantine holds every untrusted fact"
    );

    let team_only = store.graph(&Reading::new([core.clone()])).await.unwrap();
    assert_eq!(ids(&team_only.facts), HashSet::from([seeded.reviews]));
    assert!(team_only.superseded.is_empty());
    assert_eq!(team_only.episodes.len(), 1);
    assert_eq!(
        team_only.edges,
        [edge(seeded.reviews, seeded.team, Kind::Derived)]
    );

    let neither = store
        .graph(&Reading::new([Scope::Team("graph-nobody".into())]))
        .await
        .unwrap();
    assert_eq!(neither, Graph::default());

    store.forget(trace).await.unwrap();
    assert_eq!(
        store.graph(&Reading::new([web, core])).await.unwrap(),
        Graph::default()
    );
}

pub(super) async fn a_replaced_contester_contests_nothing(store: &dyn Store) {
    let (web, _) = own_scopes();
    let trace = Id::new();
    let file = said(
        store,
        "contester: reviews by noon",
        trace,
        &web,
        Trust::Workspace,
    )
    .await;
    let page = said(
        store,
        "contester: reviews by five",
        trace,
        &web,
        Trust::Untrusted,
    )
    .await;
    let later = said(
        store,
        "contester: reviews by six",
        trace,
        &web,
        Trust::Untrusted,
    )
    .await;
    let trusted = Fact::new("contester: reviews by noon", vec![file.id], 0.9);
    store.assert_fact(&trusted, None).await.unwrap();
    let contester = Fact::new("contester: reviews by five", vec![page.id], 0.9);
    store
        .assert_fact(&contester, Some(trusted.id))
        .await
        .unwrap();
    let newer = Fact::new("contester: reviews by six", vec![later.id], 0.9);
    store.assert_fact(&newer, Some(contester.id)).await.unwrap();

    let graph = store.graph(&Reading::new([web])).await.unwrap();
    let current = store.fact(newer.id).await.unwrap().unwrap();
    let replaced = graph
        .superseded
        .iter()
        .find(|node| node.id == contester.id)
        .unwrap();
    assert_eq!(replaced.contests, None, "a replaced fact contests nothing");
    let contesters: Vec<Id> = graph
        .edges
        .iter()
        .filter(|edge| edge.kind == Kind::Contests)
        .map(|edge| edge.from)
        .collect();
    let expected: Vec<Id> = current.contests.map(|_| newer.id).into_iter().collect();
    assert_eq!(contesters, expected, "only a current fact contests");
    let node = graph
        .facts
        .iter()
        .find(|node| node.id == trusted.id)
        .unwrap();
    assert_eq!(node.contested, !expected.is_empty());
    store.forget(trace).await.unwrap();
}

pub(super) async fn a_forgotten_fact_leaves_the_graph_with_its_edges(store: &dyn Store) {
    let (web, _) = own_scopes();
    let trace = Id::new();
    let older = said(
        store,
        "forgotten graph: staging is shared",
        trace,
        &web,
        Trust::Person,
    )
    .await;
    let newer = said(
        store,
        "forgotten graph: staging is per branch",
        Id::new(),
        &web,
        Trust::Person,
    )
    .await;
    let page = said(
        store,
        "forgotten graph: staging is gone",
        Id::new(),
        &web,
        Trust::Untrusted,
    )
    .await;
    let first = Fact::new("forgotten graph: staging is shared", vec![older.id], 0.9);
    store.assert_fact(&first, None).await.unwrap();
    let second = Fact::new(
        "forgotten graph: staging is per branch",
        vec![newer.id],
        0.9,
    );
    store.assert_fact(&second, Some(first.id)).await.unwrap();
    let poison = Fact::new("forgotten graph: staging is gone", vec![page.id], 0.9);
    store.assert_fact(&poison, Some(second.id)).await.unwrap();

    store.forget_episode(page.id).await.unwrap();
    let graph = store.graph(&Reading::new([web.clone()])).await.unwrap();
    assert_eq!(
        ids(&graph.facts),
        HashSet::from([second.id]),
        "the contesting fact went with its source"
    );
    assert!(!graph.facts[0].contested);
    assert!(graph.edges.iter().all(|edge| edge.kind != Kind::Contests));
    assert!(graph.episodes.iter().all(|moment| moment.id != page.id));

    store.forget_episode(newer.id).await.unwrap();
    let graph = store.graph(&Reading::new([web.clone()])).await.unwrap();
    assert_eq!(
        ids(&graph.facts),
        HashSet::from([first.id]),
        "what it replaced is current again"
    );
    assert!(graph.superseded.is_empty());
    assert_eq!(graph.facts[0].superseded_by, None);
    assert_eq!(graph.edges, [edge(first.id, older.id, Kind::Derived)]);
    let text = serde_json::to_string(&graph).unwrap();
    assert!(
        !text.contains("per branch") && !text.contains("is gone"),
        "{text}"
    );

    store.forget(trace).await.unwrap();
}
