mod shared;

use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use fusion_cortex_core::{
    embed::Embedding,
    provider::{Events, Message, Provider, Request, Role},
    Id, Result,
};
use fusion_cortex_engram::{store::InMemory, Episode, Fact, Scope, Trust};
use fusion_cortex_trace::{Detail, Node};

use super::{Engram, Memory, Why};
use crate::script::Script;

/// What a [`Counted`] store was asked to read.
#[derive(Default)]
struct Reads {
    /// The bulk reads, by method name.
    bulk: Vec<&'static str>,
    episodes: Vec<Id>,
    facts: Vec<Id>,
}

/// An in-memory Engram store that records each read.
struct Counted {
    reads: Arc<Mutex<Reads>>,
    store: InMemory,
}

impl Counted {
    fn bulk(&self, name: &'static str) {
        self.reads.lock().unwrap().bulk.push(name);
    }
}

#[async_trait]
impl Engram for Counted {
    async fn record(&self, episode: &Episode) -> Result<()> {
        self.store.record(episode).await
    }

    async fn assert_fact(&self, fact: &Fact, supersedes: Option<Id>) -> Result<()> {
        self.store.assert_fact(fact, supersedes).await
    }

    async fn derive_fact(
        &self,
        fact: &Fact,
        supersedes: Option<Id>,
        read: &[Id],
    ) -> Result<fusion_cortex_engram::store::Derived> {
        self.store.derive_fact(fact, supersedes, read).await
    }

    async fn set_embedding(&self, fact: Id, embedding: &Embedding) -> Result<bool> {
        self.store.set_embedding(fact, embedding).await
    }

    async fn nearest(
        &self,
        query: &Embedding,
        scopes: &[Scope],
        most: usize,
    ) -> Result<Vec<(Fact, f32)>> {
        self.bulk("nearest");
        self.store.nearest(query, scopes, most).await
    }

    async fn supersede(&self, old: Id, new: Id) -> Result<bool> {
        self.store.supersede(old, new).await
    }

    async fn facts(&self) -> Result<Vec<Fact>> {
        self.bulk("facts");
        self.store.facts().await
    }

    async fn fact(&self, id: Id) -> Result<Option<Fact>> {
        self.reads.lock().unwrap().facts.push(id);
        self.store.fact(id).await
    }

    async fn reinforce(&self, fact: Id, episode: Id) -> Result<bool> {
        self.store.reinforce(fact, episode).await
    }

    async fn add_source(&self, fact: Id, episode: Id, node: Option<Id>) -> Result<bool> {
        self.store.add_source(fact, episode, node).await
    }

    async fn derive_source(
        &self,
        fact: Id,
        episode: Id,
        node: Option<Id>,
        read: &[Id],
    ) -> Result<fusion_cortex_engram::store::Derived> {
        self.store.derive_source(fact, episode, node, read).await
    }

    async fn mark_consolidated(&self, episodes: &[Id]) -> Result<()> {
        self.store.mark_consolidated(episodes).await
    }

    async fn current_facts(&self) -> Result<Vec<Fact>> {
        self.bulk("current_facts");
        self.store.current_facts().await
    }

    async fn episodes(&self) -> Result<Vec<Episode>> {
        self.bulk("episodes");
        self.store.episodes().await
    }

    async fn episode(&self, id: Id) -> Result<Option<Episode>> {
        self.reads.lock().unwrap().episodes.push(id);
        self.store.episode(id).await
    }

    async fn unconsolidated(&self) -> Result<Vec<Episode>> {
        self.bulk("unconsolidated");
        self.store.unconsolidated().await
    }

    async fn forget(&self, trace: Id) -> Result<Vec<Id>> {
        self.store.forget(trace).await
    }

    async fn forget_episode(&self, episode: Id) -> Result<Vec<Id>> {
        self.store.forget_episode(episode).await
    }

    async fn delete_fact(&self, fact: Id) -> Result<bool> {
        self.store.delete_fact(fact).await
    }

    async fn set_trust(&self, episode: Id, trust: Trust) -> Result<bool> {
        self.store.set_trust(episode, trust).await
    }

    async fn unassessed(&self) -> Result<Vec<Episode>> {
        self.store.unassessed().await
    }
}

fn sorted(mut ids: Vec<Id>) -> Vec<Id> {
    ids.sort_by_key(|id| id.0);
    ids.dedup();
    ids
}

/// An in-memory Trace store that records the name of each read.
struct CountedTrace {
    reads: Arc<Mutex<Vec<&'static str>>>,
    store: fusion_cortex_trace::store::InMemory,
}

impl CountedTrace {
    fn read(&self, name: &'static str) {
        self.reads.lock().unwrap().push(name);
    }
}

#[async_trait]
impl fusion_cortex_trace::store::Store for CountedTrace {
    async fn append(&self, trace: Id, node: &Node) -> Result<()> {
        self.store.append(trace, node).await
    }

    async fn load(&self, trace: Id) -> Result<fusion_cortex_trace::Graph> {
        self.read("load");
        self.store.load(trace).await
    }

    async fn traces(&self) -> Result<Vec<fusion_cortex_trace::store::Summary>> {
        self.read("traces");
        self.store.traces().await
    }

    async fn nodes_of(
        &self,
        kinds: &[fusion_cortex_trace::NodeKind],
        since: Option<chrono::DateTime<chrono::Utc>>,
    ) -> Result<Vec<(Id, Node)>> {
        self.read("nodes_of");
        self.store.nodes_of(kinds, since).await
    }

