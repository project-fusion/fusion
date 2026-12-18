//! Which current facts the worker has checked for a contest with an earlier
//! fact of their scope, so each is checked once: new facts as they are
//! drawn, and every fact from before the check existed over the passes after
//! it ships.
//!
//! **A worker claims the facts it checks**, for [`LEASE`], so two workers
//! never check, and pay for, the same fact at once. **A fact whose check
//! keeps failing is parked** after [`ATTEMPTS`] tries, so it cannot hold the
//! backfill back or be paid for again and again.

use chrono::{DateTime, Duration, Utc};
use fusion_cortex_core::postgres::Database;
use uuid::Uuid;

use crate::Refusal;

/// The server's table of checks. A fact forgotten or replaced leaves its
/// row, which names nothing and is never read again.
pub(crate) const STEP: &str = "
    CREATE TABLE IF NOT EXISTS contest_checks (
        fact UUID PRIMARY KEY,
        checked_at TIMESTAMPTZ,
        attempts INTEGER NOT NULL DEFAULT 0,
        claimed_until TIMESTAMPTZ
    );
";

/// The log of re-checks an owner asked for that put any fact back: when,
/// who, and which facts.
pub(crate) const RECHECKS_STEP: &str = "
    CREATE TABLE IF NOT EXISTS contest_rechecks (
        at TIMESTAMPTZ NOT NULL DEFAULT now(),
        author TEXT NOT NULL,
        facts UUID[] NOT NULL
    );
";

/// How long after a re-check that put facts back another is refused, so a
/// fact whose check always fails is not paid for again and again.
pub const RECHECK_COOLDOWN: Duration = Duration::hours(1);

/// How long a claim holds a fact for the worker that took it: longer than a
/// pass of the most facts, each in calls of its own, takes.
pub const LEASE: Duration = Duration::minutes(30);

/// How many failed checks park a fact.
pub const ATTEMPTS: i32 = 3;

fn failed(error: impl std::fmt::Display) -> Refusal {
    // The detail stays out: it names tables and columns.
    let _ = error;
    Refusal::new(500, "storage", "The contest checks could not be read.")
}

/// Claims at most `most` current facts no pass has checked, nor parked, nor
/// another worker holds, the earliest written first.
///
/// # Errors
///
/// A refusal where the tables cannot be written.
pub async fn claim(held: &Database, most: i64) -> Result<Vec<Uuid>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let ids: Vec<Uuid> = sqlx::query_scalar(
        "WITH wanted AS (
             SELECT f.id, f.seq FROM facts f
                 LEFT JOIN contest_checks c ON c.fact = f.id
                 WHERE f.superseded_by IS NULL
                   AND (c.fact IS NULL OR (c.checked_at IS NULL AND c.attempts < $2
                        AND (c.claimed_until IS NULL OR c.claimed_until < now())))
                 ORDER BY f.seq LIMIT $1
         )
         INSERT INTO contest_checks (fact, claimed_until)
             SELECT id, now() + $3 FROM wanted ORDER BY seq
         ON CONFLICT (fact) DO UPDATE SET claimed_until = EXCLUDED.claimed_until
             WHERE contest_checks.checked_at IS NULL AND contest_checks.attempts < $2
               AND (contest_checks.claimed_until IS NULL OR contest_checks.claimed_until < now())
         RETURNING fact",
    )
    .bind(most)
    .bind(ATTEMPTS)
    .bind(LEASE)
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    Ok(ids)
}

/// Records `checked` checked, and one more failed try for each of `failing`,
/// and lets every claim go.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub async fn finish(held: &Database, checked: &[Uuid], failing: &[Uuid]) -> Result<(), Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    sqlx::query(
        "UPDATE contest_checks SET checked_at = now(), claimed_until = NULL
             WHERE fact = ANY($1::uuid[])",
    )
    .bind(checked)
    .execute(&mut *tx)
    .await
    .map_err(failed)?;
    sqlx::query(
        "UPDATE contest_checks SET attempts = attempts + 1, claimed_until = NULL
             WHERE fact = ANY($1::uuid[]) AND checked_at IS NULL",
    )
    .bind(failing)
    .execute(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    Ok(())
}

