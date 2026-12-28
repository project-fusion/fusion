//! The items of a person who was forgotten, which stay forgotten when a feed
//! sends them again.

use std::collections::HashSet;

use sqlx::PgConnection;

use super::{failed, items::digest, writing::Written};
use crate::Refusal;

/// The keys of forgotten items, each as a digest, so what is kept to refuse
/// an item names neither it nor the person. Made each time a store is opened
/// where it has none, as `crate::trusted::prepare`'s table is, so an earlier
/// release still opens the store.
pub(super) const FORGOTTEN: &str = "
    CREATE TABLE IF NOT EXISTS forgotten_items (
        source TEXT NOT NULL,
        key_hash TEXT NOT NULL,
        forgotten_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (source, key_hash)
    );
";

fn key_hash(source: &str, key: &str) -> String {
    digest(&[source, key])
}

/// Records that `items` were forgotten with the person they came from, in
/// the write that forgets them: [`stay`] finds them from then on. It is for
/// a person alone. An item its source removed, or that went with one call,
/// may be sent again.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub(crate) async fn forget_for_good(
    connection: &mut PgConnection,
    items: &[Written],
) -> Result<(), Refusal> {
    let sources: Vec<&str> = items.iter().map(|item| item.source.as_str()).collect();
    let hashes: Vec<String> = items
        .iter()
        .map(|item| key_hash(&item.source, &item.key))
        .collect();
    sqlx::query(
        "INSERT INTO forgotten_items (source, key_hash)
         SELECT * FROM unnest($1::text[], $2::text[])
         ON CONFLICT (source, key_hash) DO NOTHING",
    )
    .bind(&sources)
    .bind(&hashes)
    .execute(&mut *connection)
    .await
    .map_err(failed)?;
    Ok(())
}

/// Those of `keys` that were forgotten with the person they came from.
///
/// # Errors
///
/// A refusal where the table cannot be read.
pub(crate) async fn stay<'a>(
    connection: &mut PgConnection,
    source: &str,
    keys: &[&'a str],
) -> Result<HashSet<&'a str>, Refusal> {
    let hashes: Vec<String> = keys.iter().map(|key| key_hash(source, key)).collect();
    let found: HashSet<String> = sqlx::query_scalar(
        "SELECT key_hash FROM forgotten_items WHERE source = $1 AND key_hash = ANY($2::text[])",
    )
    .bind(source)
    .bind(&hashes)
    .fetch_all(&mut *connection)
    .await
    .map_err(failed)?
    .into_iter()
    .collect();
    Ok(keys
        .iter()
        .zip(&hashes)
        .filter(|(_, hash)| found.contains(*hash))
        .map(|(key, _)| *key)
        .collect())
}
