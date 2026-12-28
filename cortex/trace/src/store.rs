//! Where traces are kept: one trait, an in-memory reference, `SQLite`, and
//! Postgres.
//!
//! **A store holds many traces, each named by an id**, such as an agent
//! session's. A node is appended once, and a linked one never changes, which is
//! what lets a trace serve as an event log: a loop that restarts loads its
//! trace and continues from the last node.
//!
//! **Deletion crosses traces.** A session that read a node from another
//! session's trace derives from it, so deleting that node removes what it fed
//! in both.
//!
//! **Each append also links the node into its trace's chain**, in the same
//! write, and a delete clears the links of what it removes. [`crate::chain`]
//! says what that proves.
//!
//! [`InMemory`] is the reference, and every backend passes the same
//! conformance suite. [`open`] picks a backend by its connection string.

use std::{
    collections::{HashMap, HashSet},
    sync::Mutex,
};

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use fusion_cortex_core::{Error, Id, Result};

use crate::{
    chain::{Link, Record, Sealed, Step},
    search::{Entry, Kind, Page, Scored, Search},
    Graph, Node, NodeKind,
};

/// One trace a store holds.
#[derive(Clone, Debug)]
pub struct Summary {
    pub created_at: DateTime<Utc>,
    /// The trace's first node, such as a session's task.
    pub first: Option<Node>,
    pub id: Id,
    pub nodes: usize,
}

/// Keeps traces.
#[async_trait]
pub trait Store: Send + Sync {
    /// Appends `node` to the trace named `trace`, creating the trace with its
    /// first node.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if a node with this id is already held, or the
    /// backend fails.
    async fn append(&self, trace: Id, node: &Node) -> Result<()>;

    /// Every node of a trace, as a graph. A trace the store does not hold is
    /// an empty graph.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn load(&self, trace: Id) -> Result<Graph>;

    /// Every trace held, newest first.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn traces(&self) -> Result<Vec<Summary>>;

    /// Every node of the kinds in `kinds`, in every trace, each with the
    /// trace it is in, in the order the nodes were written. With `since`, only
    /// the nodes made at or after it. A reader that sums across traces, such
    /// as what every session spent, reads them in one pass.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn nodes_of(
        &self,
        kinds: &[NodeKind],
        since: Option<DateTime<Utc>>,
    ) -> Result<Vec<(Id, Node)>>;

    /// The node `id`, with its parents, and the trace it is in. A node the
    /// store does not hold is `None`. A reader that walks a derivation, such
    /// as `why` from one answer, reads only the nodes it reaches.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn node(&self, id: Id) -> Result<Option<(Id, Node)>>;

    /// Each node in `ids` the store holds, with its parents and the trace it
    /// is in, in the order the nodes were written, each once. An id the store
    /// does not hold is skipped, and no ids give no nodes. A reader that needs
    /// many nodes by id asks once rather than once per node.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn nodes(&self, ids: &[Id]) -> Result<Vec<(Id, Node)>>;

    /// The page of traces `search` finds, best first, each with its best
    /// matching entries and how many matched, and how many traces matched in
    /// all. [`crate::search`] says what an entry is and how a query matches
    /// one. A search that could match nothing finds nothing.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn find(&self, search: &Search) -> Result<Page>;

    /// Sets the title a search finds `trace` by, or takes it away. A trace
    /// the store does not hold is given none, and a trace's title goes when
    /// its last node does.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn title(&self, trace: Id, title: Option<&str>) -> Result<()>;

    /// The links and the steps of `trace` as they are stored, read at one
    /// moment, for someone else to check. A trace the store never held gives
    /// a record with neither, and one that was forgotten keeps its links.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails, or keeps no chain.
    async fn record(&self, trace: Id) -> Result<Record> {
        Err(Error::Storage(format!(
            "this store keeps no chain for trace {trace}"
        )))
    }

    /// Writes `node`'s detail over the one held under its id, and says whether
    /// it did. It takes out words an earlier release kept that no forget
    /// reaches.
    ///
    /// **Only a node with no link is written over**, so nothing a chain vouches
    /// for ever changes, **and only one a search does not find**, since its
    /// entries would keep the words. Its parents and its time stay as they are.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails, or writes over nothing.
    async fn amend(&self, node: &Node) -> Result<bool> {
        Err(Error::Storage(format!(
            "this store writes over no node, and {} is one",
            node.id
        )))
    }

    /// Deletes `id` and every node derived from it, in any trace, and returns
    /// the ids removed. Each one's link stays, with its salt and the node's id
    /// cleared.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn delete_cascade(&self, id: Id) -> Result<Vec<Id>>;

    /// Deletes a whole trace, and every node in other traces derived from
    /// it, and returns the ids removed.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the backend fails.
    async fn forget(&self, trace: Id) -> Result<Vec<Id>> {
        let ids: Vec<Id> = self
            .load(trace)
            .await?
            .nodes()
            .map(|node| node.id)
            .collect();
        let mut removed = Vec::new();
        for id in ids {
            removed.extend(self.delete_cascade(id).await?);
        }
        Ok(removed)
    }
}

/// Each trace's title, and when it was set.
type Titles = HashMap<Id, (DateTime<Utc>, String)>;

/// The reference store, held in memory.
#[derive(Debug, Default)]
pub struct InMemory {
    /// Each trace's links. Taken after `traces`, where both are.
    links: Mutex<HashMap<Id, Vec<Link>>>,
    traces: Mutex<HashMap<Id, Vec<Node>>>,
    titles: Mutex<Titles>,
}

impl InMemory {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    fn lock(&self) -> Result<std::sync::MutexGuard<'_, HashMap<Id, Vec<Node>>>> {
        self.traces
            .lock()
            .map_err(|_| Error::Storage("a thread panicked while it held the store".into()))
    }

    fn links(&self) -> Result<std::sync::MutexGuard<'_, HashMap<Id, Vec<Link>>>> {
        self.links
            .lock()
            .map_err(|_| Error::Storage("a thread panicked while it held the store".into()))
    }

    fn titles(&self) -> Result<std::sync::MutexGuard<'_, Titles>> {
        self.titles
            .lock()
            .map_err(|_| Error::Storage("a thread panicked while it held the store".into()))
    }

    /// Every entry a search can find, as the index holds them: each node's,
    /// each message where it was first said in its trace, and each title.
    fn indexed(&self, search: &Search) -> Result<Vec<Scored>> {
        let traces = self.lock()?;
        let titles = self.titles()?;
        let mut held = Vec::new();
        for (trace, nodes) in traces.iter() {
            let mut said = HashSet::new();
            let entries = nodes.iter().flat_map(|node| {
                crate::search::entries(&node.detail)
                    .into_iter()
                    .map(move |entry| (Some(node.id), node.created_at, entry))
            });
            let named = titles.get(trace).map(|(at, text)| {
                let entry = Entry {
                    kind: Kind::Title,
                    text: text.clone(),
                };
                (None, *at, entry)
            });
            for (order, (node, at, entry)) in entries.chain(named).enumerate() {
                if entry.kind == Kind::Message && !said.insert(entry.text.clone()) {
                    continue;
                }
                held.push(Scored {
                    at,
                    kind: entry.kind,
                    node,
                    order,
                    score: crate::search::relevance(&entry.text, &search.query)
                        * crate::search::weight(at, search.now),
                    text: entry.text,
                    trace: *trace,
                });
            }
        }
        Ok(held)
    }
}

/// `node` as the reference store would write it.
fn step(node: &Node) -> Result<Step> {
    let detail =
        serde_json::to_string(&node.detail).map_err(|error| Error::Storage(error.to_string()))?;
    Ok(Step::of(node, detail))
}

#[async_trait]
impl Store for InMemory {
    async fn append(&self, trace: Id, node: &Node) -> Result<()> {
        let sealed = Sealed::new(&step(node)?)?;
        let mut traces = self.lock()?;
        if traces.values().flatten().any(|held| held.id == node.id) {
            return Err(Error::Storage(format!("node {} is already held", node.id)));
        }
        let mut links = self.links()?;
        let links = links.entry(trace).or_default();
        let last = links.last().map(|link| (link.seq, link.head));
        links.push(sealed.after(trace, last, false));
        traces.entry(trace).or_default().push(node.clone());
        Ok(())
    }

    async fn record(&self, trace: Id) -> Result<Record> {
        let traces = self.lock()?;
        let mut steps = traces
            .get(&trace)
            .into_iter()
            .flatten()
            .map(step)
            .collect::<Result<Vec<Step>>>()?;
        steps.sort_by_key(|step| step.id);
        Ok(Record {
            links: self.links()?.get(&trace).cloned().unwrap_or_default(),
            steps,
            trace,
        })
    }

    async fn load(&self, trace: Id) -> Result<Graph> {
        let traces = self.lock()?;
        let mut graph = Graph::new();
        for node in traces.get(&trace).into_iter().flatten() {
            graph.insert(node.clone());
        }
        Ok(graph)
    }