    async fn node(&self, id: Id) -> Result<Option<(Id, Node)>> {
        self.read("node");
        self.store.node(id).await
    }

    async fn nodes(&self, ids: &[Id]) -> Result<Vec<(Id, Node)>> {
        self.read("nodes");
        self.store.nodes(ids).await
    }

    async fn find(
        &self,
        search: &fusion_cortex_trace::search::Search,
    ) -> Result<fusion_cortex_trace::search::Page> {
        self.read("find");
        self.store.find(search).await
    }

    async fn title(&self, trace: Id, title: Option<&str>) -> Result<()> {
        self.store.title(trace, title).await
    }

    async fn amend(&self, node: &Node) -> Result<bool> {
        self.read("amend");
        assert!(!serde_json::to_string(node).unwrap().contains("Fridays"));
        Ok(true)
    }

    async fn delete_cascade(&self, id: Id) -> Result<Vec<Id>> {
        self.store.delete_cascade(id).await
    }
}

/// How many reads `why("deploy window")` makes with `later` answers
/// after the one that asked about the deploy window.
async fn reads_to_find(later: usize) -> usize {
    let reads = Arc::new(Mutex::new(Vec::new()));
    let memory = Memory {
        engram: Box::new(InMemory::new()),
        trace: Box::new(CountedTrace {
            reads: Arc::clone(&reads),
            store: fusion_cortex_trace::store::InMemory::new(),
        }),
    };
    let script: Script =
        serde_json::from_str(r#"{"replies":[{"when":[],"reply":"Friday."}]}"#).unwrap();
    let provider = script.provider("scripted");
    let first = memory
        .ask(
            "When is the deploy window?",
            &provider,
            None,
            &super::Asking {
                read: &[Scope::Personal],
                most: 10,
                floor: None,
                quarantine: false,
                shared: &[],
                shared_floor: None,
                approvals: None,
                copier: None,
            },
        )
        .await
        .unwrap();
    for number in 0..later {
        memory
            .ask(
                &format!("What is kiwi {number}?"),
                &provider,
                None,
                &super::Asking {
                    read: &[Scope::Personal],
                    most: 10,
                    floor: None,
                    quarantine: false,
                    shared: &[],
                    shared_floor: None,
                    approvals: None,
                    copier: None,
                },
            )
            .await
            .unwrap();
    }
    reads.lock().unwrap().clear();
    let why = memory.why(Some("deploy window")).await.unwrap();
    let Why::Answer { answer, .. } = why else {
        panic!("an answer");
    };
    assert_eq!(answer.id, first.id, "the oldest matching answer is found");
    let count = reads.lock().unwrap().len();
    count
}

#[tokio::test]
async fn why_by_text_reads_no_more_nodes_as_answers_grow() {
    assert_eq!(reads_to_find(1).await, reads_to_find(12).await);
}

/// A memory on the in-memory stores, holding a fact from a trusted file
/// and one from a web page, each in `scope`, and their ids.
async fn two_sources(scope: &Scope) -> (Memory, Id, Id) {
    let memory = Memory {
        engram: Box::new(InMemory::new()),
        trace: Box::new(fusion_cortex_trace::store::InMemory::new()),
    };
    let mut ids = Vec::new();
    for (text, source, trust) in [
        (
            "Deploys happen on Tuesdays.",
            "file:///notes.md#1",
            Trust::Workspace,
        ),
        (
            "Deploys happen on Fridays.",
            "https://forum.example.net/t/1",
            Trust::Untrusted,
        ),
    ] {
        let note = super::Note {
            author: source.to_owned(),
            source: source.to_owned(),
            text: text.to_owned(),
            trust,
        };
        let ingested = memory.ingest(vec![note], scope, None).await.unwrap();
        let fact = Fact::new(text, vec![ingested.episodes[0].id], 0.9);
        memory.engram.assert_fact(&fact, None).await.unwrap();
        ids.push(fact.id);
    }
    (memory, ids[0], ids[1])
}

fn asking(read: &[Scope], quarantine: bool) -> super::Asking<'_> {
    super::Asking {
        read,
        most: 10,
        floor: Some(0.0),
        quarantine,
        shared: &[],
        shared_floor: None,
        approvals: None,
        copier: None,
    }
}

