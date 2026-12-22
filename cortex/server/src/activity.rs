//! `GET activity`: what changed in an organization's team memory over a
//! span of time, for the workbench's Activity page and the weekly digest.
//!
//! **The change log, bounded.** `GET changes` follows the log as it grows.
//! This reads a span of it, newest first, in pages, with each row as the
//! stream sends it. A row whose episode a source wrote names the source
//! item's kind (`pr`, `decision`, `queue`), so a digest counts the pull
//! requests a week brought.
//!
//! **What settings changed.** Approving a source, replacing its writer, a
//! trust policy, and the organization's own settings are kept apart from the
//! change log, each as its latest state. The page lists those whose time
//! falls in the span, with who made them, so a leader sees who changed what
//! memory trusts. **It is not a full history**: a source or setting changed
//! twice in the span shows only its last change, and a trust policy turned
//! off or stopped, and a source forgotten, keep no time and are not listed.
//! An append-only log of these changes would list every one.
//!
//! **Paging reads one span.** The first page's answer names `since` and
//! `until`; a later page names them with `before`, so the span does not
//! move as time passes between pages.
//!
//! **Who reads it.** Every member, as every member reads the graph and the
//! stream: a shared store's scopes are the organization's and its projects',
//! all read by every member, held facts labeled.

use std::collections::HashMap;

use chrono::{DateTime, Duration, Utc};
use fusion_cortex_core::postgres::Database;
use fusion_cortex_engram::store::Change;
use serde_json::{json, Value};
use sqlx::Row;
use uuid::Uuid;

use crate::{sources::Origin, Refusal};

/// The longest span one read covers.
pub const SPAN: Duration = Duration::days(92);

/// The span a read covers where it names no start.
pub const WEEK: Duration = Duration::days(7);

/// The most rows one page holds.
pub const MOST: usize = 500;

/// The rows a page holds where a read asks for no number.
pub const PAGE: usize = 200;

/// The kinds the change log writes, which `kinds=` may name.
pub const KINDS: &[&str] = &[
    "episode.recorded",
    "episode.forgotten",
    "fact.asserted",
    "fact.superseded",
    "fact.contested",
    "fact.reinforced",
    "fact.confirmed",
    "fact.retrusted",
    "fact.reinstated",
    "fact.uncontested",
    "fact.resolved",
    "fact.forgotten",
];

/// A span of time and a page of it, as a request asks for them.
#[derive(Debug, PartialEq, Eq)]
pub struct Span {
    pub since: DateTime<Utc>,
    pub until: DateTime<Utc>,
    pub before: Option<i64>,
    pub kinds: Vec<String>,
    pub most: usize,
}

impl Span {
    /// The span `since`, `until`, `before`, `kinds` and `most` ask for, at
    /// `now`: the last [`WEEK`] where neither end is named, never more than
    /// [`SPAN`], and never ending past `now`.
    ///
    /// # Errors
    ///
    /// A message for a time that is not RFC 3339, a span that ends before it
    /// starts or is longer than [`SPAN`], a kind the log does not write, or a
    /// `before` or `most` that is not a positive number.
    pub fn of(
        since: Option<&str>,
        until: Option<&str>,
        before: Option<&str>,
        kinds: Option<&str>,
        most: Option<&str>,
        now: DateTime<Utc>,
    ) -> Result<Self, String> {
        if before.is_some() && (since.is_none() || until.is_none()) {
            return Err(
                "Name since and until with before, as the first page gave them, so every page reads one span."
                    .to_owned(),
            );
        }
        let time = |text: &str| {
            DateTime::parse_from_rfc3339(text)
                .map(|at| at.with_timezone(&Utc))
                .map_err(|_| "A time is RFC 3339, such as 2026-12-14T00:00:00Z.".to_owned())
        };
        let until = match until {
            Some(text) => time(text)?.min(now),
            None => now,
        };
        let since = match since {
            Some(text) => time(text)?,
            None => until - WEEK,
        };
        if since >= until {
            return Err("The span ends after it starts.".to_owned());
        }
        if until - since > SPAN {
            return Err(format!("A span is at most {} days.", SPAN.num_days()));
        }
        let before = match before {
            Some(text) => Some(
                text.parse::<i64>()
                    .ok()
                    .filter(|seq| *seq > 0)
                    .ok_or("before is the seq of a change.")?,
            ),
            None => None,
        };
        let mut wanted = Vec::new();
        for kind in kinds
            .unwrap_or_default()
            .split(',')
            .filter(|kind| !kind.is_empty())
        {
            if !KINDS.contains(&kind) {
                return Err(format!("The change log writes no kind named {kind:?}."));
            }
            if !wanted.iter().any(|seen| seen == kind) {
                wanted.push(kind.to_owned());
            }
        }
        let most = match most {
            Some(text) => text
                .parse::<usize>()
                .ok()
                .filter(|most| (1..=MOST).contains(most))
                .ok_or_else(|| format!("most is a number from 1 to {MOST}."))?,
            None => PAGE,
        };
        Ok(Self {
            since,
            until,
            before,
            kinds: wanted,
            most,
        })
    }
}

