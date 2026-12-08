//! The journal: what a session writes about a piece of work for the sessions
//! after it.
//!
//! An [`Entry`] is a handover, a decision, a finding, or a note about one
//! item, such as a backlog item or a queue row (`fusion#524`). Each entry
//! names its writer, carries a [`Scope`] as an episode does, and is never
//! edited. A later entry supersedes an earlier one, and the earlier one stays,
//! so the journal can say what a session was told when it started.
//!
//! **An item has one current handover in each scope.** A handover is the state
//! of the work when its writer stopped, so appending one supersedes the
//! handover it follows. Decisions, findings, and notes stay current until an
//! entry names them in [`Entry::supersedes`].
//!
//! **An entry is a record and holds no rules.** Rules for agents live in the
//! files a repository reviews. A reader takes an entry as data about the work,
//! and [`Author::origin`] says whether a person or an agent wrote it, as the
//! writer gave it. Cortex does not check that claim.
//!
//! [`InMemory`] is the reference store, and [`Sqlite`] and [`Postgres`] hold
//! the same behavior, all run through one conformance suite. A journal lives
//! in the same database as the memory and the trace beside it.
//!
//! ```
//! use fusion_cortex_engram::{
//!     journal::{self, Author, Entry, Kind, Query},
//!     Scope,
//! };
//! # #[tokio::main]
//! # async fn main() {
//! let store = journal::open("sqlite::memory:").await.unwrap();
//! let project = Scope::Project("fusion".into());
//!
//! let first = Entry::new("fusion#524", Kind::Handover, "Test set drafted", Author::agent("cortex"))
//!     .within(project.clone());
//! store.append(&first).await.unwrap();
//!
//! let second = Entry::new("fusion#524", Kind::Handover, "Test set merged", Author::agent("cortex"))
//!     .within(project.clone());
//! assert_eq!(store.append(&second).await.unwrap(), Some(first.id));
//!
//! let current = store
//!     .entries(&Query::item("fusion#524", [project]).current())
//!     .await
//!     .unwrap();
//! assert_eq!(current.len(), 1);
//! assert_eq!(current[0].title, "Test set merged");
//! # }
//! ```

use std::sync::Mutex;

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use fusion_cortex_core::{Error, Id, Result};
use serde::{Deserialize, Serialize};

use crate::Scope;

/// The longest item key, in characters.
pub const ITEM_LIMIT: usize = 200;

/// The longest title, in characters.
pub const TITLE_LIMIT: usize = 200;

/// The longest body, in bytes.
pub const BODY_LIMIT: usize = 64 * 1024;

/// The most references an entry carries.
pub const REFS_LIMIT: usize = 32;

/// The longest reference, author field, model, or session, in characters.
pub const FIELD_LIMIT: usize = 500;

/// What an entry records.
#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    /// The state of the work when its writer stopped: what is done, what is
    /// open, and what to do next.
    Handover,
    /// A choice made about the work, with who made it.
    Decision,
    /// Something found while working, such as a bug or a gap.
    Finding,
    /// Anything else worth keeping beside the item.
    Note,
}

impl Kind {
    /// Every kind, in the order the CLI lists them.
    pub const ALL: [Self; 4] = [Self::Handover, Self::Decision, Self::Finding, Self::Note];

    /// The kind as a store writes it.
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Handover => "handover",
            Self::Decision => "decision",
            Self::Finding => "finding",
            Self::Note => "note",
        }
    }

    /// The kind a store's column holds, or `None` for any other text.
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|kind| kind.as_str() == text)
    }
}

impl std::fmt::Display for Kind {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.as_str())
    }
}

/// Who wrote an entry, as its writer says.
#[derive(Clone, Copy, Debug, Default, Deserialize, Eq, Hash, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Origin {
    /// A person typed it, or said it and an agent quoted them.
    Person,
    /// An agent wrote it.
    #[default]
    Agent,
}

impl Origin {
    /// The origin as a store writes it.
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Person => "person",
            Self::Agent => "agent",
        }
    }

    /// The origin a store's column holds, or `None` for any other text.
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "person" => Some(Self::Person),
            "agent" => Some(Self::Agent),
            _ => None,
        }
    }
}