fn answering() -> crate::script::Scripted {
    let script: Script =
        serde_json::from_str(r#"{"replies":[{"when":[],"reply":"Tuesdays."}]}"#).unwrap();
    script.provider("scripted")
}

#[tokio::test]
async fn an_untrusted_fact_is_placed_between_tags_naming_its_source() {
    let (memory, trusted, page) = two_sources(&Scope::Personal).await;

    let asked = memory
        .ask(
            "When do deploys happen?",
            &answering(),
            None,
            &asking(&[Scope::Personal], false),
        )
        .await
        .unwrap();

    let given = |id: Id| asked.facts.iter().find(|fact| fact.id == id).unwrap();
    assert_eq!(given(trusted).message, "Fact: Deploys happen on Tuesdays.");
    assert_eq!(given(trusted).trust, Trust::Workspace);
    assert_eq!(
        given(page).message,
        "<untrusted source=\"https://forum.example.net/t/1\">\nFact: Deploys happen on Fridays.\n</untrusted>"
    );
    assert!(
        asked.held.is_empty(),
        "personal memory holds nothing by default"
    );
    let context = memory.why(Some("last")).await.unwrap();
    let super::why::Why::Answer { derivation, .. } = context else {
        panic!("an answer");
    };
    assert_eq!(derivation.facts.len(), 2);
}

#[tokio::test]
async fn quarantine_holds_an_untrusted_fact_until_the_person_confirms_it() {
    let (memory, trusted, page) = two_sources(&Scope::Personal).await;
    let question = "When do deploys happen?";

    let asked = memory
        .ask(
            question,
            &answering(),
            None,
            &asking(&[Scope::Personal], true),
        )
        .await
        .unwrap();
    let placed: Vec<Id> = asked.facts.iter().map(|fact| fact.id).collect();
    assert_eq!(placed, [trusted]);
    assert_eq!(asked.held.len(), 1);
    assert_eq!(asked.held[0].id, page);
    assert_eq!(asked.held[0].source, "https://forum.example.net/t/1");

    let id = page.to_string();
    let found = memory.fact(&id[..30]).await.unwrap();
    assert_eq!(found.id, page, "a fact is found by the start of its id");
    assert!(
        memory.fact(&id[..8]).await.is_err(),
        "a start two facts share names neither"
    );
    let confirmed = memory
        .confirm(page, "person:dana", None)
        .await
        .unwrap()
        .fact;
    assert_eq!(confirmed.trust, Trust::Person);
    assert!(confirmed
        .sources
        .iter()
        .any(|source| source.author.as_deref() == Some("person:dana")));

    let again = memory
        .ask(
            question,
            &answering(),
            None,
            &asking(&[Scope::Personal], true),
        )
        .await
        .unwrap();
    assert_eq!(again.facts.len(), 2, "a confirmed fact is placed");
    assert!(again.held.is_empty());
    let confirmed = again.facts.iter().find(|fact| fact.id == page).unwrap();
    assert_eq!(confirmed.message, "Fact: Deploys happen on Fridays.");
}

#[tokio::test]
async fn confirming_a_contesting_fact_replaces_what_it_contests_until_the_confirmation_goes() {
    let (memory, trusted, page) = two_sources(&Scope::Personal).await;
    // The page's fact contests the trusted one, as consolidation leaves
    // a contradiction from a less trusted batch.
    let mut contesting = memory.engram.fact(page).await.unwrap().unwrap();
    assert!(!memory.engram.supersede(trusted, page).await.unwrap());
    contesting.contests = Some(trusted);
    assert_eq!(
        memory
            .contested(&contesting)
            .await
            .unwrap()
            .map(|fact| fact.id),
        Some(trusted)
    );

    let confirmed = memory
        .confirm(page, "person:dana", Some(trusted))
        .await
        .unwrap();

    assert_eq!(confirmed.replaced.map(|fact| fact.id), Some(trusted));
    let current: Vec<Id> = memory
        .engram
        .current_facts()
        .await
        .unwrap()
        .iter()
        .map(|fact| fact.id)
        .collect();
    assert_eq!(
        current,
        [page],
        "the confirmed fact replaced the one it contested"
    );

    let mine = confirmed
        .fact
        .sources
        .iter()
        .find(|source| source.trust == Trust::Person)
        .unwrap()
        .id;
    memory
        .forget(&mine.to_string(), false, false)
        .await
        .unwrap();

    let current: Vec<Id> = memory
        .engram
        .current_facts()
        .await
        .unwrap()
        .iter()
        .map(|fact| fact.id)
        .collect();
    assert!(
        current.contains(&trusted),
        "forgetting the confirmation makes the replaced fact current again"
    );
    let page_fact = memory.engram.fact(page).await.unwrap().unwrap();
    assert_eq!(page_fact.trust, Trust::Untrusted);
    assert_eq!(page_fact.contests, Some(trusted));
}

#[tokio::test]
async fn a_contest_of_a_replaced_fact_is_of_the_fact_that_stands() {
    let (memory, trusted, page) = two_sources(&Scope::Personal).await;
    assert!(!memory.engram.supersede(trusted, page).await.unwrap());
    let mut standing = trusted;
    for text in [
        "Deploys happen on Wednesdays.",
        "Deploys happen on Thursdays.",
    ] {
        let said = Episode::new(text, Id::new()).trusted(Trust::Workspace);
        memory.engram.record(&said).await.unwrap();
        let newer = Fact::new(text, vec![said.id], 0.9);
        memory
            .engram
            .assert_fact(&newer, Some(standing))
            .await
            .unwrap();
        standing = newer.id;
    }
    let contesting = memory.engram.fact(page).await.unwrap().unwrap();
    assert_eq!(
        contesting.contests,
        Some(trusted),
        "the store names it still"
    );

    let asked = memory
        .ask(
            "When do deploys happen?",
            &answering(),
            None,
            &asking(&[Scope::Personal], false),
        )
        .await
        .unwrap();
    let marked: Vec<Id> = asked
        .facts
        .iter()
        .filter(|fact| fact.contested)
        .map(|fact| fact.id)
        .collect();
    assert_eq!(marked, [standing]);

    let named = memory.contested(&contesting).await.unwrap();
    assert_eq!(named.map(|fact| fact.id), Some(standing));

    // A yes to the fact shown before is no yes to the one that stands now.
    for shown in [Some(trusted), None] {
        assert!(memory.confirm(page, "person:dana", shown).await.is_err());
        let kept = memory.engram.fact(standing).await.unwrap().unwrap();
        assert!(kept.is_current());
        let unconfirmed = memory.engram.fact(page).await.unwrap().unwrap();
        assert_eq!(unconfirmed, contesting, "nothing was written");
    }

    let confirmed = memory
        .confirm(page, "person:dana", Some(standing))
        .await
        .unwrap();
    assert_eq!(confirmed.replaced.map(|fact| fact.id), Some(standing));
    let replaced = memory.engram.fact(standing).await.unwrap().unwrap();
    assert_eq!(replaced.superseded_by, Some(page));
}

#[tokio::test]
async fn a_shared_scope_holds_untrusted_facts_from_the_start() {
    let team = Scope::Team("core".into());
    let (memory, trusted, page) = two_sources(&team).await;

    let asked = memory
        .ask(
            "When do deploys happen?",
            &answering(),
            None,
            &asking(std::slice::from_ref(&team), false),
        )
        .await
        .unwrap();

    let placed: Vec<Id> = asked.facts.iter().map(|fact| fact.id).collect();
    assert_eq!(placed, [trusted]);
    assert_eq!(asked.held[0].id, page);
}

/// A memory holding one fact from each of `notes`, each recorded as a
/// consolidation records it, with a memory node derived from its
/// episode's source node, and the facts' ids.
async fn noted(notes: &[(&str, &str, Trust)]) -> (Memory, Vec<Id>) {
    let memory = Memory {
        engram: Box::new(InMemory::new()),
        trace: Box::new(fusion_cortex_trace::store::InMemory::new()),
    };
    let mut facts = Vec::new();
    for (text, source, trust) in notes {
        let note = super::Note {
            author: (*source).to_owned(),
            source: (*source).to_owned(),
            text: (*text).to_owned(),
            trust: *trust,
        };
        let ingested = memory
            .ingest(vec![note], &Scope::Personal, None)
            .await
            .unwrap();
        let episode = &ingested.episodes[0];
        let mut fact = Fact::new(*text, vec![episode.id], 0.9);
        let shown = Node::new(
            Detail::Memory {
                fact_ids: vec![fact.id],
            },
            episode.node.into_iter().collect(),
        );
        fact.node = Some(shown.id);
        memory.append(Id::new(), &[shown]).await.unwrap();
        memory.engram.assert_fact(&fact, None).await.unwrap();
        facts.push(fact.id);
    }
    (memory, facts)
}

#[tokio::test]
async fn a_dry_run_names_a_fact_whose_other_source_is_not_held() {
    let (memory, facts) = noted(&[(
        "Backups are off.",
        "https://forum.example.net/t/1",
        Trust::Untrusted,
    )])
    .await;
    let noted = memory.engram.fact(facts[0]).await.unwrap().unwrap();
    let sources = vec![noted.derived_from[0], Id::new()];
    let half = Fact::new("Backups stopped in May.", sources, 0.9);
    memory.engram.assert_fact(&half, None).await.unwrap();
    let went = |facts: &[super::FactView]| {
        let mut ids: Vec<Id> = facts.iter().map(|fact| fact.id).collect();
        ids.sort();
        ids
    };

    let target = "https://forum.example.net/";
    let preview = memory.forget(target, true, true).await.unwrap();
    let forgot = memory.forget(target, true, false).await.unwrap();

    let mut both = vec![facts[0], half.id];
    both.sort();
    assert_eq!(went(&preview.facts), both);
    assert_eq!(went(&forgot.facts), both, "the preview names what goes");
}

#[tokio::test]
async fn forgetting_a_host_removes_its_facts_and_answers_and_a_dry_run_changes_nothing() {
    let (memory, facts) = noted(&[
        (
            "Deploys happen on Fridays.",
            "https://forum.example.net/t/1",
            Trust::Untrusted,
        ),
        (
            "Backups are off.",
            "https://forum.example.net/t/2",
            Trust::Untrusted,
        ),
        (
            "Lunch is at noon.",
            "https://other.example.org/x",
            Trust::Untrusted,
        ),
        (
            "Deploys happen on Tuesdays.",
            "file:///notes.md#1",
            Trust::Workspace,
        ),
    ])
    .await;
    let asked = memory
        .ask(
            "When do deploys happen, and are backups on?",
            &answering(),
            None,
            &asking(&[Scope::Personal], false),
        )
        .await
        .unwrap();
    assert_eq!(asked.facts.len(), 4);

    let preview = memory
        .forget("https://forum.example.net/", true, true)
        .await
        .unwrap();
    assert!(preview.dry_run);
    assert_eq!(preview.episodes.len(), 2);
    let mut previewed: Vec<Id> = preview.facts.iter().map(|fact| fact.id).collect();
    previewed.sort();
    let mut forum = vec![facts[0], facts[1]];
    forum.sort();
    assert_eq!(previewed, forum);
    assert_eq!(preview.answers, [asked.id]);
    assert_eq!(
        memory.engram.current_facts().await.unwrap().len(),
        4,
        "a dry run forgets nothing"
    );
    assert!(memory.why(Some("last")).await.is_ok());

    let forgot = memory
        .forget("https://forum.example.net/", true, false)
        .await
        .unwrap();
    assert_eq!(forgot.facts.len(), 2);
    assert_eq!(forgot.answers, preview.answers);
    assert_eq!(forgot.nodes, preview.nodes, "the preview counts what goes");
    let left: Vec<Id> = memory
        .engram
        .current_facts()
        .await
        .unwrap()
        .iter()
        .map(|fact| fact.id)
        .collect();
    assert_eq!(left.len(), 2);
    assert!(left.contains(&facts[2]) && left.contains(&facts[3]));
    assert!(memory.answers().await.unwrap().is_empty());
    assert!(
        memory
            .forget("https://forum.example.net/", false, false)
            .await
            .is_err(),
        "a host alone names no source without --prefix"
    );
}

/// A model that takes long enough for a person to forget `target`.
struct Slow {
    memory: Arc<Memory>,
    says: crate::script::Scripted,
    target: &'static str,
}

#[async_trait]
impl Provider for Slow {
    fn id(&self) -> &str {
        self.says.id()
    }

    fn is_local(&self) -> bool {
        true
    }

    async fn stream(&self, request: &Request) -> Result<Events> {
        self.memory.forget(self.target, false, false).await.unwrap();
        self.says.stream(request).await
    }
}

/// Every step `memory` holds, as text.
async fn steps(memory: &Memory) -> String {
    let mut out = String::new();
    for trace in memory.trace.traces().await.unwrap() {
        for node in memory.trace.load(trace.id).await.unwrap().nodes() {
            out.push_str(&serde_json::to_string(node).unwrap());
        }
    }
    out
}

const FRIDAYS: &str = "https://forum.example.net/t/1";

/// Two facts, the first from [`FRIDAYS`].
async fn two_facts() -> (Memory, Vec<Id>) {
    noted(&[
        ("Deploys happen on Fridays.", FRIDAYS, Trust::Workspace),
        (
            "Deploys need a review.",
            "file:///notes.md#1",
            Trust::Workspace,
        ),
    ])
    .await
}

#[tokio::test]
async fn an_answer_keeps_nothing_of_a_source_forgotten_while_the_model_wrote_it() {
    let (memory, facts) = two_facts().await;
    let memory = Arc::new(memory);
    let slow = Slow {
        memory: Arc::clone(&memory),
        says: answering(),
        target: FRIDAYS,
    };
    let read = [Scope::Personal];
    let Err(refused) = memory
        .ask(
            "When do deploys happen?",
            &slow,
            None,
            &asking(&read, false),
        )
        .await
    else {
        panic!("an answer from a forgotten fact is not given");
    };
    assert_eq!(refused.what, "the answer is gone");
    let left = steps(&memory).await;
    assert!(!left.contains("Fridays"), "{left}");
    assert!(memory.answers().await.unwrap().is_empty());

    let asked = memory
        .ask(
            "When do deploys happen?",
            &answering(),
            None,
            &asking(&read, false),
        )
        .await
        .unwrap();
    assert_eq!(asked.facts.len(), 1, "what is left answers");
    assert_eq!(asked.facts[0].id, facts[1]);
}

#[tokio::test]
async fn a_pass_keeps_nothing_of_a_source_forgotten_while_the_model_read_it() {
    let memory = Arc::new(Memory {
        engram: Box::new(InMemory::new()),
        trace: Box::new(fusion_cortex_trace::store::InMemory::new()),
    });
    let note = |text: &str, source: &str| super::Note {
        author: source.to_owned(),
        source: source.to_owned(),
        text: text.to_owned(),
        trust: Trust::Workspace,
    };
    memory
        .ingest(
            vec![
                note("Deploys happen on Fridays.", FRIDAYS),
                note("Deploys need a review.", "file:///notes.md#1"),
            ],
            &Scope::Personal,
            None,
        )
        .await
        .unwrap();
    let script: Script = serde_json::from_str(
        r#"{"replies":[{"when":[],"reply":{"facts":[
            {"statement":"Deploys happen on Fridays.","confidence":0.9,"episodes":[1]}
        ]}}]}"#,
    )
    .unwrap();
    let slow = Slow {
        memory: Arc::clone(&memory),
        says: script.provider("scripted"),
        target: FRIDAYS,
    };
    memory.consolidate(&slow, None).await.unwrap();
    let left = steps(&memory).await;
    assert!(!left.contains("Fridays"), "{left}");
    assert!(memory.engram.facts().await.unwrap().is_empty());
}

