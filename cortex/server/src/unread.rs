//! The items consolidation could not read: how often each was tried, when it
//! is tried again, and those the worker stopped trying, which a person puts
//! back.
//!
//! **Each try waits longer than the last**, from [`FIRST_WAIT`] and twice as
//! long each time. The worker stops after [`TRIES`], about 21 hours from the
//! first, or sooner, after [`ANSWERED`] tries a model answered: those are
//! paid for, and a call no model answered is not.
//!
//! **An item the worker stopped trying is held by its claim**, which runs out
//! in a hundred years, so no release of the service reads it or pays for it
//! again until someone asks. Only its id and a reason are kept here, never
//! its words.

use std::{collections::BTreeMap, time::Duration};

use chrono::{DateTime, Utc};
use fusion_cortex_core::{postgres::Database, Error, Id};
use serde::Serialize;
use uuid::Uuid;

use crate::Refusal;

/// How long an item waits after its first failed try. Each later wait is
/// twice the one before.
pub const FIRST_WAIT: Duration = Duration::from_secs(600);

/// How many failed tries stop the worker, answered or not.
pub const TRIES: i32 = 8;

/// How many failed tries that a model answered stop the worker: each is
/// paid for.
pub const ANSWERED: i32 = 3;

/// The most items one read lists.
pub const LISTED: i64 = 100;

/// How long an item the worker stopped trying is held for: a hundred years.
const STOPPED: Duration = Duration::from_hours(876_600);

const TABLE: &str = "
    CREATE TABLE IF NOT EXISTS unread_items (
        episode UUID PRIMARY KEY,
        tries INTEGER NOT NULL,
        answered INTEGER NOT NULL,
        reason TEXT NOT NULL,
        failed_at TIMESTAMPTZ NOT NULL,
        stopped_at TIMESTAMPTZ
    );
";

/// Why a try failed, as an answer names it.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Reason {
    /// No model answered: it could not be reached, or it refused the call.
    Unanswered,
    /// A model answered with nothing that could be read as facts.
    Unreadable,
    /// The store failed as a model's answer was written.
    Store,
    /// The store was busy as a model's answer was written, or the worker's
    /// claim had lapsed. The try was paid for, so it makes the next wait
    /// longer, but it says nothing of the item and never stops it.
    Passing,
}

impl Reason {
    fn name(self) -> &'static str {
        match self {
            Self::Unanswered => "unanswered",
            Self::Unreadable => "unreadable",
            Self::Store | Self::Passing => "store",
        }
    }

    /// Whether a model answered the try, so it was paid for.
    fn answered(self) -> bool {
        self != Self::Unanswered
    }
}

/// An item the worker stopped trying to read.
#[derive(Clone, Debug, Serialize)]
pub struct Unread {
    pub id: Uuid,
    pub content: String,
    pub author: Option<String>,
    pub reason: String,
    pub tries: i32,
    pub stopped_at: DateTime<Utc>,
}

/// An [`Unread`] as the read gives it, its fields in their order.
type Row = (Uuid, String, Option<String>, String, i32, DateTime<Utc>);

#[allow(clippy::needless_pass_by_value, reason = "it is passed to map_err")]
fn failed<E: std::error::Error + 'static>(error: E) -> Refusal {
    crate::logged::failed(
        &error,
        "The items that could not be read could not be listed.",
    )
}

#[allow(clippy::needless_pass_by_value, reason = "it is passed to map_err")]
fn storage(error: sqlx::Error) -> Error {
    Error::Storage(error.to_string())
}