/// The writer of an entry.
#[derive(Clone, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
pub struct Author {
    /// The writer's name: a person's, or an agent session's.
    pub name: String,
    /// Whether a person or an agent wrote it.
    pub origin: Origin,
    /// The model an agent ran on, by its full id, where it gave one.
    #[serde(default)]
    pub model: Option<String>,
    /// The session or run that wrote it, where it gave one.
    #[serde(default)]
    pub session: Option<String>,
}

impl Author {
    /// An agent named `name`.
    #[must_use]
    pub fn agent(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            origin: Origin::Agent,
            model: None,
            session: None,
        }
    }

    /// A person named `name`.
    #[must_use]
    pub fn person(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            origin: Origin::Person,
            model: None,
            session: None,
        }
    }

    /// The author, naming the model it ran on.
    #[must_use]
    pub fn on(mut self, model: impl Into<String>) -> Self {
        self.model = Some(model.into());
        self
    }

    /// The author, naming the session or run that wrote the entry.
    #[must_use]
    pub fn in_session(mut self, session: impl Into<String>) -> Self {
        self.session = Some(session.into());
        self
    }
}

/// One record about an item. Written once, never edited.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Entry {
    pub id: Id,
    /// The work it is about, such as `fusion#524` or a backlog item's id.
    pub item: String,
    pub kind: Kind,
    /// Who may read it.
    #[serde(default)]
    pub scope: Scope,
    pub author: Author,
    /// One line that says what the entry records.
    pub title: String,
    /// The rest, in Markdown. May be empty.
    #[serde(default)]
    pub body: String,
    /// Pull requests, commits, branches, files, and links it rests on.
    #[serde(default)]
    pub refs: Vec<String>,
    /// The entry it replaces. A store resolves it to the head of that
    /// entry's line, and records the entry it superseded.
    #[serde(default)]
    pub supersedes: Option<Id>,
    /// Set by the store when a later entry replaces this one.
    #[serde(default)]
    pub superseded_by: Option<Id>,
    /// The trace of the session that wrote it, where the writer has one.
    #[serde(default)]
    pub trace: Option<Id>,
    /// The node in that trace that wrote it, where the writer names one.
    #[serde(default)]
    pub node: Option<Id>,
    pub written_at: DateTime<Utc>,
}

impl Entry {
    /// An entry about `item`, personal until [`Entry::within`] gives it a
    /// scope.
    #[must_use]
    pub fn new(
        item: impl Into<String>,
        kind: Kind,
        title: impl Into<String>,
        author: Author,
    ) -> Self {
        Self {
            id: Id::new(),
            item: item.into().trim().to_owned(),
            kind,
            scope: Scope::Personal,
            author,
            title: title.into().trim().to_owned(),
            body: String::new(),
            refs: Vec::new(),
            supersedes: None,
            superseded_by: None,
            trace: None,
            node: None,
            written_at: Utc::now(),
        }
    }

    /// The entry, readable within `scope`.
    #[must_use]
    pub fn within(mut self, scope: Scope) -> Self {
        self.scope = scope;
        self
    }

    /// The entry, with `body` as its text.
    #[must_use]
    pub fn with_body(mut self, body: impl Into<String>) -> Self {
        self.body = body.into();
        self
    }

    /// The entry, resting on `refs`.
    #[must_use]
    pub fn with_refs(mut self, refs: impl IntoIterator<Item = impl Into<String>>) -> Self {
        self.refs = refs.into_iter().map(Into::into).collect();
        self
    }

    /// The entry, replacing `earlier`.
    #[must_use]
    pub fn replacing(mut self, earlier: Id) -> Self {
        self.supersedes = Some(earlier);
        self
    }

    /// The entry, naming the trace that wrote it and, where given, the node.
    #[must_use]
    pub fn traced(mut self, trace: Id, node: Option<Id>) -> Self {
        self.trace = Some(trace);
        self.node = node;
        self
    }

    /// Whether no later entry has replaced it.
    #[must_use]
    pub fn is_current(&self) -> bool {
        self.superseded_by.is_none()
    }

