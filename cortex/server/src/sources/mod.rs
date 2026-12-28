//! Sources: a channel an owner approves once, such as an organization's
//! merged pull requests, whose items enter its memory without a per-item yes.
//!
//! **A source's text is quoted material.** Every item is written
//! [`Trust::Untrusted`] under the author `source:<name>`, so hosted memory
//! holds its facts until an owner or admin confirms them, and they contest
//! what people stated and never replace it (the engram crate's
//! `from_source`). The approval pins what a source may send: its project
//! scopes, its kinds, its limits and how its writer signs in; a writer only
//! ever holds a short-lived token that writes this one source and nothing
//! else.
//!
//! **An item is kept by its key.** The same key with the same text is
//! skipped; with new text it is written again and the old episode is
//! forgotten once the new one is consolidated, so confirmations are carried
//! over first (the worker's `settle`). Each call is a batch, which an owner
//! or admin can forget whole, and each item records the person it came
//! from, its principal, so forgetting that person forgets it too, and it
//! stays forgotten when the source sends it again.

mod forgotten;
mod grants;
mod items;
mod origins;
mod settling;
mod writing;

use fusion_cortex_core::postgres::Database;
use fusion_cortex_engram::Trust;

use crate::Refusal;

use forgotten::FORGOTTEN;
pub(crate) use forgotten::{forget_for_good, stay};
pub use grants::{approve, grant, listed, Approval, Grant, Writer};
pub(crate) use grants::{drop_grant, grant_in, grant_of, write_grant};
pub use items::{
    admitted, author, checked, content, details_refused, hash, pinned, pinned_vercel, plain_detail,
    plain_name, plain_principal, scope, secret_like, Detail, Details, Item, Items, AHEAD, DETAILS,
    DETAIL_KEYS, EVENTS, VERCEL_ENVIRONMENT,
};
pub(crate) use items::{
    digest, forgetting, keep_details, keep_kinds, principals_of, unkeep, unkeep_episodes,
};
pub(crate) use origins::{authored, origins_of, ORIGINS_SHOWN};
pub use origins::{kind_of, origins, Origin};
pub use settling::settling;
use settling::REPLACED;
pub(crate) use settling::{mend, settled, stranded};
pub use writing::saw_run;
pub(crate) use writing::{
    held_items, keep, replaced, sort, take, within_limits, written, wrote, Which,
};

/// The server's tables for sources, a step after the requests' own.
pub(crate) const STEP: &str = "
    CREATE TABLE IF NOT EXISTS source_grants (
        name TEXT PRIMARY KEY,
        scopes TEXT[] NOT NULL,
        kinds TEXT[] NOT NULL,
        writer TEXT NOT NULL,
        repository TEXT,
        workflow TEXT,
        environment TEXT,
        last_commit TEXT,
        seen_hash TEXT,
        known_hash TEXT,
        workflow_changed BOOLEAN NOT NULL DEFAULT FALSE,
        hourly INTEGER NOT NULL,
        daily INTEGER NOT NULL,
        paused BOOLEAN NOT NULL DEFAULT FALSE,
        approved_by TEXT NOT NULL,
        approved_at TIMESTAMPTZ NOT NULL
    );
    CREATE TABLE IF NOT EXISTS source_items (
        source TEXT NOT NULL,
        key TEXT NOT NULL,
        hash TEXT NOT NULL,
        episode UUID NOT NULL,
        replaces UUID,
        principal TEXT NOT NULL,
        batch UUID NOT NULL,
        written_at TIMESTAMPTZ NOT NULL,
        PRIMARY KEY (source, key)
    );
    CREATE INDEX IF NOT EXISTS source_items_by_principal ON source_items (principal);
    CREATE INDEX IF NOT EXISTS source_items_by_batch ON source_items (source, batch);
    CREATE TABLE IF NOT EXISTS source_writes (
        source TEXT NOT NULL,
        batch UUID NOT NULL,
        items INTEGER NOT NULL,
        written_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS source_writes_by_time ON source_writes (source, written_at);
";

/// The most items one call writes.
pub const ITEMS: usize = 100;
/// The most characters an item's text holds: a summary, never a document.
pub const TEXT: usize = 4_000;
/// The most characters an item's title holds.
pub const TITLE: usize = 300;
/// The most bytes one call's body holds.
pub const BODY: usize = 512 * 1024;
/// The most items a source writes in an hour, and in a day, unless its
/// approval sets fewer.
pub const HOURLY: i32 = 1_000;
pub const DAILY: i32 = 5_000;
/// The most projects one source writes into.
pub const SCOPES: usize = 20;

#[allow(clippy::needless_pass_by_value, reason = "it is passed to map_err")]
fn failed<E: std::error::Error + 'static>(error: E) -> Refusal {
    crate::logged::failed(&error, "The organization's sources could not be read.")
}

/// The step that keeps an item's details beside it.
pub(crate) const DETAILS_STEP: &str = "
    ALTER TABLE source_items ADD COLUMN IF NOT EXISTS details JSONB;
";

/// The step that finds a kind's items, which `GET items` reads, by an
/// index, without reading every item.
pub(crate) const KIND_STEP: &str = "
    CREATE INDEX IF NOT EXISTS source_items_by_kind ON source_items (kind);
";

/// The trust every source item is written at.
pub const TRUST: Trust = Trust::Untrusted;

/// Adds [`REPLACED`]'s column and [`FORGOTTEN`]'s table where a store has
/// none, each time one is opened. As with [`crate::trusted::prepare`] it is no step of the schema's
/// version, so an earlier release still opens the store, and never reads
/// it.
///
/// # Errors
///
/// [`Error::Storage`] where either cannot be added.
///
/// [`Error::Storage`]: fusion_cortex_core::Error::Storage
pub(crate) async fn prepare(held: &Database) -> fusion_cortex_core::Result<()> {
    let storage = |error: sqlx::Error| fusion_cortex_core::Error::Storage(error.to_string());
    let mut tx = held.begin().await?;
    // Asked first: adding a column that is there still waits for every
    // reader of the table.
    let made: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM pg_attribute
                        WHERE attrelid = to_regclass('source_items')
                          AND attname = 'replaced_principal' AND NOT attisdropped)",
    )
    .fetch_one(&mut *tx)
    .await
    .map_err(storage)?;
    if !made {
        sqlx::raw_sql(REPLACED)
            .execute(&mut *tx)
            .await
            .map_err(storage)?;
    }
    let made: bool = sqlx::query_scalar("SELECT to_regclass('forgotten_items') IS NOT NULL")
        .fetch_one(&mut *tx)
        .await
        .map_err(storage)?;
    if !made {
        // Two services that open the store at once make it in turn.
        sqlx::query(
            "SELECT pg_advisory_xact_lock(hashtext('forgotten_items:' || current_schema()))",
        )
        .execute(&mut *tx)
        .await
        .map_err(storage)?;
        sqlx::raw_sql(FORGOTTEN)
            .execute(&mut *tx)
            .await
            .map_err(storage)?;
    }
    tx.commit().await.map_err(storage)
}

#[cfg(test)]
mod tests;
