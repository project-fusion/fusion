//! `GET items?kind=`: the items sources wrote of one kind, such as each
//! decision, newest first, for a page that lists them.
//!
//! **Each item as its source wrote it**: its key, title, text, link and
//! principal, and its details, such as a decision's status, options and the
//! links to the work that carried it out. Every word of it is the source's
//! claim and untrusted, as its facts are until a person confirms them.
//!
//! **With the facts drawn from it**, each with its state (current, held,
//! contested or superseded), so a page says whether a decision still stands
//! as memory holds it.
//!
//! **Who reads it.** Every member, as every member reads the graph, which
//! holds the same items' summaries and links.

use std::collections::HashMap;

use chrono::{DateTime, Utc};
use fusion_cortex_core::postgres::Database;
use fusion_cortex_engram::store::FACT_STATE;
use serde_json::{json, Value};
use sqlx::Row;
use uuid::Uuid;

use crate::Refusal;

/// The most items one read gives.
pub const MOST: usize = 500;

/// The items a read gives where it asks for no number.
pub const PAGE: usize = 100;

/// The most facts listed for one item.
pub const FACTS: i64 = 20;

#[allow(clippy::needless_pass_by_value, reason = "it is passed to map_err")]
fn failed<E: std::error::Error + 'static>(error: E) -> Refusal {
    crate::logged::failed(&error, "The sources' items could not be read.")
}

/// What a read asks for: the kind, how many, and the page.
#[derive(Debug, PartialEq, Eq)]
pub struct Asked {
    pub kind: String,
    pub most: usize,
    /// The `at` of the last item of the page before, its source and its
    /// key, which together name one item, so a reader pages back without
    /// missing or repeating an item.
    pub before: Option<(DateTime<Utc>, String, String)>,
}

impl Asked {
    /// The read `kind`, `most` and `before` (`<time>,<source>,<key>`) ask
    /// for.
    ///
    /// # Errors
    ///
    /// A message for a kind that is not a plain name, a `most` out of
    /// range, or a `before` that is not a time and a key.
    pub fn of(
        kind: Option<&str>,
        most: Option<&str>,
        before: Option<&str>,
    ) -> Result<Self, String> {
        let kind = kind
            .filter(|kind| crate::sources::plain_detail(&kind.replace('-', "_")))
            .ok_or("Name a kind, such as kind=decision.")?
            .to_owned();
        let most = match most {
            Some(text) => text
                .parse::<usize>()
                .ok()
                .filter(|most| (1..=MOST).contains(most))
                .ok_or_else(|| format!("most is a number from 1 to {MOST}."))?,
            None => PAGE,
        };
        let before = match before {
            Some(text) => {
                let mut parts = text.splitn(3, ',');
                let (Some(at), Some(source), Some(key)) =
                    (parts.next(), parts.next(), parts.next())
                else {
                    return Err("before is the next a page gave.".to_owned());
                };
                let at = DateTime::parse_from_rfc3339(at)
                    .map_err(|_| "before is the next a page gave.")?
                    .with_timezone(&Utc);
                Some((at, source.to_owned(), key.to_owned()))
            }
            None => None,
        };
        Ok(Self { kind, most, before })
    }
}