/// Makes the table where a store has none, each time one is opened. It is no
/// step of the schema's version, as [`crate::trusted::prepare`] says, so a
/// release from before it opens the store too.
///
/// # Errors
///
/// [`Error::Storage`] where the table cannot be made.
pub(crate) async fn prepare(held: &Database) -> fusion_cortex_core::Result<()> {
    let mut tx = held.begin().await?;
    let made: bool = sqlx::query_scalar("SELECT to_regclass('unread_items') IS NOT NULL")
        .fetch_one(&mut *tx)
        .await
        .map_err(storage)?;
    if !made {
        // Two services that open the store at once make it in turn.
        sqlx::query("SELECT pg_advisory_xact_lock(hashtext('unread_items:' || current_schema()))")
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

/// How long an item waits after its `tries`th failed try.
fn wait_after(tries: i32) -> Duration {
    let doubled = u32::try_from(tries.clamp(1, TRIES) - 1).unwrap_or_default();
    FIRST_WAIT * 2_u32.pow(doubled)
}

/// Records one more failed try of each of `episodes` that `worker` claimed,
/// and hands each back to wait before a worker claims it again. **Both or
/// neither**: a try counted without the wait would be made, and paid for, once
/// more. It takes no turn to write in the store, whose writers may be why the
/// try failed.
///
/// # Errors
///
/// [`Error::Storage`] where the tables cannot be written.
pub(crate) async fn record(
    held: &Database,
    worker: &str,
    episodes: &[Id],
    reason: Reason,
) -> fusion_cortex_core::Result<()> {
    let ids: Vec<Uuid> = episodes.iter().map(|id| id.0).collect();
    let mut tx = held.begin().await?;
    let rows: Vec<(Uuid, i32, bool)> = sqlx::query_as(
        "INSERT INTO unread_items AS u (episode, tries, answered, reason, failed_at)
             SELECT id, 1, $2, $3, now() FROM unnest($1::uuid[]) AS id
         ON CONFLICT (episode) DO UPDATE SET
             tries = CASE WHEN $6 THEN u.tries + 1 ELSE LEAST(u.tries + 1, $4 - 1) END,
             answered = CASE WHEN $6 THEN u.answered + EXCLUDED.answered
                 ELSE LEAST(u.answered + EXCLUDED.answered, $5 - 1) END,
             reason = EXCLUDED.reason, failed_at = now(),
             stopped_at = CASE
                 WHEN $6 AND (u.tries + 1 >= $4 OR u.answered + EXCLUDED.answered >= $5)
                 THEN now()
             END
         RETURNING episode, tries, stopped_at IS NOT NULL",
    )
    .bind(&ids)
    .bind(i32::from(reason.answered()))
    .bind(reason.name())
    .bind(TRIES)
    .bind(ANSWERED)
    .bind(reason != Reason::Passing)
    .fetch_all(&mut *tx)
    .await
    .map_err(storage)?;
    let mut waits: BTreeMap<Duration, Vec<Uuid>> = BTreeMap::new();
    for (episode, tries, stopped) in rows {
        let wait = if stopped { STOPPED } else { wait_after(tries) };
        waits.entry(wait).or_default().push(episode);
    }
    // As `Postgres::release` does: an item some fact already rests on is
    // read, and no claim would take it again.
    sqlx::query(
        "UPDATE episodes SET consolidated_at = now(), claimed_by = NULL,
             claimed_until = NULL, reservation = NULL
         WHERE id = ANY($1::uuid[]) AND claimed_by = $2
           AND (EXISTS (SELECT 1 FROM sources WHERE sources.episode = episodes.id)
                OR EXISTS (SELECT 1 FROM reinforcements WHERE reinforcements.episode = episodes.id))",
    )
    .bind(&ids)
    .bind(worker)
    .execute(&mut *tx)
    .await
    .map_err(storage)?;
    for (wait, episodes) in waits {
        sqlx::query(
            "UPDATE episodes SET claimed_by = NULL, reservation = NULL,
                 claimed_until = clock_timestamp() + make_interval(secs => $3)
             WHERE id = ANY($1::uuid[]) AND claimed_by = $2",
        )
        .bind(&episodes)
        .bind(worker)
        .bind(wait.as_secs_f64())
        .execute(&mut *tx)
        .await
        .map_err(storage)?;
    }
    tx.commit().await.map_err(storage)
}

/// Whether any of `episodes` has one answered try left. Such a batch is read
/// an item at a time, so one item no model can read does not stop the rest.
///
/// # Errors
///
/// [`Error::Storage`] where the table cannot be read.
pub(crate) async fn last_chance(
    held: &Database,
    episodes: &[Id],
) -> fusion_cortex_core::Result<bool> {
    let ids: Vec<Uuid> = episodes.iter().map(|id| id.0).collect();
    let mut tx = held.begin().await?;
    let last = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM unread_items
             WHERE episode = ANY($1::uuid[]) AND answered >= $2)",
    )
    .bind(&ids)
    .bind(ANSWERED - 1)
    .fetch_one(&mut *tx)
    .await
    .map_err(storage)?;
    tx.commit().await.map_err(storage)?;
    Ok(last)
}

