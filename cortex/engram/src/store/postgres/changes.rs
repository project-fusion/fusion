//! The change log of a shared memory.

use chrono::{DateTime, Utc};
use fusion_cortex_core::{Error, Id, Result};
use sqlx::{PgConnection, Row};

use super::{
    rows::{storage_error, trust},
    Postgres,
};
use crate::{Scope, Trust};

/// The most characters of a fact's or an episode's text the change log keeps.
pub(super) const SUMMARY: i32 = 200;

/// A fact's state as the change log writes it: superseded, contesting
/// another, held (untrusted, which a shared scope holds until a person
/// confirms it), or current.
/// It is SQL over `facts`, which readers of a shared store use too.
pub const FACT_STATE: &str = "CASE
    WHEN facts.superseded_by IS NOT NULL THEN 'superseded'
    WHEN facts.contests IS NOT NULL THEN 'contested'
    WHEN facts.trust = 'untrusted' THEN 'held'
    ELSE 'current'
END";

/// A fact's owner: the one author of the episodes it was asserted from,
/// kept when it was asserted, so later sources by others, or forgetting the
/// owner's own, never change it.
const FACT_OWNER: &str = "facts.owner";

/// One row of the change log as a [`Change`].
fn change_of(row: &sqlx::postgres::PgRow) -> Result<Change> {
    let kind: Option<String> = row.try_get("scope").map_err(storage_error)?;
    let name: Option<String> = row.try_get("scope_name").map_err(storage_error)?;
    let fact: Option<uuid::Uuid> = row.try_get("fact").map_err(storage_error)?;
    let episode: Option<uuid::Uuid> = row.try_get("episode").map_err(storage_error)?;
    Ok(Change {
        seq: row.try_get("seq").map_err(storage_error)?,
        at: row.try_get("at").map_err(storage_error)?,
        kind: row.try_get("kind").map_err(storage_error)?,
        fact: fact.map(Id),
        episode: episode.map(Id),
        author: row.try_get("author").map_err(storage_error)?,
        summary: row.try_get("summary").map_err(storage_error)?,
        scope: kind.and_then(|kind| Scope::parts(&kind, name.as_deref())),
        trust: trust(row)?,
        state: row.try_get("state").map_err(storage_error)?,
    })
}

/// One change to a shared store, as its change log holds it: what changed,
/// which fact or episode, and enough to place and color it without reading
/// the fact itself. A forgotten item's rows keep no text.
#[derive(Clone, Debug, PartialEq)]
pub struct Change {
    /// Its place in the log, which is the order changes committed in.
    pub seq: i64,
    pub at: DateTime<Utc>,
    /// One of `episode.recorded`, `fact.asserted`, `fact.superseded`,
    /// `fact.contested`, `fact.reinforced`, `fact.confirmed`,
    /// `fact.retrusted`, `fact.reinstated`, `fact.uncontested`,
    /// `fact.resolved`, `fact.forgotten` or `episode.forgotten`. A reader
    /// draws a kind it does not know as a plain change to the item.
    pub kind: String,
    pub fact: Option<Id>,
    pub episode: Option<Id>,
    /// The episode's author, or the one author of a fact's sources.
    pub author: Option<String>,
    /// The first characters of the text, or `None` once it is forgotten.
    pub summary: Option<String>,
    pub scope: Option<Scope>,
    pub trust: Option<Trust>,
    /// `recorded` for an episode; `current`, `held`, `contested` or
    /// `superseded` for a fact; `forgotten` for either.
    pub state: String,
}