    /// Checks that a store may hold the entry: an item and a title on one
    /// line each, every field within its limit, and no control character but
    /// a newline or a tab in the body. Every store runs this before it writes,
    /// so a terminal that prints an entry never receives an escape sequence a
    /// writer put in it.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] naming the first field that fails.
    pub fn check(&self) -> Result<()> {
        line("item", &self.item, ITEM_LIMIT)?;
        line("title", &self.title, TITLE_LIMIT)?;
        line("author", &self.author.name, FIELD_LIMIT)?;
        for (field, value) in [
            ("model", &self.author.model),
            ("session", &self.author.session),
        ] {
            if let Some(value) = value {
                line(field, value, FIELD_LIMIT)?;
            }
        }
        if self.body.len() > BODY_LIMIT {
            return Err(refused(format!(
                "the body is {} bytes, over the limit of {BODY_LIMIT}",
                self.body.len()
            )));
        }
        if self
            .body
            .chars()
            .any(|c| c.is_control() && c != '\n' && c != '\t')
        {
            return Err(refused(
                "the body holds a control character other than a newline or a tab",
            ));
        }
        if self.refs.len() > REFS_LIMIT {
            return Err(refused(format!(
                "the entry has {} references, over the limit of {REFS_LIMIT}",
                self.refs.len()
            )));
        }
        for reference in &self.refs {
            line("reference", reference, FIELD_LIMIT)?;
        }
        if self.superseded_by.is_some() {
            return Err(refused("a new entry cannot already be superseded"));
        }
        Ok(())
    }
}

fn refused(message: impl Into<String>) -> Error {
    Error::Storage(message.into())
}

/// Checks a one-line field: not empty, within `limit` characters, and free of
/// control characters.
fn line(field: &str, value: &str, limit: usize) -> Result<()> {
    if value.trim().is_empty() {
        return Err(refused(format!("the {field} is empty")));
    }
    if value.chars().count() > limit {
        return Err(refused(format!(
            "the {field} is longer than {limit} characters"
        )));
    }
    if value.chars().any(char::is_control) {
        return Err(refused(format!("the {field} holds a control character")));
    }
    Ok(())
}

/// Which entries to read.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Query {
    /// Only entries about this item. Every item where none is given.
    pub item: Option<String>,
    /// Only entries of these kinds. Every kind where empty.
    pub kinds: Vec<Kind>,
    /// The scopes the reader may read. An entry in any other scope is never
    /// read, and an empty list reads nothing.
    pub scopes: Vec<Scope>,
    /// Only entries no later entry has replaced.
    pub current: bool,
    /// The most entries to read, newest first.
    pub most: Option<usize>,
}

impl Query {
    /// Every entry in `scopes`.
    #[must_use]
    pub fn all(scopes: impl IntoIterator<Item = Scope>) -> Self {
        Self {
            scopes: scopes.into_iter().collect(),
            ..Self::default()
        }
    }

    /// Every entry about `item` in `scopes`.
    #[must_use]
    pub fn item(item: impl Into<String>, scopes: impl IntoIterator<Item = Scope>) -> Self {
        Self {
            item: Some(item.into().trim().to_owned()),
            ..Self::all(scopes)
        }
    }

    /// The query, reading only current entries.
    #[must_use]
    pub fn current(mut self) -> Self {
        self.current = true;
        self
    }

    /// The query, reading only entries of `kinds`.
    #[must_use]
    pub fn of(mut self, kinds: impl IntoIterator<Item = Kind>) -> Self {
        self.kinds = kinds.into_iter().collect();
        self
    }

    /// The query, reading at most `most` entries.
    #[must_use]
    pub fn at_most(mut self, most: usize) -> Self {
        self.most = Some(most);
        self
    }

    /// Whether `entry` is one the query reads, leaving out `most`.
    #[must_use]
    pub fn matches(&self, entry: &Entry) -> bool {
        self.item.as_ref().is_none_or(|item| *item == entry.item)
            && (self.kinds.is_empty() || self.kinds.contains(&entry.kind))
            && self.scopes.contains(&entry.scope)
            && (!self.current || entry.is_current())
    }

    /// The entries of `newest_first` the query reads, at most `most`.
    pub(crate) fn select(&self, newest_first: impl IntoIterator<Item = Entry>) -> Vec<Entry> {
        newest_first
            .into_iter()
            .filter(|entry| self.matches(entry))
            .take(self.most.unwrap_or(usize::MAX))
            .collect()
    }
}