/// Lets go of the tries of `episodes`, now read.
///
/// # Errors
///
/// [`Error::Storage`] where the table cannot be written.
pub(crate) async fn read(held: &Database, episodes: &[Id]) -> fusion_cortex_core::Result<()> {
    let ids: Vec<Uuid> = episodes.iter().map(|id| id.0).collect();
    let mut tx = held.begin().await?;
    sqlx::query("DELETE FROM unread_items WHERE episode = ANY($1::uuid[])")
        .bind(&ids)
        .execute(&mut *tx)
        .await
        .map_err(storage)?;
    tx.commit().await.map_err(storage)
}

/// The items the worker stopped trying to read, the latest first and at most
/// [`LISTED`], and how many there are: `author`'s alone where one is named.
///
/// # Errors
///
/// A refusal where the tables cannot be read.
pub(crate) async fn listed(
    held: &Database,
    author: Option<&str>,
) -> Result<(Vec<Unread>, i64), Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let rows: Vec<Row> = sqlx::query_as(
        "SELECT e.id, e.content, e.author, u.reason, u.tries, u.stopped_at
             FROM unread_items u JOIN episodes e ON e.id = u.episode
             WHERE u.stopped_at IS NOT NULL AND e.consolidated_at IS NULL
               AND ($1::text IS NULL OR e.author = $1)
             ORDER BY u.stopped_at DESC, e.seq LIMIT $2",
    )
    .bind(author)
    .bind(LISTED)
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    let total = sqlx::query_scalar(
        "SELECT COUNT(*) FROM unread_items u JOIN episodes e ON e.id = u.episode
             WHERE u.stopped_at IS NOT NULL AND e.consolidated_at IS NULL
               AND ($1::text IS NULL OR e.author = $1)",
    )
    .bind(author)
    .fetch_one(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    let items = rows
        .into_iter()
        .map(|(id, content, author, reason, tries, stopped_at)| Unread {
            id,
            content,
            author,
            reason,
            tries,
            stopped_at,
        })
        .collect();
    Ok((items, total))
}

/// Puts back for the worker the items it stopped trying to read, each with
/// its tries counted from none: `only` those named, where any are, and only
/// `author`'s where one is named. Returns how many.
///
/// # Errors
///
/// A refusal where the tables cannot be written.
pub(crate) async fn retry(
    held: &Database,
    only: Option<&[Uuid]>,
    author: Option<&str>,
) -> Result<usize, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let ids: Vec<Uuid> = sqlx::query_scalar(
        "DELETE FROM unread_items u USING episodes e
             WHERE e.id = u.episode AND u.stopped_at IS NOT NULL
               AND e.consolidated_at IS NULL
               AND ($1::uuid[] IS NULL OR e.id = ANY($1))
               AND ($2::text IS NULL OR e.author = $2)
             RETURNING e.id",
    )
    .bind(only)
    .bind(author)
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    sqlx::query(
        "UPDATE episodes SET claimed_until = NULL
             WHERE id = ANY($1::uuid[]) AND claimed_by IS NULL",
    )
    .bind(&ids)
    .execute(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    Ok(ids.len())
}

/// How many tries in a row no model answered make an outage worth telling an
/// operator of: past an hour of them, and most of a day before they stop an
/// item.
pub const LASTING: i32 = 4;

/// How long after its last failed try an item still tells of an outage. The
/// longest wait between two tries is under 11 hours, so one not tried for
/// longer is held back by something else, such as its organization's balance,
/// and says nothing of whether a model answers now.
pub const TELLS_FOR: Duration = Duration::from_hours(12);

