//! The heads of members' traces, held where the members cannot change them.
//!
//! **A trace is on its person's own computer, so its chain alone proves
//! nothing against them.** Once this service holds a head from the time of
//! the work, someone else can check the trace against it, as
//! `cortex trace verify` does. The service gets a trace's id, a place in it,
//! and a hash. It never gets a step, and it cannot tell what one says.
//!
//! **Off until an owner or admin turns it on**, since the times of the heads
//! say when a member's agent works, and how much.
//!
//! The first head given for a place stands. A different one for the same
//! place is refused and changes nothing, so a chain written again later does
//! not match what is held here.
//!
//! **Nobody erases their own heads while they are a member.** They go when
//! someone else forgets the person, or the person's account is deleted. **A
//! request already under way adds none after that**: the forget is written
//! down, and a head given with a token signed before it is refused.

use chrono::{DateTime, Utc};
use fusion_cortex_core::postgres::Database;
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, Row};
use uuid::Uuid;

use crate::{
    sources::digest,
    tokens::{LIFETIME, SKEW},
    Refusal,
};

const TABLE: &str = "
    CREATE TABLE IF NOT EXISTS witnessed_heads (
        -- `account:<id>`, as every table names a person, so a copy of a
        -- person's data finds their rows here too.
        account TEXT NOT NULL,
        trace UUID NOT NULL,
        seq BIGINT NOT NULL,
        head TEXT NOT NULL,
        closed_at TIMESTAMPTZ,
        at TIMESTAMPTZ NOT NULL,
        PRIMARY KEY (account, trace, seq)
    );
    CREATE INDEX IF NOT EXISTS witnessed_heads_by_trace ON witnessed_heads (trace, account, seq);
    CREATE INDEX IF NOT EXISTS witnessed_heads_by_time ON witnessed_heads (account, at);
    -- When an account's heads were last forgotten, by its hash, so what is
    -- kept to refuse a late head names nobody.
    CREATE TABLE IF NOT EXISTS forgotten_accounts (
        account_hash TEXT PRIMARY KEY,
        forgotten_at TIMESTAMPTZ NOT NULL
    );
";

/// The most heads one account gives in a minute.
pub const GIVEN: i64 = 60;

/// The most heads one account gives in a day, so no one fills the table.
pub const GIVEN_IN_A_DAY: i64 = 2_000;

/// The most heads, or traces, one answer lists.
pub const LISTED: usize = 500;

/// `POST traces/heads`'s body.
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Giving {
    pub trace: Uuid,
    /// The place of the trace's last link, from 1.
    pub seq: i64,
    /// The head there: 64 lowercase hexadecimal digits.
    pub head: String,
    /// Whether the session ended here.
    #[serde(default)]
    pub closing: bool,
}

impl Giving {
    fn plain(&self) -> bool {
        self.seq > 0
            && self.head.len() == 64
            && self
                .head
                .bytes()
                .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
    }
}

/// A head the service holds.
#[derive(Clone, Debug, Serialize)]
pub struct Head {
    /// The id of the account that gave it.
    pub account: String,
    pub trace: Uuid,
    pub seq: i64,
    pub head: String,
    /// When its person said the session ended there, by the service's clock,
    /// which can be long after `at`.
    pub closed_at: Option<DateTime<Utc>>,
    /// When the service was first given it, by the service's own clock.
    pub at: DateTime<Utc>,
}

#[allow(clippy::needless_pass_by_value, reason = "it is passed to map_err")]
fn failed<E: std::error::Error + 'static>(error: E) -> Refusal {
    crate::logged::failed(&error, "The traces' heads could not be read.")
}

/// Makes the tables where one is missing. They are outside the schema's version,
/// so an earlier release still opens the store.
///
/// # Errors
///
/// [`Error::Storage`] where a table cannot be made.
///
/// [`Error::Storage`]: fusion_cortex_core::Error::Storage
pub(crate) async fn prepare(held: &Database) -> fusion_cortex_core::Result<()> {
    let storage = |error: sqlx::Error| fusion_cortex_core::Error::Storage(error.to_string());
    let mut tx = held.begin().await?;
    let made: bool = sqlx::query_scalar("SELECT to_regclass('forgotten_accounts') IS NOT NULL")
        .fetch_one(&mut *tx)
        .await
        .map_err(storage)?;
    if !made {
        // Two services that open the store at once make it in turn.
        sqlx::query(
            "SELECT pg_advisory_xact_lock(hashtext('witnessed_heads:' || current_schema()))",
        )
        .execute(&mut *tx)
        .await
        .map_err(storage)?;
        sqlx::raw_sql(TABLE)
            .execute(&mut *tx)
            .await
            .map_err(storage)?;
    }
    tx.commit().await.map_err(storage)
}