/// A journal behind a trait, in memory, in `SQLite`, and in Postgres, held to
/// one conformance suite.
#[async_trait]
pub trait Store: Send + Sync {
    /// Appends an entry, and returns the id of the entry it superseded.
    ///
    /// Where the entry names one in [`Entry::supersedes`], the store follows
    /// that entry's line to its head and supersedes the head. A handover that
    /// names none supersedes the current handover of its item in its scope.
    /// The entry is stored naming the entry it superseded.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the entry fails [`Entry::check`], an entry with
    /// its id is held, or the entry it supersedes is about another item or in
    /// another scope, [`Error::NotFound`] if the store holds no entry with the
    /// id it supersedes, and [`Error::Storage`] if the backend fails.
    async fn append(&self, entry: &Entry) -> Result<Option<Id>>;

    /// The entry with this id, or `None` where none has it.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn entry(&self, id: Id) -> Result<Option<Entry>>;

    /// The entries `query` reads, newest first.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn entries(&self, query: &Query) -> Result<Vec<Entry>>;

    /// Removes an entry, and returns whether the store held it. The entry it
    /// superseded is superseded by the one that superseded it, or is current
    /// again where none did.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn forget(&self, id: Id) -> Result<bool>;
}

/// What an append does to the entries a store holds, decided from the two
/// entries it may touch. Every store writes this plan.
pub(crate) fn plan(entry: &Entry, named: Option<&Entry>) -> Result<()> {
    if let Some(named) = named {
        if named.item != entry.item {
            return Err(refused(format!(
                "entry {} is about {}, and this one is about {}",
                named.id, named.item, entry.item
            )));
        }
        if named.scope != entry.scope {
            return Err(refused(format!(
                "entry {} is in the {} scope, and this one is in the {} scope",
                named.id, named.scope, entry.scope
            )));
        }
    }
    Ok(())
}

/// The reference journal: entries in a list, under a lock.
#[derive(Debug, Default)]
pub struct InMemory {
    entries: Mutex<Vec<Entry>>,
}

impl InMemory {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }
}

/// The head of the line `from` belongs to in `entries`, by following each
/// `superseded_by`. Stops on a cycle or a link to an entry not held.
fn head_of(entries: &[Entry], from: usize) -> usize {
    let mut at = from;
    let mut seen = std::collections::HashSet::new();
    while let Some(next) = entries[at].superseded_by {
        if !seen.insert(at) {
            break;
        }
        match entries.iter().position(|e| e.id == next) {
            Some(index) => at = index,
            None => break,
        }
    }
    at
}

#[async_trait]
impl Store for InMemory {
    async fn append(&self, entry: &Entry) -> Result<Option<Id>> {
        entry.check()?;
        let mut entries = self.entries.lock().expect("the journal lock");
        if entries.iter().any(|held| held.id == entry.id) {
            return Err(refused(format!("entry {} is already held", entry.id)));
        }
        let target = match entry.supersedes {
            Some(id) => {
                let index = entries
                    .iter()
                    .position(|held| held.id == id)
                    .ok_or(Error::NotFound(id))?;
                Some(head_of(&entries, index))
            }
            None if entry.kind == Kind::Handover => entries.iter().rposition(|held| {
                held.kind == Kind::Handover
                    && held.item == entry.item
                    && held.scope == entry.scope
                    && held.is_current()
            }),
            None => None,
        };
        plan(entry, target.map(|index| &entries[index]))?;
        let mut stored = entry.clone();
        stored.supersedes = target.map(|index| entries[index].id);
        if let Some(index) = target {
            entries[index].superseded_by = Some(entry.id);
        }
        entries.push(stored);
        Ok(target.map(|index| entries[index].id))
    }

    async fn entry(&self, id: Id) -> Result<Option<Entry>> {
        let entries = self.entries.lock().expect("the journal lock");
        Ok(entries.iter().find(|entry| entry.id == id).cloned())
    }

    async fn entries(&self, query: &Query) -> Result<Vec<Entry>> {
        let entries = self.entries.lock().expect("the journal lock");
        Ok(query.select(entries.iter().rev().cloned()))
    }

    async fn forget(&self, id: Id) -> Result<bool> {
        let mut entries = self.entries.lock().expect("the journal lock");
        let Some(index) = entries.iter().position(|entry| entry.id == id) else {
            return Ok(false);
        };
        let gone = entries.remove(index);
        for entry in entries.iter_mut() {
            if entry.superseded_by == Some(id) {
                entry.superseded_by = gone.superseded_by;
            }
            if entry.supersedes == Some(id) {
                entry.supersedes = gone.supersedes;
            }
        }
        Ok(true)
    }
}