    async fn traces(&self) -> Result<Vec<Summary>> {
        let traces = self.lock()?;
        let mut summaries: Vec<Summary> = traces
            .iter()
            .filter(|(_, nodes)| !nodes.is_empty())
            .map(|(id, nodes)| Summary {
                created_at: nodes[0].created_at,
                first: nodes.first().cloned(),
                id: *id,
                nodes: nodes.len(),
            })
            .collect();
        summaries.sort_by_key(|summary| std::cmp::Reverse(summary.id));
        Ok(summaries)
    }

    async fn nodes_of(
        &self,
        kinds: &[NodeKind],
        since: Option<DateTime<Utc>>,
    ) -> Result<Vec<(Id, Node)>> {
        let traces = self.lock()?;
        let mut found: Vec<(Id, Node)> = traces
            .iter()
            .flat_map(|(trace, nodes)| nodes.iter().map(move |node| (*trace, node)))
            .filter(|(_, node)| kinds.contains(&node.kind()))
            .filter(|(_, node)| since.is_none_or(|since| node.created_at >= since))
            .map(|(trace, node)| (trace, node.clone()))
            .collect();
        found.sort_by_key(|(_, node)| node.id);
        Ok(found)
    }

    async fn node(&self, id: Id) -> Result<Option<(Id, Node)>> {
        let traces = self.lock()?;
        Ok(traces.iter().find_map(|(trace, nodes)| {
            nodes
                .iter()
                .find(|node| node.id == id)
                .map(|node| (*trace, node.clone()))
        }))
    }

    async fn nodes(&self, ids: &[Id]) -> Result<Vec<(Id, Node)>> {
        let wanted: std::collections::HashSet<Id> = ids.iter().copied().collect();
        let traces = self.lock()?;
        let mut found: Vec<(Id, Node)> = traces
            .iter()
            .flat_map(|(trace, nodes)| nodes.iter().map(move |node| (*trace, node)))
            .filter(|(_, node)| wanted.contains(&node.id))
            .map(|(trace, node)| (trace, node.clone()))
            .collect();
        found.sort_by_key(|(_, node)| node.id);
        Ok(found)
    }

    async fn find(&self, search: &Search) -> Result<Page> {
        if search.finds_nothing() {
            return Ok(Page::default());
        }
        let matched = self
            .indexed(search)?
            .into_iter()
            .filter(|one| search.kinds.contains(&one.kind))
            .filter(|one| {
                search
                    .within
                    .as_ref()
                    .is_none_or(|within| within.contains(&one.trace))
            })
            .filter(|one| crate::search::holds(&one.text, &search.query))
            .collect();
        Ok(crate::search::paged(matched, search))
    }

    async fn title(&self, trace: Id, title: Option<&str>) -> Result<()> {
        let held = self
            .lock()?
            .get(&trace)
            .is_some_and(|nodes| !nodes.is_empty());
        let mut titles = self.titles()?;
        match title.and_then(|title| crate::search::indexed(Kind::Title, title)) {
            Some(text) if held => {
                titles.insert(trace, (Utc::now(), text));
            }
            _ => {
                titles.remove(&trace);
            }
        }
        Ok(())
    }

    async fn amend(&self, node: &Node) -> Result<bool> {
        let mut traces = self.lock()?;
        if self
            .links()?
            .values()
            .flatten()
            .any(|link| link.node == Some(node.id))
        {
            return Ok(false);
        }
        let held = traces.values_mut().flatten().find(|one| one.id == node.id);
        Ok(held
            .filter(|held| crate::search::entries(&held.detail).is_empty())
            .map(|held| held.detail = node.detail.clone())
            .is_some())
    }

    async fn delete_cascade(&self, id: Id) -> Result<Vec<Id>> {
        let mut traces = self.lock()?;
        // The graph across every trace, so a cascade follows edges between
        // them.
        let mut all = Graph::new();
        for node in traces.values().flatten() {
            all.insert(node.clone());
        }
        let removed = all.delete_cascade(id);
        let gone: HashSet<Id> = removed.iter().copied().collect();
        for nodes in traces.values_mut() {
            nodes.retain(|node| !gone.contains(&node.id));
            for node in nodes.iter_mut() {
                node.derived_from.retain(|parent| !gone.contains(parent));
            }
        }
        traces.retain(|_, nodes| !nodes.is_empty());
        self.titles()?.retain(|trace, _| traces.contains_key(trace));
        for link in self.links()?.values_mut().flatten() {
            if link.node.is_some_and(|node| gone.contains(&node)) {
                link.node = None;
                link.salt = None;
            }
        }
        Ok(removed)
    }
}

// A build with no backend opens nothing, and waits for nothing.
#[cfg_attr(
    not(any(feature = "postgres", feature = "sqlite")),
    allow(clippy::unused_async)
)]
/// Opens the store `location` names: a `SQLite` file for `sqlite:` or a
/// path, a `SQLite` database in memory for `sqlite::memory:`, and Postgres for
/// `postgres://`. [`fusion_cortex_core::storage`] says how a location is read,
/// with the setting for a transaction-mode pooler.
///
/// ```
/// # #[tokio::main]
/// # async fn main() {
/// // A path, `sqlite:memory.db`, or `postgres://…` opens the same way.
/// let store = fusion_cortex_trace::store::open("sqlite::memory:").await.unwrap();
///
/// assert!(store.traces().await.unwrap().is_empty());
/// # }
/// ```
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
pub use sqlite::Sqlite;

#[cfg(feature = "sqlite")]
mod sqlite {
    use std::{
        collections::{HashMap, HashSet},
        path::Path,
        str::FromStr,
    };

    use async_trait::async_trait;
    use chrono::{DateTime, Utc};
    use fusion_cortex_core::{Error, Id, Result};
    use sqlx::{
        sqlite::{SqliteConnectOptions, SqlitePoolOptions},
        Row, SqlitePool,
    };

    use super::{Store, Summary};
    use crate::{
        chain::{Hash, Link, Record, Sealed, Step},
        search::{Page, Search},
        Detail, Graph, Node, NodeKind,
    };

    /// A node is a row, its detail is the JSON of its typed [`Detail`], and
    /// each edge is a row of its own so a cascade can follow edges in SQL.
    const SCHEMA: &str = "
        CREATE TABLE IF NOT EXISTS nodes (
            id TEXT PRIMARY KEY,
            trace TEXT NOT NULL,
            created_at TEXT NOT NULL,
            detail TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS nodes_by_trace ON nodes (trace, id);
        -- A reader of one kind across every trace, such as every session's
        -- task, reads only those nodes: without it, the 1,003 tasks of a
        -- seeded 530 MB store took 270 ms to find, every node read.
        CREATE INDEX IF NOT EXISTS nodes_by_kind ON nodes (json_extract(detail, '$.kind'));
        CREATE TABLE IF NOT EXISTS edges (
            child TEXT NOT NULL REFERENCES nodes (id) ON DELETE CASCADE,
            position INTEGER NOT NULL,
            parent TEXT NOT NULL,
            PRIMARY KEY (child, position)
        );
        CREATE INDEX IF NOT EXISTS edges_by_parent ON edges (parent);
        CREATE TABLE IF NOT EXISTS links (
            trace TEXT NOT NULL,
            seq INTEGER NOT NULL,
            node TEXT,
            salt BLOB,
            digest BLOB NOT NULL,
            late INTEGER NOT NULL,
            head BLOB NOT NULL,
            PRIMARY KEY (trace, seq)
        ) WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS links_by_node ON links (node);
        -- In the database, so a release from before the chain, which can
        -- still open this file, clears the link of a node it deletes too.
        CREATE TRIGGER IF NOT EXISTS links_forget AFTER DELETE ON nodes BEGIN
            UPDATE links SET node = NULL, salt = NULL WHERE node = OLD.id;
        END;
    ";

    /// Traces in a `SQLite` database.
    ///
    /// ```
    /// # use fusion_cortex_core::Id;
    /// # use fusion_cortex_trace::{store::{Sqlite, Store}, Detail, Node};
    /// # #[tokio::main]
    /// # async fn main() {
    /// let store = Sqlite::in_memory().await.unwrap();
    /// let session = Id::new();
    /// let task = Node::new(
    ///     Detail::Task {
    ///         checks: vec!["bun test checkout".into()],
    ///         goal: "fix the flaky checkout test".into(),
    ///         project: None,
    ///         revision: None,
    ///     },
    ///     vec![],
    /// );
    ///
    /// store.append(session, &task).await.unwrap();
    ///
    /// assert_eq!(store.load(session).await.unwrap().len(), 1);
    /// # }
    /// ```
    #[derive(Clone, Debug)]
    pub struct Sqlite {
        pool: SqlitePool,
    }

    fn storage(error: impl std::fmt::Display) -> Error {
        Error::Storage(error.to_string())
    }

    impl Sqlite {
        /// Opens the database at `path`, creating it and its tables if they do
        /// not exist.
        ///
        /// # Errors
        ///
        /// [`Error::Storage`] if the file cannot be opened or written.
        pub async fn open(path: impl AsRef<Path>) -> Result<Self> {
            // Two stores creating one file at once contend for the lock that
            // turns write-ahead logging on, which SQLite's busy timeout does
            // not wait for, so the one that loses waits and tries again.
            let mut attempt = 0;
            loop {
                match Self::try_open(path.as_ref()).await {
                    Err(sqlx::Error::Database(database))
                        if database.code().as_deref() == Some("5") && attempt < 40 =>
                    {
                        attempt += 1;
                        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
                    }
                    Err(error) => return Err(storage(error)),
                    Ok(store) => return Ok(store),
                }
            }
        }

        async fn try_open(path: &Path) -> std::result::Result<Self, sqlx::Error> {
            let options = SqliteConnectOptions::new()
                .filename(path)
                .create_if_missing(true)
                .foreign_keys(true)
                .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal)
                // A forgotten node's text is overwritten where it lay in the
                // file, so forgetting it does not leave it readable there.
                .pragma("secure_delete", "ON")
                // A store from before the search index builds it once, while
                // it holds the write lock, and another store opening the file
                // waits for it rather than failing. The build took 17 seconds
                // for 1,000 seeded sessions, a 530 MB store (October 16, 2026).
                .busy_timeout(std::time::Duration::from_mins(1));
            let pool = SqlitePoolOptions::new().connect_with(options).await?;
            sqlx::raw_sql(SCHEMA).execute(&pool).await?;
            crate::search::sqlite::migrate(&pool).await?;
            Ok(Self { pool })
        }

        /// A database that lives as long as the store, for tests.
        ///
        /// # Errors
        ///
        /// [`Error::Storage`] if `SQLite` cannot start.
        pub async fn in_memory() -> Result<Self> {
            let options = SqliteConnectOptions::from_str("sqlite::memory:")
                .map_err(storage)?
                .foreign_keys(true);
            // Each connection to `:memory:` is a database of its own, so the
            // pool holds one, and keeps it.
            let pool = SqlitePoolOptions::new()
                .max_connections(1)
                .idle_timeout(None)
                .max_lifetime(None)
                .connect_with(options)
                .await
                .map_err(storage)?;
            Self::ready(pool).await
        }

        #[cfg(test)]
        pub(crate) fn pool(&self) -> &SqlitePool {
            &self.pool
        }

        async fn ready(pool: SqlitePool) -> Result<Self> {
            sqlx::raw_sql(SCHEMA)
                .execute(&pool)
                .await
                .map_err(storage)?;
            crate::search::sqlite::migrate(&pool)
                .await
                .map_err(storage)?;
            Ok(Self { pool })
        }
    }