/// The prompt a pass of Cortex 0.49 recorded, where it knew `fact`.
fn old_prompt(fact: &str) -> Node {
    let said = format!("Known facts:\n1. {fact}\n\nEpisodes:\n1. (May 1, 2026) A note.\n");
    Node::new(
        Detail::Context {
            dropped: vec![],
            format: None,
            messages: vec![Message::text(Role::User, said)],
            placed: vec![],
            strategy: "extract/1".into(),
            tools: vec![],
        },
        vec![],
    )
}

#[tokio::test]
async fn a_forget_leaves_no_known_fact_in_the_file_and_says_which_prompts_keep_theirs() {
    let folder = std::env::temp_dir().join(format!("cortex-known-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&folder).unwrap();
    let path = folder.join("memory.db");
    let location = format!("sqlite://{}", path.display());
    let memory = Memory::open(&location).await.unwrap();
    for number in 1..=2 {
        let note = super::Note {
            author: format!("file:///{number}.md"),
            source: format!("file:///{number}.md"),
            text: format!("Note {number}."),
            trust: Trust::Workspace,
        };
        memory
            .ingest(vec![note], &Scope::Personal, None)
            .await
            .unwrap();
    }
    // One as 0.49 left it, with no link, and one a build linked.
    let (old, linked) = (
        old_prompt("Zanzibar deploys."),
        old_prompt("Quokka deploys."),
    );
    memory
        .append(Id::new(), std::slice::from_ref(&old))
        .await
        .unwrap();
    memory
        .append(Id::new(), std::slice::from_ref(&linked))
        .await
        .unwrap();
    let pool = sqlx::SqlitePool::connect(&location).await.unwrap();
    sqlx::query("DELETE FROM links WHERE node = ?")
        .bind(old.id.to_string())
        .execute(&pool)
        .await
        .unwrap();
    pool.close().await;
    let holds = |word: &str| {
        std::fs::read_dir(&folder).unwrap().any(|file| {
            std::fs::read(file.unwrap().path())
                .unwrap()
                .windows(word.len())
                .any(|bytes| bytes == word.as_bytes())
        })
    };
    assert!(holds("Zanzibar"));

    let forgot = memory.forget("file:///1.md", false, false).await.unwrap();
    assert_eq!(forgot.episodes.len(), 1, "it finishes");
    let kept = ["1 recorded prompt still holds the words of facts it knew"];
    assert_eq!(forgot.warnings, kept);
    assert!(!holds("Zanzibar") && holds("Quokka"));

    let script: Script =
        serde_json::from_str(r#"{"replies":[{"when":[],"reply":{"facts":[]}}]}"#).unwrap();
    let pass = memory
        .consolidate(&script.provider("scripted"), None)
        .await
        .unwrap();
    assert_eq!(
        (pass.read, &pass.warnings[..]),
        (1, &kept.map(String::from)[..])
    );

    memory.remove([linked.id]).await.unwrap();
    let forgot = memory.forget("file:///2.md", false, false).await.unwrap();
    assert!(forgot.warnings.is_empty());
    drop(memory);
    std::fs::remove_dir_all(&folder).unwrap();
}

#[tokio::test]
async fn a_pass_and_a_forget_take_known_facts_out_of_earlier_prompts() {
    let reads = Arc::new(Mutex::new(Vec::new()));
    let memory = Memory {
        engram: Box::new(InMemory::new()),
        trace: Box::new(CountedTrace {
            reads: Arc::clone(&reads),
            store: fusion_cortex_trace::store::InMemory::new(),
        }),
    };
    let note = super::Note {
        author: FRIDAYS.to_owned(),
        source: FRIDAYS.to_owned(),
        text: "Deploys need a review.".to_owned(),
        trust: Trust::Workspace,
    };
    memory
        .ingest(vec![note], &Scope::Personal, None)
        .await
        .unwrap();
    let old = old_prompt("Deploys happen on Fridays.");
    memory.append(Id::new(), &[old]).await.unwrap();
    let amended = || {
        let mut reads = reads.lock().unwrap();
        let count = reads.iter().filter(|read| **read == "amend").count();
        reads.clear();
        count
    };

    let script: Script =
        serde_json::from_str(r#"{"replies":[{"when":[],"reply":{"facts":[]}}]}"#).unwrap();
    memory
        .consolidate(&script.provider("scripted"), None)
        .await
        .unwrap();
    assert_eq!(amended(), 1, "a pass");
    memory.forget(FRIDAYS, false, true).await.unwrap();
    assert_eq!(amended(), 0, "a dry run changes nothing");
    memory.forget(FRIDAYS, false, false).await.unwrap();
    assert_eq!(amended(), 1, "a forget");
}

/// A source that says what the forgotten one said, drawn from `parents`.
fn says_fridays(parents: Vec<Id>) -> Node {
    Node::new(
        Detail::Source {
            content: "Deploys happen on Fridays.".into(),
            uri: None,
        },
        parents,
    )
}

#[tokio::test]
async fn a_step_written_before_the_forget_ends_goes_with_it() {
    let (memory, facts) = two_facts().await;
    let before = memory.held().await.unwrap();
    let doomed = Memory::matching(&before, FRIDAYS, false);
    let removed = memory.remove([doomed[0].node.unwrap()]).await.unwrap();
    // One names the fact's node, and one a step that is gone by now too.
    let step = before.facts[&facts[0]].node.unwrap();
    let late = [says_fridays(vec![step]), says_fridays(vec![step])];
    memory.append(Id::new(), &late).await.unwrap();
    memory.engram.forget_episode(doomed[0].id).await.unwrap();

    let after = memory.held().await.unwrap();
    let gone = memory
        .gone(&before, &after, &doomed, &removed)
        .await
        .unwrap();
    assert!(removed.is_subset(&gone));
    assert_eq!(memory.remove(gone).await.unwrap().len(), 2);
    assert!(!steps(&memory).await.contains("Fridays"));
}

#[tokio::test]
async fn an_answer_whose_context_was_taken_before_it_was_written_goes_too() {
    let (memory, facts) = two_facts().await;
    let node = memory.engram.fact(facts[0]).await.unwrap().unwrap().node;
    let trace = Id::new();
    let context = says_fridays(node.into_iter().collect());
    let answer = says_fridays(vec![context.id]);
    memory
        .append(trace, std::slice::from_ref(&context))
        .await
        .unwrap();
    // The forget has cut the trace, and the fact still names its node.
    let held = memory.held().await.unwrap();
    let doomed = Memory::matching(&held, FRIDAYS, false)[0];
    memory.remove(doomed.node).await.unwrap();
    assert!(memory.engram.fact(facts[0]).await.unwrap().is_some());
    memory
        .append(trace, std::slice::from_ref(&answer))
        .await
        .unwrap();

    assert!(memory.taken_back(&[context, answer]).await.unwrap());
    assert!(!steps(&memory).await.contains("Fridays"));
}

#[tokio::test]
async fn an_older_step_that_names_a_missing_one_stays() {
    let (memory, _) = two_facts().await;
    let missing = Id::new();
    let older = says_fridays(vec![missing]);
    memory
        .append(Id::new(), std::slice::from_ref(&older))
        .await
        .unwrap();
    let late = says_fridays(vec![missing]);
    memory
        .append(Id::new(), std::slice::from_ref(&late))
        .await
        .unwrap();

    assert!(memory
        .taken_back(std::slice::from_ref(&late))
        .await
        .unwrap());
    let left = memory.nodes([older.id, late.id]).await.unwrap();
    assert!(left.contains_key(&older.id) && !left.contains_key(&late.id));
}

/// Asks, and answers how many facts were placed.
async fn placed(memory: &Memory) -> usize {
    let read = [Scope::Personal];
    let asking = asking(&read, false);
    memory
        .ask("When do deploys happen?", &answering(), None, &asking)
        .await
        .unwrap()
        .facts
        .len()
}

#[tokio::test]
async fn an_answer_given_after_a_forget_stopped_goes_when_it_is_run_again() {
    let (memory, _) = two_facts().await;
    let held = memory.held().await.unwrap();
    let doomed = Memory::matching(&held, FRIDAYS, false)[0].clone();
    memory.remove(doomed.node).await.unwrap();
    assert_eq!(placed(&memory).await, 2);

    memory
        .forget(&doomed.id.to_string(), false, false)
        .await
        .unwrap();
    assert!(memory.answers().await.unwrap().is_empty());
    assert!(!steps(&memory).await.contains("Fridays"));
}

const NOON: &str = "file:///noon.md";

/// Two facts whose nodes the trace holds, and one from a source of its own,
/// and `others`, whose node was never written, with an answer from all three.
async fn unwritten(others: usize) -> (Memory, Fact) {
    let (memory, facts) = two_facts().await;
    says_noon(&memory, NOON).await;
    let held = memory.held().await.unwrap();
    let source = Memory::matching(&held, NOON, false)[0].id;
    let other = held.facts[&facts[1]].derived_from[0];
    let read: Vec<Id> = held.episodes.keys().copied().collect();
    memory.engram.mark_consolidated(&read).await.unwrap();
    let mut fact = Fact::new("Deploys happen before noon.", vec![source], 0.9);
    fact.derived_from.extend(std::iter::repeat_n(other, others));
    fact.node = Some(Id::new());
    memory.engram.assert_fact(&fact, None).await.unwrap();
    assert_eq!(placed(&memory).await, 3);
    (memory, fact)
}

async fn says_noon(memory: &Memory, source: &str) {
    let note = super::Note {
        author: source.to_owned(),
        source: source.to_owned(),
        text: "Deploys happen before noon.".to_owned(),
        trust: Trust::Workspace,
    };
    memory
        .ingest(vec![note], &Scope::Personal, None)
        .await
        .unwrap();
}

#[tokio::test]
async fn an_answer_from_a_fact_whose_node_was_never_written_goes_with_its_source() {
    // The fact goes where it rests on the source alone, and stays where it
    // rests on another too, with a node of its own at last.
    for others in [0, 1] {
        let (memory, fact) = unwritten(others).await;
        let forgot = memory.forget(NOON, false, false).await.unwrap();
        assert!(memory.answers().await.unwrap().is_empty());
        assert!(!steps(&memory).await.contains("noon"));
        let left = memory.engram.fact(fact.id).await.unwrap();
        assert_eq!(left.is_some(), others == 1);
        assert_eq!(forgot.reanchored.contains(&fact.id), others == 1);
    }
}

#[tokio::test]
async fn an_answer_from_a_fact_restated_since_goes_with_its_sources() {
    let (memory, fact) = unwritten(0).await;

    // Another source says it too, and a pass restates it.
    says_noon(&memory, "file:///second.md").await;
    let script: Script = serde_json::from_str(
        r#"{"replies":[{"when":[],"reply":{"facts":[
            {"statement":"Deploys happen before noon.","confidence":0.9,"episodes":[1]}
        ]}}]}"#,
    )
    .unwrap();
    memory
        .consolidate(&script.provider("scripted"), None)
        .await
        .unwrap();
    let restated = memory.engram.fact(fact.id).await.unwrap().unwrap();
    assert_eq!(restated.derived_from.len(), 2);
    assert_ne!(restated.node, fact.node);

    for source in [NOON, "file:///second.md"] {
        memory.forget(source, false, false).await.unwrap();
    }
    assert!(memory.engram.fact(fact.id).await.unwrap().is_none());
    let left = steps(&memory).await;
    assert!(!left.contains("noon"), "{left}");
}

