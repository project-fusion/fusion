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

fn failed(error: impl std::fmt::Display) -> Refusal {
    // The detail stays out: it names tables and columns.
    let _ = error;
    Refusal::new(500, "storage", "The read could not be logged.")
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
