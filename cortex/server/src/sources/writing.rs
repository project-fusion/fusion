//! Writing a source's items: its limits, its lock, and the order of its runs.

use std::collections::{HashMap, HashSet};

use chrono::{Duration, Utc};
use fusion_cortex_core::{postgres::Database, Id};
use fusion_cortex_engram::Episode;
use sqlx::{PgConnection, Row};
use uuid::Uuid;

use super::{
    failed,
    grants::Grant,
    items::{author, content, details_differ, details_json, hash, scope, Item},
    TRUST,
};
use crate::Refusal;

/// Refuses a call that would take `source` over its hourly or daily limit,
/// in the write `connection` holds: the source's calls write one at a time,
/// so what this counts cannot change before the call is recorded
/// ([`wrote`]).
///
/// # Errors
///
/// A 429 refusal, or a refusal where the table cannot be read.
pub(crate) async fn within_limits(
    connection: &mut PgConnection,
    grant: &Grant,
    adding: usize,
) -> Result<(), Refusal> {
    let now = Utc::now();
    let adding = i64::try_from(adding).unwrap_or(i64::MAX);
    let (hour, day): (i64, i64) = sqlx::query_as(
        "SELECT COALESCE(SUM(items) FILTER (WHERE written_at > $2), 0)::BIGINT,
                COALESCE(SUM(items), 0)::BIGINT
         FROM source_writes WHERE source = $1 AND written_at > $3",
    )
    .bind(&grant.name)
    .bind(now - Duration::hours(1))
    .bind(now - Duration::days(1))
    .fetch_one(&mut *connection)
    .await
    .map_err(failed)?;
    if hour.saturating_add(adding) > i64::from(grant.hourly)
        || day.saturating_add(adding) > i64::from(grant.daily)
    {
        return Err(Refusal::new(
            429,
            "rate_limited",
            "This source has written its limit for now: send the rest later.",
        ));
    }
    Ok(())
}

/// One key's row, as the source holds it.
#[derive(Clone, Debug)]
pub(crate) struct Held {
    pub hash: String,
    pub episode: Uuid,
    pub replaces: Option<Uuid>,
    pub kind: Option<String>,
    pub details: Option<serde_json::Value>,
    /// Whether its text was forgotten, by its episode: nothing is kept for
    /// it until the source sends another text.
    pub gone: bool,
}

/// What the source already holds for each of `keys` it holds.
///
/// # Errors
///
/// A refusal where the table cannot be read.
pub(crate) async fn held_items(
    connection: &mut PgConnection,
    source: &str,
    keys: &[&str],
) -> Result<HashMap<String, Held>, Refusal> {
    let rows = sqlx::query(
        "SELECT si.key, si.hash, si.episode, si.replaces, si.kind, si.details,
                e.id IS NULL AS gone
         FROM source_items si LEFT JOIN episodes e ON e.id = si.episode
         WHERE si.source = $1 AND si.key = ANY($2::text[])",
    )
    .bind(source)
    .bind(keys)
    .fetch_all(&mut *connection)
    .await
    .map_err(failed)?;
    rows.iter()
        .map(|row| {
            Ok((
                row.try_get("key").map_err(failed)?,
                Held {
                    hash: row.try_get("hash").map_err(failed)?,
                    episode: row.try_get("episode").map_err(failed)?,
                    replaces: row.try_get("replaces").map_err(failed)?,
                    kind: row.try_get("kind").map_err(failed)?,
                    details: row.try_get("details").map_err(failed)?,
                    gone: row.try_get("gone").map_err(failed)?,
                },
            ))
        })
        .collect()
}

/// Takes the lock on `source`'s items in this organization until the write
/// `connection` holds ends, or refuses at once where another call holds it:
/// one call at a time writes, removes or settles a source's items, so two
/// cannot both pass its limits, nor leave an episode without its row.
///
/// # Errors
///
/// A 409 refusal where the source is busy, or a refusal where the lock cannot
/// be asked for.
pub(crate) async fn take(connection: &mut PgConnection, source: &str) -> Result<(), Refusal> {
    let taken: bool = sqlx::query_scalar(
        "SELECT pg_try_advisory_xact_lock(hashtextextended(current_schema() || ':' || $1, 0))",
    )
    .bind(format!("cortex-source:{source}"))
    .fetch_one(&mut *connection)
    .await
    .map_err(failed)?;
    if taken {
        Ok(())
    } else {
        Err(Refusal::new(
            409,
            "busy",
            "Another call is writing this source: try again in a moment.",
        ))
    }
}