impl Postgres {
    /// Writes one row per fact in `facts` to the change log, as each now is.
    pub(super) async fn log_facts(
        &self,
        connection: &mut PgConnection,
        kind: &str,
        facts: &[uuid::Uuid],
    ) -> Result<()> {
        if !self.shared || facts.is_empty() {
            return Ok(());
        }
        let sql = format!(
            "INSERT INTO changes (kind, fact, author, summary, scope, scope_name, trust, state)
             SELECT $1, facts.id, {FACT_OWNER}, left(facts.content, {SUMMARY}), facts.scope,
                    facts.scope_name, facts.trust, {FACT_STATE}
             FROM facts JOIN unnest($2::uuid[]) WITH ORDINALITY AS listed (id, place)
                  ON listed.id = facts.id
             ORDER BY listed.place"
        );
        self.database
            .query(sqlx::AssertSqlSafe(sql))
            .bind(kind)
            .bind(facts)
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?;
        self.notify(connection).await
    }

    /// The contests `challengers` make, in their columns and their rows, as
    /// pairs of the fact that contests and the fact it contests.
    pub(super) async fn outgoing(
        &self,
        connection: &mut PgConnection,
        challengers: &[uuid::Uuid],
    ) -> Result<Vec<(uuid::Uuid, uuid::Uuid)>> {
        self.pairs(
            connection,
            "SELECT id AS fact, contests AS contested FROM facts
                 WHERE id = ANY($1::uuid[]) AND contests IS NOT NULL
             UNION SELECT fact, contested FROM fact_contests WHERE fact = ANY($1::uuid[])",
            challengers,
        )
        .await
    }

    /// Every contest `facts` take part in, made by them or against them.
    pub(super) async fn touching(
        &self,
        connection: &mut PgConnection,
        facts: &[uuid::Uuid],
    ) -> Result<Vec<(uuid::Uuid, uuid::Uuid)>> {
        self.pairs(
            connection,
            "SELECT id AS fact, contests AS contested FROM facts
                 WHERE contests IS NOT NULL AND (id = ANY($1::uuid[]) OR contests = ANY($1::uuid[]))
             UNION SELECT fact, contested FROM fact_contests
                 WHERE fact = ANY($1::uuid[]) OR contested = ANY($1::uuid[])",
            facts,
        )
        .await
    }

    /// Writes the facts a change moved without naming them: `reinstated`
    /// (current again because what superseded them went) and `revived`
    /// (current again because what superseded them lost trust) as
    /// `fact.reinstated`, and `uncontested` (the fact they contested went) as
    /// `fact.uncontested`.
    pub(super) async fn log_side_effects(
        &self,
        connection: &mut PgConnection,
        reinstated: &[uuid::Uuid],
        revived: &[uuid::Uuid],
        uncontested: &[uuid::Uuid],
    ) -> Result<()> {
        let back: Vec<uuid::Uuid> = reinstated.iter().chain(revived).copied().collect();
        self.log_facts(connection, "fact.reinstated", &back).await?;
        self.log_facts(connection, "fact.uncontested", uncontested)
            .await
    }

    /// Writes a `fact.contested` row for each of `contesting`, a fact that
    /// gave back what it had replaced, but those in `logged`, which the
    /// change already has a row for.
    pub(super) async fn log_contesting(
        &self,
        connection: &mut PgConnection,
        contesting: &[uuid::Uuid],
        logged: &[uuid::Uuid],
    ) -> Result<()> {
        let unsaid: Vec<uuid::Uuid> = contesting
            .iter()
            .filter(|id| !logged.contains(id))
            .copied()
            .collect();
        self.log_facts(connection, "fact.contested", &unsaid).await
    }

    /// Writes an `episode.recorded` row for each of `episodes` to the change
    /// log, in the order they were written.
    pub(super) async fn log_episodes(
        &self,
        connection: &mut PgConnection,
        episodes: &[uuid::Uuid],
    ) -> Result<()> {
        if !self.shared || episodes.is_empty() {
            return Ok(());
        }
        self.database
            .query(
                "INSERT INTO changes (kind, episode, author, summary, scope, scope_name, trust, state)
                 SELECT 'episode.recorded', id, author, left(content, $2), scope, scope_name,
                        trust, 'recorded'
                 FROM episodes WHERE id = ANY($1::uuid[]) ORDER BY seq",
            )
            .bind(episodes)
            .bind(SUMMARY)
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?;
        // A channel of its own, which only a recorded episode notifies, so
        // a consolidation worker woken by it is not woken by its own facts.
        self.database
            .query(
                "SELECT pg_notify('cortex_episodes_' || oid::text, oid::text)
                 FROM pg_namespace WHERE nspname = current_schema()",
            )
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?;
        self.notify(connection).await
    }

