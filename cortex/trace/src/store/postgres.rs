//! Traces in Postgres.

use std::collections::{HashMap, HashSet};

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use fusion_cortex_core::{postgres::Database, storage, Error, Id, Result};
use sqlx::{postgres::PgRow, Row};

use super::{Store, Summary};
use crate::{
    chain::{Hash, Link, Record, Sealed, Step},
    search::{Page, Search},
    Detail, Graph, Node, NodeKind,
};

/// The nodes and their edges.
///
/// **They match the `SQLite` tables column for column**, with two changes.
/// Ids are `uuid` and times `timestamptz`, which keeps them to the
/// microsecond. A node's kind is a column, written from its typed [`Detail`]
/// by the statement that writes the node, where `SQLite` indexes the JSON: the
/// detail is the JSON as text, since `jsonb` refuses the `\u0000` a tool's
/// output can hold, and an index on text read as JSON would fail on it too.
const NODES: &str = "
    CREATE TABLE IF NOT EXISTS nodes (
        id UUID PRIMARY KEY,
        trace UUID NOT NULL,
        kind TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL,
        detail TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS nodes_by_trace ON nodes (trace, id);
    CREATE INDEX IF NOT EXISTS nodes_by_kind ON nodes (kind, id);
    CREATE TABLE IF NOT EXISTS edges (
        child UUID NOT NULL REFERENCES nodes (id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        parent UUID NOT NULL,
        PRIMARY KEY (child, position)
    );
    CREATE INDEX IF NOT EXISTS edges_by_parent ON edges (parent);
";

/// Each trace's chain. A deleted node's link loses its salt and the node's id
/// in the database itself, as in `SQLite`, whatever statement deletes it.
const LINKS: &str = "
    CREATE TABLE IF NOT EXISTS links (
        trace UUID NOT NULL,
        seq BIGINT NOT NULL,
        node UUID,
        salt BYTEA,
        digest BYTEA NOT NULL,
        late BOOLEAN NOT NULL,
        head BYTEA NOT NULL,
        PRIMARY KEY (trace, seq)
    );
    CREATE INDEX IF NOT EXISTS links_by_node ON links (node);
    CREATE OR REPLACE FUNCTION links_forget() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
        UPDATE links SET node = NULL, salt = NULL FROM gone WHERE links.node = gone.id;
        RETURN NULL;
    END
    $$;
    DROP TRIGGER IF EXISTS links_forget ON nodes;
    CREATE TRIGGER links_forget AFTER DELETE ON nodes
        REFERENCING OLD TABLE AS gone
        FOR EACH STATEMENT EXECUTE FUNCTION links_forget();
";

/// The schema, a step at a time. A released step is never edited, and a
/// change is a new step at the end.
const STEPS: &[&str] = &[NODES, crate::search::postgres::SCHEMA, LINKS];

/// The ids a delete reaches, as a common table expression named `doomed`: those
/// bound first, every node of the trace bound second, and all that derive
/// from them.
macro_rules! doomed {
    () => {
        "WITH RECURSIVE doomed (id) AS (
             (SELECT unnest($1::uuid[])
              UNION SELECT id FROM nodes WHERE trace = $2::uuid)
             UNION
             SELECT edges.child FROM edges JOIN doomed ON edges.parent = doomed.id
         )"
    };
}

/// The name the schema's version is recorded under.
const COMPONENT: &str = "trace";

/// Traces in a Postgres database.
///
/// [`Postgres::open`] takes a `postgres://` URL, and
/// [`fusion_cortex_core::storage`] says how it reads one, with the setting for
/// a transaction-mode pooler.
#[derive(Clone, Debug)]
pub struct Postgres {
    database: Database,
}

fn storage_error(error: impl std::fmt::Display + 'static) -> Error {
    fusion_cortex_core::postgres::storage_error(error)
}

/// `kind`'s name, as a node's detail tags it.
fn named(kind: NodeKind) -> Result<String> {
    match serde_json::to_value(kind).map_err(storage_error)? {
        serde_json::Value::String(named) => Ok(named),
        other => Err(storage_error(format!("{other} is not a kind's name"))),
    }
}

fn node(row: &PgRow, parents: Vec<Id>) -> Result<Node> {
    let detail: String = row.try_get("detail").map_err(storage_error)?;
    Ok(Node {
        created_at: row.try_get("created_at").map_err(storage_error)?,
        detail: serde_json::from_str::<Detail>(&detail).map_err(storage_error)?,
        derived_from: parents,
        id: Id(row.try_get("id").map_err(storage_error)?),
    })
}

/// Each child's parents in `edges`, in their order.
fn parents(edges: &[PgRow]) -> Result<HashMap<uuid::Uuid, Vec<Id>>> {
    let mut parents: HashMap<uuid::Uuid, Vec<Id>> = HashMap::new();
    for edge in edges {
        let child: uuid::Uuid = edge.try_get("child").map_err(storage_error)?;
        let parent: uuid::Uuid = edge.try_get("parent").map_err(storage_error)?;
        parents.entry(child).or_default().push(Id(parent));
    }
    Ok(parents)
}

/// The advisory lock a trace's appends hold, so two writers of one trace do
/// not both index a message as its first saying. The append mixes in the
/// schema's oid, so the same trace id in two schemas, as two organizations
/// of one database might hold, takes two locks.
fn lock(trace: Id) -> i64 {
    let (_, low) = trace.0.as_u64_pair();
    i64::from_ne_bytes(low.to_ne_bytes())
}

impl Postgres {
    /// Connects to the database `url` names, creating the tables or bringing
    /// them up to date.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if `url` is not a `postgres://` URL, or the database
    /// refuses the connection or the schema.
    pub async fn open(url: &str) -> Result<Self> {
        match storage::Location::parse(url)? {
            storage::Location::Postgres(location) => Self::connect(&location).await,
            _ => Err(Error::Storage(
                "a Postgres store needs a postgres:// URL".into(),
            )),
        }
    }

    /// Connects to the database `location` names, creating the tables or
    /// bringing them up to date.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database refuses the connection or the
    /// schema.
    pub async fn connect(location: &storage::Postgres) -> Result<Self> {
        Self::over(Database::connect(location).await?).await
    }

    /// A store over `database`, whose tables it creates or brings up to date.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database refuses the schema.
    pub async fn over(database: Database) -> Result<Self> {
        database.migrate(COMPONENT, STEPS).await?;
        Ok(Self { database })
    }

    /// Deletes the nodes `ids` names, and every node of `trace` where one is
    /// named, with every node derived from them in any trace, though the node
    /// itself is gone already, in one transaction.
    ///
    /// **No append runs beside it**, in any trace ([`FORGETTING`]): one that
    /// derives from a node going now would otherwise land after its trace was
    /// passed over, and stay with its edge taken away. Each trace is read
    /// under the lock its appends take too, for a process from before that
    /// lock, and those are taken in one order, so two deletes that reach the
    /// same traces wait for each other in turn.
    async fn remove(&self, ids: &[uuid::Uuid], trace: Option<Id>) -> Result<Vec<Id>> {
        let database = &self.database;
        let mut transaction = database.begin().await?;
        database
            .query(FORGETTING)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let reached: Vec<uuid::Uuid> = database
            .scalar(concat!(
                doomed!(),
                " SELECT DISTINCT nodes.trace FROM nodes JOIN doomed ON nodes.id = doomed.id"
            ))
            .bind(ids)
            .bind(trace.map(|trace| trace.0))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let mut reached: Vec<Id> = reached.into_iter().map(Id).chain(trace).collect();
        reached.sort_by_key(|trace| lock(*trace));
        reached.dedup();
        for trace in reached {
            hold(database, &mut transaction, trace).await?;
        }
        // A node's entries go with it by their foreign key, once the statement
        // is done, so it still reads whether a message was first said there.
        let rows = database
            .query(concat!(
                doomed!(),
                " DELETE FROM nodes USING doomed WHERE nodes.id = doomed.id
                 RETURNING nodes.id, nodes.trace, EXISTS (
                     SELECT 1 FROM search_entries AS entry
                     WHERE entry.node = nodes.id AND entry.kind = 'message'
                 ) AS said"
            ))
            .bind(ids)
            .bind(trace.map(|trace| trace.0))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let mut removed = Vec::with_capacity(rows.len());
        let mut saying = HashSet::new();
        let mut traces = Vec::new();
        for row in &rows {
            removed.push(Id(row.try_get("id").map_err(storage_error)?));
            let trace: uuid::Uuid = row.try_get("trace").map_err(storage_error)?;
            if row.try_get("said").map_err(storage_error)? {
                saying.insert(trace);
            }
            traces.push(trace);
        }
        for trace in saying {
            crate::search::postgres::said_again(database, &mut transaction, Id(trace)).await?;
        }
        // Edges from survivors to what was removed go too, as they do in
        // `Graph::delete_cascade`, and a trace's title goes with its last
        // node.
        let gone: Vec<uuid::Uuid> = removed.iter().map(|id| id.0).collect();
        database
            .query("DELETE FROM edges WHERE parent = ANY($1::uuid[])")
            .bind(&gone)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        database
            .query(
                "DELETE FROM search_entries AS entry
                 WHERE entry.kind = 'title' AND entry.trace = ANY($1::uuid[])
                     AND NOT EXISTS (SELECT 1 FROM nodes WHERE nodes.trace = entry.trace)",
            )
            .bind(&traces)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(removed)
    }
}

/// Taken first by a delete, until its transaction ends: it waits for every
/// append in the schema, and they wait for it. The two-part key is in a space
/// of its own, apart from the traces' locks.
const FORGETTING: &str =
    "SELECT pg_advisory_xact_lock(hashtext('trace forgetting'), hashtext(current_schema()))";

/// Taken first by an append, beside every other append: see [`FORGETTING`].
const APPENDING: &str =
    "SELECT pg_advisory_xact_lock_shared(hashtext('trace forgetting'), hashtext(current_schema()))";

/// Takes the lock an append to `trace` takes, until `transaction` ends.
async fn hold(database: &Database, transaction: &mut sqlx::PgConnection, trace: Id) -> Result<()> {
    database
        .query(
            "SELECT pg_advisory_xact_lock($1 # COALESCE(
                 (SELECT oid::bigint << 32 FROM pg_namespace WHERE nspname = current_schema()),
                 0
             ))",
        )
        .bind(lock(trace))
        .execute(&mut *transaction)
        .await
        .map_err(storage_error)?;
    Ok(())
}

