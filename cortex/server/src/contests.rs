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

/// How long a fact waits after its first failed check. Each later wait is
/// twice the one before.
pub const FAILED_WAIT: Duration = Duration::minutes(10);

/// How many failed checks park a fact.
pub const ATTEMPTS: i32 = 3;

#[allow(clippy::needless_pass_by_value, reason = "it is passed to map_err")]
fn failed<E: std::error::Error + 'static>(error: E) -> Refusal {
    crate::logged::failed(&error, "The contest checks could not be read.")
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
/// which no worker claims again until its wait is over.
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
        "UPDATE contest_checks SET attempts = attempts + 1,
                 claimed_until = now() + $2 * power(2, attempts)
             WHERE fact = ANY($1::uuid[]) AND checked_at IS NULL",
    )
    .bind(failing)
    .bind(FAILED_WAIT)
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

/// The schema step that makes a re-check's effects findable: each re-check
/// gets an id, each check it put back names it, and each fact a re-checked
/// fact replaced is recorded against it, so a replacement a re-check caused
/// can be found and undone.
pub(crate) const TRAIL_STEP: &str = "
    ALTER TABLE contest_rechecks ADD COLUMN IF NOT EXISTS id BIGSERIAL;
    ALTER TABLE contest_checks ADD COLUMN IF NOT EXISTS recheck BIGINT;
    CREATE TABLE IF NOT EXISTS recheck_supersedes (
        recheck BIGINT NOT NULL,
        fact UUID NOT NULL,
        by_fact UUID NOT NULL,
        at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
";

/// The most checks one re-check puts back where the call names no `most`.
pub const RECHECK_MOST: usize = 500;

/// What a re-check would do, as a dry run answers it.
#[derive(Debug, Eq, PartialEq)]
pub struct Rechecking {
    /// How many checks it would put back: `matching`, up to `most`.
    pub would: usize,
    /// How many checks it matches, before the cap.
    pub matching: usize,
    /// Until when a call that changes something is refused, if it is.
    pub cooldown_until: Option<DateTime<Utc>>,
}

/// Until when a re-check is refused: an hour after the last that put facts back.
async fn cooldown_until(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
) -> Result<Option<DateTime<Utc>>, Refusal> {
    sqlx::query_scalar("SELECT max(at) + $1 FROM contest_rechecks HAVING max(at) + $1 > now()")
        .bind(RECHECK_COOLDOWN)
        .fetch_optional(&mut **tx)
        .await
        .map(Option::flatten)
        .map_err(failed)
}

/// What [`recheck`] would put back, changing nothing.
///
/// # Errors
///
/// A refusal where the tables cannot be read.
pub async fn rechecking(
    held: &Database,
    checked_before: Option<DateTime<Utc>>,
    most: usize,
) -> Result<Rechecking, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let matching: i64 = sqlx::query_scalar(concat!(
        "SELECT COUNT(*) FROM contest_checks c, facts f WHERE ",
        rechecked!()
    ))
    .bind(ATTEMPTS)
    .bind(checked_before)
    .fetch_one(&mut *tx)
    .await
    .map_err(failed)?;
    let cooldown_until = cooldown_until(&mut tx).await?;
    tx.commit().await.map_err(failed)?;
    let matching = usize::try_from(matching).unwrap_or(0);
    Ok(Rechecking {
        would: matching.min(most),
        matching,
        cooldown_until,
    })
}

/// Puts back for the worker, the earliest written first and at most `most`,
/// every current fact whose check was parked, and, with `checked_before`,
/// every one whose check finished before then, each with its tries counted
/// from none. Logs who asked and which facts, and marks each check with the
/// log row, in one transaction; returns how many. A fact still under its
/// tries, checked since, or replaced is left as it is. A call that puts
/// nothing back logs nothing.
///
/// # Errors
///
/// A refusal where the tables cannot be written, or `429` within
/// [`RECHECK_COOLDOWN`] of a re-check that put facts back.
pub async fn recheck(
    held: &Database,
    author: &str,
    checked_before: Option<DateTime<Utc>>,
    most: usize,
) -> Result<usize, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    // One re-check at a time in an organization, so two calls at once
    // cannot both pass the cooldown.
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('contest_rechecks:' || current_schema()))")
        .execute(&mut *tx)
        .await
        .map_err(failed)?;
    if let Some(until) = cooldown_until(&mut tx).await? {
        return Err(Refusal::new(
            429,
            "too_soon",
            format!(
                "Facts were checked again in the last hour: try again after {}.",
                until.to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
            ),
        ));
    }
    let facts: Vec<Uuid> = sqlx::query_scalar(concat!(
        "SELECT c.fact FROM contest_checks c, facts f WHERE ",
        rechecked!(),
        " ORDER BY f.seq LIMIT $3 FOR UPDATE OF c"
    ))
    .bind(ATTEMPTS)
    .bind(checked_before)
    .bind(i64::try_from(most).unwrap_or(i64::MAX))
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    if facts.is_empty() {
        tx.commit().await.map_err(failed)?;
        return Ok(0);
    }
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO contest_rechecks (author, facts) VALUES ($1, $2) RETURNING id",
    )
    .bind(author)
    .bind(&facts)
    .fetch_one(&mut *tx)
    .await
    .map_err(failed)?;
    sqlx::query(
        "UPDATE contest_checks SET attempts = 0, claimed_until = NULL, checked_at = NULL,
             recheck = $2
             WHERE fact = ANY($1::uuid[])",
    )
    .bind(&facts)
    .bind(id)
    .execute(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    Ok(facts.len())
}

/// Records that `by`, checked again by a re-check, replaced `fact`, against
/// that re-check's log row, so the replacement can be found and undone. A
/// fact no re-check put back records nothing.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub async fn trail(held: &Database, by: Uuid, fact: Uuid) -> Result<(), Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    sqlx::query(
        "INSERT INTO recheck_supersedes (recheck, fact, by_fact)
             SELECT recheck, $2, $1 FROM contest_checks WHERE fact = $1 AND recheck IS NOT NULL",
    )
    .bind(by)
    .bind(fact)
    .execute(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)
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