    /// Blanks the text of every earlier row about `facts` and `episodes`,
    /// and writes a row for each that carries only its id.
    pub(super) async fn log_forgotten(
        &self,
        connection: &mut PgConnection,
        facts: &[uuid::Uuid],
        episodes: &[uuid::Uuid],
    ) -> Result<()> {
        if !self.shared || (facts.is_empty() && episodes.is_empty()) {
            return Ok(());
        }
        for sql in [
            "UPDATE changes SET summary = NULL
             WHERE fact = ANY($1::uuid[]) OR episode = ANY($2::uuid[])",
            "INSERT INTO changes (kind, fact, state)
             SELECT 'fact.forgotten', id, 'forgotten' FROM unnest($1::uuid[]) AS forgotten (id)",
            "INSERT INTO changes (kind, episode, state)
             SELECT 'episode.forgotten', id, 'forgotten'
             FROM unnest($2::uuid[]) AS forgotten (id)",
        ] {
            self.database
                .query(sql)
                .bind(facts)
                .bind(episodes)
                .execute(&mut *connection)
                .await
                .map_err(storage_error)?;
        }
        self.notify(connection).await
    }

    /// The change log after `after`, at most `most` rows, in commit order.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the log cannot be
    /// read.
    pub async fn changes(&self, after: i64, most: usize) -> Result<Vec<Change>> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store keeps a change log".to_owned(),
            ));
        }
        let mut transaction = self.database.begin().await?;
        let rows = self
            .database
            .query("SELECT * FROM changes WHERE seq > $1 ORDER BY seq LIMIT $2")
            .bind(after)
            .bind(i64::try_from(most).unwrap_or(i64::MAX))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        rows.iter().map(change_of).collect()
    }

    /// The later of `at`, this server's clock, and the database's. The
    /// database stamps the change log, so a read that ends at this server's
    /// clock misses the newest change wherever the database's is ahead.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the read fails.
    pub async fn latest(&self, at: DateTime<Utc>) -> Result<DateTime<Utc>> {
        let mut transaction = self.database.begin().await?;
        let there: DateTime<Utc> = self
            .database
            .scalar("SELECT clock_timestamp()")
            .fetch_one(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(there.max(at))
    }

    /// The change log from `since` up to `until`, newest first, at most
    /// `most` rows, and only those before `before` where it is given: the
    /// `seq` of the last row of the page before, so a reader pages back
    /// through a busy week without missing or repeating a row. `kinds`, where
    /// it is not empty, keeps only rows of those kinds.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the log cannot be
    /// read.
    pub async fn changes_between(
        &self,
        since: DateTime<Utc>,
        until: DateTime<Utc>,
        before: Option<i64>,
        kinds: &[String],
        most: usize,
    ) -> Result<Vec<Change>> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store keeps a change log".to_owned(),
            ));
        }
        let mut transaction = self.database.begin().await?;
        let rows = self
            .database
            .query(
                "SELECT * FROM changes
                 WHERE at >= $1 AND at < $2 AND seq < $3
                   AND (cardinality($4::text[]) = 0 OR kind = ANY($4::text[]))
                 ORDER BY seq DESC LIMIT $5",
            )
            .bind(since)
            .bind(until)
            .bind(before.unwrap_or(i64::MAX))
            .bind(kinds)
            .bind(i64::try_from(most).unwrap_or(i64::MAX))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        rows.iter().map(change_of).collect()
    }
}
