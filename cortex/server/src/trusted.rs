//! Trusted sources: facts a source wrote, of a kind an owner or admin trusts,
//! confirmed as they are drawn, with no one confirming each.
//!
//! **Trust is by kind, and only kinds whose words are a person's own.** A
//! source mixes authors: a decision's answer is the owner's words, while a
//! pull request's title and a queue row are an agent's. Only the kinds in
//! [`TRUSTABLE`] can be trusted, and only those a source was approved to send.
//!
//! **What stays held, whatever the switch says:**
//!
//! - a fact that contradicts one the organization trusts more (`contests`),
//!   which is answered on its own page, where the contradiction is shown;
//! - a fact any of whose sources is not this source's item of a trusted kind,
//!   such as one a session's episode supports, or another source's;
//! - every fact once the person who turned Trusted on is no longer an owner
//!   or admin, or the source is paused, approved with other pins or
//!   projects, or a run reported another workflow file;
//! - every fact of a source an owner's or admin's sign-in writes: that
//!   writer's token is minted from a terminal, which an agent can drive, so
//!   its "decision" is not proven to be a person's words;
//! - a fact outside the projects the source is approved for.
//!
//! **What the model sees.** A trustable item is consolidated in batches of
//! its own, shown only facts a person or tool vouched for (`apart`), so no
//! other item's words, and no held fact's, reach a fact that cites only it:
//! the model chooses which episodes a fact cites.
//!
//! **Each confirmation is recorded.** It is a confirmation in that person's
//! name, as `cortex confirm` writes, and a row in `auto_confirmed` naming the
//! fact, the source and when, which the "auto-confirmed today" list reads and
//! Forget undoes.

use std::collections::HashSet;

use chrono::{DateTime, Duration, Utc};
use fusion_cortex_core::{postgres::Database, Id};
use fusion_cortex_engram::{
    store::{Postgres, Store},
    Scope, Trust,
};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use uuid::Uuid;

use crate::{sources, Authorizer, Refusal};

/// The server's step for trusted sources, after the source requests'.
pub(crate) const STEP: &str = "
    ALTER TABLE source_grants ADD COLUMN IF NOT EXISTS trusted_kinds TEXT[] NOT NULL DEFAULT '{}';
    ALTER TABLE source_grants ADD COLUMN IF NOT EXISTS trusted_by TEXT;
    ALTER TABLE source_items ADD COLUMN IF NOT EXISTS kind TEXT;
    CREATE INDEX IF NOT EXISTS source_items_by_episode ON source_items (episode);
    CREATE TABLE IF NOT EXISTS auto_confirmed (
        fact UUID PRIMARY KEY,
        source TEXT NOT NULL,
        confirmation UUID NOT NULL,
        by TEXT NOT NULL,
        at TIMESTAMPTZ NOT NULL,
        forgotten_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS auto_confirmed_by_time ON auto_confirmed (at);
";

/// The kinds of item a source can be trusted for: those whose words are a
/// person's own. A decision's answer is the owner's; a pull request's title
/// and a queue row are an agent's, and stay held.
pub const TRUSTABLE: &[&str] = &["decision"];

/// How far back the "auto-confirmed today" list reads.
pub const RECENT: Duration = Duration::hours(24);

/// `PUT sources/{name}/trusted`'s body: the kinds to trust, none to turn it off.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Trusting {
    pub kinds: Vec<String>,
}

fn failed(error: impl std::fmt::Display) -> Refusal {
    let _ = error;
    Refusal::new(
        500,
        "storage",
        "The organization's trusted sources could not be read.",
    )
}