    fn node(row: &sqlx::sqlite::SqliteRow, parents: Vec<Id>) -> Result<Node> {
        let id: String = row.try_get("id").map_err(storage)?;
        let created_at: String = row.try_get("created_at").map_err(storage)?;
        let detail: String = row.try_get("detail").map_err(storage)?;
        Ok(Node {
            created_at: DateTime::parse_from_rfc3339(&created_at)
                .map_err(storage)?
                .with_timezone(&Utc),
            detail: serde_json::from_str::<Detail>(&detail).map_err(storage)?,
            derived_from: parents,
            id: parse(&id)?,
        })
    }

    fn parse(id: &str) -> Result<Id> {
        uuid::Uuid::parse_str(id).map(Id).map_err(storage)
    }

    /// The node in `row` as its text is stored.
    fn step(row: &sqlx::sqlite::SqliteRow, derived_from: Vec<Id>) -> Result<Step> {
        let id: String = row.try_get("id").map_err(storage)?;
        let created_at: String = row.try_get("created_at").map_err(storage)?;
        Ok(Step {
            created_at: DateTime::parse_from_rfc3339(&created_at)
                .map_err(storage)?
                .with_timezone(&Utc),
            derived_from,
            detail: row.try_get("detail").map_err(storage)?,
            id: parse(&id)?,
        }
        .exact())
    }

    fn hash(row: &sqlx::sqlite::SqliteRow, column: &str) -> Result<Hash> {
        let bytes: &[u8] = row.try_get(column).map_err(storage)?;
        Hash::try_from(bytes)
    }