/// How an organization's unread items stand, for the operator of the service.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub struct Standing {
    /// Items no model has answered for in [`LASTING`] tries or more, still
    /// being tried, the last time within [`TELLS_FOR`].
    pub unanswered: i64,
    /// Items stopped because no model answered or the store failed, and paid
    /// for fewer than [`ANSWERED`] times, which [`resume`] puts back.
    pub stopped: i64,
    /// Every other stopped item: paid for [`ANSWERED`] times, or last
    /// answered with nothing that could be read. [`resume`] leaves them for
    /// a person of the organization.
    pub for_a_person: i64,
}

/// How `held`'s unread items stand.
///
/// # Errors
///
/// [`Error::Storage`] where the tables cannot be read.
pub async fn standing(held: &Database) -> fusion_cortex_core::Result<Standing> {
    let mut tx = held.begin().await?;
    let (unanswered, stopped, for_a_person) = sqlx::query_as(
        "SELECT COUNT(*) FILTER (WHERE u.stopped_at IS NULL AND u.reason = 'unanswered'
                    AND u.tries >= $1 AND u.failed_at > now() - make_interval(secs => $3)),
                COUNT(*) FILTER (WHERE u.stopped_at IS NOT NULL
                    AND u.reason IN ('unanswered', 'store') AND u.answered < $2),
                COUNT(*) FILTER (WHERE u.stopped_at IS NOT NULL
                    AND NOT (u.reason IN ('unanswered', 'store') AND u.answered < $2))
             FROM unread_items u JOIN episodes e ON e.id = u.episode
             WHERE e.consolidated_at IS NULL",
    )
    .bind(LASTING)
    .bind(ANSWERED)
    .bind(TELLS_FOR.as_secs_f64())
    .fetch_one(&mut *tx)
    .await
    .map_err(storage)?;
    tx.commit().await.map_err(storage)?;
    Ok(Standing {
        unanswered,
        stopped,
        for_a_person,
    })
}

/// Puts back for the worker at most `most` of `held`'s items stopped because
/// no model answered or the store failed, the earliest written first, each
/// with its tries counted from none, and returns how many. **Never one that
/// was paid for [`ANSWERED`] times**, whatever failed last, and those an item
/// was paid for still count, so a person decides on paying again.
///
/// # Errors
///
/// [`Error::Storage`] where the tables cannot be written.
pub async fn resume(held: &Database, most: i64) -> fusion_cortex_core::Result<usize> {
    let mut tx = held.begin().await?;
    let ids: Vec<Uuid> = sqlx::query_scalar(
        "UPDATE unread_items SET stopped_at = NULL, tries = 0 WHERE episode IN (
             SELECT u.episode FROM unread_items u JOIN episodes e ON e.id = u.episode
                 WHERE u.stopped_at IS NOT NULL AND e.consolidated_at IS NULL
                   AND u.reason IN ('unanswered', 'store') AND u.answered < $2
                 ORDER BY e.seq LIMIT $1)
             RETURNING episode",
    )
    .bind(most)
    .bind(ANSWERED)
    .fetch_all(&mut *tx)
    .await
    .map_err(storage)?;
    sqlx::query(
        "UPDATE episodes SET claimed_until = NULL
             WHERE id = ANY($1::uuid[]) AND claimed_by IS NULL",
    )
    .bind(&ids)
    .execute(&mut *tx)
    .await
    .map_err(storage)?;
    tx.commit().await.map_err(storage)?;
    Ok(ids.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_wait_is_twice_the_last_and_all_of_them_come_to_most_of_a_day() {
        assert_eq!(wait_after(1), FIRST_WAIT);
        assert_eq!(wait_after(2), FIRST_WAIT * 2);
        let whole: Duration = (1..TRIES).map(wait_after).sum();
        assert_eq!(whole.as_secs() / 3_600, 21);
        assert!(
            wait_after(TRIES - 1) + Duration::from_hours(1) < TELLS_FOR,
            "an item still tried in an outage always tells of it"
        );
    }
}