/// The node in `row` as its text is stored.
fn step(row: &PgRow, derived_from: Vec<Id>) -> Result<Step> {
    Ok(Step {
        created_at: row.try_get("created_at").map_err(storage_error)?,
        derived_from,
        detail: row.try_get("detail").map_err(storage_error)?,
        id: Id(row.try_get("id").map_err(storage_error)?),
    })
}

fn hash(row: &PgRow, column: &str) -> Result<Hash> {
    let bytes: &[u8] = row.try_get(column).map_err(storage_error)?;
    Hash::try_from(bytes)
}

async fn write_link(
    database: &Database,
    connection: &mut sqlx::PgConnection,
    trace: Id,
    link: &Link,
) -> Result<()> {
    database
        .query(
            "INSERT INTO links (trace, seq, node, salt, digest, late, head)
             VALUES ($1, $2, $3, $4, $5, $6, $7)",
        )
        .bind(trace.0)
        .bind(i64::try_from(link.seq).map_err(storage_error)?)
        .bind(link.node.map(|node| node.0))
        .bind(link.salt.as_ref().map(Hash::as_bytes))
        .bind(link.digest.as_bytes())
        .bind(link.late)
        .bind(link.head.as_bytes())
        .execute(connection)
        .await
        .map_err(storage_error)?;
    Ok(())
}