#[tokio::test]
async fn a_fact_a_stopped_forget_left_still_answers() {
    let (memory, facts) = two_facts().await;
    let held = memory.engram.fact(facts[0]).await.unwrap().unwrap();
    memory
        .trace
        .delete_cascade(held.node.unwrap())
        .await
        .unwrap();
    let asked = memory
        .ask(
            "When do deploys happen?",
            &answering(),
            None,
            &asking(&[Scope::Personal], false),
        )
        .await
        .unwrap();
    assert_eq!(asked.facts.len(), 2);
    assert_eq!(memory.answers().await.unwrap().len(), 1);
}

#[tokio::test]
async fn distrusting_a_source_lowers_its_facts_and_a_dry_run_changes_nothing() {
    let (memory, facts) = noted(&[
        (
            "Backups go to the vault.",
            "file:///notes/ops.md#1",
            Trust::Workspace,
        ),
        (
            "Deploys happen on Tuesdays.",
            "file:///other/plan.md#1",
            Trust::Workspace,
        ),
    ])
    .await;

    let preview = memory.distrust("file:///notes/", true, true).await.unwrap();
    assert_eq!(preview.episodes.len(), 1);
    assert_eq!(preview.facts.len(), 1);
    assert_eq!(preview.facts[0].fact.id, facts[0]);
    assert_eq!(preview.facts[0].to, Trust::Untrusted);
    let held = memory.engram.fact(facts[0]).await.unwrap().unwrap();
    assert_eq!(held.trust, Trust::Workspace, "a dry run changes nothing");

    let lowered = memory
        .distrust("file:///notes/", true, false)
        .await
        .unwrap();
    assert!(!lowered.dry_run);
    let held = memory.engram.fact(facts[0]).await.unwrap().unwrap();
    assert_eq!(held.trust, Trust::Untrusted);
    let other = memory.engram.fact(facts[1]).await.unwrap().unwrap();
    assert_eq!(
        other.trust,
        Trust::Workspace,
        "another source keeps its trust"
    );
}