    async fn write_link(
        connection: &mut sqlx::SqliteConnection,
        trace: &str,
        link: &Link,
    ) -> Result<()> {
        sqlx::query(
            "INSERT INTO links (trace, seq, node, salt, digest, late, head)
             VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(trace)
        .bind(i64::try_from(link.seq).map_err(storage)?)
        .bind(link.node.map(|node| node.to_string()))
        .bind(link.salt.as_ref().map(Hash::as_bytes))
        .bind(link.digest.as_bytes())
        .bind(link.late)
        .bind(link.head.as_bytes())
        .execute(connection)
        .await
        .map_err(storage)?;
        Ok(())
    }

    /// The place and head of `trace`'s last link. Where the newest node it
    /// holds but `new` has none, a release from before the chain wrote it, and
    /// each node with no link is linked first, late, one read at a time: a
    /// node can hold a whole file.
    async fn last_link(
        connection: &mut sqlx::SqliteConnection,
        trace: Id,
        new: Id,
    ) -> Result<Option<(u64, Hash)>> {
        let named = trace.to_string();
        let row =
            sqlx::query("SELECT seq, head FROM links WHERE trace = ? ORDER BY seq DESC LIMIT 1")
                .bind(&named)
                .fetch_optional(&mut *connection)
                .await
                .map_err(storage)?;
        let mut last = None;
        if let Some(row) = row {
            let seq: i64 = row.try_get("seq").map_err(storage)?;
            last = Some((u64::try_from(seq).map_err(storage)?, hash(&row, "head")?));
        }
        let linked: Option<bool> = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM links WHERE links.node = nodes.id)
             FROM nodes WHERE trace = ? AND id <> ? ORDER BY id DESC LIMIT 1",
        )
        .bind(&named)
        .bind(new.to_string())
        .fetch_optional(&mut *connection)
        .await
        .map_err(storage)?;
        if linked != Some(false) {
            return Ok(last);
        }
        let older: Vec<String> = sqlx::query_scalar(
            "SELECT id FROM nodes WHERE trace = ? AND id <> ?
             AND NOT EXISTS (SELECT 1 FROM links WHERE links.node = nodes.id) ORDER BY id",
        )
        .bind(&named)
        .bind(new.to_string())
        .fetch_all(&mut *connection)
        .await
        .map_err(storage)?;
        for id in older {
            let parents: Vec<String> =
                sqlx::query_scalar("SELECT parent FROM edges WHERE child = ? ORDER BY position")
                    .bind(&id)
                    .fetch_all(&mut *connection)
                    .await
                    .map_err(storage)?;
            let parents = parents.iter().map(|id| parse(id)).collect::<Result<_>>()?;
            let row = sqlx::query("SELECT id, created_at, detail FROM nodes WHERE id = ?")
                .bind(&id)
                .fetch_one(&mut *connection)
                .await
                .map_err(storage)?;
            let link = Sealed::new(&step(&row, parents)?)?.after(trace, last, true);
            write_link(connection, &named, &link).await?;
            last = Some((link.seq, link.head));
        }
        Ok(last)
    }

    impl Sqlite {
        /// Deletes the nodes `seed` selects, by the one id it binds, and every
        /// node computed from them, in one write.
        async fn remove(&self, seed: &'static str, id: Id) -> Result<Vec<Id>> {
            let mut transaction = self
                .pool
                .begin_with("BEGIN IMMEDIATE")
                .await
                .map_err(storage)?;
            let rows = sqlx::query(sqlx::AssertSqlSafe(format!(
                "WITH RECURSIVE doomed (id) AS (
                     {seed}
                     UNION
                     SELECT edges.child FROM edges JOIN doomed ON edges.parent = doomed.id
                 )
                 SELECT nodes.id FROM nodes JOIN doomed ON nodes.id = doomed.id"
            )))
            .bind(id.to_string())
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage)?;
            let doomed: Vec<String> = rows
                .iter()
                .map(|row| row.try_get("id").map_err(storage))
                .collect::<Result<_>>()?;
            let saying = crate::search::sqlite::saying(&mut transaction, &doomed).await?;
            let mut removed = Vec::with_capacity(doomed.len());
            for id in &doomed {
                sqlx::query("DELETE FROM nodes WHERE id = ?")
                    .bind(id)
                    .execute(&mut *transaction)
                    .await
                    .map_err(storage)?;
                removed.push(parse(id)?);
            }
            for trace in &saying {
                crate::search::sqlite::said_again(&mut transaction, trace).await?;
            }
            // Edges from survivors to what was removed go too, as they do in
            // `Graph::delete_cascade`. A survivor cannot derive from a removed
            // node, so this only clears edges to ids never held.
            let gone: HashSet<String> = removed.iter().map(ToString::to_string).collect();
            for parent in &gone {
                sqlx::query("DELETE FROM edges WHERE parent = ?")
                    .bind(parent)
                    .execute(&mut *transaction)
                    .await
                    .map_err(storage)?;
            }
            transaction.commit().await.map_err(storage)?;
            // The write-ahead log holds each page as it was written, a
            // forgotten text's among them, until it is copied into the file
            // and emptied. One another reader holds is emptied by a later
            // write, so a failure here is no failure to forget.
            let _ = sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
                .execute(&self.pool)
                .await;
            Ok(removed)
        }
    }

    #[async_trait]
    impl Store for Sqlite {
        async fn append(&self, trace: Id, node: &Node) -> Result<()> {
            let step = Step::of(node, serde_json::to_string(&node.detail).map_err(storage)?);
            let sealed = Sealed::new(&step)?;
            // Immediate, so the write lock is taken first and the busy
            // timeout waits for it. A deferred transaction that another
            // process's write gets ahead of is refused at once with
            // "database is locked", as Hartley's runs side by side were.
            let mut transaction = self
                .pool
                .begin_with("BEGIN IMMEDIATE")
                .await
                .map_err(storage)?;
            sqlx::query("INSERT INTO nodes (id, trace, created_at, detail) VALUES (?, ?, ?, ?)")
                .bind(node.id.to_string())
                .bind(trace.to_string())
                .bind(step.created_at.to_rfc3339())
                .bind(step.detail)
                .execute(&mut *transaction)
                .await
                .map_err(|error| match error {
                    sqlx::Error::Database(database) if database.is_unique_violation() => {
                        Error::Storage(format!("node {} is already held", node.id))
                    }
                    other => storage(other),
                })?;
            for (position, parent) in node.derived_from.iter().enumerate() {
                sqlx::query("INSERT INTO edges (child, position, parent) VALUES (?, ?, ?)")
                    .bind(node.id.to_string())
                    .bind(i64::try_from(position).map_err(storage)?)
                    .bind(parent.to_string())
                    .execute(&mut *transaction)
                    .await
                    .map_err(storage)?;
            }
            let last = last_link(&mut transaction, trace, node.id).await?;
            let link = sealed.after(trace, last, false);
            write_link(&mut transaction, &trace.to_string(), &link).await?;
            transaction.commit().await.map_err(storage)
        }

        async fn record(&self, trace: Id) -> Result<Record> {
            let named = trace.to_string();
            // One transaction, so all three reads are of one moment.
            let mut transaction = self.pool.begin().await.map_err(storage)?;
            let rows = sqlx::query(
                "SELECT seq, node, salt, digest, late, head FROM links WHERE trace = ? ORDER BY seq",
            )
            .bind(&named)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage)?;
            let mut links = Vec::with_capacity(rows.len());
            for row in &rows {
                let seq: i64 = row.try_get("seq").map_err(storage)?;
                let node: Option<String> = row.try_get("node").map_err(storage)?;
                let salt: Option<&[u8]> = row.try_get("salt").map_err(storage)?;
                links.push(Link {
                    digest: hash(row, "digest")?,
                    head: hash(row, "head")?,
                    late: row.try_get("late").map_err(storage)?,
                    node: node.as_deref().map(parse).transpose()?,
                    salt: salt.map(Hash::try_from).transpose()?,
                    seq: u64::try_from(seq).map_err(storage)?,
                });
            }
            let edges: Vec<(String, String)> = sqlx::query_as(
                "SELECT edges.child, edges.parent FROM edges
                 JOIN nodes ON nodes.id = edges.child
                 WHERE nodes.trace = ? ORDER BY edges.child, edges.position",
            )
            .bind(&named)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage)?;
            let mut parents: HashMap<String, Vec<Id>> = HashMap::new();
            for (child, parent) in edges {
                parents.entry(child).or_default().push(parse(&parent)?);
            }
            let rows =
                sqlx::query("SELECT id, created_at, detail FROM nodes WHERE trace = ? ORDER BY id")
                    .bind(&named)
                    .fetch_all(&mut *transaction)
                    .await
                    .map_err(storage)?;
            let steps = rows
                .iter()
                .map(|row| {
                    let id: String = row.try_get("id").map_err(storage)?;
                    step(row, parents.remove(&id).unwrap_or_default())
                })
                .collect::<Result<_>>()?;
            Ok(Record {
                trace,
                links,
                steps,
            })
        }

        async fn load(&self, trace: Id) -> Result<Graph> {
            let rows =
                sqlx::query("SELECT id, created_at, detail FROM nodes WHERE trace = ? ORDER BY id")
                    .bind(trace.to_string())
                    .fetch_all(&self.pool)
                    .await
                    .map_err(storage)?;
            let edges = sqlx::query(
                "SELECT edges.child, edges.parent FROM edges
                 JOIN nodes ON nodes.id = edges.child
                 WHERE nodes.trace = ? ORDER BY edges.child, edges.position",
            )
            .bind(trace.to_string())
            .fetch_all(&self.pool)
            .await
            .map_err(storage)?;

            let mut parents: std::collections::HashMap<String, Vec<Id>> =
                std::collections::HashMap::new();
            for edge in &edges {
                let child: String = edge.try_get("child").map_err(storage)?;
                let parent: String = edge.try_get("parent").map_err(storage)?;
                parents.entry(child).or_default().push(parse(&parent)?);
            }
            let mut graph = Graph::new();
            for row in &rows {
                let id: String = row.try_get("id").map_err(storage)?;
                graph.insert(node(row, parents.remove(&id).unwrap_or_default())?);
            }
            Ok(graph)
        }

        async fn traces(&self) -> Result<Vec<Summary>> {
            // One query: each trace's count and its first node, joined.
            let rows = sqlx::query(
                "SELECT nodes.trace, counts.count, nodes.id, nodes.created_at, nodes.detail
                 FROM (SELECT trace, COUNT(*) AS count, MIN(id) AS first
                       FROM nodes GROUP BY trace) AS counts
                 JOIN nodes ON nodes.id = counts.first
                 ORDER BY nodes.trace DESC",
            )
            .fetch_all(&self.pool)
            .await
            .map_err(storage)?;
            let mut summaries = Vec::with_capacity(rows.len());
            for row in rows {
                let trace: String = row.try_get("trace").map_err(storage)?;
                let count: i64 = row.try_get("count").map_err(storage)?;
                let first = node(&row, Vec::new())?;
                summaries.push(Summary {
                    created_at: first.created_at,
                    first: Some(first),
                    id: parse(&trace)?,
                    nodes: usize::try_from(count).map_err(storage)?,
                });
            }
            Ok(summaries)
        }

        async fn nodes_of(
            &self,
            kinds: &[NodeKind],
            since: Option<DateTime<Utc>>,
        ) -> Result<Vec<(Id, Node)>> {
            if kinds.is_empty() {
                return Ok(Vec::new());
            }
            // The kind is the detail's tag, read in SQL so only the nodes
            // asked for leave the database. Every time is written as RFC 3339
            // in UTC, so the text's order is the time's.
            let named = kinds
                .iter()
                .map(|kind| match serde_json::to_value(kind).map_err(storage)? {
                    serde_json::Value::String(named) => Ok(named),
                    other => Err(storage(format!("{other} is not a kind's name"))),
                })
                .collect::<Result<Vec<String>>>()?;
            // Only placeholders are written into the statement; the kinds and
            // the time are bound.
            let marks = vec!["?"; named.len()].join(", ");
            let filter = format!(
                "json_extract(nodes.detail, '$.kind') IN ({marks}) AND nodes.created_at >= ?"
            );
            let floor = since.map_or_else(String::new, |since| since.to_rfc3339());
            let bound = |sql: String| {
                let mut query = sqlx::query(sqlx::AssertSqlSafe(sql));
                for kind in &named {
                    query = query.bind(kind.clone());
                }
                query.bind(floor.clone())
            };
            let rows = bound(format!(
                "SELECT nodes.trace, nodes.id, nodes.created_at, nodes.detail FROM nodes
                 WHERE {filter} ORDER BY nodes.id"
            ))
            .fetch_all(&self.pool)
            .await
            .map_err(storage)?;
            let edges = bound(format!(
                "SELECT edges.child, edges.parent FROM edges
                 JOIN nodes ON nodes.id = edges.child
                 WHERE {filter} ORDER BY edges.child, edges.position"
            ))
            .fetch_all(&self.pool)
            .await
            .map_err(storage)?;
            let mut parents: std::collections::HashMap<String, Vec<Id>> =
                std::collections::HashMap::new();
            for edge in &edges {
                let child: String = edge.try_get("child").map_err(storage)?;
                let parent: String = edge.try_get("parent").map_err(storage)?;
                parents.entry(child).or_default().push(parse(&parent)?);
            }
            let mut found = Vec::with_capacity(rows.len());
            for row in &rows {
                let trace: String = row.try_get("trace").map_err(storage)?;
                let id: String = row.try_get("id").map_err(storage)?;
                found.push((
                    parse(&trace)?,
                    node(row, parents.remove(&id).unwrap_or_default())?,
                ));
            }
            Ok(found)
        }

        async fn node(&self, id: Id) -> Result<Option<(Id, Node)>> {
            let Some(row) =
                sqlx::query("SELECT trace, id, created_at, detail FROM nodes WHERE id = ?")
                    .bind(id.to_string())
                    .fetch_optional(&self.pool)
                    .await
                    .map_err(storage)?
            else {
                return Ok(None);
            };
            let edges = sqlx::query("SELECT parent FROM edges WHERE child = ? ORDER BY position")
                .bind(id.to_string())
                .fetch_all(&self.pool)
                .await
                .map_err(storage)?;
            let parents = edges
                .iter()
                .map(|edge| parse(&edge.try_get::<String, _>("parent").map_err(storage)?))
                .collect::<Result<Vec<Id>>>()?;
            let trace: String = row.try_get("trace").map_err(storage)?;
            Ok(Some((parse(&trace)?, node(&row, parents)?)))
        }

        async fn nodes(&self, ids: &[Id]) -> Result<Vec<(Id, Node)>> {
            if ids.is_empty() {
                return Ok(Vec::new());
            }
            let listed = serde_json::to_string(
                &ids.iter().map(ToString::to_string).collect::<Vec<String>>(),
            )
            .map_err(storage)?;
            let rows = sqlx::query(
                "SELECT trace, id, created_at, detail FROM nodes
                 WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id",
            )
            .bind(listed.clone())
            .fetch_all(&self.pool)
            .await
            .map_err(storage)?;
            let edges = sqlx::query(
                "SELECT child, parent FROM edges
                 WHERE child IN (SELECT value FROM json_each(?)) ORDER BY child, position",
            )
            .bind(listed)
            .fetch_all(&self.pool)
            .await
            .map_err(storage)?;
            let mut parents: std::collections::HashMap<String, Vec<Id>> =
                std::collections::HashMap::new();
            for edge in &edges {
                let child: String = edge.try_get("child").map_err(storage)?;
                let parent: String = edge.try_get("parent").map_err(storage)?;
                parents.entry(child).or_default().push(parse(&parent)?);
            }
            let mut found = Vec::with_capacity(rows.len());
            for row in &rows {
                let trace: String = row.try_get("trace").map_err(storage)?;
                let id: String = row.try_get("id").map_err(storage)?;
                found.push((
                    parse(&trace)?,
                    node(row, parents.remove(&id).unwrap_or_default())?,
                ));
            }
            Ok(found)
        }

        async fn find(&self, search: &Search) -> Result<Page> {
            crate::search::sqlite::find(&self.pool, search).await
        }

        async fn title(&self, trace: Id, title: Option<&str>) -> Result<()> {
            crate::search::sqlite::title(&self.pool, trace, title).await
        }

        async fn amend(&self, node: &Node) -> Result<bool> {
            let written = sqlx::query(
                "UPDATE nodes SET detail = ? WHERE id = ?
                 AND NOT EXISTS (SELECT 1 FROM links WHERE links.node = nodes.id)
                 AND NOT EXISTS (
                     SELECT 1 FROM search_entries AS entry WHERE entry.node = nodes.id
                 )",
            )
            .bind(serde_json::to_string(&node.detail).map_err(storage)?)
            .bind(node.id.to_string())
            .execute(&self.pool)
            .await
            .map_err(storage)?
            .rows_affected();
            // As a delete does, so the log keeps none of the old words.
            if written > 0 {
                let _ = sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
                    .execute(&self.pool)
                    .await;
            }
            Ok(written > 0)
        }

        async fn delete_cascade(&self, id: Id) -> Result<Vec<Id>> {
            self.remove("SELECT ?", id).await
        }

        async fn forget(&self, trace: Id) -> Result<Vec<Id>> {
            self.remove("SELECT id FROM nodes WHERE trace = ?", trace)
                .await
        }
    }
}