/// The place and head of `trace`'s last link, under the lock its appends
/// hold. Where the newest node it holds but `new` has none, a release from
/// before the chain wrote it, and each node with no link is linked first,
/// late, one read at a time: a node can hold a whole file.
async fn last_link(
    database: &Database,
    connection: &mut sqlx::PgConnection,
    trace: Id,
    new: Id,
) -> Result<Option<(u64, Hash)>> {
    let row = database
        .query("SELECT seq, head FROM links WHERE trace = $1 ORDER BY seq DESC LIMIT 1")
        .bind(trace.0)
        .fetch_optional(&mut *connection)
        .await
        .map_err(storage_error)?;
    let mut last = None;
    if let Some(row) = row {
        let seq: i64 = row.try_get("seq").map_err(storage_error)?;
        last = Some((
            u64::try_from(seq).map_err(storage_error)?,
            hash(&row, "head")?,
        ));
    }
    let linked: Option<bool> = database
        .scalar(
            "SELECT EXISTS (SELECT 1 FROM links WHERE links.node = nodes.id)
             FROM nodes WHERE trace = $1 AND id <> $2 ORDER BY id DESC LIMIT 1",
        )
        .bind(trace.0)
        .bind(new.0)
        .fetch_optional(&mut *connection)
        .await
        .map_err(storage_error)?;
    if linked != Some(false) {
        return Ok(last);
    }
    let older: Vec<uuid::Uuid> = database
        .scalar(
            "SELECT id FROM nodes WHERE trace = $1 AND id <> $2
             AND NOT EXISTS (SELECT 1 FROM links WHERE links.node = nodes.id) ORDER BY id",
        )
        .bind(trace.0)
        .bind(new.0)
        .fetch_all(&mut *connection)
        .await
        .map_err(storage_error)?;
    for id in older {
        let row = database
            .query(
                "SELECT id, created_at, detail, ARRAY(
                     SELECT parent FROM edges WHERE child = nodes.id ORDER BY position
                 ) AS parents
                 FROM nodes WHERE id = $1",
            )
            .bind(id)
            .fetch_one(&mut *connection)
            .await
            .map_err(storage_error)?;
        let parents: Vec<uuid::Uuid> = row.try_get("parents").map_err(storage_error)?;
        let step = step(&row, parents.into_iter().map(Id).collect())?;
        let link = Sealed::new(&step)?.after(trace, last, true);
        write_link(database, connection, trace, &link).await?;
        last = Some((link.seq, link.head));
    }
    Ok(last)
}

