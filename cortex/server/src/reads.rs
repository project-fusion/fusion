//! The log of recall reads: when, who asked, with which kind of token, and
//! which facts the answer held. The question is not logged.
//!
//! **A read the log cannot record is refused**, so no recall reaches a
//! caller unlogged.

use fusion_cortex_core::postgres::Database;
use uuid::Uuid;

use crate::{tokens::Caller, Refusal};

/// The server's table of reads, added on December 18, 2026.
pub(crate) const STEP: &str = "
    CREATE TABLE IF NOT EXISTS reads (
        at TIMESTAMPTZ NOT NULL DEFAULT now(),
        author TEXT NOT NULL,
        kind TEXT NOT NULL,
        route TEXT NOT NULL,
        facts UUID[] NOT NULL
    );
    CREATE INDEX IF NOT EXISTS reads_by_time ON reads (at);
";

#[allow(clippy::needless_pass_by_value, reason = "it is passed to map_err")]
fn failed<E: std::error::Error + 'static>(error: E) -> Refusal {
    crate::logged::failed(&error, "The read could not be logged.")
}

/// How long a read stays on the log: more than a year, so a year's reads can
/// be looked back on whole.
pub(crate) const READS_KEPT_DAYS: i32 = 400;

/// How long a source's writes are counted: its longest limit is a day's, and
/// each item keeps its own batch.
pub(crate) const WRITES_KEPT_DAYS: i32 = 30;

/// How long a source request stays after it was asked, once it is decided,
/// expired, or passed over: as long as the reads, for the same look back.
pub(crate) const REQUESTS_KEPT_DAYS: i32 = READS_KEPT_DAYS;

/// Deletes the rows nothing reads any more: reads and sources' writes past
/// their time, source requests long closed, and the contest checks of
/// facts that are gone.
///
/// # Errors
///
/// [`fusion_cortex_core::Error::Storage`] where the tables cannot be written.
pub(crate) async fn prune(held: &Database) -> fusion_cortex_core::Result<()> {
    let mut tx = held.begin().await?;
    for (sql, days) in [
        (
            "DELETE FROM reads WHERE at < now() - make_interval(days => $1)",
            READS_KEPT_DAYS,
        ),
        (
            "DELETE FROM source_writes WHERE written_at < now() - make_interval(days => $1)",
            WRITES_KEPT_DAYS,
        ),
        // An open one stays, whatever its age, for the ask or the decision
        // that closes it. So does a yes whose source is still approved: the
        // activity log reads who gave it from here.
        (
            "DELETE FROM source_requests r
             WHERE state <> 'open' AND asked_at < now() - make_interval(days => $1)
               AND NOT (state = 'approved'
                        AND EXISTS (SELECT 1 FROM source_grants g WHERE g.name = r.name))",
            REQUESTS_KEPT_DAYS,
        ),
    ] {
        sqlx::query(sql)
            .bind(days)
            .execute(&mut *tx)
            .await
            .map_err(fusion_cortex_core::postgres::storage_error)?;
    }
    sqlx::query(
        "DELETE FROM contest_checks c
             WHERE NOT EXISTS (SELECT 1 FROM facts f WHERE f.id = c.fact)",
    )
    .execute(&mut *tx)
    .await
    .map_err(fusion_cortex_core::postgres::storage_error)?;
    tx.commit()
        .await
        .map_err(fusion_cortex_core::postgres::storage_error)
}

/// Records that `caller` read `facts` through `route`.
///
/// # Errors
///
/// A refusal where the log cannot be written.
pub(crate) async fn log(
    held: &Database,
    caller: &Caller,
    route: &str,
    facts: &[Uuid],
) -> Result<(), Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    sqlx::query("INSERT INTO reads (author, kind, route, facts) VALUES ($1, $2, $3, $4)")
        .bind(caller.author())
        .bind(format!("{:?}", caller.kind).to_lowercase())
        .bind(route)
        .bind(facts)
        .execute(&mut *tx)
        .await
        .map_err(failed)?;
    tx.commit().await.map_err(failed)
}