/// Records what a GitHub run's sign-in said of its workflow: the commit it
/// ran at, for an audit, and the file's own hash the run sent. The first
/// hash after an approval is the one known; a later different one is
/// flagged, never trusted: the run reports it itself.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub async fn saw_run(
    held: &Database,
    source: &str,
    commit: &str,
    hash: Option<&str>,
) -> Result<(), Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    // Once flagged, it stays flagged until an owner or admin approves the
    // source again: a later run that sends no hash, or the old one, does not
    // clear it.
    sqlx::query(
        "UPDATE source_grants SET last_commit = $2, seen_hash = $3,
             workflow_changed = workflow_changed
                 OR (known_hash IS NOT NULL AND $3::TEXT IS DISTINCT FROM known_hash),
             known_hash = COALESCE(known_hash, $3)
         WHERE name = $1",
    )
    .bind(source)
    .bind(commit)
    .bind(hash)
    .execute(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    Ok(())
}

/// One item written by a call: what its row keeps.
pub(crate) struct Kept<'a> {
    pub item: &'a Item,
    pub hash: String,
    pub episode: Id,
    /// The earlier episode the worker forgets once `episode` is
    /// consolidated, where the key held one.
    pub replaces: Option<Uuid>,
}

/// What a call's items come to, against what the source holds.
pub(crate) struct Call<'a> {
    /// The items whose text is new, with the episode each is written to.
    pub fresh: Vec<Kept<'a>>,
    /// Their episodes, in the order the call sent them.
    pub episodes: Vec<Episode>,
    /// Texts written again before the text they replaced was settled: never
    /// the one people saw last, so they go as the call writes.
    pub middle: Vec<Id>,
    /// The items whose text is held already and whose details changed: they
    /// are kept without writing the item again.
    pub changed: Vec<&'a Item>,
    /// The items held from before items had a kind, which take the one the
    /// source sends now. Nothing is written, so nothing counts against a
    /// limit.
    pub unnamed: Vec<&'a Item>,
}

/// Sorts `items`, which `batch` sends to the source `name`, by what
/// `held` says it holds under their keys. An item in neither `fresh` nor
/// `changed` is held as it is, or is one of `forgotten`, which are never
/// written again ([`super::stay`]).
pub(crate) fn sort<'a>(
    name: &str,
    items: &'a [Item],
    held: &HashMap<String, Held>,
    forgotten: &HashSet<&str>,
    batch: Uuid,
) -> Call<'a> {
    let author = author(name);
    let mut call = Call {
        fresh: Vec::new(),
        episodes: Vec::new(),
        middle: Vec::new(),
        changed: Vec::new(),
        unnamed: Vec::new(),
    };
    for item in items {
        if forgotten.contains(item.key.as_str()) {
            continue;
        }
        let hash = hash(item);
        let before = held.get(&item.key);
        if let Some(before) = before.filter(|before| before.hash == hash) {
            if before.kind.is_none() {
                call.unnamed.push(item);
            }
            if !before.gone && details_differ(item, before) {
                call.changed.push(item);
            }
            continue;
        }
        let episode = Episode {
            occurred_at: item.at,
            ..Episode::new(content(item), Id(batch))
        }
        .within(scope(item))
        .trusted(TRUST)
        .by(author.clone());
        // The old text stays until the new is consolidated.
        let replaces = before.map(|before| before.replaces.unwrap_or(before.episode));
        if let Some(before) = before.filter(|before| before.replaces.is_some()) {
            call.middle.push(Id(before.episode));
        }
        call.fresh.push(Kept {
            item,
            hash,
            episode: episode.id,
            replaces,
        });
        call.episodes.push(episode);
    }
    call
}

