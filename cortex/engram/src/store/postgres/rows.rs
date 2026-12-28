//! The rows of the Postgres store: how each is read, and what a statement is given.

use std::collections::HashMap;

use fusion_cortex_core::{embed::Embedding, Error, Id, Result};
use sqlx::{postgres::PgRow, PgConnection, Row};

use super::Postgres;
use crate::{graph::Reading, Episode, Fact, Scope, Trust};

pub(super) fn storage_error(error: impl std::fmt::Display + 'static) -> Error {
    fusion_cortex_core::postgres::storage_error(error)
}

/// The scope a row's `scope` and `scope_name` columns hold.
pub(super) fn scope(row: &PgRow) -> Result<Scope> {
    let kind: String = row.try_get("scope").map_err(storage_error)?;
    let name: Option<String> = row.try_get("scope_name").map_err(storage_error)?;
    Scope::parts(&kind, name.as_deref())
        .ok_or_else(|| Error::Storage(format!("{kind} {name:?} is not a scope")))
}

/// The trust a row's `trust` column holds, where it holds one.
pub(super) fn trust(row: &PgRow) -> Result<Option<Trust>> {
    let text: Option<String> = row.try_get("trust").map_err(storage_error)?;
    text.map(|text| {
        Trust::parse(&text).ok_or_else(|| Error::Storage(format!("{text} is not a trust")))
    })
    .transpose()
}

pub(super) fn episode(row: &PgRow) -> Result<Episode> {
    let node: Option<uuid::Uuid> = row.try_get("node").map_err(storage_error)?;
    Ok(Episode {
        content: row.try_get("content").map_err(storage_error)?,
        id: Id(row.try_get("id").map_err(storage_error)?),
        node: node.map(Id),
        occurred_at: row.try_get("occurred_at").map_err(storage_error)?,
        scope: scope(row)?,
        trace_id: Id(row.try_get("trace").map_err(storage_error)?),
        trust: trust(row)?.unwrap_or_default(),
        author: row.try_get("author").map_err(storage_error)?,
    })
}

pub(super) fn uuids(ids: &[Id]) -> Vec<uuid::Uuid> {
    ids.iter().map(|id| id.0).collect()
}

/// `name` as a quoted SQL identifier.
pub(super) fn identifier(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

/// `extra` as a statement of a graph's batch, with `shown`, the episodes the
/// graph holds, beside `chain`'s tables: those `readable` reads that a read
/// not `capped` holds, or that the kept facts `reached`.
pub(super) fn shown(
    chain: &str,
    readable: &str,
    capped: &str,
    reached: &str,
    extra: &str,
) -> String {
    let shown = format!(
        "shown AS (
             SELECT id FROM episodes WHERE {readable} AND (NOT {capped} OR {reached})
         )"
    );
    if chain.is_empty() {
        format!("WITH {shown} {extra}")
    } else {
        format!("{chain}, {shown} {extra}")
    }
}

/// The scopes `reading` reads, as a condition on `table`'s columns, named
/// by the table, since the change log has scope columns of its own.
pub(super) fn readable_in(reading: &Reading, table: &str) -> Result<String> {
    if reading.every {
        return Ok("TRUE".to_owned());
    }
    if reading.scopes.is_empty() {
        return Ok("FALSE".to_owned());
    }
    let mut each = Vec::new();
    for scope in &reading.scopes {
        let name = match scope.name() {
            Some(name) => literal(name)?,
            None => "NULL".to_owned(),
        };
        each.push(format!(
            "({table}.scope = {} AND {table}.scope_name IS NOT DISTINCT FROM {name})",
            literal(scope.kind())?
        ));
    }
    Ok(format!("({})", each.join(" OR ")))
}

/// `text` as a quoted SQL string. Postgres refuses the NUL character in text,
/// so a model named with one is refused here.
pub(super) fn literal(text: &str) -> Result<String> {
    if text.contains('\0') {
        return Err(Error::Storage(
            "a model name holds the NUL character, which Postgres refuses".into(),
        ));
    }
    // An escape string, so a backslash reads as itself whatever
    // `standard_conforming_strings` a role or database sets.
    Ok(format!(
        "E'{}'",
        text.replace('\\', "\\\\").replace('\'', "''")
    ))
}

impl Postgres {
    /// The facts `rows` hold, each with its sources and reinforcements.
    pub(super) async fn read(
        &self,
        connection: &mut PgConnection,
        rows: Vec<PgRow>,
    ) -> Result<Vec<Fact>> {
        let ids: Vec<uuid::Uuid> = rows
            .iter()
            .map(|row| row.try_get("id").map_err(storage_error))
            .collect::<Result<_>>()?;
        let sources = self
            .database
            .query(
                "SELECT fact, episode FROM sources WHERE fact = ANY($1::uuid[])
                 ORDER BY fact, position",
            )
            .bind(&ids)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        let reinforced = self
            .database
            .query(
                "SELECT fact, episode FROM reinforcements WHERE fact = ANY($1::uuid[])
                 ORDER BY seq",
            )
            .bind(&ids)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        Self::facts_of(&rows, &sources, &reinforced)
    }

