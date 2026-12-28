//! Where an episode came from.

use std::collections::HashMap;

use fusion_cortex_core::{postgres::Database, Id};
use sqlx::PgConnection;
use uuid::Uuid;

use super::{
    failed,
    items::{author, plain_principal},
};
use crate::Refusal;

/// At most `most` of the episodes `source` wrote, in the order they were
/// recorded, as the write `connection` holds reads them.
///
/// # Errors
///
/// A refusal where the table cannot be read.
pub(crate) async fn authored(
    connection: &mut PgConnection,
    source: &str,
    most: usize,
) -> Result<Vec<Id>, Refusal> {
    let ids: Vec<Uuid> =
        sqlx::query_scalar("SELECT id FROM episodes WHERE author = $1 ORDER BY seq LIMIT $2")
            .bind(author(source))
            .bind(i64::try_from(most).unwrap_or(i64::MAX))
            .fetch_all(&mut *connection)
            .await
            .map_err(failed)?;
    Ok(ids.into_iter().map(Id).collect())
}

/// Where a source item came from, for a graph's sources: its kind, read
/// from the item's key (`pr:`, `decision:` or `answer:`, `queue:`), and its
/// link, the last paragraph of its episode's text where that is one, and
/// who it names as its principal: the person who decided a decision, or a
/// pull request's author.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Origin {
    pub kind: Option<&'static str>,
    pub url: Option<String>,
    /// The item's principal, `person:<name>`, `github:<login>` or
    /// `account:<id>`, as the source wrote it: the source's claim, which
    /// the service checks for shape only.
    pub by: Option<String>,
}

/// A source item's principal as a cite names it: only one of the plain
/// shapes the service took it in, so a row written before that check, or
/// changed by hand, names no one.
pub(super) fn principal_of(author: String) -> Option<String> {
    plain_principal(&author).then_some(author)
}

/// The kind of item a source item's key names, where it names one.
#[must_use]
pub fn kind_of(key: &str) -> Option<&'static str> {
    match key.split(':').next() {
        Some("pr") => Some("pr"),
        Some("decision" | "answer") => Some("decision"),
        Some("queue") => Some("queue"),
        _ => None,
    }
}

/// The origins of the source items whose episodes a graph shows, as a
/// statement of its batch: `shown` names the episodes, and each row is an
/// item's `episode`, `key`, `author` (its principal) and `url`, as
/// [`origins`] reads them.
pub(crate) const ORIGINS_SHOWN: &str = "SELECT si.episode, si.key, si.principal AS author,
        substring(e.content from E'\\n\\n(https?://[^[:space:]]+)[[:space:]]*$') AS url
     FROM source_items si JOIN episodes e ON e.id = si.episode
     WHERE si.episode IN (SELECT id FROM shown)";

/// The origins the rows of [`ORIGINS_SHOWN`] name, by episode.
///
/// # Errors
///
/// A refusal where a row does not read.
pub(crate) fn origins_of(rows: &[sqlx::postgres::PgRow]) -> Result<HashMap<Uuid, Origin>, Refusal> {
    use sqlx::Row as _;
    rows.iter()
        .map(|row| {
            let episode: Uuid = row.try_get("episode").map_err(failed)?;
            let key: String = row.try_get("key").map_err(failed)?;
            let url: Option<String> = row.try_get("url").map_err(failed)?;
            let author: String = row.try_get("author").map_err(failed)?;
            Ok((
                episode,
                Origin {
                    kind: kind_of(&key),
                    url,
                    by: principal_of(author),
                },
            ))
        })
        .collect()
}

/// The origin of each source item whose episode is one of `episodes`, by
/// its episode.
///
/// # Errors
///
/// A refusal where the tables cannot be read.
pub async fn origins(held: &Database, episodes: &[Uuid]) -> Result<HashMap<Uuid, Origin>, Refusal> {
    if episodes.is_empty() {
        return Ok(HashMap::new());
    }
    let mut tx = held.begin().await.map_err(failed)?;
    let rows: Vec<(Uuid, String, String, Option<String>)> = sqlx::query_as(
        "SELECT si.episode, si.key, si.principal,
                substring(e.content from E'\\n\\n(https?://[^[:space:]]+)[[:space:]]*$')
             FROM source_items si JOIN episodes e ON e.id = si.episode
             WHERE si.episode = ANY($1::uuid[])",
    )
    .bind(episodes)
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    Ok(rows
        .into_iter()
        .map(|(episode, key, author, url)| {
            (
                episode,
                Origin {
                    kind: kind_of(&key),
                    url,
                    by: principal_of(author),
                },
            )
        })
        .collect())
}