/// Records the text each of `keys` holds now as the first sent under it,
/// where nothing is recorded yet: a policy trusts an answer once, as first
/// sent (`crate::trusted`), and a record is never cleared, so an edit, or a
/// removal and resend, is not it.
async fn first_sent(
    connection: &mut PgConnection,
    source: &str,
    keys: &[&str],
) -> Result<(), Refusal> {
    sqlx::query(
        "INSERT INTO trust_keys (source, key, episode)
         SELECT source, key, episode FROM source_items
         WHERE source = $1 AND key = ANY($2::text[])
         ON CONFLICT (source, key) DO NOTHING",
    )
    .bind(source)
    .bind(keys)
    .execute(&mut *connection)
    .await
    .map_err(failed)?;
    Ok(())
}

/// Keeps each of `written`'s keys as written to its episode by `batch`, in
/// the write that records the episodes.
///
/// # Errors
///
/// A refusal where the tables cannot be written.
pub(crate) async fn keep(
    connection: &mut PgConnection,
    source: &str,
    written: &[Kept<'_>],
    batch: Uuid,
) -> Result<(), Refusal> {
    if written.is_empty() {
        return Ok(());
    }
    let trustable: Vec<&str> = written
        .iter()
        .filter(|one| crate::trusted::TRUSTABLE.contains(&one.item.kind.as_str()))
        .map(|one| one.item.key.as_str())
        .collect();
    // A key written before its first text was recorded: the text it holds
    // now is recorded as its first, before this one replaces it, so a resend
    // is never taken for the first sent.
    if !trustable.is_empty() {
        first_sent(connection, source, &trustable).await?;
    }
    let keys: Vec<&str> = written.iter().map(|one| one.item.key.as_str()).collect();
    let hashes: Vec<&str> = written.iter().map(|one| one.hash.as_str()).collect();
    let episodes: Vec<Uuid> = written.iter().map(|one| one.episode.0).collect();
    let replaces: Vec<Option<Uuid>> = written.iter().map(|one| one.replaces).collect();
    let principals: Vec<&str> = written.iter().map(|one| one.item.author.as_str()).collect();
    let kinds: Vec<&str> = written.iter().map(|one| one.item.kind.as_str()).collect();
    let details: Vec<Option<serde_json::Value>> = written
        .iter()
        .map(|one| details_json(&one.item.details))
        .collect();
    sqlx::query(
        "INSERT INTO source_items
             (source, key, hash, episode, replaces, principal, batch, written_at, kind, details)
         SELECT $1, sent.key, sent.hash, sent.episode, sent.replaces, sent.principal, $2, $3,
                sent.kind, sent.details
         FROM unnest($4::text[], $5::text[], $6::uuid[], $7::uuid[], $8::text[], $9::text[],
                     $10::jsonb[])
             AS sent (key, hash, episode, replaces, principal, kind, details)
         ON CONFLICT (source, key) DO UPDATE SET
             hash = EXCLUDED.hash, episode = EXCLUDED.episode, replaces = EXCLUDED.replaces,
             principal = EXCLUDED.principal, batch = EXCLUDED.batch,
             written_at = EXCLUDED.written_at, kind = EXCLUDED.kind,
             details = EXCLUDED.details,
             replaced_principal = CASE WHEN source_items.replaces IS NULL
                 THEN source_items.principal ELSE source_items.replaced_principal END",
    )
    .bind(source)
    .bind(batch)
    .bind(Utc::now())
    .bind(&keys)
    .bind(&hashes)
    .bind(&episodes)
    .bind(&replaces)
    .bind(&principals)
    .bind(&kinds)
    .bind(&details)
    .execute(&mut *connection)
    .await
    .map_err(failed)?;
    if !trustable.is_empty() {
        first_sent(connection, source, &trustable).await?;
    }
    Ok(())
}

/// Records that `batch` writes `items` items for `source`, which count
/// against its limits.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub(crate) async fn wrote(
    connection: &mut PgConnection,
    source: &str,
    batch: Uuid,
    items: usize,
) -> Result<(), Refusal> {
    sqlx::query(
        "INSERT INTO source_writes (source, batch, items, written_at) VALUES ($1, $2, $3, $4)",
    )
    .bind(source)
    .bind(batch)
    .bind(i32::try_from(items).unwrap_or(i32::MAX))
    .bind(Utc::now())
    .execute(&mut *connection)
    .await
    .map_err(failed)?;
    Ok(())
}