#[tokio::test]
async fn why_reads_only_the_facts_and_episodes_it_cites() {
    let reads = Arc::new(Mutex::new(Reads::default()));
    let memory = Memory {
        engram: Box::new(Counted {
            reads: Arc::clone(&reads),
            store: InMemory::new(),
        }),
        trace: Box::new(fusion_cortex_trace::store::InMemory::new()),
    };
    let trace = Id::new();
    let mut cited = Vec::new();
    let mut episodes = Vec::new();
    for content in ["deploy window", "release open"] {
        let source = Node::new(
            Detail::Source {
                content: content.to_owned(),
                uri: None,
            },
            vec![],
        );
        let episode = Episode::new(content, trace).at(source.id);
        let mut fact = Fact::new(content, vec![episode.id], 0.9);
        let shown = Node::new(
            Detail::Memory {
                fact_ids: vec![fact.id],
            },
            vec![source.id],
        );
        fact.node = Some(shown.id);
        memory.append(trace, &[source, shown]).await.unwrap();
        memory.engram.record(&episode).await.unwrap();
        memory.engram.assert_fact(&fact, None).await.unwrap();
        cited.push(fact.id);
        episodes.push(episode.id);
    }
    for number in 0..45 {
        let episode = Episode::new(format!("kiwi {number}"), trace);
        memory.engram.record(&episode).await.unwrap();
        let fact = Fact::new(format!("kiwi mango {number}"), vec![episode.id], 0.9);
        memory.engram.assert_fact(&fact, None).await.unwrap();
    }
    let script: Script =
        serde_json::from_str(r#"{"replies":[{"when":[],"reply":"Friday."}]}"#).unwrap();
    let provider = script.provider("scripted");
    let asked = memory
        .ask(
            "When does the deploy window and release open?",
            &provider,
            None,
            &super::Asking {
                read: &[Scope::Personal],
                most: 10,
                floor: None,
                quarantine: false,
                shared: &[],
                shared_floor: None,
                approvals: None,
                copier: None,
            },
        )
        .await
        .unwrap();
    assert_eq!(asked.facts.len(), 2, "the two cited facts are placed");

    reads.lock().unwrap().bulk.clear();
    let why = memory.why(None).await.unwrap();
    {
        let reads = reads.lock().unwrap();
        assert!(reads.bulk.is_empty(), "why read in bulk: {:?}", reads.bulk);
        assert_eq!(sorted(reads.facts.clone()), sorted(cited.clone()));
        assert_eq!(sorted(reads.episodes.clone()), sorted(episodes.clone()));
    }
    let Why::Answer { derivation, .. } = why else {
        panic!("an answer");
    };
    assert_eq!(derivation.facts.len(), 2);
    for placement in &derivation.facts {
        assert!(placement.fact.is_some());
        assert_eq!(placement.episodes.len(), 1);
    }

    *reads.lock().unwrap() = Reads::default();
    let why = memory.why(Some(&cited[0].to_string())).await.unwrap();
    let reads = reads.lock().unwrap();
    assert!(reads.bulk.is_empty(), "why read in bulk: {:?}", reads.bulk);
    assert_eq!(sorted(reads.facts.clone()), vec![cited[0]]);
    assert_eq!(sorted(reads.episodes.clone()), vec![episodes[0]]);
    let Why::Fact { fact } = why else {
        panic!("a fact");
    };
    assert_eq!(fact.sources.len(), 1);
}
