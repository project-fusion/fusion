//! Which current facts the worker has checked for a contest with an earlier
//! fact of their scope, so each is checked once: new facts as they are
//! drawn, and every fact from before the check existed over the passes after
//! it ships.

use fusion_cortex_core::postgres::Database;
use uuid::Uuid;

use crate::Refusal;

/// The server's table of checked facts. A fact forgotten or replaced leaves
/// its row, which names nothing and is never read again.
pub(crate) const STEP: &str = "
    CREATE TABLE IF NOT EXISTS contest_checks (
        fact UUID PRIMARY KEY,
        checked_at TIMESTAMPTZ NOT NULL
    );
";

fn failed(error: impl std::fmt::Display) -> Refusal {
    // The detail stays out: it names tables and columns.
    let _ = error;
    Refusal::new(500, "storage", "The contest checks could not be read.")
}

/// The current facts no pass has checked, oldest first, at most `most`.
///
/// # Errors
///
/// A refusal where the tables cannot be read.
pub async fn unchecked(held: &Database, most: i64) -> Result<Vec<Uuid>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let ids: Vec<Uuid> = sqlx::query_scalar(
        "SELECT f.id FROM facts f
             WHERE f.superseded_by IS NULL
               AND NOT EXISTS (SELECT 1 FROM contest_checks c WHERE c.fact = f.id)
             ORDER BY f.updated_at, f.id LIMIT $1",
    )
    .bind(most)
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    Ok(ids)
}

/// Records `facts` checked.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub async fn mark(held: &Database, facts: &[Uuid]) -> Result<(), Refusal> {
    if facts.is_empty() {
        return Ok(());
    }
    let mut tx = held.begin().await.map_err(failed)?;
    sqlx::query(
        "INSERT INTO contest_checks (fact, checked_at)
             SELECT unnest($1::uuid[]), now() ON CONFLICT (fact) DO NOTHING",
    )
    .bind(facts)
    .execute(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    Ok(())
}