/// Sets which kinds of `name`'s items are trusted, for `by`. Each kind must
/// be one of [`TRUSTABLE`] and one the source was approved to send.
///
/// # Errors
///
/// `400 bad_request` for a kind that cannot be trusted, `404 not_found` for
/// no such source, or a refusal where the table cannot be written.
pub async fn set(
    held: &Database,
    name: &str,
    trusting: &Trusting,
    by: &str,
) -> Result<sources::Grant, Refusal> {
    let grant = sources::grant(held, name)
        .await?
        .ok_or_else(|| Refusal::not_found("No such source."))?;
    if !trusting.kinds.is_empty() && grant.writer == sources::Writer::Owner {
        return Err(Refusal::new(
            400,
            "bad_request",
            "A source a person's sign-in writes cannot be trusted: an agent in their terminal can write as it.",
        ));
    }
    let mut kinds: Vec<String> = Vec::new();
    for kind in &trusting.kinds {
        if !TRUSTABLE.contains(&kind.as_str()) || !grant.kinds.contains(kind) {
            return Err(Refusal::new(
                400,
                "bad_request",
                "Only a person's own words can be trusted: decisions, from a source approved to send them.",
            ));
        }
        if !kinds.contains(kind) {
            kinds.push(kind.clone());
        }
    }
    let mut tx = held.begin().await.map_err(failed)?;
    sqlx::query("UPDATE source_grants SET trusted_kinds = $2, trusted_by = $3 WHERE name = $1")
        .bind(name)
        .bind(&kinds)
        .bind(if kinds.is_empty() { None } else { Some(by) })
        .execute(&mut *tx)
        .await
        .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    sources::grant(held, name)
        .await?
        .ok_or_else(|| Refusal::not_found("No such source."))
}

/// The source item an episode is, by its name and kind, or none for an
/// episode no source wrote.
async fn item_of(
    held: &Database,
    episode: Id,
) -> Result<Option<(String, Option<String>)>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let row = sqlx::query("SELECT source, kind FROM source_items WHERE episode = $1")
        .bind(episode.0)
        .fetch_optional(&mut *tx)
        .await
        .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    row.map(|row| -> Result<_, Refusal> {
        Ok((
            row.try_get("source").map_err(failed)?,
            row.try_get("kind").map_err(failed)?,
        ))
    })
    .transpose()
}

/// The source whose trust confirms `fact`, and who trusted it, or none where
/// the fact stays held: see the module's list.
async fn trusting(
    held: &Database,
    store: &Postgres,
    authorizer: &dyn Authorizer,
    organization: Uuid,
    fact: Id,
    apart: &HashSet<Id>,
) -> Result<Option<(String, String)>, Refusal> {
    let Some(found) = store.fact(fact).await.map_err(failed)? else {
        return Ok(None);
    };
    if found.superseded_by.is_some() || found.trust >= Trust::Tool || found.contests.is_some() {
        return Ok(None);
    }
    let mut source: Option<String> = None;
    for episode in found.derived_from.iter().chain(found.reinforced_by.iter()) {
        /* Every episode under it was read apart in this pass, or the model may have been shown other words. */
        if !apart.contains(episode) {
            return Ok(None);
        }
        let Some((name, kind)) = item_of(held, *episode).await? else {
            return Ok(None);
        };
        if source.as_deref().is_some_and(|known| known != name) {
            return Ok(None);
        }
        let Some(grant) = sources::grant(held, &name).await? else {
            return Ok(None);
        };
        let trusted = kind.as_ref().is_some_and(|kind| {
            TRUSTABLE.contains(&kind.as_str())
                && grant.trusted_kinds.contains(kind)
                && grant.kinds.contains(kind)
        });
        let in_scope = matches!(&found.scope, Scope::Project(name) if grant.scopes.contains(name));
        if !trusted
            || !in_scope
            || grant.paused
            || grant.workflow_changed
            || grant.writer == sources::Writer::Owner
        {
            return Ok(None);
        }
        source = Some(name);
    }
    let Some(name) = source else {
        return Ok(None);
    };
    let Some(by) = sources::grant(held, &name)
        .await?
        .and_then(|grant| grant.trusted_by)
    else {
        return Ok(None);
    };
    /* The person's word holds only while they still decide for the organization. */
    let Some(account) = by.strip_prefix("account:") else {
        return Ok(None);
    };
    match authorizer.still(account, organization).await {
        Ok(role) if role.decides() => Ok(Some((name, by))),
        _ => Ok(None),
    }
}