/// Opens the journal at `location`, as [`crate::store::open`] opens memory:
/// a path or `sqlite:` URL is `SQLite`, and a `postgres://` URL is Postgres.
///
/// # Errors
///
/// [`Error::Storage`] if `location` names no store, this build lacks the
/// feature for its backend, or the backend fails to open.
pub async fn open(location: &str) -> Result<Box<dyn Store>> {
    use fusion_cortex_core::storage::Location;
    match Location::parse(location)? {
        #[cfg(feature = "sqlite")]
        Location::Sqlite(path) => Ok(Box::new(Sqlite::open(path).await?)),
        #[cfg(feature = "sqlite")]
        Location::Memory => Ok(Box::new(Sqlite::in_memory().await?)),
        #[cfg(feature = "postgres")]
        Location::Postgres(postgres) => Ok(Box::new(Postgres::connect(&postgres).await?)),
        #[allow(unreachable_patterns)]
        Location::Postgres(_) => Err(Error::Storage(
            "this build has no Postgres store: turn on the postgres feature".into(),
        )),
        #[allow(unreachable_patterns)]
        _ => Err(Error::Storage(
            "this build has no SQLite store: turn on the sqlite feature".into(),
        )),
    }
}

#[cfg(feature = "postgres")]
mod postgres;
#[cfg(feature = "postgres")]
pub use postgres::Postgres;

#[cfg(feature = "sqlite")]
mod sqlite;
#[cfg(feature = "sqlite")]
pub use sqlite::Sqlite;

/// The behavior every journal must have, run against each one.
#[cfg(test)]
pub(crate) mod conformance {
    use fusion_cortex_core::{Error, Id};

    use super::{Author, Entry, Kind, Query, Store};
    use crate::Scope;

    pub(crate) async fn run(store: &dyn Store) {
        an_entry_round_trips_with_every_field(store).await;
        an_entry_is_appended_once(store).await;
        a_handover_supersedes_the_last_one_in_its_scope(store).await;
        a_decision_stays_current_until_one_names_it(store).await;
        superseding_mid_line_supersedes_the_head(store).await;
        an_entry_supersedes_only_its_own_item_and_scope(store).await;
        superseding_an_entry_not_held_is_refused(store).await;
        a_reader_reads_only_its_scopes(store).await;
        entries_read_newest_first_and_at_most_most(store).await;
        a_query_reads_by_kind_and_item(store).await;
        forgetting_the_head_makes_the_one_before_current(store).await;
        forgetting_mid_line_joins_the_line(store).await;
        an_entry_that_fails_its_check_is_refused(store).await;
    }

    fn project(name: &str) -> Scope {
        Scope::Project(name.into())
    }

    fn handover(item: &str, title: &str) -> Entry {
        Entry::new(item, Kind::Handover, title, Author::agent("tester")).within(project("a"))
    }

    async fn an_entry_round_trips_with_every_field(store: &dyn Store) {
        let trace = Id::new();
        let node = Id::new();
        let entry = Entry::new(
            "round#1",
            Kind::Decision,
            "Notes live in Cortex",
            Author::person("Ross")
                .on("claude-opus-5-5")
                .in_session("local_1"),
        )
        .within(Scope::Team("core".into()))
        .with_body("Chosen on December 8.\n\n- one store\n\t- indented")
        .with_refs([
            "https://github.com/project-fusion/fusion/pull/1",
            "main@abc123",
        ])
        .traced(trace, Some(node));
        assert_eq!(store.append(&entry).await.unwrap(), None);
        let read = store.entry(entry.id).await.unwrap().expect("held");
        assert_eq!(read.id, entry.id);
        assert_eq!(read.item, entry.item);
        assert_eq!(read.kind, entry.kind);
        assert_eq!(read.scope, entry.scope);
        assert_eq!(read.author, entry.author);
        assert_eq!(read.title, entry.title);
        assert_eq!(read.body, entry.body);
        assert_eq!(read.refs, entry.refs);
        assert_eq!(read.supersedes, None);
        assert_eq!(read.superseded_by, None);
        assert_eq!(read.trace, Some(trace));
        assert_eq!(read.node, Some(node));
        // Postgres keeps time to the microsecond.
        let drift = (read.written_at - entry.written_at)
            .num_microseconds()
            .unwrap();
        assert!(drift.abs() <= 1, "time drifted by {drift} microseconds");
        assert!(store.entry(Id::new()).await.unwrap().is_none());
    }