/// `change` as a row of the page, with the origin of its episode where a
/// source wrote it.
pub fn row(change: &Change, origin: Option<&Origin>) -> Value {
    json!({
        "seq": change.seq,
        "at": change.at,
        "kind": change.kind,
        "fact": change.fact.map(|id| id.0),
        "episode": change.episode.map(|id| id.0),
        "author": change.author,
        "summary": change.summary,
        "scope": change.scope,
        "trust": change.trust,
        "state": change.state,
        "source": origin.map(|origin| json!({ "kind": origin.kind, "url": origin.url })),
    })
}

#[allow(clippy::needless_pass_by_value, reason = "it is passed to map_err")]
fn failed<E: std::error::Error + 'static>(error: E) -> Refusal {
    crate::logged::failed(
        &error,
        "What changed in the organization's sources and settings could not be read.",
    )
}

/// The changes to what memory trusts whose time falls from `since` up to
/// `until`, newest first: each source request an owner or admin decided,
/// each trust policy turned on, and each of the organization's settings
/// changed, with who did it.
///
/// # Errors
///
/// A refusal where the tables cannot be read.
#[expect(
    clippy::too_many_lines,
    reason = "four reads and the rows each gives, which read best in one place"
)]
pub async fn settings_changed(
    held: &Database,
    since: DateTime<Utc>,
    until: DateTime<Utc>,
) -> Result<Vec<Value>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let decided = sqlx::query(
        "SELECT id, name, state, replaces_writer IS NOT NULL AS replaces, decided_by, decided_at
           FROM source_requests
          WHERE state IN ('approved', 'declined') AND decided_at >= $1 AND decided_at < $2",
    )
    .bind(since)
    .bind(until)
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    let approved = sqlx::query(
        "SELECT name, approved_by, approved_at FROM source_grants
          WHERE approved_at >= $1 AND approved_at < $2",
    )
    .bind(since)
    .bind(until)
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    let trusted = sqlx::query(
        "SELECT name, trusted_kinds, trusted_by, trusted_at FROM source_grants
          WHERE trusted_at >= $1 AND trusted_at < $2 AND trusted_by IS NOT NULL",
    )
    .bind(since)
    .bind(until)
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    let set = sqlx::query(
        "SELECT name, value, set_by, set_at FROM organization_settings
          WHERE set_at >= $1 AND set_at < $2",
    )
    .bind(since)
    .bind(until)
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    let mut changed: Vec<(DateTime<Utc>, Value)> = Vec::new();
    // A request's yes writes the grant with the same person and time, so a
    // grant written with them was that yes: a source approved, or its writer
    // replaced. Any other write of a grant is an owner or admin approving a
    // source on its own page, or changing one, which the grant cannot tell
    // apart.
    let mut yeses: HashMap<(String, String, DateTime<Utc>), bool> = HashMap::new();
    for row in &decided {
        let state: String = row.try_get("state").map_err(failed)?;
        let by: Option<String> = row.try_get("decided_by").map_err(failed)?;
        if let (true, Some(by)) = (state == "approved", by) {
            yeses.insert(
                (
                    row.try_get("name").map_err(failed)?,
                    by,
                    row.try_get("decided_at").map_err(failed)?,
                ),
                row.try_get("replaces").map_err(failed)?,
            );
        }
    }
    for row in &approved {
        let at: DateTime<Utc> = row.try_get("approved_at").map_err(failed)?;
        let name: String = row.try_get("name").map_err(failed)?;
        let by: String = row.try_get("approved_by").map_err(failed)?;
        let kind = match yeses.get(&(name.clone(), by.clone(), at)) {
            Some(true) => "source.writer_replaced",
            Some(false) => "source.approved",
            None => "source.changed",
        };
        changed.push((
            at,
            json!({
                "at": at,
                "kind": kind,
                "source": name,
                "by": by,
            }),
        ));
    }
    for row in &decided {
        let at: DateTime<Utc> = row.try_get("decided_at").map_err(failed)?;
        let state: String = row.try_get("state").map_err(failed)?;
        let replaces: bool = row.try_get("replaces").map_err(failed)?;
        let kind = match (state.as_str(), replaces) {
            ("approved", _) => continue,
            (_, true) => "source.writer_kept",
            _ => "source.declined",
        };
        let id: Uuid = row.try_get("id").map_err(failed)?;
        changed.push((
            at,
            json!({
                "at": at,
                "kind": kind,
                "request": id,
                "source": row.try_get::<String, _>("name").map_err(failed)?,
                "by": row.try_get::<Option<String>, _>("decided_by").map_err(failed)?,
            }),
        ));
    }
    for row in &trusted {
        let at: DateTime<Utc> = row.try_get("trusted_at").map_err(failed)?;
        changed.push((
            at,
            json!({
                "at": at,
                "kind": "source.trusted",
                "source": row.try_get::<String, _>("name").map_err(failed)?,
                "kinds": row.try_get::<Vec<String>, _>("trusted_kinds").map_err(failed)?,
                "by": row.try_get::<Option<String>, _>("trusted_by").map_err(failed)?,
            }),
        ));
    }
    for row in &set {
        let at: DateTime<Utc> = row.try_get("set_at").map_err(failed)?;
        changed.push((
            at,
            json!({
                "at": at,
                "kind": "setting.changed",
                "setting": row.try_get::<String, _>("name").map_err(failed)?,
                "value": row.try_get::<bool, _>("value").map_err(failed)?,
                "by": row.try_get::<String, _>("set_by").map_err(failed)?,
            }),
        ));
    }
    changed.sort_by_key(|(at, _)| std::cmp::Reverse(*at));
    Ok(changed.into_iter().map(|(_, value)| value).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(text: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(text)
            .unwrap()
            .with_timezone(&Utc)
    }

    #[test]
    fn a_span_with_no_ends_is_the_last_week() {
        let now = at("2026-12-18T12:00:00Z");
        let span = Span::of(None, None, None, None, None, now).unwrap();
        assert_eq!(span.until, now);
        assert_eq!(span.since, at("2026-12-11T12:00:00Z"));
        assert_eq!(span.most, PAGE);
        assert_eq!(span.kinds, Vec::<String>::new());
        assert_eq!(span.before, None);
    }

    #[test]
    fn a_span_never_ends_past_now_and_never_runs_long_or_backward() {
        let now = at("2026-12-18T12:00:00Z");
        let span = Span::of(
            Some("2026-12-14T00:00:00Z"),
            Some("2027-01-01T00:00:00Z"),
            None,
            None,
            None,
            now,
        )
        .unwrap();
        assert_eq!(span.until, now, "the future is not read");
        assert!(Span::of(Some("2026-12-19T00:00:00Z"), None, None, None, None, now).is_err());
        assert!(Span::of(Some("2026-01-01T00:00:00Z"), None, None, None, None, now).is_err());
        assert!(Span::of(Some("last week"), None, None, None, None, now).is_err());
    }

    #[test]
    fn kinds_before_and_most_are_checked() {
        let now = at("2026-12-18T12:00:00Z");
        let span = Span::of(
            Some("2026-12-11T00:00:00Z"),
            Some("2026-12-18T00:00:00Z"),
            Some("42"),
            Some("fact.contested,fact.asserted,fact.contested"),
            Some("50"),
            now,
        )
        .unwrap();
        assert_eq!(span.before, Some(42));
        assert_eq!(span.kinds, vec!["fact.contested", "fact.asserted"]);
        assert_eq!(span.most, 50);
        assert!(Span::of(None, None, None, Some("fact.anything"), None, now).is_err());
        let week = (Some("2026-12-11T00:00:00Z"), Some("2026-12-18T00:00:00Z"));
        assert!(Span::of(week.0, week.1, Some("0"), None, None, now).is_err());
        assert!(
            Span::of(None, None, Some("42"), None, None, now).is_err(),
            "a later page names its span"
        );
        assert!(Span::of(week.0, None, Some("42"), None, None, now).is_err());
        assert!(Span::of(None, None, None, None, Some("501"), now).is_err());
        assert!(Span::of(None, None, None, None, Some("0"), now).is_err());
    }
}