#[async_trait]
impl Store for Postgres {
    async fn append(&self, trace: Id, node: &Node) -> Result<()> {
        let step = Step::of(
            node,
            serde_json::to_string(&node.detail).map_err(storage_error)?,
        );
        let sealed = Sealed::new(&step)?;
        let database = &self.database;
        let mut transaction = database.begin().await?;
        database
            .query(APPENDING)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        hold(database, &mut transaction, trace).await?;
        database
            .query(
                "INSERT INTO nodes (id, trace, kind, created_at, detail)
                 VALUES ($1, $2, $3, $4, $5)",
            )
            .bind(node.id.0)
            .bind(trace.0)
            .bind(named(node.kind())?)
            .bind(step.created_at)
            .bind(step.detail)
            .execute(&mut *transaction)
            .await
            .map_err(|error| match error {
                sqlx::Error::Database(database) if database.is_unique_violation() => {
                    Error::Storage(format!("node {} is already held", node.id))
                }
                other => storage_error(other),
            })?;
        let parents: Vec<uuid::Uuid> = node.derived_from.iter().map(|parent| parent.0).collect();
        database
            .query(
                "INSERT INTO edges (child, position, parent)
                 SELECT $1, (place - 1)::integer, parent
                 FROM unnest($2::uuid[]) WITH ORDINALITY AS listed (parent, place)",
            )
            .bind(node.id.0)
            .bind(parents)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        crate::search::postgres::index(database, &mut transaction, trace, node).await?;
        let last = last_link(database, &mut transaction, trace, node.id).await?;
        write_link(
            database,
            &mut transaction,
            trace,
            &sealed.after(trace, last, false),
        )
        .await?;
        transaction.commit().await.map_err(storage_error)
    }