/// The id in `author`, which the table holds as `account:<id>`.
fn bare(author: String) -> String {
    match author.strip_prefix("account:") {
        Some(id) => id.to_owned(),
        None => author,
    }
}

fn head(row: &sqlx::postgres::PgRow) -> Result<Head, Refusal> {
    Ok(Head {
        account: bare(row.try_get("account").map_err(failed)?),
        at: row.try_get("at").map_err(failed)?,
        closed_at: row.try_get("closed_at").map_err(failed)?,
        head: row.try_get("head").map_err(failed)?,
        seq: row.try_get("seq").map_err(failed)?,
        trace: row.try_get("trace").map_err(failed)?,
    })
}

/// Has the heads `author` gives and forgets taken in turn, until `tx` ends.
async fn in_turn(tx: &mut PgConnection, author: &str) -> Result<(), Refusal> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('witnessed:' || current_schema() || $1))")
        .bind(author)
        .execute(tx)
        .await
        .map_err(failed)?;
    Ok(())
}

/// Holds the head `giving` names for `author`, `account:<id>`, given at
/// `now` with a token the service signed at `signed`, and answers when it was
/// first given, with whether that was now.
/// **The time is always the one the table holds**, which keeps microseconds
/// where a clock can read finer, so the first answer and a later one agree.
///
/// # Errors
///
/// `400 bad_request` for what cannot be a head, `403 forbidden` where
/// `author`'s heads were forgotten since `signed`, `409 conflict` where another
/// head is held for that place, `429 too_many` past [`GIVEN`] in a minute
/// or [`GIVEN_IN_A_DAY`], or a refusal where the table cannot be written.
pub async fn give(
    held: &Database,
    author: &str,
    signed: DateTime<Utc>,
    giving: &Giving,
    now: DateTime<Utc>,
) -> Result<(DateTime<Utc>, bool), Refusal> {
    if !giving.plain() {
        return Err(Refusal::new(
            400,
            "bad_request",
            "Give the trace, its last link's `seq`, from 1, and its `head`, 64 lowercase hexadecimal digits.",
        ));
    }
    let mut tx = held.begin().await.map_err(failed)?;
    // One account's heads are taken in turn, so its limits hold, and a forget
    // either deletes this one or is seen here.
    in_turn(&mut tx, author).await?;
    let forgotten: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM forgotten_accounts
                        WHERE account_hash = $1 AND forgotten_at >= $2)",
    )
    .bind(digest(&[author]))
    .bind(signed)
    .fetch_one(&mut *tx)
    .await
    .map_err(failed)?;
    if forgotten {
        return Err(Refusal::forbidden(
            "What you shared here was forgotten since the token was signed: ask for another.",
        ));
    }
    let row = sqlx::query(
        "SELECT account, trace, seq, head, closed_at, at FROM witnessed_heads
         WHERE account = $1 AND trace = $2 AND seq = $3",
    )
    .bind(author)
    .bind(giving.trace)
    .bind(giving.seq)
    .fetch_optional(&mut *tx)
    .await
    .map_err(failed)?;
    if let Some(row) = row {
        let first = head(&row)?;
        if first.head != giving.head {
            return Err(Refusal::new(
                409,
                "conflict",
                "Another head is held for that place in the trace. The first one stands.",
            ));
        }
        if giving.closing && first.closed_at.is_none() {
            sqlx::query(
                "UPDATE witnessed_heads SET closed_at = $4
                 WHERE account = $1 AND trace = $2 AND seq = $3",
            )
            .bind(author)
            .bind(giving.trace)
            .bind(giving.seq)
            .bind(now)
            .execute(&mut *tx)
            .await
            .map_err(failed)?;
        }
        tx.commit().await.map_err(failed)?;
        return Ok((first.at, false));
    }
    let lately = sqlx::query(
        "SELECT COUNT(*) FILTER (WHERE at > $2) AS minute, COUNT(*) AS day
         FROM witnessed_heads WHERE account = $1 AND at > $3",
    )
    .bind(author)
    .bind(now - chrono::Duration::minutes(1))
    .bind(now - chrono::Duration::days(1))
    .fetch_one(&mut *tx)
    .await
    .map_err(failed)?;
    let minute: i64 = lately.try_get("minute").map_err(failed)?;
    let day: i64 = lately.try_get("day").map_err(failed)?;
    if minute >= GIVEN || day >= GIVEN_IN_A_DAY {
        return Err(Refusal::new(
            429,
            "too_many",
            "You gave too many heads. Try again later.",
        ));
    }
    let at = sqlx::query_scalar(
        "INSERT INTO witnessed_heads (account, trace, seq, head, closed_at, at)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING at",
    )
    .bind(author)
    .bind(giving.trace)
    .bind(giving.seq)
    .bind(&giving.head)
    .bind(giving.closing.then_some(now))
    .bind(now)
    .fetch_one(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    Ok((at, true))
}