/// The behavior every backend must match, run against each one.
#[cfg(test)]
#[allow(
    clippy::single_range_in_vec_init,
    reason = "a list of one gap is a list of one range"
)]
pub(crate) mod conformance {
    use fusion_cortex_core::{provider::Message, Id};

    use super::Store;
    use crate::{Detail, Node, NodeKind};

    pub(crate) fn task(goal: &str) -> Node {
        Node::new(
            Detail::Task {
                checks: vec!["bun test".into()],
                goal: goal.into(),
                project: None,
                revision: None,
            },
            vec![],
        )
    }

    pub(crate) fn context(parents: Vec<Id>) -> Node {
        Node::new(
            Detail::Context {
                dropped: vec![],
                format: None,
                placed: vec![],
                messages: vec![Message::text(
                    fusion_cortex_core::provider::Role::User,
                    "fix it",
                )],
                strategy: "session".into(),
                tools: vec![],
            },
            parents,
        )
    }

    /// A trace's first three nodes: two a search finds, and one it does not.
    pub(crate) fn three() -> [Node; 3] {
        let (one, two) = (task("one"), task("two"));
        let third = context(vec![one.id]);
        [one, two, third]
    }

    /// `node` with other words, in a context no search finds.
    fn reworded(node: &Node) -> Node {
        let mut other = context(vec![]);
        if let Detail::Context { strategy, .. } = &mut other.detail {
            *strategy = "reworded".into();
        }
        Node {
            detail: other.detail,
            ..node.clone()
        }
    }

    fn sorted(mut ids: Vec<Id>) -> Vec<Id> {
        ids.sort();
        ids
    }

    pub(crate) async fn run(store: &dyn Store) {
        a_trace_loads_as_it_was_appended(store).await;
        a_node_is_appended_once(store).await;
        traces_list_newest_first_with_their_first_node(store).await;
        a_cascade_removes_what_derives_from_a_node_and_nothing_else(store).await;
        a_cascade_reaches_what_derives_from_a_node_already_gone(store).await;
        a_cascade_crosses_traces(store).await;
        forgetting_a_trace_removes_it_and_what_it_fed(store).await;
        nodes_of_a_kind_come_from_every_trace_from_a_time(store).await;
        a_node_reads_alone_with_its_parents_and_trace(store).await;
        nodes_read_by_id_in_one_call(store).await;
        a_trace_keeps_a_chain_that_forgetting_leaves_whole(store).await;
        crate::search::conformance::run(store).await;
    }

    /// The head of `trace`'s last link, as someone else would hold it.
    pub(crate) async fn witness(store: &dyn Store, trace: Id) -> crate::chain::Witnessed {
        let record = store.record(trace).await.unwrap();
        let last = record.links.last().unwrap();
        crate::chain::Witnessed {
            at: chrono::Utc::now(),
            head: last.head,
            seq: last.seq,
            trace,
        }
    }

    async fn a_trace_keeps_a_chain_that_forgetting_leaves_whole(store: &dyn Store) {
        let (trace, other) = (Id::new(), Id::new());
        assert!(store.record(trace).await.unwrap().links.is_empty());
        let mut first = task("one");
        // Finer than a digest covers, as Linux's clock reads.
        first.created_at = chrono::DateTime::from_timestamp_nanos(1_798_459_200_123_456_789);
        let second = context(vec![first.id]);
        let third = task("three");
        for node in [&first, &second, &third] {
            store.append(trace, node).await.unwrap();
        }
        // Nor is a linked one written over, though no search finds it.
        assert!(!store.amend(&reworded(&second)).await.unwrap());
        // A node held already is refused, and leaves no link.
        assert!(store.append(trace, &first).await.is_err());
        let fed = context(vec![third.id]);
        store.append(other, &fed).await.unwrap();

        let record = store.record(trace).await.unwrap();
        let places: Vec<u64> = record.links.iter().map(|link| link.seq).collect();
        assert_eq!(places, [1, 2, 3]);
        assert_eq!(record.steps[1].derived_from, [first.id]);
        assert_eq!(
            record.steps[0].created_at.timestamp_subsec_nanos(),
            123_456_000,
            "a step's time is what its digest covers"
        );
        let mut witnessed = vec![witness(store, trace).await];
        assert_eq!(record.check(&witnessed).proven, 3);
        let read = crate::chain::Record::from_lines(&record.to_lines().unwrap()).unwrap();
        assert_eq!(read.check(&witnessed), record.check(&witnessed));

        // A forgotten node's link stays, here and in the trace it fed, and
        // says nothing of the node.
        store.delete_cascade(third.id).await.unwrap();
        for (trace, seq) in [(trace, 3), (other, 1)] {
            let link = &store.record(trace).await.unwrap().links[seq - 1];
            assert_eq!((link.node, link.salt), (None, None));
        }
        let record = store.record(trace).await.unwrap();
        let checked = record.check(&witnessed);
        assert_eq!((checked.proven, checked.contradicted()), (2, false));
        assert_eq!(checked.absent, [3..=3]);

        // A trace that goes on after it was forgotten goes on from its place.
        store.forget(trace).await.unwrap();
        store.append(trace, &task("four")).await.unwrap();
        witnessed.push(witness(store, trace).await);
        let checked = store.record(trace).await.unwrap().check(&witnessed);
        assert_eq!((checked.proven, checked.contradicted()), (1, false));
        assert_eq!(checked.absent, [1..=3]);
        store.forget(trace).await.unwrap();
    }