    async fn load(&self, trace: Id) -> Result<Graph> {
        let database = &self.database;
        let mut transaction = database.begin().await?;
        let rows = database
            .query("SELECT id, created_at, detail FROM nodes WHERE trace = $1 ORDER BY id")
            .bind(trace.0)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let edges = database
            .query(
                "SELECT edges.child, edges.parent FROM edges
                 JOIN nodes ON nodes.id = edges.child
                 WHERE nodes.trace = $1 ORDER BY edges.child, edges.position",
            )
            .bind(trace.0)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        let mut parents = parents(&edges)?;
        let mut graph = Graph::new();
        for row in &rows {
            let id: uuid::Uuid = row.try_get("id").map_err(storage_error)?;
            graph.insert(node(row, parents.remove(&id).unwrap_or_default())?);
        }
        Ok(graph)
    }

    async fn traces(&self) -> Result<Vec<Summary>> {
        let database = &self.database;
        let mut transaction = database.begin().await?;
        let rows = database
            .query(
                "SELECT DISTINCT ON (trace) trace, id, created_at, detail,
                     count(*) OVER (PARTITION BY trace) AS count
                 FROM nodes ORDER BY trace DESC, id",
            )
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        rows.iter()
            .map(|row| {
                let first = node(row, Vec::new())?;
                let count: i64 = row.try_get("count").map_err(storage_error)?;
                Ok(Summary {
                    created_at: first.created_at,
                    first: Some(first),
                    id: Id(row.try_get("trace").map_err(storage_error)?),
                    nodes: usize::try_from(count).map_err(storage_error)?,
                })
            })
            .collect()
    }

    async fn nodes_of(
        &self,
        kinds: &[NodeKind],
        since: Option<DateTime<Utc>>,
    ) -> Result<Vec<(Id, Node)>> {
        if kinds.is_empty() {
            return Ok(Vec::new());
        }
        let named = kinds
            .iter()
            .map(|kind| named(*kind))
            .collect::<Result<Vec<String>>>()?;
        let filter = "nodes.kind = ANY($1::text[])
                      AND ($2::timestamptz IS NULL OR nodes.created_at >= $2)";
        let database = &self.database;
        let mut transaction = database.begin().await?;
        let rows = database
            .query(sqlx::AssertSqlSafe(format!(
                "SELECT nodes.trace, nodes.id, nodes.created_at, nodes.detail FROM nodes
                 WHERE {filter} ORDER BY nodes.id"
            )))
            .bind(&named)
            .bind(since)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let edges = database
            .query(sqlx::AssertSqlSafe(format!(
                "SELECT edges.child, edges.parent FROM edges
                 JOIN nodes ON nodes.id = edges.child
                 WHERE {filter} ORDER BY edges.child, edges.position"
            )))
            .bind(&named)
            .bind(since)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        let mut parents = parents(&edges)?;
        rows.iter()
            .map(|row| {
                let id: uuid::Uuid = row.try_get("id").map_err(storage_error)?;
                Ok((
                    Id(row.try_get("trace").map_err(storage_error)?),
                    node(row, parents.remove(&id).unwrap_or_default())?,
                ))
            })
            .collect()
    }