/// Which facts a re-check puts back: those whose check was parked, and, with
/// `checked_before`, those whose check finished before then too, such as
/// checks a release could not record every contest of (before fusion#882 a
/// fact held one contest).
macro_rules! rechecked {
    () => {
        "f.id = c.fact AND f.superseded_by IS NULL
         AND ((c.checked_at IS NULL AND c.attempts >= $1)
              OR ($2::timestamptz IS NOT NULL AND c.checked_at < $2))"
    };
}

/// How many current facts [`recheck`] would put back, changing nothing.
///
/// # Errors
///
/// A refusal where the tables cannot be read.
pub async fn rechecking(
    held: &Database,
    checked_before: Option<DateTime<Utc>>,
) -> Result<usize, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let facts: i64 = sqlx::query_scalar(concat!(
        "SELECT COUNT(*) FROM contest_checks c, facts f WHERE ",
        rechecked!()
    ))
    .bind(ATTEMPTS)
    .bind(checked_before)
    .fetch_one(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    Ok(usize::try_from(facts).unwrap_or(0))
}

/// Puts every current fact whose check was parked back for the worker, and,
/// with `checked_before`, every one whose check finished before then, each
/// with its tries counted from none, and logs who asked and which facts, in
/// one transaction; returns how many. A fact still under its tries, checked
/// since, or replaced is left as it is. A call that puts nothing back logs
/// nothing.
///
/// # Errors
///
/// A refusal where the tables cannot be written, or `429` within
/// [`RECHECK_COOLDOWN`] of a re-check that put facts back.
pub async fn recheck(
    held: &Database,
    author: &str,
    checked_before: Option<DateTime<Utc>>,
) -> Result<usize, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    // One re-check at a time in an organization, so two calls at once
    // cannot both pass the cooldown.
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('contest_rechecks:' || current_schema()))")
        .execute(&mut *tx)
        .await
        .map_err(failed)?;
    let recent: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM contest_rechecks WHERE at > now() - $1)")
            .bind(RECHECK_COOLDOWN)
            .fetch_one(&mut *tx)
            .await
            .map_err(failed)?;
    if recent {
        return Err(Refusal::new(
            429,
            "too_soon",
            "Parked facts were checked again in the last hour: try again later.",
        ));
    }
    let facts: Vec<Uuid> = sqlx::query_scalar(concat!(
        "UPDATE contest_checks c SET attempts = 0, claimed_until = NULL, checked_at = NULL
             FROM facts f WHERE ",
        rechecked!(),
        " RETURNING c.fact"
    ))
    .bind(ATTEMPTS)
    .bind(checked_before)
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    if !facts.is_empty() {
        sqlx::query("INSERT INTO contest_rechecks (author, facts) VALUES ($1, $2)")
            .bind(author)
            .bind(&facts)
            .execute(&mut *tx)
            .await
            .map_err(failed)?;
    }
    tx.commit().await.map_err(failed)?;
    Ok(facts.len())
}

/// Which of `facts` the worker has checked for a contest. A fact not yet
/// checked, or whose check was parked, is not, so recall can say it may be
/// in a contest no one has found.
///
/// # Errors
///
/// A refusal where the table cannot be read.
pub async fn checked(
    held: &Database,
    facts: &[Uuid],
) -> Result<std::collections::HashSet<Uuid>, Refusal> {
    if facts.is_empty() {
        return Ok(std::collections::HashSet::new());
    }
    let mut tx = held.begin().await.map_err(failed)?;
    let ids: Vec<Uuid> = sqlx::query_scalar(
        "SELECT fact FROM contest_checks WHERE fact = ANY($1::uuid[]) AND checked_at IS NOT NULL",
    )
    .bind(facts)
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    Ok(ids.into_iter().collect())
}

/// Every current fact's id, in the order they were written.
///
/// # Errors
///
/// A refusal where the facts cannot be read.
pub async fn written(held: &Database) -> Result<Vec<Uuid>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let ids: Vec<Uuid> =
        sqlx::query_scalar("SELECT id FROM facts WHERE superseded_by IS NULL ORDER BY seq")
            .fetch_all(&mut *tx)
            .await
            .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    Ok(ids)
}