    /// `store`, whose `trace` holds three nodes and no link, as one from
    /// before the chain does, links them once it is written to.
    pub(crate) async fn older_nodes_are_linked_late(
        store: &dyn Store,
        trace: Id,
        older: &[Node; 3],
    ) {
        let record = store.record(trace).await.unwrap();
        assert_eq!((record.links.len(), record.steps.len()), (0, 3));
        assert_eq!(record.check(&[]).unlinked.len(), 3);

        // Until then one can be written over, and keeps its place. One a
        // search finds cannot, since its entries would keep the words.
        let amended = reworded(&older[2]);
        assert!(store.amend(&amended).await.unwrap());
        let (kept, read) = store.node(amended.id).await.unwrap().unwrap();
        assert_eq!(kept, trace);
        assert_eq!(read.derived_from, older[2].derived_from);
        let detail = |node: &Node| serde_json::to_value(&node.detail).unwrap();
        assert_eq!(detail(&read), detail(&amended));
        assert!(!store.amend(&reworded(&older[0])).await.unwrap());
        assert!(!store.amend(&context(vec![])).await.unwrap());

        store
            .append(trace, &context(vec![older[1].id]))
            .await
            .unwrap();
        let record = store.record(trace).await.unwrap();
        let late: Vec<bool> = record.links.iter().map(|link| link.late).collect();
        assert_eq!(late, [true, true, true, false]);
        let witnessed = [witness(store, trace).await];
        let checked = record.check(&witnessed);
        assert_eq!((checked.proven, checked.late), (4, 3));

        // Each has a salt of its own, so forgetting one leaves the rest.
        store.delete_cascade(older[2].id).await.unwrap();
        let checked = store.record(trace).await.unwrap().check(&witnessed);
        assert_eq!((checked.proven, checked.contradicted()), (3, false));
        assert_eq!(checked.absent, [3..=3]);
    }

    async fn nodes_read_by_id_in_one_call(store: &dyn Store) {
        let first = Id::new();
        let second = Id::new();
        let root = task("batch root");
        let sibling = context(vec![root.id]);
        let reader = context(vec![sibling.id, root.id]);
        store.append(first, &root).await.unwrap();
        store.append(first, &sibling).await.unwrap();
        store.append(second, &reader).await.unwrap();

        let found = store
            .nodes(&[reader.id, root.id, Id::new(), root.id])
            .await
            .unwrap();

        assert_eq!(
            found
                .iter()
                .map(|(trace, node)| (*trace, node.id))
                .collect::<Vec<_>>(),
            vec![(first, root.id), (second, reader.id)],
            "each held node once, in the order written, unknown ids skipped"
        );
        assert_eq!(found[1].1.derived_from, vec![sibling.id, root.id]);
        assert!(store.nodes(&[]).await.unwrap().is_empty());

        store.delete_cascade(sibling.id).await.unwrap();

        assert!(store.nodes(&[reader.id]).await.unwrap().is_empty());
    }

    async fn nodes_of_a_kind_come_from_every_trace_from_a_time(store: &dyn Store) {
        let first = Id::new();
        let second = Id::new();
        let early = Node {
            created_at: chrono::Utc::now() - chrono::TimeDelta::days(3),
            ..task("early")
        };
        let read = context(vec![early.id]);
        let late = task("late");
        store.append(first, &early).await.unwrap();
        store.append(first, &read).await.unwrap();
        store.append(second, &late).await.unwrap();
        let ours = |found: Vec<(Id, crate::Node)>| -> Vec<(Id, Id)> {
            found
                .into_iter()
                .filter(|(trace, _)| [first, second].contains(trace))
                .map(|(trace, node)| (trace, node.id))
                .collect()
        };

        let tasks = store.nodes_of(&[NodeKind::Task], None).await.unwrap();
        let recent = store
            .nodes_of(
                &[NodeKind::Task, NodeKind::Context],
                Some(chrono::Utc::now() - chrono::TimeDelta::days(1)),
            )
            .await
            .unwrap();
        let contexts = store.nodes_of(&[NodeKind::Context], None).await.unwrap();

        assert_eq!(ours(tasks), vec![(first, early.id), (second, late.id)]);
        assert_eq!(ours(recent), vec![(first, read.id), (second, late.id)]);
        let held = contexts
            .iter()
            .find(|(_, node)| node.id == read.id)
            .unwrap();
        assert_eq!(
            held.1.derived_from,
            vec![early.id],
            "a node keeps its parents"
        );
        assert!(store.nodes_of(&[], None).await.unwrap().is_empty());
    }

    async fn a_node_reads_alone_with_its_parents_and_trace(store: &dyn Store) {
        let first = Id::new();
        let second = Id::new();
        let root = task("one node");
        let sibling = context(vec![root.id]);
        let reader = context(vec![sibling.id, root.id]);
        store.append(first, &root).await.unwrap();
        store.append(first, &sibling).await.unwrap();
        store.append(second, &reader).await.unwrap();

        let (trace, read) = store.node(reader.id).await.unwrap().unwrap();
        let (_, alone) = store.node(root.id).await.unwrap().unwrap();

        assert_eq!(trace, second, "the trace it is in");
        assert_eq!(read.id, reader.id);
        assert_eq!(
            read.derived_from,
            vec![sibling.id, root.id],
            "parents keep their order across traces"
        );
        assert_eq!(read.kind(), NodeKind::Context);
        assert_eq!(
            read.created_at.timestamp_micros(),
            reader.created_at.timestamp_micros()
        );
        assert!(alone.derived_from.is_empty());
        assert!(store.node(Id::new()).await.unwrap().is_none());

        store.delete_cascade(sibling.id).await.unwrap();

        assert!(store.node(reader.id).await.unwrap().is_none());
        assert!(store.node(root.id).await.unwrap().is_some());
    }

    async fn a_trace_loads_as_it_was_appended(store: &dyn Store) {
        let trace = Id::new();
        let first = task("load");
        let second = context(vec![first.id]);
        let third = context(vec![second.id, first.id]);
        for node in [&first, &second, &third] {
            store.append(trace, node).await.unwrap();
        }

        let graph = store.load(trace).await.unwrap();

        assert_eq!(graph.len(), 3);
        let loaded = graph.get(third.id).unwrap();
        assert_eq!(
            loaded.derived_from,
            vec![second.id, first.id],
            "parents keep their order"
        );
        assert_eq!(loaded.kind(), third.kind());
        assert_eq!(
            loaded.created_at.timestamp_micros(),
            third.created_at.timestamp_micros()
        );
        assert_eq!(graph.why(third.id).len(), 3);
        assert!(store.load(Id::new()).await.unwrap().is_empty());
    }

    async fn a_node_is_appended_once(store: &dyn Store) {
        let trace = Id::new();
        let node = task("once");
        store.append(trace, &node).await.unwrap();

        let error = store.append(trace, &node).await.unwrap_err();

        assert!(error.to_string().contains("already held"), "{error}");
        assert_eq!(store.load(trace).await.unwrap().len(), 1);
    }

    async fn traces_list_newest_first_with_their_first_node(store: &dyn Store) {
        let older = Id::new();
        let newer = Id::new();
        store.append(older, &task("older")).await.unwrap();
        let newest_task = task("newer");
        store.append(newer, &newest_task).await.unwrap();
        store
            .append(newer, &context(vec![newest_task.id]))
            .await
            .unwrap();

        let traces = store.traces().await.unwrap();
        let position = |id| traces.iter().position(|one| one.id == id).unwrap();

        assert!(position(newer) < position(older));
        let summary = &traces[position(newer)];
        assert_eq!(summary.nodes, 2);
        assert!(matches!(
            &summary.first.as_ref().unwrap().detail,
            Detail::Task { goal, .. } if goal == "newer"
        ));
    }

    async fn a_cascade_removes_what_derives_from_a_node_and_nothing_else(store: &dyn Store) {
        let trace = Id::new();
        let root = task("cascade");
        let kept = context(vec![root.id]);
        let doomed = context(vec![root.id]);
        let below = context(vec![doomed.id, kept.id]);
        for node in [&root, &kept, &doomed, &below] {
            store.append(trace, node).await.unwrap();
        }

        let removed = store.delete_cascade(doomed.id).await.unwrap();

        assert_eq!(sorted(removed), sorted(vec![doomed.id, below.id]));
        let graph = store.load(trace).await.unwrap();
        assert_eq!(graph.len(), 2);
        assert!(graph.get(kept.id).is_some());
        assert!(store.delete_cascade(Id::new()).await.unwrap().is_empty());
    }