    async fn node(&self, id: Id) -> Result<Option<(Id, Node)>> {
        let database = &self.database;
        let mut transaction = database.begin().await?;
        let row = database
            .query("SELECT trace, id, created_at, detail FROM nodes WHERE id = $1")
            .bind(id.0)
            .fetch_optional(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let edges = database
            .query("SELECT child, parent FROM edges WHERE child = $1 ORDER BY position")
            .bind(id.0)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        let Some(row) = row else {
            return Ok(None);
        };
        let held = parents(&edges)?.remove(&id.0).unwrap_or_default();
        Ok(Some((
            Id(row.try_get("trace").map_err(storage_error)?),
            node(&row, held)?,
        )))
    }

    async fn nodes(&self, ids: &[Id]) -> Result<Vec<(Id, Node)>> {
        if ids.is_empty() {
            return Ok(Vec::new());
        }
        let listed: Vec<uuid::Uuid> = ids.iter().map(|id| id.0).collect();
        let database = &self.database;
        let mut transaction = database.begin().await?;
        let rows = database
            .query(
                "SELECT trace, id, created_at, detail FROM nodes
                 WHERE id = ANY($1::uuid[]) ORDER BY id",
            )
            .bind(&listed)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let edges = database
            .query(
                "SELECT child, parent FROM edges
                 WHERE child = ANY($1::uuid[]) ORDER BY child, position",
            )
            .bind(&listed)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        let mut parents = parents(&edges)?;
        rows.iter()
            .map(|row| {
                let id: uuid::Uuid = row.try_get("id").map_err(storage_error)?;
                Ok((
                    Id(row.try_get("trace").map_err(storage_error)?),
                    node(row, parents.remove(&id).unwrap_or_default())?,
                ))
            })
            .collect()
    }

    async fn find(&self, search: &Search) -> Result<Page> {
        crate::search::postgres::find(&self.database, search).await
    }

    async fn title(&self, trace: Id, title: Option<&str>) -> Result<()> {
        crate::search::postgres::title(&self.database, trace, title).await
    }

    /// Read under the lock the trace's appends and deletes take, so its links
    /// and its nodes are of one moment.
    async fn record(&self, trace: Id) -> Result<Record> {
        let database = &self.database;
        let mut transaction = database.begin().await?;
        hold(database, &mut transaction, trace).await?;
        let rows = database
            .query(
                "SELECT seq, node, salt, digest, late, head FROM links
                 WHERE trace = $1 ORDER BY seq",
            )
            .bind(trace.0)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let mut links = Vec::with_capacity(rows.len());
        for row in &rows {
            let seq: i64 = row.try_get("seq").map_err(storage_error)?;
            let node: Option<uuid::Uuid> = row.try_get("node").map_err(storage_error)?;
            let salt: Option<&[u8]> = row.try_get("salt").map_err(storage_error)?;
            links.push(Link {
                digest: hash(row, "digest")?,
                head: hash(row, "head")?,
                late: row.try_get("late").map_err(storage_error)?,
                node: node.map(Id),
                salt: salt.map(Hash::try_from).transpose()?,
                seq: u64::try_from(seq).map_err(storage_error)?,
            });
        }
        let rows = database
            .query(
                "SELECT id, created_at, detail, ARRAY(
                     SELECT parent FROM edges WHERE child = nodes.id ORDER BY position
                 ) AS parents
                 FROM nodes WHERE trace = $1 ORDER BY id",
            )
            .bind(trace.0)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let steps = rows
            .iter()
            .map(|row| {
                let parents: Vec<uuid::Uuid> = row.try_get("parents").map_err(storage_error)?;
                step(row, parents.into_iter().map(Id).collect())
            })
            .collect::<Result<_>>()?;
        Ok(Record {
            trace,
            links,
            steps,
        })
    }

    async fn amend(&self, node: &Node) -> Result<bool> {
        let database = &self.database;
        let mut transaction = database.begin().await?;
        // No append runs beside it, so none links the node as it is written.
        database
            .query(FORGETTING)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let written = database
            .query(
                "UPDATE nodes SET detail = $2 WHERE id = $1
                 AND NOT EXISTS (SELECT 1 FROM links WHERE links.node = nodes.id)
                 AND NOT EXISTS (
                     SELECT 1 FROM search_entries AS entry WHERE entry.node = nodes.id
                 )",
            )
            .bind(node.id.0)
            .bind(serde_json::to_string(&node.detail).map_err(storage_error)?)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?
            .rows_affected();
        transaction.commit().await.map_err(storage_error)?;
        Ok(written > 0)
    }

    async fn delete_cascade(&self, id: Id) -> Result<Vec<Id>> {
        self.remove(&[id.0], None).await
    }

    async fn forget(&self, trace: Id) -> Result<Vec<Id>> {
        self.remove(&[], Some(trace)).await
    }
}