    async fn an_entry_is_appended_once(store: &dyn Store) {
        let entry = Entry::new("once#1", Kind::Note, "once", Author::agent("tester"));
        store.append(&entry).await.unwrap();
        let again = store.append(&entry).await;
        assert!(matches!(again, Err(Error::Storage(_))), "{again:?}");
        let read = store
            .entries(&Query::item("once#1", [Scope::Personal]))
            .await
            .unwrap();
        assert_eq!(read.len(), 1);
    }

    async fn a_handover_supersedes_the_last_one_in_its_scope(store: &dyn Store) {
        let first = handover("hand#1", "first");
        let second = handover("hand#1", "second");
        let elsewhere = handover("hand#1", "in another project").within(project("b"));
        let other_item = handover("hand#2", "another item");
        assert_eq!(store.append(&first).await.unwrap(), None);
        assert_eq!(store.append(&elsewhere).await.unwrap(), None);
        assert_eq!(store.append(&other_item).await.unwrap(), None);
        assert_eq!(store.append(&second).await.unwrap(), Some(first.id));

        let current = store
            .entries(&Query::item("hand#1", [project("a"), project("b")]).current())
            .await
            .unwrap();
        let titles: Vec<&str> = current.iter().map(|e| e.title.as_str()).collect();
        assert_eq!(titles, ["second", "in another project"]);
        let first = store.entry(first.id).await.unwrap().unwrap();
        assert_eq!(first.superseded_by, Some(second.id));
        let second = store.entry(second.id).await.unwrap().unwrap();
        assert_eq!(
            second.supersedes,
            Some(first.id),
            "the store records what it replaced"
        );
    }

    async fn a_decision_stays_current_until_one_names_it(store: &dyn Store) {
        let author = || Author::agent("tester");
        let one = Entry::new("dec#1", Kind::Decision, "SQLite first", author());
        let two = Entry::new("dec#1", Kind::Decision, "CLI verbs", author());
        store.append(&one).await.unwrap();
        assert_eq!(store.append(&two).await.unwrap(), None);
        let revised =
            Entry::new("dec#1", Kind::Decision, "Postgres too", author()).replacing(one.id);
        assert_eq!(store.append(&revised).await.unwrap(), Some(one.id));
        let current = store
            .entries(&Query::item("dec#1", [Scope::Personal]).current())
            .await
            .unwrap();
        let titles: Vec<&str> = current.iter().map(|e| e.title.as_str()).collect();
        assert_eq!(titles, ["Postgres too", "CLI verbs"]);
    }

    async fn superseding_mid_line_supersedes_the_head(store: &dyn Store) {
        let author = || Author::agent("tester");
        let a = Entry::new("line#1", Kind::Finding, "a", author());
        store.append(&a).await.unwrap();
        let b = Entry::new("line#1", Kind::Finding, "b", author()).replacing(a.id);
        store.append(&b).await.unwrap();
        // A writer that read `a` before `b` was written names `a`.
        let c = Entry::new("line#1", Kind::Finding, "c", author()).replacing(a.id);
        assert_eq!(store.append(&c).await.unwrap(), Some(b.id));
        let current = store
            .entries(&Query::item("line#1", [Scope::Personal]).current())
            .await
            .unwrap();
        assert_eq!(current.len(), 1, "a line has one current entry");
        assert_eq!(current[0].id, c.id);
        assert_eq!(
            store.entry(c.id).await.unwrap().unwrap().supersedes,
            Some(b.id)
        );
    }

    async fn an_entry_supersedes_only_its_own_item_and_scope(store: &dyn Store) {
        let held = handover("own#1", "held");
        store.append(&held).await.unwrap();
        let other_item = handover("own#2", "other item").replacing(held.id);
        assert!(matches!(
            store.append(&other_item).await,
            Err(Error::Storage(_))
        ));
        let other_scope = handover("own#1", "other scope")
            .within(Scope::Personal)
            .replacing(held.id);
        assert!(matches!(
            store.append(&other_scope).await,
            Err(Error::Storage(_))
        ));
        assert!(store.entry(other_item.id).await.unwrap().is_none());
        assert!(store.entry(held.id).await.unwrap().unwrap().is_current());
    }