    /// The facts `rows` hold, each with the episodes `sources` and
    /// `reinforced` name for it, in their order: rows of `fact` and
    /// `episode`.
    pub(super) fn facts_of(
        rows: &[PgRow],
        sources: &[PgRow],
        reinforced: &[PgRow],
    ) -> Result<Vec<Fact>> {
        let by_fact = |rows: &[PgRow]| -> Result<HashMap<uuid::Uuid, Vec<Id>>> {
            let mut found: HashMap<uuid::Uuid, Vec<Id>> = HashMap::new();
            for row in rows {
                let fact: uuid::Uuid = row.try_get("fact").map_err(storage_error)?;
                let episode: uuid::Uuid = row.try_get("episode").map_err(storage_error)?;
                found.entry(fact).or_default().push(Id(episode));
            }
            Ok(found)
        };
        let mut sources = by_fact(sources)?;
        let mut reinforced = by_fact(reinforced)?;
        rows.iter()
            .map(|row| {
                let id: uuid::Uuid = row.try_get("id").map_err(storage_error)?;
                let superseded_by: Option<uuid::Uuid> =
                    row.try_get("superseded_by").map_err(storage_error)?;
                let node: Option<uuid::Uuid> = row.try_get("node").map_err(storage_error)?;
                let values: Option<Vec<f32>> = row.try_get("embedding").map_err(storage_error)?;
                let model: Option<String> =
                    row.try_get("embedding_model").map_err(storage_error)?;
                let contests: Option<uuid::Uuid> =
                    row.try_get("contests").map_err(storage_error)?;
                Ok(Fact {
                    confidence: row.try_get("confidence").map_err(storage_error)?,
                    content: row.try_get("content").map_err(storage_error)?,
                    contests: contests.map(Id),
                    derived_from: sources.remove(&id).unwrap_or_default(),
                    embedding: values
                        .zip(model)
                        .map(|(values, model)| Embedding::new(model, values)),
                    id: Id(id),
                    node: node.map(Id),
                    reinforced_by: reinforced.remove(&id).unwrap_or_default(),
                    scope: scope(row)?,
                    superseded_by: superseded_by.map(Id),
                    trust: trust(row)?.unwrap_or_default(),
                    updated_at: row.try_get("updated_at").map_err(storage_error)?,
                })
            })
            .collect()
    }

    /// The facts `sql` selects, read in one transaction.
    pub(super) async fn facts_where(&self, sql: &'static str) -> Result<Vec<Fact>> {
        let mut transaction = self.database.snapshot().await?;
        let rows = self
            .database
            .query(sql)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let facts = self.read(&mut transaction, rows).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(facts)
    }

    /// Each of `facts` the store holds, in no order, read together.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the read fails.
    pub async fn facts_in(&self, facts: &[Id]) -> Result<HashMap<Id, Fact>> {
        if facts.is_empty() {
            return Ok(HashMap::new());
        }
        let mut transaction = self.database.snapshot().await?;
        let rows = self
            .database
            .query(concat!(
                "SELECT ",
                fact_columns!(),
                " FROM facts WHERE id = ANY($1::uuid[])"
            ))
            .bind(uuids(facts))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let found = self.read(&mut transaction, rows).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(found.into_iter().map(|fact| (fact.id, fact)).collect())
    }

    /// Each of `episodes` the store holds, in no order, read together.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the read fails.
    pub async fn episodes_in(&self, episodes: &[Id]) -> Result<HashMap<Id, Episode>> {
        if episodes.is_empty() {
            return Ok(HashMap::new());
        }
        let mut transaction = self.database.begin().await?;
        let rows = self
            .database
            .query(concat!(
                "SELECT ",
                episode_columns!(),
                " FROM episodes WHERE id = ANY($1::uuid[])"
            ))
            .bind(uuids(episodes))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        rows.iter()
            .map(|row| episode(row).map(|read| (read.id, read)))
            .collect()
    }

    /// The current facts of every scope one of `facts` is in, in the order
    /// they were written and **without their vectors**: what a check for
    /// contests compares them with, by their words alone.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the read fails.
    pub async fn current_beside(&self, facts: &[Id]) -> Result<Vec<Fact>> {
        let mut transaction = self.database.snapshot().await?;
        let rows = self
            .database
            .query(
                "SELECT seq, id, content, confidence, NULL::real[] AS embedding,
                     NULL::text AS embedding_model, superseded_by, updated_at,
                     scope, scope_name, node, trust, contests
                 FROM facts
                 WHERE superseded_by IS NULL
                   AND EXISTS (SELECT 1 FROM facts one WHERE one.id = ANY($1::uuid[])
                       AND one.scope = facts.scope
                       AND one.scope_name IS NOT DISTINCT FROM facts.scope_name)
                 ORDER BY seq",
            )
            .bind(uuids(facts))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let found = self.read(&mut transaction, rows).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(found)
    }

    /// The episodes `sql` selects, read in one transaction.
    pub(super) async fn episodes_where(&self, sql: &'static str) -> Result<Vec<Episode>> {
        let mut transaction = self.database.begin().await?;
        let rows = self
            .database
            .query(sql)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        rows.iter().map(episode).collect()
    }
}