/// Which of a source's items [`written`] reads.
#[derive(Clone, Copy, Debug)]
pub(crate) enum Which<'a> {
    /// The items one source holds under these keys.
    Keys(&'a str, &'a [String]),
    /// The items one call wrote for one source: those whose text is its
    /// own, which its episode's trace says, and those whose details it sent
    /// last, which the row's `batch` says.
    Batch(&'a str, Uuid),
    /// Every source's items from one principal, such as `github:<login>`.
    Principal(&'a str),
}

/// One item to forget: its key, and the episodes that hold its text.
pub(crate) struct Written {
    pub(super) source: String,
    pub(super) key: String,
    pub episodes: Vec<Id>,
}

/// At most `most` of the items `which` names, locked until the write
/// `connection` holds ends. Their rows stay: [`unkeep`] removes them, once
/// their episodes are forgotten, in the same write.
///
/// # Errors
///
/// A refusal where the table cannot be read.
pub(crate) async fn written(
    connection: &mut PgConnection,
    which: Which<'_>,
    most: usize,
) -> Result<Vec<Written>, Refusal> {
    let most = i64::try_from(most).unwrap_or(i64::MAX);
    let rows = match which {
        Which::Keys(source, keys) => {
            sqlx::query(
                "SELECT source, key, episode, replaces FROM source_items
                 WHERE source = $1 AND key = ANY($2::text[])
                 ORDER BY source, key LIMIT $3 FOR UPDATE",
            )
            .bind(source)
            .bind(keys)
            .bind(most)
            .fetch_all(&mut *connection)
            .await
        }
        Which::Batch(source, batch) => {
            sqlx::query(
                "SELECT source, key, episode, replaces FROM source_items
                 WHERE source = $1
                   AND (batch = $2 OR episode IN (SELECT id FROM episodes WHERE trace = $2))
                 ORDER BY source, key LIMIT $3 FOR UPDATE",
            )
            .bind(source)
            .bind(batch)
            .bind(most)
            .fetch_all(&mut *connection)
            .await
        }
        Which::Principal(principal) => {
            sqlx::query(
                "SELECT source, key, episode, replaces FROM source_items
                 WHERE principal = $1
                 ORDER BY source, key LIMIT $2 FOR UPDATE",
            )
            .bind(principal)
            .bind(most)
            .fetch_all(&mut *connection)
            .await
        }
    }
    .map_err(failed)?;
    rows.iter()
        .map(|row| {
            let episode: Uuid = row.try_get("episode").map_err(failed)?;
            let replaces: Option<Uuid> = row.try_get("replaces").map_err(failed)?;
            Ok(Written {
                source: row.try_get("source").map_err(failed)?,
                key: row.try_get("key").map_err(failed)?,
                episodes: std::iter::once(episode).chain(replaces).map(Id).collect(),
            })
        })
        .collect()
}

/// At most `most` of the texts `which` wrote that a later text of the same
/// item, from someone else or another call, is replacing. Their rows are the
/// later text's, and stay: this marks each old text settled, in the write
/// `connection` holds, which then forgets it.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub(crate) async fn replaced(
    connection: &mut PgConnection,
    which: Which<'_>,
    most: usize,
) -> Result<Vec<Id>, Refusal> {
    let (source, batch, principal) = match which {
        // Its rows are the item's own, whose old text goes with them.
        Which::Keys(..) => return Ok(Vec::new()),
        Which::Batch(source, batch) => (Some(source), Some(batch), None),
        Which::Principal(principal) => (None, None, Some(principal)),
    };
    let texts: Vec<Uuid> = sqlx::query_scalar(
        "WITH old AS (
             SELECT source, key, replaces FROM source_items
             WHERE replaces IS NOT NULL
               AND ((source = $1 AND replaces IN (SELECT id FROM episodes WHERE trace = $2))
                    OR replaced_principal = $3)
             ORDER BY source, key LIMIT $4 FOR UPDATE
         )
         UPDATE source_items SET replaces = NULL FROM old
         WHERE source_items.source = old.source AND source_items.key = old.key
         RETURNING old.replaces",
    )
    .bind(source)
    .bind(batch)
    .bind(principal)
    .bind(i64::try_from(most).unwrap_or(i64::MAX))
    .fetch_all(&mut *connection)
    .await
    .map_err(failed)?;
    Ok(texts.into_iter().map(Id).collect())
}