/// The heads held of `trace` after the place `after`, in order, at most
/// [`LISTED`]: `author`'s own, or everyone's where it is none. **Two
/// accounts can give heads for one trace**, so each names its account, and a
/// reader takes those of the person whose trace it is.
///
/// # Errors
///
/// A refusal where the table cannot be read.
pub async fn of(
    held: &Database,
    author: Option<&str>,
    trace: Uuid,
    after: i64,
) -> Result<Vec<Head>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let rows = sqlx::query(
        "SELECT account, trace, seq, head, closed_at, at FROM witnessed_heads
         WHERE trace = $1 AND ($2::text IS NULL OR account = $2) AND seq > $3
         ORDER BY seq, account LIMIT $4",
    )
    .bind(trace)
    .bind(author)
    .bind(after)
    .bind(i64::try_from(LISTED).unwrap_or(i64::MAX))
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    rows.iter().map(head).collect()
}

/// The head last given of each trace, newest first, at most [`LISTED`], from
/// before `before` where it is given: `author`'s own, or everyone's. **The
/// last by time and not by place**, since a member can name any place. One
/// with no `closed_at` went on after it, or stopped without a word.
///
/// # Errors
///
/// A refusal where the table cannot be read.
pub async fn latest(
    held: &Database,
    author: Option<&str>,
    before: Option<DateTime<Utc>>,
) -> Result<Vec<Head>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let rows = sqlx::query(
        "SELECT account, trace, seq, head, closed_at, at FROM (
             SELECT DISTINCT ON (account, trace) account, trace, seq, head, closed_at, at
             FROM witnessed_heads WHERE $1::text IS NULL OR account = $1
             ORDER BY account, trace, at DESC, seq DESC
         ) AS last
         WHERE $2::timestamptz IS NULL OR at < $2
         ORDER BY at DESC LIMIT $3",
    )
    .bind(author)
    .bind(before)
    .bind(i64::try_from(LISTED).unwrap_or(i64::MAX))
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    rows.iter().map(head).collect()
}

/// Deletes every head `author` gave: they say when a person worked, so they
/// go with the person. One a request under way still gives is refused, since
/// its token was signed before now. A member gives new ones with their next.
///
/// # Errors
///
/// A refusal where a table cannot be written.
pub(crate) async fn forget(held: &Database, author: &str) -> Result<(), Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    in_turn(&mut tx, author).await?;
    // Read once it is this one's turn, so it is after every token already used.
    let now = Utc::now();
    sqlx::query(
        "INSERT INTO forgotten_accounts (account_hash, forgotten_at) VALUES ($1, $2)
         ON CONFLICT (account_hash) DO UPDATE
         SET forgotten_at = greatest(forgotten_accounts.forgotten_at, $2)",
    )
    .bind(digest(&[author]))
    .bind(now)
    .execute(&mut *tx)
    .await
    .map_err(failed)?;
    sqlx::query("DELETE FROM witnessed_heads WHERE account = $1")
        .bind(author)
        .execute(&mut *tx)
        .await
        .map_err(failed)?;
    tx.commit().await.map_err(failed)
}

/// Deletes the note of each forget that no token signed before it can still
/// count against at `now`.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub(crate) async fn sweep(held: &Database, now: DateTime<Utc>) -> Result<(), Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    sqlx::query("DELETE FROM forgotten_accounts WHERE forgotten_at < $1")
        .bind(now - (LIFETIME + SKEW) * 2)
        .execute(&mut *tx)
        .await
        .map_err(failed)?;
    tx.commit().await.map_err(failed)
}
