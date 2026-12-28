//! What happens to the facts of an item its source replaced.

use fusion_cortex_core::postgres::Database;
use sqlx::{PgConnection, Row};
use uuid::Uuid;

use super::failed;
use crate::Refusal;

/// Whose text an item is about to replace, kept until the new text is
/// consolidated: the row's own `principal` is the new text's by then, and
/// forgetting either person takes the old.
pub(super) const REPLACED: &str = "
    ALTER TABLE source_items ADD COLUMN IF NOT EXISTS replaced_principal TEXT;
";

/// Clears the details of every item whose text was forgotten: a release
/// that forgot an episode alone left them beside its row.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub(crate) async fn mend(held: &Database) -> Result<(), Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    sqlx::query(
        "UPDATE source_items SET details = NULL
         WHERE details IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM episodes WHERE episodes.id = source_items.episode)",
    )
    .execute(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)
}

/// The replaced episodes whose new text is now consolidated, with the
/// episode that replaced each: the worker carries each one's confirmations
/// over, then forgets it.
///
/// # Errors
///
/// A refusal where the tables cannot be read.
pub async fn settling(held: &Database) -> Result<Vec<(String, String, Uuid, Uuid)>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let rows = sqlx::query(
        "SELECT source, key, episode, replaces FROM source_items WHERE replaces IS NOT NULL",
    )
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    rows.iter()
        .map(|row| {
            Ok((
                row.try_get("source").map_err(failed)?,
                row.try_get("key").map_err(failed)?,
                row.try_get("episode").map_err(failed)?,
                row.try_get::<Option<Uuid>, _>("replaces")
                    .map_err(failed)?
                    .unwrap_or_default(),
            ))
        })
        .collect()
}

/// The replaced episodes whose new text was forgotten before it was
/// consolidated, as [`settling`] gives those whose was: a release that
/// forgot the new text alone left the old one waiting for it.
///
/// # Errors
///
/// A refusal where the tables cannot be read.
pub(crate) async fn stranded(
    held: &Database,
) -> Result<Vec<(String, String, Uuid, Uuid)>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let rows = sqlx::query_as(
        "SELECT source, key, episode, replaces FROM source_items
         WHERE replaces IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM episodes WHERE episodes.id = source_items.episode)",
    )
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    Ok(rows)
}

/// Marks `key`'s replaced episode as settled.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub(crate) async fn settled(
    connection: &mut PgConnection,
    source: &str,
    key: &str,
    episode: Uuid,
) -> Result<(), Refusal> {
    sqlx::query(
        "UPDATE source_items SET replaces = NULL WHERE source = $1 AND key = $2 AND episode = $3",
    )
    .bind(source)
    .bind(key)
    .bind(episode)
    .execute(&mut *connection)
    .await
    .map_err(failed)?;
    Ok(())
}