/// Confirms each of `facts` a trusted source's items alone support, each of
/// them read apart in the same pass (`apart`), in the name of the person who
/// trusted it, and records it. Returns the facts
/// confirmed. A fact that cannot be confirmed now stays held.
#[allow(clippy::implicit_hasher)]
pub async fn confirm_trusted(
    held: &Database,
    store: &Postgres,
    authorizer: &dyn Authorizer,
    organization: Uuid,
    facts: &[Id],
    apart: &HashSet<Id>,
) -> Vec<Id> {
    let mut confirmed = Vec::new();
    for &fact in facts {
        let Ok(Some((source, by))) =
            trusting(held, store, authorizer, organization, fact, apart).await
        else {
            continue;
        };
        /* Asked again just before confirming, so a switch turned off, a pause or new pins in between are kept to that moment. */
        let again = trusting(held, store, authorizer, organization, fact, apart).await;
        if !matches!(&again, Ok(Some((name, _))) if *name == source) {
            continue;
        }
        /* Confirmed since, replaced since, or a failure: it stays as it is, and a later pass that asserts it again tries again. */
        let Ok(episode) = store.confirm(fact, &by).await else {
            continue;
        };
        let recorded = async {
            let mut tx = held.begin().await.map_err(failed)?;
            sqlx::query(
                "INSERT INTO auto_confirmed (fact, source, confirmation, by, at)
                 VALUES ($1, $2, $3, $4, $5) ON CONFLICT (fact) DO NOTHING",
            )
            .bind(fact.0)
            .bind(&source)
            .bind(episode.0)
            .bind(&by)
            .bind(Utc::now())
            .execute(&mut *tx)
            .await
            .map_err(failed)?;
            tx.commit().await.map_err(failed)
        }
        .await;
        if recorded.is_ok() {
            confirmed.push(fact);
        }
    }
    confirmed
}

/// Of `episodes`, those that are a source's items of a kind that can be
/// trusted, to be consolidated apart. Where the table cannot be read, none,
/// and their facts then stay held, since they were not read apart.
pub async fn apart(held: &Database, episodes: &[Id]) -> HashSet<Id> {
    let ids: Vec<Uuid> = episodes.iter().map(|id| id.0).collect();
    let kinds: Vec<String> = TRUSTABLE.iter().map(|kind| (*kind).to_owned()).collect();
    let read = async {
        let mut tx = held.begin().await.ok()?;
        let rows: Vec<Uuid> = sqlx::query_scalar(
            "SELECT episode FROM source_items WHERE episode = ANY($1) AND kind = ANY($2)",
        )
        .bind(&ids)
        .bind(&kinds)
        .fetch_all(&mut *tx)
        .await
        .ok()?;
        tx.commit().await.ok()?;
        Some(rows)
    };
    read.await.unwrap_or_default().into_iter().map(Id).collect()
}

/// One fact a trusted source's word confirmed.
#[derive(Clone, Debug, Serialize)]
pub struct AutoConfirmed {
    pub fact: Uuid,
    pub source: String,
    pub confirmation: Uuid,
    pub by: String,
    pub at: DateTime<Utc>,
}

/// The facts confirmed by trust in the last [`RECENT`], newest first, not
/// forgotten since.
///
/// # Errors
///
/// A refusal where the table cannot be read.
pub async fn recent(held: &Database) -> Result<Vec<AutoConfirmed>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let rows = sqlx::query(
        "SELECT * FROM auto_confirmed WHERE at > $1 AND forgotten_at IS NULL ORDER BY at DESC",
    )
    .bind(Utc::now() - RECENT)
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    rows.iter()
        .map(|row| {
            Ok(AutoConfirmed {
                fact: row.try_get("fact").map_err(failed)?,
                source: row.try_get("source").map_err(failed)?,
                confirmation: row.try_get("confirmation").map_err(failed)?,
                by: row.try_get("by").map_err(failed)?,
                at: row.try_get("at").map_err(failed)?,
            })
        })
        .collect()
}

/// The fact `fact` trust confirmed and nobody forgot since, if it is one.
///
/// # Errors
///
/// A refusal where the table cannot be read.
pub async fn one(held: &Database, fact: Uuid) -> Result<Option<AutoConfirmed>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let row = sqlx::query("SELECT * FROM auto_confirmed WHERE fact = $1 AND forgotten_at IS NULL")
        .bind(fact)
        .fetch_optional(&mut *tx)
        .await
        .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    row.map(|row| -> Result<AutoConfirmed, Refusal> {
        Ok(AutoConfirmed {
            fact: row.try_get("fact").map_err(failed)?,
            source: row.try_get("source").map_err(failed)?,
            confirmation: row.try_get("confirmation").map_err(failed)?,
            by: row.try_get("by").map_err(failed)?,
            at: row.try_get("at").map_err(failed)?,
        })
    })
    .transpose()
}

/// Marks `fact`'s automatic confirmation as forgotten.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub async fn forgotten(held: &Database, fact: Uuid) -> Result<(), Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    sqlx::query("UPDATE auto_confirmed SET forgotten_at = $2 WHERE fact = $1")
        .bind(fact)
        .bind(Utc::now())
        .execute(&mut *tx)
        .await
        .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    Ok(())
}