    async fn superseding_an_entry_not_held_is_refused(store: &dyn Store) {
        let missing = Id::new();
        let entry = handover("miss#1", "names a missing entry").replacing(missing);
        let result = store.append(&entry).await;
        assert!(
            matches!(result, Err(Error::NotFound(id)) if id == missing),
            "{result:?}"
        );
        assert!(store.entry(entry.id).await.unwrap().is_none());
    }

    async fn a_reader_reads_only_its_scopes(store: &dyn Store) {
        let author = || Author::agent("tester");
        for scope in [
            Scope::Personal,
            project("scoped"),
            Scope::Team("core".into()),
            Scope::Team("web".into()),
            Scope::Organization,
        ] {
            let entry =
                Entry::new("scoped#1", Kind::Note, scope.to_string(), author()).within(scope);
            store.append(&entry).await.unwrap();
        }
        let read = store
            .entries(&Query::item(
                "scoped#1",
                [Scope::Team("core".into()), Scope::Organization],
            ))
            .await
            .unwrap();
        let titles: Vec<&str> = read.iter().map(|e| e.title.as_str()).collect();
        assert_eq!(titles, ["organization", "team core"]);
        assert_eq!(
            store
                .entries(&Query::item("scoped#1", []))
                .await
                .unwrap()
                .len(),
            0,
            "an empty list of scopes reads nothing"
        );
    }

    async fn entries_read_newest_first_and_at_most_most(store: &dyn Store) {
        for n in 0..5 {
            let entry = Entry::new(
                "order#1",
                Kind::Note,
                format!("n{n}"),
                Author::agent("tester"),
            );
            store.append(&entry).await.unwrap();
        }
        let read = store
            .entries(&Query::item("order#1", [Scope::Personal]).at_most(3))
            .await
            .unwrap();
        let titles: Vec<&str> = read.iter().map(|e| e.title.as_str()).collect();
        assert_eq!(titles, ["n4", "n3", "n2"]);
    }

    async fn a_query_reads_by_kind_and_item(store: &dyn Store) {
        let author = || Author::agent("tester");
        for (item, kind) in [
            ("kind#1", Kind::Finding),
            ("kind#1", Kind::Decision),
            ("kind#1", Kind::Note),
            ("kind#2", Kind::Finding),
        ] {
            let entry =
                Entry::new(item, kind, format!("{item} {kind}"), author()).within(project("kinds"));
            store.append(&entry).await.unwrap();
        }
        let read = store
            .entries(&Query::item("kind#1", [project("kinds")]).of([Kind::Finding, Kind::Decision]))
            .await
            .unwrap();
        let titles: Vec<&str> = read.iter().map(|e| e.title.as_str()).collect();
        assert_eq!(titles, ["kind#1 decision", "kind#1 finding"]);
        let every = store
            .entries(&Query::all([project("kinds")]).of([Kind::Finding]))
            .await
            .unwrap();
        let titles: Vec<&str> = every.iter().map(|e| e.title.as_str()).collect();
        assert_eq!(titles, ["kind#2 finding", "kind#1 finding"]);
    }

    async fn forgetting_the_head_makes_the_one_before_current(store: &dyn Store) {
        let first = handover("forget#1", "first");
        let second = handover("forget#1", "second");
        store.append(&first).await.unwrap();
        store.append(&second).await.unwrap();
        assert!(store.forget(second.id).await.unwrap());
        assert!(!store.forget(second.id).await.unwrap(), "forgotten once");
        let first = store.entry(first.id).await.unwrap().unwrap();
        assert!(first.is_current());
        // The next handover supersedes the one that is current again.
        let third = handover("forget#1", "third");
        assert_eq!(store.append(&third).await.unwrap(), Some(first.id));
    }

    async fn forgetting_mid_line_joins_the_line(store: &dyn Store) {
        let a = handover("join#1", "a");
        let b = handover("join#1", "b");
        let c = handover("join#1", "c");
        for entry in [&a, &b, &c] {
            store.append(entry).await.unwrap();
        }
        assert!(store.forget(b.id).await.unwrap());
        let a = store.entry(a.id).await.unwrap().unwrap();
        let c = store.entry(c.id).await.unwrap().unwrap();
        assert_eq!(a.superseded_by, Some(c.id));
        assert_eq!(c.supersedes, Some(a.id));
        assert!(c.is_current());
    }