    async fn a_cascade_reaches_what_derives_from_a_node_already_gone(store: &dyn Store) {
        let (trace, gone) = (Id::new(), Id::new());
        let late = context(vec![gone]);
        store.append(trace, &late).await.unwrap();

        assert_eq!(store.delete_cascade(gone).await.unwrap(), vec![late.id]);
        assert!(store.load(trace).await.unwrap().is_empty());
    }

    async fn a_cascade_crosses_traces(store: &dyn Store) {
        let first = Id::new();
        let second = Id::new();
        let source = task("shared");
        let reader = context(vec![source.id]);
        store.append(first, &source).await.unwrap();
        store.append(second, &reader).await.unwrap();

        let removed = store.delete_cascade(source.id).await.unwrap();

        assert_eq!(sorted(removed), sorted(vec![source.id, reader.id]));
        assert!(store.load(second).await.unwrap().is_empty());
    }

    async fn forgetting_a_trace_removes_it_and_what_it_fed(store: &dyn Store) {
        let forgotten = Id::new();
        let other = Id::new();
        let root = task("forget");
        let step = context(vec![root.id]);
        let unrelated = task("unrelated");
        let reader = context(vec![step.id, unrelated.id]);
        store.append(forgotten, &root).await.unwrap();
        store.append(forgotten, &step).await.unwrap();
        store.append(other, &unrelated).await.unwrap();
        store.append(other, &reader).await.unwrap();

        let removed = store.forget(forgotten).await.unwrap();

        assert_eq!(sorted(removed), sorted(vec![root.id, step.id, reader.id]));
        assert!(store.load(forgotten).await.unwrap().is_empty());
        let survivors = store.load(other).await.unwrap();
        assert_eq!(survivors.len(), 1);
        assert!(survivors.get(unrelated.id).is_some());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn the_in_memory_store_conforms() {
        let store = InMemory::new();
        conformance::run(&store).await;
        crate::search::conformance::ranking(&store).await;
    }

    #[cfg(feature = "sqlite")]
    #[tokio::test]
    async fn the_sqlite_store_conforms() {
        let store = Sqlite::in_memory().await.unwrap();
        conformance::run(&store).await;
        crate::search::conformance::ranking(&store).await;
    }

    #[cfg(feature = "postgres")]
    #[tokio::test]
    async fn the_postgres_store_conforms() {
        fusion_cortex_core::postgres::in_scratch_schema(|location| async move {
            let store = Postgres::connect(&location).await.unwrap();
            conformance::run(&store).await;
            crate::search::conformance::ranking(&store).await;
        })
        .await;
    }

    #[cfg(feature = "postgres")]
    #[tokio::test]
    async fn two_postgres_stores_opening_one_new_schema_migrate_it_once() {
        fusion_cortex_core::postgres::in_scratch_schema(|location| async move {
            let (first, second) =
                tokio::join!(Postgres::connect(&location), Postgres::connect(&location));
            assert!(first.is_ok() && second.is_ok(), "{first:?} {second:?}");
            let trace = Id::new();
            let node = Node::new(
                crate::Detail::Source {
                    content: "kept".into(),
                    uri: None,
                },
                vec![],
            );
            first.unwrap().append(trace, &node).await.unwrap();

            let reopened = open(&location.url).await.unwrap();

            assert!(reopened.load(trace).await.unwrap().get(node.id).is_some());
        })
        .await;
    }

    #[cfg(feature = "postgres")]
    #[tokio::test]
    async fn a_node_written_while_its_parent_is_forgotten_never_loses_its_edge() {
        fusion_cortex_core::postgres::in_scratch_schema(|location| async move {
            let source = |content: &str, parents| {
                let detail = crate::Detail::Source {
                    content: content.into(),
                    uri: None,
                };
                Node::new(detail, parents)
            };
            let store = Postgres::connect(&location).await.unwrap();
            let parent = source("forgotten", vec![]);
            store.append(Id::new(), &parent).await.unwrap();

            // The delete waits at the parent's row, which a reader holds, and
            // meanwhile another trace derives a node from it.
            let database = fusion_cortex_core::postgres::Database::connect(&location)
                .await
                .unwrap();
            let mut reader = database.begin().await.unwrap();
            sqlx::query("SELECT 1 FROM nodes WHERE id = $1 FOR KEY SHARE")
                .bind(parent.id.0)
                .execute(&mut *reader)
                .await
                .unwrap();
            let pause = || tokio::time::sleep(std::time::Duration::from_millis(500));
            let deleting = tokio::spawn({
                let (store, id) = (store.clone(), parent.id);
                async move { store.delete_cascade(id).await }
            });
            pause().await;
            let (other, child) = (Id::new(), source("derived", vec![parent.id]));
            let writing = tokio::spawn({
                let (store, child) = (store.clone(), child.clone());
                async move { store.append(other, &child).await }
            });
            pause().await;
            reader.rollback().await.unwrap();
            deleting.await.unwrap().unwrap();
            writing.await.unwrap().unwrap();

            // Written after the forget, it still names what it came from, so
            // forgetting that again reaches it.
            let kept = store.load(other).await.unwrap();
            assert_eq!(kept.get(child.id).unwrap().derived_from, [parent.id]);
            store.delete_cascade(parent.id).await.unwrap();
            assert!(store.load(other).await.unwrap().is_empty());
        })
        .await;
    }

    #[cfg(feature = "postgres")]
    #[tokio::test]
    async fn a_nul_is_kept_in_a_postgres_node_and_indexed_as_a_space() {
        use crate::search::{Query, Search};
        fusion_cortex_core::postgres::in_scratch_schema(|location| async move {
            let store = Postgres::connect(&location).await.unwrap();
            let trace = Id::new();
            let node = Node::new(
                crate::Detail::Check {
                    command: "cat dump".into(),
                    exit: Some(0),
                    output: "head\0ocelot".into(),
                    passed: true,
                },
                vec![],
            );
            store.append(trace, &node).await.unwrap();

            let page = store
                .find(&Search {
                    within: Some(vec![trace]),
                    ..Search::new(Query::parse("ocelot"))
                })
                .await
                .unwrap();

            let loaded = store.load(trace).await.unwrap();
            assert!(matches!(
                &loaded.get(node.id).unwrap().detail,
                crate::Detail::Check { output, .. } if output == "head\0ocelot"
            ));
            assert_eq!(page.found[0].hits[0].snippet.text, "head ocelot");
        })
        .await;
    }

    #[cfg(feature = "sqlite")]
    #[tokio::test]
    async fn a_location_picks_the_backend() {
        let folder = std::env::temp_dir().join(format!("cortex-trace-{}", Id::new()));
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("trace.db");
        let trace = Id::new();
        let node = Node::new(
            crate::Detail::Source {
                content: "kept".into(),
                uri: None,
            },
            vec![],
        );

        open(&format!("sqlite:{}", path.display()))
            .await
            .unwrap()
            .append(trace, &node)
            .await
            .unwrap();
        let reopened = open(path.to_str().unwrap()).await.unwrap();

        assert!(reopened.load(trace).await.unwrap().get(node.id).is_some());
        assert!(open("mysql://localhost/cortex").await.is_err());
        drop(reopened);
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[cfg(feature = "sqlite")]
    #[tokio::test]
    async fn two_stores_opening_one_new_file_both_open() {
        for _ in 0..5 {
            let folder = std::env::temp_dir().join(format!("cortex-trace-{}", Id::new()));
            std::fs::create_dir_all(&folder).unwrap();
            let path = folder.join("trace.db");

            let (first, second) = tokio::join!(Sqlite::open(&path), Sqlite::open(&path));

            assert!(first.is_ok() && second.is_ok(), "{first:?} {second:?}");
            drop((first, second));
            std::fs::remove_dir_all(&folder).unwrap();
        }
    }

    /// Hartley's runs side by side each open the one trace store and write
    /// to it. With deferred transactions, eight writers lost 14 of 320
    /// appends to "database is locked" (December 8, 2026).
    #[cfg(feature = "sqlite")]
    #[tokio::test(flavor = "multi_thread", worker_threads = 8)]
    async fn stores_writing_one_file_at_once_each_write_every_node() {
        let folder = std::env::temp_dir().join(format!("cortex-trace-{}", Id::new()));
        std::fs::create_dir_all(&folder).unwrap();
        let path = std::sync::Arc::new(folder.join("trace.db"));
        drop(Sqlite::open(path.as_path()).await.unwrap());
        let started = std::sync::Arc::new(tokio::sync::Barrier::new(8));
        let mut writers = Vec::new();
        for writer in 0..8 {
            let (path, started) = (path.clone(), started.clone());
            writers.push(tokio::spawn(async move {
                let store = Sqlite::open(path.as_path()).await.unwrap();
                let trace = Id::new();
                started.wait().await;
                let mut last = None;
                for step in 0..40 {
                    let node = Node::new(
                        crate::Detail::Source {
                            content: format!("writer {writer}, step {step}"),
                            uri: None,
                        },
                        last.into_iter().collect(),
                    );
                    store
                        .append(trace, &node)
                        .await
                        .map_err(|error| format!("writer {writer}, step {step}: {error}"))?;
                    last = Some(node.id);
                }
                store
                    .title(trace, Some(&format!("writer {writer}")))
                    .await
                    .map_err(|error| format!("writer {writer} titled: {error}"))?;
                Ok::<_, String>(store.load(trace).await.unwrap().nodes().count())
            }));
        }
        let mut failed = Vec::new();
        for writer in writers {
            match writer.await.unwrap() {
                Ok(written) => assert_eq!(written, 40),
                Err(why) => failed.push(why),
            }
        }
        std::fs::remove_dir_all(&folder).unwrap();
        assert!(failed.is_empty(), "{failed:?}");
    }

    #[cfg(feature = "sqlite")]
    #[tokio::test]
    async fn a_sqlite_file_keeps_its_traces_across_opens() {
        let folder = std::env::temp_dir().join(format!("cortex-trace-{}", Id::new()));
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("trace.db");
        let trace = Id::new();
        let node = Node::new(
            crate::Detail::Source {
                content: "kept".into(),
                uri: None,
            },
            vec![],
        );

        Sqlite::open(&path)
            .await
            .unwrap()
            .append(trace, &node)
            .await
            .unwrap();
        let reopened = Sqlite::open(&path).await.unwrap();

        assert!(reopened.load(trace).await.unwrap().get(node.id).is_some());
        drop(reopened);
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[cfg(feature = "sqlite")]
    #[tokio::test]
    async fn a_store_from_before_the_index_builds_it_once_on_open() {
        use crate::search::{Query, Search};
        let folder = std::env::temp_dir().join(format!("cortex-trace-{}", Id::new()));
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("trace.db");
        let store = Sqlite::open(&path).await.unwrap();
        let (one, two) = (Id::new(), Id::new());
        for (trace, goal) in [(one, "Find the okapi"), (two, "okapi okapi")] {
            let asked = Node::new(
                crate::Detail::Task {
                    checks: vec![],
                    goal: goal.into(),
                    project: None,
                    revision: None,
                },
                vec![],
            );
            store.append(trace, &asked).await.unwrap();
            let called = Node::new(
                crate::Detail::ToolCall {
                    arguments: serde_json::json!({"path": "src/okapi.rs"}),
                    call_id: None,
                    is_error: false,
                    name: "read".into(),
                    result: Some(serde_json::json!({"text": "fn okapi() {}"})),
                    source: None,
                    untrusted: false,
                },
                vec![asked.id],
            );
            store.append(trace, &called).await.unwrap();
        }
        store.title(one, Some("Okapi hunt")).await.unwrap();
        // The titles are the host's to give again, since it keeps them.
        let search = Search {
            kinds: vec![Kind::Message, Kind::Tool, Kind::Output],
            within: Some(vec![one, two]),
            ..Search::new(Query::parse("okapi"))
        };
        let indexed = store.find(&search).await.unwrap();
        drop(store);
        // The store as a release before the index left it.
        let pool = sqlx::SqlitePool::connect(&format!("sqlite://{}", path.display()))
            .await
            .unwrap();
        sqlx::raw_sql(
            "DROP TRIGGER search_node_added; DROP TRIGGER search_node_removed;
             DROP VIEW search_source; DROP TABLE search_text; DROP TABLE search_entries;
             PRAGMA user_version = 0;",
        )
        .execute(&pool)
        .await
        .unwrap();
        pool.close().await;

        let reopened = Sqlite::open(&path).await.unwrap();
        let rebuilt = reopened.find(&search).await.unwrap();

        let read = |page: crate::search::Page| -> Vec<(Id, usize, Vec<Option<Id>>)> {
            page.found
                .into_iter()
                .map(|found| {
                    let nodes = found.hits.iter().map(|hit| hit.node).collect();
                    (found.trace, found.count, nodes)
                })
                .collect()
        };
        assert_eq!(read(rebuilt.clone()), read(indexed));
        assert_eq!(rebuilt.total, 2);
        assert!(
            Sqlite::open(&path).await.is_ok(),
            "and opens again without building"
        );
        drop(reopened);
        std::fs::remove_dir_all(&folder).unwrap();
    }

    /// Whether any file of the store in `folder` holds `trigram`.
    fn left_in(folder: &std::path::Path, trigram: &str) -> bool {
        std::fs::read_dir(folder).unwrap().any(|file| {
            std::fs::read(file.unwrap().path())
                .unwrap()
                .windows(trigram.len())
                .any(|bytes| bytes == trigram.as_bytes())
        })
    }

    #[tokio::test]
    async fn a_sqlite_store_from_before_the_chain_links_its_nodes_late() {
        let store = Sqlite::in_memory().await.unwrap();
        let trace = Id::new();
        let older = super::conformance::three();
        for node in &older {
            store.append(trace, node).await.unwrap();
        }
        sqlx::query("DELETE FROM links")
            .execute(store.pool())
            .await
            .unwrap();
        super::conformance::older_nodes_are_linked_late(&store, trace, &older).await;

        // A release from before the chain deletes with SQL of its own.
        sqlx::query("DELETE FROM nodes WHERE id = ?")
            .bind(older[0].id.to_string())
            .execute(store.pool())
            .await
            .unwrap();
        let link = store.record(trace).await.unwrap().links[0].clone();
        assert_eq!((link.node, link.salt), (None, None));

        // It also writes a node with no link, which the next append links.
        let theirs = super::conformance::task("four");
        store.append(trace, &theirs).await.unwrap();
        sqlx::query("DELETE FROM links WHERE node = ?")
            .bind(theirs.id.to_string())
            .execute(store.pool())
            .await
            .unwrap();
        store
            .append(trace, &super::conformance::task("five"))
            .await
            .unwrap();
        let record = store.record(trace).await.unwrap();
        assert!(record.check(&[]).unlinked.is_empty());
        let late: Vec<bool> = record.links.iter().map(|link| link.late).collect();
        assert_eq!(late, [true, true, true, false, true, false]);
    }

    #[cfg(feature = "postgres")]
    #[tokio::test]
    async fn a_postgres_store_from_before_the_chain_links_its_nodes_late() {
        fusion_cortex_core::postgres::in_scratch_schema(|location| async move {
            let store = Postgres::connect(&location).await.unwrap();
            let trace = Id::new();
            let older = super::conformance::three();
            for node in &older {
                store.append(trace, node).await.unwrap();
            }
            let database = fusion_cortex_core::postgres::Database::connect(&location)
                .await
                .unwrap();
            let mut writing = database.begin().await.unwrap();
            sqlx::query("DELETE FROM links")
                .execute(&mut *writing)
                .await
                .unwrap();
            writing.commit().await.unwrap();
            super::conformance::older_nodes_are_linked_late(&store, trace, &older).await;
        })
        .await;
    }

    #[tokio::test]
    async fn a_forgotten_text_is_left_in_neither_the_file_nor_its_index() {
        // Whether the store is one from before the index overwrote what was
        // deleted from it.
        for old in [false, true] {
            let folder = std::env::temp_dir().join(format!("trace-forgotten-{}", Id::new()));
            std::fs::create_dir_all(&folder).unwrap();
            let path = folder.join("trace.db");
            let store = Sqlite::open(&path).await.unwrap();
            let task = |goal: &str| {
                Node::new(
                    crate::Detail::Task {
                        checks: vec![],
                        goal: goal.to_owned(),
                        project: None,
                        revision: None,
                    },
                    vec![],
                )
            };
            // No other text holds these letters, so a trigram of them left
            // anywhere is this one's.
            let secret = Id::new();
            if old {
                let pool = sqlx::SqlitePool::connect(&format!("sqlite://{}", path.display()))
                    .await
                    .unwrap();
                sqlx::raw_sql(
                    "INSERT INTO search_text (search_text, rank) VALUES ('secure-delete', 0);
                     PRAGMA user_version = 1;",
                )
                .execute(&pool)
                .await
                .unwrap();
                pool.close().await;
            }
            store.append(secret, &task("zqxjvkw")).await.unwrap();
            for n in 0..40 {
                store
                    .append(Id::new(), &task(&format!("an ordinary goal, {n}")))
                    .await
                    .unwrap();
            }
            assert!(left_in(&folder, "zqxjvkw"));
            store.forget(secret).await.unwrap();
            drop(store);
            if old {
                // Opened by this release, which builds the index again.
                let store = Sqlite::open(&path).await.unwrap();
                let search = Search::new(crate::search::Query::parse("ordinary"));
                assert_eq!(store.find(&search).await.unwrap().total, 40);
                drop(store);
            }
            for trigram in ["zqx", "xjv", "vkw"] {
                assert!(!left_in(&folder, trigram), "old: {old}, {trigram}");
            }
            std::fs::remove_dir_all(&folder).unwrap();
        }
    }
}