/// The items of `asked.kind`, newest first, a page of them, and the
/// `before` that asks for the next page where there is one.
///
/// # Errors
///
/// A refusal where the tables cannot be read.
pub async fn read(held: &Database, asked: &Asked) -> Result<(Vec<Value>, Option<String>), Refusal> {
    let mut tx = held.snapshot().await.map_err(failed)?;
    let (at, source, key) = match asked.before.clone() {
        Some((at, source, key)) => (Some(at), source, key),
        None => (None, String::new(), String::new()),
    };
    let rows = sqlx::query(
        "SELECT si.source, si.key, si.kind, si.principal, si.details, si.episode,
                e.occurred_at, e.content, e.scope_name,
                substring(e.content from E'\\n\\n(https?://[^[:space:]]+)[[:space:]]*$') AS url
           FROM source_items si JOIN episodes e ON e.id = si.episode
          WHERE si.kind = $1
            AND ($2::timestamptz IS NULL OR (e.occurred_at, si.source, si.key) < ($2, $3, $4))
          ORDER BY e.occurred_at DESC, si.source DESC, si.key DESC
          LIMIT $5",
    )
    .bind(&asked.kind)
    .bind(at)
    .bind(source)
    .bind(key)
    .bind(i64::try_from(asked.most).unwrap_or(i64::MAX))
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    let episodes: Vec<Uuid> = rows
        .iter()
        .map(|row| row.try_get("episode"))
        .collect::<Result<_, _>>()
        .map_err(failed)?;
    let facts = sqlx::query(sqlx::AssertSqlSafe(format!(
        "SELECT ranked.episode, ranked.id, ranked.content, ranked.state FROM (
             SELECT s.episode, facts.id, facts.content, {FACT_STATE} AS state,
                    row_number() OVER (PARTITION BY s.episode ORDER BY facts.updated_at DESC) AS n
               FROM sources s JOIN facts ON facts.id = s.fact
              WHERE s.episode = ANY($1::uuid[])
         ) AS ranked WHERE ranked.n <= $2"
    )))
    .bind(&episodes)
    .bind(FACTS)
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    let mut drawn: HashMap<Uuid, Vec<Value>> = HashMap::new();
    for row in &facts {
        let episode: Uuid = row.try_get("episode").map_err(failed)?;
        drawn.entry(episode).or_default().push(json!({
            "id": row.try_get::<Uuid, _>("id").map_err(failed)?,
            "content": row.try_get::<String, _>("content").map_err(failed)?,
            "state": row.try_get::<String, _>("state").map_err(failed)?,
        }));
    }
    let mut items = Vec::with_capacity(rows.len());
    let mut last = None;
    for row in &rows {
        let episode: Uuid = row.try_get("episode").map_err(failed)?;
        let at: DateTime<Utc> = row.try_get("occurred_at").map_err(failed)?;
        let key: String = row.try_get("key").map_err(failed)?;
        let source: String = row.try_get("source").map_err(failed)?;
        let kind: String = row.try_get("kind").map_err(failed)?;
        let content: String = row.try_get("content").map_err(failed)?;
        let url: Option<String> = row.try_get("url").map_err(failed)?;
        let (title, text) = split(&content, &kind, url.as_deref());
        items.push(json!({
            "source": source,
            "key": key,
            "kind": kind,
            "project": row.try_get::<Option<String>, _>("scope_name").map_err(failed)?,
            "at": at,
            "by": row.try_get::<String, _>("principal").map_err(failed)?,
            "title": title,
            "text": text,
            "url": url,
            "details": row.try_get::<Option<Value>, _>("details").map_err(failed)?.unwrap_or_else(|| json!({})),
            "facts": drawn.remove(&episode).unwrap_or_default(),
        }));
        last = Some((at, source, key));
    }
    let next = (items.len() == asked.most)
        .then(|| {
            last.map(|(at, source, key)| {
                let at = at.to_rfc3339_opts(chrono::SecondsFormat::Micros, true);
                format!("{at},{source},{key}")
            })
        })
        .flatten();
    Ok((items, next))
}

/// An item's title and text from its recorded content, as
/// [`crate::sources::content`] wrote it: the title, the text, then the link,
/// each after a blank line; a kind a trust policy can raise keeps its text
/// alone, with no title.
fn split(content: &str, kind: &str, url: Option<&str>) -> (Option<String>, String) {
    let body = url
        .and_then(|url| content.strip_suffix(url))
        .map_or(content, |rest| rest.trim_end());
    if crate::trusted::TRUSTABLE.contains(&kind) {
        return (None, body.trim().to_owned());
    }
    match body.split_once("\n\n") {
        Some((title, text)) => (Some(title.trim().to_owned()), text.trim().to_owned()),
        None => (None, body.trim().to_owned()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_read_names_a_plain_kind_and_pages_by_time_and_key() {
        let asked = Asked::of(
            Some("decision"),
            Some("50"),
            Some("2026-12-18T05:00:00Z,fusion-decisions,decision:AR1,with a comma"),
        )
        .unwrap();
        assert_eq!(asked.kind, "decision");
        assert_eq!(asked.most, 50);
        let (_, source, key) = asked.before.unwrap();
        assert_eq!(source, "fusion-decisions");
        assert_eq!(key, "decision:AR1,with a comma");
        assert!(Asked::of(
            Some("decision"),
            None,
            Some("2026-12-18T05:00:00Z,decision")
        )
        .is_err());
        assert_eq!(Asked::of(Some("queue-row"), None, None).unwrap().most, PAGE);
        assert!(Asked::of(None, None, None).is_err());
        assert!(Asked::of(Some("Decision'"), None, None).is_err());
        assert!(Asked::of(Some("decision"), Some("0"), None).is_err());
        assert!(Asked::of(Some("decision"), None, Some("yesterday")).is_err());
    }

    #[test]
    fn an_items_title_text_and_link_come_back_apart() {
        let url = "https://github.com/acme/site/pull/1";
        assert_eq!(
            split(
                &format!("Moves resizing.\n\nResizes at build.\n\n{url}"),
                "pr",
                Some(url)
            ),
            (
                Some("Moves resizing.".to_owned()),
                "Resizes at build.".to_owned()
            )
        );
        assert_eq!(
            split("Yes, set both now", "answer", None),
            (None, "Yes, set both now".to_owned())
        );
    }
}