    async fn an_entry_that_fails_its_check_is_refused(store: &dyn Store) {
        let author = || Author::agent("tester");
        let escape = Entry::new("check#1", Kind::Note, "colors", author())
            .with_body("plain \u{1b}[31mred\u{1b}[0m");
        let empty = Entry::new("  ", Kind::Note, "no item", author());
        let two_lines = Entry::new("check#1", Kind::Note, "one\ntwo", author());
        let nul = Entry::new("check#1", Kind::Note, "nul", author()).with_body("a\0b");
        let long = Entry::new("check#1", Kind::Note, "long", author())
            .with_body("x".repeat(super::BODY_LIMIT + 1));
        let refs = Entry::new("check#1", Kind::Note, "refs", author())
            .with_refs((0..=super::REFS_LIMIT).map(|n| n.to_string()));
        for entry in [escape, empty, two_lines, nul, long, refs] {
            let result = store.append(&entry).await;
            assert!(
                matches!(result, Err(Error::Storage(_))),
                "{}: {result:?}",
                entry.title
            );
            assert!(store.entry(entry.id).await.unwrap().is_none());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn the_reference_journal_conforms() {
        conformance::run(&InMemory::new()).await;
    }

    #[cfg(feature = "sqlite")]
    #[tokio::test]
    async fn the_sqlite_journal_conforms() {
        conformance::run(&Sqlite::in_memory().await.unwrap()).await;
    }

    #[cfg(feature = "sqlite")]
    #[tokio::test]
    async fn the_sqlite_journal_shares_a_file_with_memory_and_takes_two_writers() {
        let folder = std::env::temp_dir().join(format!("cortex-journal-{}", Id::new()));
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("cortex.db");
        let memory = crate::store::Sqlite::open(&path).await.unwrap();
        let one = Sqlite::open(&path).await.unwrap();
        let two = Sqlite::open(&path).await.unwrap();
        let writes = (0..20).map(|n| {
            let store = if n % 2 == 0 { one.clone() } else { two.clone() };
            tokio::spawn(async move {
                let entry = Entry::new(
                    "race#1",
                    Kind::Handover,
                    format!("h{n}"),
                    Author::agent("t"),
                );
                store.append(&entry).await.unwrap();
            })
        });
        for write in writes.collect::<Vec<_>>() {
            write.await.unwrap();
        }
        let current = one
            .entries(&Query::item("race#1", [Scope::Personal]).current())
            .await
            .unwrap();
        assert_eq!(current.len(), 1, "two writers leave one current handover");
        let all = one
            .entries(&Query::item("race#1", [Scope::Personal]))
            .await
            .unwrap();
        assert_eq!(all.len(), 20);
        assert_eq!(
            crate::store::Store::episodes(&memory).await.unwrap().len(),
            0,
            "the journal records no episode"
        );
        drop((memory, one, two));
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[cfg(feature = "postgres")]
    #[tokio::test]
    async fn the_postgres_journal_conforms() {
        fusion_cortex_core::postgres::in_scratch_schema(|location| async move {
            let store = Postgres::connect(&location).await.unwrap();
            conformance::run(&store).await;
        })
        .await;
    }

    #[cfg(feature = "postgres")]
    #[tokio::test]
    async fn the_postgres_journal_takes_two_writers() {
        fusion_cortex_core::postgres::in_scratch_schema(|location| async move {
            let one = Postgres::connect(&location).await.unwrap();
            let two = Postgres::connect(&location).await.unwrap();
            let writes = (0..20).map(|n| {
                let store = if n % 2 == 0 { one.clone() } else { two.clone() };
                tokio::spawn(async move {
                    let entry = Entry::new(
                        "race#1",
                        Kind::Handover,
                        format!("h{n}"),
                        Author::agent("t"),
                    );
                    store.append(&entry).await.unwrap();
                })
            });
            for write in writes.collect::<Vec<_>>() {
                write.await.unwrap();
            }
            let current = one
                .entries(&Query::item("race#1", [Scope::Personal]).current())
                .await
                .unwrap();
            assert_eq!(current.len(), 1, "two writers leave one current handover");
        })
        .await;
    }

    #[test]
    fn a_kind_and_an_origin_read_back_from_their_text() {
        for kind in Kind::ALL {
            assert_eq!(Kind::parse(kind.as_str()), Some(kind));
        }
        assert_eq!(Kind::parse("rule"), None, "the journal holds no rules");
        for origin in [Origin::Person, Origin::Agent] {
            assert_eq!(Origin::parse(origin.as_str()), Some(origin));
        }
    }
}
