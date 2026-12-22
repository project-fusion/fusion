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
//! from, its principal, so forgetting that person forgets it too.

use std::collections::HashMap;

use chrono::{DateTime, Duration, Utc};
use fusion_cortex_core::{hidden::hidden, postgres::Database, Error, Id};
use fusion_cortex_engram::{Episode, Scope, Trust};
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, Row};
use uuid::Uuid;

use crate::Refusal;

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

/// How a source's writer signs in for its short-lived token.
#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Writer {
    /// An owner's or admin's own Cortex sign-in, such as a scheduled task on
    /// their computer: the risk of a long-lived session, which the owner
    /// accepts by approving the source this way.
    Owner,
    /// A GitHub Actions workflow, through its OIDC token, pinned to the
    /// repository and the workflow file.
    Github,
    /// A Vercel function, such as a webhook receiver, through its OIDC
    /// token, pinned to the team, the project and the `production`
    /// environment. Production is what the project's members deploy to it,
    /// not proven to be the main branch: Vercel's token names no git ref, so
    /// the project should deploy production from Git alone. The approval
    /// keeps the team in `repository`, the project in `workflow`.
    Vercel,
}

impl Writer {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Owner => "owner",
            Self::Github => "github",
            Self::Vercel => "vercel",
        }
    }

    pub(crate) fn parse(text: &str) -> Option<Self> {
        match text {
            "owner" => Some(Self::Owner),
            "github" => Some(Self::Github),
            "vercel" => Some(Self::Vercel),
            _ => None,
        }
    }
}

/// What an owner or admin approves: `PUT sources/{name}`.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Approval {
    /// The projects it writes into; organization scope is never one.
    pub scopes: Vec<String>,
    /// The kinds of item it sends, such as `pr` and `decision`.
    pub kinds: Vec<String>,
    pub writer: Writer,
    /// For a GitHub writer: the repository's numeric id, as its OIDC token
    /// names it in `repository_id`.
    #[serde(default)]
    pub repository: Option<String>,
    /// For a GitHub writer: the workflow file, as `job_workflow_ref` names
    /// it without its `@ref`, such as `owner/repo/.github/workflows/feed.yml`.
    #[serde(default)]
    pub workflow: Option<String>,
    /// For a GitHub writer: the GitHub environment its job runs in, which
    /// should let only `main` reach it.
    #[serde(default)]
    pub environment: Option<String>,
    #[serde(default)]
    pub hourly: Option<i32>,
    #[serde(default)]
    pub daily: Option<i32>,
    #[serde(default)]
    pub paused: bool,
    /// A person looked at the workflow a run reported changed: the flag
    /// clears. Approving with other pins clears it too; pausing or resuming
    /// with the same pins never does.
    #[serde(default)]
    pub acknowledge: bool,
}

/// A source as its approval left it.
#[derive(Clone, Debug, Serialize)]
pub struct Grant {
    pub name: String,
    pub scopes: Vec<String>,
    pub kinds: Vec<String>,
    pub writer: Writer,
    pub repository: Option<String>,
    pub workflow: Option<String>,
    pub environment: Option<String>,
    pub hourly: i32,
    pub daily: i32,
    pub paused: bool,
    pub approved_by: String,
    pub approved_at: DateTime<Utc>,
    /// The commit a GitHub run last signed in from, for an audit.
    pub last_commit: Option<String>,
    /// Whether a run reported a workflow file other than the first one after
    /// the approval: a flag for a person to look at, since a run reports it
    /// itself.
    pub workflow_changed: bool,
    /// The kinds of item a trust policy raises to [`Trust::Tool`] as their
    /// facts are drawn: empty unless an owner or admin turned it on
    /// (`crate::trusted`). Any change to what the approval pins empties it.
    pub trusted_kinds: Vec<String>,
    /// `account:<id>` of the owner or admin who turned the policy on.
    pub trusted_by: Option<String>,
    /// When they turned it on: what each episode the policy raised records,
    /// so a policy turned off and on again holds what the first one raised.
    pub trusted_at: Option<DateTime<Utc>>,
    /// Why the service turned the policy off by itself, where it did.
    pub trust_stopped: Option<String>,
}

/// One item a writer sends.
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Item {
    /// A stable id from its origin, such as `pr:fusion#822`.
    pub key: String,
    pub kind: String,
    pub title: String,
    pub text: String,
    #[serde(default)]
    pub url: Option<String>,
    pub at: DateTime<Utc>,
    /// The project it is about, one of the source's scopes.
    pub scope: String,
    /// Who it came from, its principal: `github:<login>` for a pull
    /// request's author, `account:<id>` for a platform account, or
    /// `person:<name>`. Forgetting that principal forgets the item.
    pub author: String,
    /// What the source says about the item besides its text, such as a
    /// decision's status and options: plain keys, each a text or a list of
    /// texts, at most [`DETAILS`] bytes in all. The source's claim,
    /// untrusted like its text, kept with the item and never drawn into a
    /// fact. A change to them alone is kept without writing the item again.
    #[serde(default, skip_serializing_if = "Details::is_empty")]
    pub details: Details,
}

/// An item's details: each a text or a list of texts, by a plain key.
pub type Details = std::collections::BTreeMap<String, Detail>;

/// One of an item's details.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(untagged)]
pub enum Detail {
    Text(String),
    List(Vec<String>),
}

/// The most bytes an item's details hold, written as JSON.
pub const DETAILS: usize = 2_048;

/// The most keys an item's details hold.
pub const DETAIL_KEYS: usize = 16;

/// Whether `key` can name a detail: 1 to 40 lowercase letters, digits and
/// underscores, starting with a letter.
#[must_use]
pub fn plain_detail(key: &str) -> bool {
    (1..=40).contains(&key.len())
        && key.as_bytes()[0].is_ascii_lowercase()
        && key
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'_')
}

/// Why `details` cannot be kept, or `None` where they can.
#[must_use]
pub fn details_refused(details: &Details) -> Option<&'static str> {
    if details.len() > DETAIL_KEYS {
        return Some("its details hold more than 16 keys.");
    }
    if details.keys().any(|key| !plain_detail(key)) {
        return Some("a detail's key is not lowercase letters, digits and underscores.");
    }
    let texts = || {
        details.values().flat_map(|detail| match detail {
            Detail::Text(text) => std::slice::from_ref(text).iter(),
            Detail::List(list) => list.iter(),
        })
    };
    if texts().any(|text| text.chars().any(char::is_control)) {
        return Some("a detail holds a control character.");
    }
    if texts().any(|text| secret_like(text)) {
        return Some("a detail looks like it carries a credential.");
    }
    if serde_json::to_vec(details).map_or(true, |json| json.len() > DETAILS) {
        return Some("its details are over 2048 bytes.");
    }
    None
}

/// `POST sources/{name}/episodes`'s body.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Items {
    pub items: Vec<Item>,
}

#[allow(clippy::needless_pass_by_value, reason = "it is passed to map_err")]
fn failed<E: std::error::Error + 'static>(error: E) -> Refusal {
    crate::logged::failed(&error, "The organization's sources could not be read.")
}

/// Whether `name` can name a source: lowercase letters, digits and dashes.
#[must_use]
pub fn plain_name(name: &str) -> bool {
    (1..=40).contains(&name.len())
        && name
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
}

/// The author a source's episodes are written under.
#[must_use]
pub fn author(name: &str) -> String {
    format!("{}{name}", fusion_cortex_engram::SOURCE_AUTHOR)
}

/// The principals whose items `episodes` came from, each once: empty where
/// none came from a source item, or where the table cannot be read.
pub(crate) async fn principals_of(held: &Database, episodes: &[Id]) -> Vec<String> {
    let ids: Vec<uuid::Uuid> = episodes.iter().map(|id| id.0).collect();
    let read = async {
        let mut tx = held.begin().await.ok()?;
        let rows: Vec<String> = sqlx::query_scalar(
            "SELECT DISTINCT principal FROM source_items WHERE episode = ANY($1::uuid[]) ORDER BY principal",
        )
        .bind(&ids)
        .fetch_all(&mut *tx)
        .await
        .ok()?;
        tx.commit().await.ok()?;
        Some(rows)
    };
    read.await.unwrap_or_default()
}

/// Whether `principal` names who an item came from as `<kind>:<id>`: a
/// platform account (`account:`), a GitHub login (`github:`), a person
/// with no account here (`person:`), or an agent that wrote the words
/// (`agent:`), such as the question and context around a decision's answer.
#[must_use]
pub fn plain_principal(principal: &str) -> bool {
    principal.split_once(':').is_some_and(|(kind, id)| {
        matches!(kind, "account" | "github" | "person" | "agent") && crate::http::plain_account(id)
    })
}

/// Checks an approval, answering why it cannot be taken.
///
/// # Errors
///
/// A 400 refusal naming what is wrong.
pub fn checked(approval: &Approval) -> Result<(), Refusal> {
    let bad = |message: &str| Err(Refusal::new(400, "bad_request", message));
    if approval.scopes.is_empty() || approval.scopes.len() > SCOPES {
        return bad("Name between one and twenty projects the source writes into.");
    }
    if !approval
        .scopes
        .iter()
        .all(|scope| crate::requests::plain_project(scope))
    {
        return bad(
            "A source writes into projects only, each a plain name; never the organization.",
        );
    }
    if approval.kinds.is_empty()
        || !approval.kinds.iter().all(|kind| {
            (1..=40).contains(&kind.len())
                && kind
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte == b'-')
        })
    {
        return bad("Name the kinds of item the source sends, each in lowercase.");
    }
    let limit =
        |value: Option<i32>, most: i32| value.is_none_or(|value| (1..=most).contains(&value));
    if !limit(approval.hourly, HOURLY) || !limit(approval.daily, DAILY) {
        return bad("A source writes at most 1000 items an hour and 5000 a day.");
    }
    match approval.writer {
        Writer::Github => {
            let repository = approval.repository.as_deref().unwrap_or_default();
            let workflow = approval.workflow.as_deref().unwrap_or_default();
            let environment = approval.environment.as_deref().unwrap_or_default();
            if repository.is_empty()
                || !repository.bytes().all(|byte| byte.is_ascii_digit())
                || !workflow.contains("/.github/workflows/")
                || workflow.contains('@')
                || environment.is_empty()
            {
                return bad(
                    "A GitHub writer names its repository's numeric id, its workflow file and its environment.",
                );
            }
        }
        Writer::Vercel => {
            let team = approval.repository.as_deref().unwrap_or_default();
            let project = approval.workflow.as_deref().unwrap_or_default();
            let plain = |id: &str, prefix: &str| {
                id.strip_prefix(prefix).is_some_and(|rest| {
                    (1..=64).contains(&rest.len())
                        && rest.bytes().all(|byte| byte.is_ascii_alphanumeric())
                })
            };
            if !plain(team, "team_")
                || !plain(project, "prj_")
                || approval.environment.as_deref() != Some(VERCEL_ENVIRONMENT)
            {
                return bad(
                    "A Vercel writer names its team id, its project id and the production environment.",
                );
            }
        }
        Writer::Owner => {
            if approval.repository.is_some()
                || approval.workflow.is_some()
                || approval.environment.is_some()
            {
                return bad("An owner's sign-in names no repository or workflow.");
            }
        }
    }
    Ok(())
}

/// Approves `name` as `approval` says, for `by`, replacing an earlier
/// approval of the same name.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub async fn approve(
    held: &Database,
    name: &str,
    approval: &Approval,
    by: &str,
) -> Result<Grant, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    write_grant(&mut tx, name, approval, by, Utc::now()).await?;
    tx.commit().await.map_err(failed)?;
    grant(held, name)
        .await?
        .ok_or_else(|| Refusal::new(500, "storage", "The source was not kept."))
}

/// Writes `name`'s grant as `approval` says, for `by` at `now`, in `tx`, and
/// closes any request still open for the name: approving by hand and
/// approving a source's request both write it.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub(crate) async fn write_grant(
    tx: &mut sqlx::Transaction<'static, sqlx::Postgres>,
    name: &str,
    approval: &Approval,
    by: &str,
    now: DateTime<Utc>,
) -> Result<(), Refusal> {
    sqlx::query(
        "INSERT INTO source_grants
             (name, scopes, kinds, writer, repository, workflow, hourly, daily, paused,
              approved_by, approved_at, environment)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (name) DO UPDATE SET
             scopes = $2, kinds = $3, writer = $4, repository = $5, workflow = $6,
             hourly = $7, daily = $8, paused = $9, approved_by = $10, approved_at = $11,
             environment = $12,
             known_hash = CASE WHEN $13 OR source_grants.writer IS DISTINCT FROM $4 OR source_grants.repository IS DISTINCT FROM $5 OR source_grants.workflow IS DISTINCT FROM $6 OR source_grants.environment IS DISTINCT FROM $12 THEN NULL ELSE source_grants.known_hash END,
             seen_hash = CASE WHEN $13 OR source_grants.writer IS DISTINCT FROM $4 OR source_grants.repository IS DISTINCT FROM $5 OR source_grants.workflow IS DISTINCT FROM $6 OR source_grants.environment IS DISTINCT FROM $12 THEN NULL ELSE source_grants.seen_hash END,
             last_commit = CASE WHEN source_grants.writer IS DISTINCT FROM $4 THEN NULL ELSE source_grants.last_commit END,
             workflow_changed = CASE WHEN $13 OR source_grants.writer IS DISTINCT FROM $4 OR source_grants.repository IS DISTINCT FROM $5 OR source_grants.workflow IS DISTINCT FROM $6 OR source_grants.environment IS DISTINCT FROM $12 THEN FALSE
                                     ELSE source_grants.workflow_changed END,
             trusted_kinds = CASE WHEN $13 OR source_grants.scopes IS DISTINCT FROM $2 OR source_grants.kinds IS DISTINCT FROM $3 OR source_grants.writer IS DISTINCT FROM $4 OR source_grants.repository IS DISTINCT FROM $5 OR source_grants.workflow IS DISTINCT FROM $6 OR source_grants.environment IS DISTINCT FROM $12 THEN '{}'::TEXT[]
                                  ELSE source_grants.trusted_kinds END,
             trusted_by = CASE WHEN $13 OR source_grants.scopes IS DISTINCT FROM $2 OR source_grants.kinds IS DISTINCT FROM $3 OR source_grants.writer IS DISTINCT FROM $4 OR source_grants.repository IS DISTINCT FROM $5 OR source_grants.workflow IS DISTINCT FROM $6 OR source_grants.environment IS DISTINCT FROM $12 THEN NULL
                               ELSE source_grants.trusted_by END,
             trusted_at = CASE WHEN $13 OR source_grants.scopes IS DISTINCT FROM $2 OR source_grants.kinds IS DISTINCT FROM $3 OR source_grants.writer IS DISTINCT FROM $4 OR source_grants.repository IS DISTINCT FROM $5 OR source_grants.workflow IS DISTINCT FROM $6 OR source_grants.environment IS DISTINCT FROM $12 THEN NULL
                               ELSE source_grants.trusted_at END",
    )
    .bind(name)
    .bind(&approval.scopes)
    .bind(&approval.kinds)
    .bind(approval.writer.as_str())
    .bind(&approval.repository)
    .bind(&approval.workflow)
    .bind(approval.hourly.unwrap_or(HOURLY))
    .bind(approval.daily.unwrap_or(DAILY))
    .bind(approval.paused)
    .bind(by)
    .bind(now)
    .bind(&approval.environment)
    .bind(approval.acknowledge)
    .execute(&mut **tx)
    .await
    .map_err(failed)?;
    // A request still open for the name is answered by this grant.
    sqlx::query(
        "UPDATE source_requests SET state = 'superseded', decided_by = $2, decided_at = $3
             WHERE name = $1 AND state = 'open'",
    )
    .bind(name)
    .bind(by)
    .bind(now)
    .execute(&mut **tx)
    .await
    .map_err(failed)?;
    Ok(())
}

pub(crate) fn grant_of(row: &sqlx::postgres::PgRow) -> Result<Grant, Refusal> {
    let writer: String = row.try_get("writer").map_err(failed)?;
    Ok(Grant {
        name: row.try_get("name").map_err(failed)?,
        scopes: row.try_get("scopes").map_err(failed)?,
        kinds: row.try_get("kinds").map_err(failed)?,
        writer: Writer::parse(&writer)
            .ok_or_else(|| failed(Error::Storage("an unknown writer".to_owned())))?,
        repository: row.try_get("repository").map_err(failed)?,
        workflow: row.try_get("workflow").map_err(failed)?,
        environment: row.try_get("environment").map_err(failed)?,
        hourly: row.try_get("hourly").map_err(failed)?,
        daily: row.try_get("daily").map_err(failed)?,
        paused: row.try_get("paused").map_err(failed)?,
        approved_by: row.try_get("approved_by").map_err(failed)?,
        approved_at: row.try_get("approved_at").map_err(failed)?,
        last_commit: row.try_get("last_commit").map_err(failed)?,
        workflow_changed: row.try_get("workflow_changed").map_err(failed)?,
        trusted_kinds: row.try_get("trusted_kinds").map_err(failed)?,
        trusted_by: row.try_get("trusted_by").map_err(failed)?,
        trusted_at: row.try_get("trusted_at").map_err(failed)?,
        trust_stopped: row.try_get("trust_stopped").map_err(failed)?,
    })
}

/// The source named `name`, if one is approved.
///
/// # Errors
///
/// A refusal where the table cannot be read.
pub async fn grant(held: &Database, name: &str) -> Result<Option<Grant>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let found = grant_in(&mut tx, name).await?;
    tx.commit().await.map_err(failed)?;
    Ok(found)
}

/// As [`grant`], in the transaction `connection` holds.
///
/// # Errors
///
/// As [`grant`].
pub(crate) async fn grant_in(
    connection: &mut PgConnection,
    name: &str,
) -> Result<Option<Grant>, Refusal> {
    let row = sqlx::query("SELECT * FROM source_grants WHERE name = $1")
        .bind(name)
        .fetch_optional(&mut *connection)
        .await
        .map_err(failed)?;
    row.as_ref().map(grant_of).transpose()
}

/// Every approved source, with how many items each holds and when it last
/// wrote.
///
/// # Errors
///
/// A refusal where the tables cannot be read.
pub async fn listed(held: &Database) -> Result<Vec<(Grant, i64, Option<DateTime<Utc>>)>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let rows = sqlx::query(
        "SELECT g.*, COUNT(i.key) AS held_items, MAX(i.written_at) AS last_written
             FROM source_grants g LEFT JOIN source_items i ON i.source = g.name
             GROUP BY g.name ORDER BY g.name",
    )
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    rows.iter()
        .map(|row| {
            Ok((
                grant_of(row)?,
                row.try_get("held_items").map_err(failed)?,
                row.try_get("last_written").map_err(failed)?,
            ))
        })
        .collect()
}

/// A pattern a credential has, which no source item may carry.
#[must_use]
pub fn secret_like(text: &str) -> bool {
    const PREFIXES: &[&str] = &[
        "ghp_",
        "gho_",
        "ghs_",
        "ghu_",
        "github_pat_",
        "sk-ant-",
        "sk-proj-",
        "xoxb-",
        "xoxp-",
        "AKIA",
        "FlyV1 ",
        "-----BEGIN",
        "glpat-",
        "npm_",
        "sbp_",
        "vck_",
    ];
    if PREFIXES.iter().any(|prefix| text.contains(prefix)) {
        return true;
    }
    // A signed token: three base64url runs joined by dots, the first a JSON
    // header.
    text.split(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | '`' | '(' | ')'))
        .any(|word| {
            let parts: Vec<&str> = word.split('.').collect();
            parts.len() == 3
                && parts[0].starts_with("eyJ")
                && parts.iter().all(|part| {
                    part.len() >= 8
                        && part
                            .bytes()
                            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
                })
        })
}

/// The events a GitHub writer may sign in from: its own schedule, a push,
/// or a person starting it. Never one another person's input can start,
/// such as a comment or a pull request from a fork.
pub const EVENTS: &[&str] = &["schedule", "push", "workflow_dispatch"];

/// Whether `run` is the one `grant` pins: its repository, its workflow file
/// run from `main` on `main` and not called from another workflow, its
/// environment, and an event of [`EVENTS`].
#[must_use]
pub fn pinned(grant: &Grant, run: &crate::Workflow) -> bool {
    grant.writer == Writer::Github
        && grant.repository.as_deref() == Some(run.repository.as_str())
        && grant
            .workflow
            .as_deref()
            .is_some_and(|workflow| run.workflow_ref == format!("{workflow}@refs/heads/main"))
        && run.git_ref == "refs/heads/main"
        && run.caller_ref == run.workflow_ref
        && grant.environment.is_some()
        && grant.environment == run.environment
        && EVENTS.contains(&run.event.as_str())
}

/// The one Vercel environment a writer signs in from: a preview runs a
/// branch's code, which anyone who can push a branch writes. Production
/// runs what the project's members deploy or promote to it.
pub const VERCEL_ENVIRONMENT: &str = "production";

/// Whether `run` is the Vercel function `grant` pins: its team, its project
/// and the production environment.
#[must_use]
pub fn pinned_vercel(grant: &Grant, run: &crate::VercelRun) -> bool {
    grant.writer == Writer::Vercel
        && grant.repository.as_deref() == Some(run.team.as_str())
        && grant.workflow.as_deref() == Some(run.project.as_str())
        && run.environment == VERCEL_ENVIRONMENT
        && grant.environment.as_deref() == Some(VERCEL_ENVIRONMENT)
}

/// How far ahead of now an item's time may be: a clock's error and a time
/// zone's, so a wrong date never keeps an item first in a list for years.
pub const AHEAD: Duration = Duration::days(1);

/// The first character in `item`'s title, text, link or details that a
/// person reviewing it cannot see. A line that ends in a carriage return and
/// a line feed, as GitHub's text does, reads as it is written.
fn unseen(item: &Item) -> Option<char> {
    let details = item.details.values().flat_map(|detail| match detail {
        Detail::Text(text) => std::slice::from_ref(text).iter(),
        Detail::List(list) => list.iter(),
    });
    hidden(&item.text.replace("\r\n", "\n"))
        .or_else(|| hidden(&item.title))
        .or_else(|| hidden(&item.key))
        .or_else(|| item.url.as_deref().and_then(hidden))
        .or_else(|| details.map(String::as_str).find_map(hidden))
}

/// Checks a call's items against `grant`, answering why it is refused. A
/// call is all or nothing: one bad item refuses every item in it.
///
/// # Errors
///
/// A 400 refusal naming the item and what is wrong, or a 413 for too many.
pub fn admitted(grant: &Grant, items: &[Item]) -> Result<(), Refusal> {
    if items.is_empty() {
        return Err(Refusal::new(400, "bad_request", "Send at least one item."));
    }
    if items.len() > ITEMS {
        return Err(Refusal::new(
            413,
            "too_large",
            "Send at most 100 items a call.",
        ));
    }
    let mut keys = std::collections::HashSet::new();
    for item in items {
        let bad = |why: &str| {
            Err(Refusal::new(
                400,
                "bad_item",
                format!(
                    "Item {:?}: {why}",
                    item.key.chars().take(80).collect::<String>()
                ),
            ))
        };
        if !(1..=200).contains(&item.key.len()) || item.key.chars().any(char::is_control) {
            return bad("its key is empty, too long, or holds a control character.");
        }
        if !keys.insert(item.key.as_str()) {
            return bad("its key is sent twice in one call.");
        }
        if !grant.kinds.contains(&item.kind) {
            return bad("its kind is not one this source was approved for.");
        }
        if !grant.scopes.contains(&item.scope) {
            return bad("its project is not one this source writes into.");
        }
        if item.title.trim().is_empty() || item.title.chars().count() > TITLE {
            return bad("its title is empty or over 300 characters.");
        }
        if item.text.trim().is_empty() || item.text.chars().count() > TEXT {
            return bad("its text is empty or over 4000 characters.");
        }
        if !plain_principal(&item.author) {
            return bad("its author is not account:, github: or person: and a plain name.");
        }
        if let Some(url) = &item.url {
            if !url.starts_with("https://") || url.len() > 500 {
                return bad("its link is not an https address.");
            }
        }
        if let Some(why) = details_refused(&item.details) {
            return bad(why);
        }
        if let Some(found) = unseen(item) {
            return bad(&format!(
                "it holds a control or invisible formatting character ({}): take it out and send the call again.",
                fusion_cortex_core::hidden::named(found)
            ));
        }
        if item.at > Utc::now() + AHEAD {
            return bad("its time is more than a day ahead.");
        }
        if [&item.title, &item.text]
            .iter()
            .chain(item.url.as_ref().iter())
            .any(|text| secret_like(text))
        {
            return bad(
                "it looks like it carries a credential, so nothing in this call is written.",
            );
        }
    }
    Ok(())
}

/// The text an item is recorded as: its title, its text and its link. An
/// item of a kind a trust policy can raise (`crate::trusted::TRUSTABLE`) is
/// its text alone: a sender's title and link are not the person's words.
#[must_use]
pub fn content(item: &Item) -> String {
    if crate::trusted::TRUSTABLE.contains(&item.kind.as_str()) {
        return item.text.trim().to_owned();
    }
    let mut content = format!("{}\n\n{}", item.title.trim(), item.text.trim());
    if let Some(url) = &item.url {
        content.push_str("\n\n");
        content.push_str(url);
    }
    content
}

/// The hash an item's recorded text and project are kept under, so the same
/// item sent again is skipped.
#[must_use]
pub fn hash(item: &Item) -> String {
    let mut digest = aws_lc_rs::digest::Context::new(&aws_lc_rs::digest::SHA256);
    digest.update(item.scope.as_bytes());
    digest.update(&[0]);
    digest.update(item.kind.as_bytes());
    digest.update(&[0]);
    digest.update(item.author.as_bytes());
    digest.update(&[0]);
    digest.update(content(item).as_bytes());
    digest
        .finish()
        .as_ref()
        .iter()
        .fold(String::new(), |mut hex, byte| {
            use std::fmt::Write as _;
            let _ = write!(hex, "{byte:02x}");
            hex
        })
}

/// An item's details as the column keeps them: `NULL` for none.
fn details_json(details: &Details) -> Option<serde_json::Value> {
    (!details.is_empty()).then(|| serde_json::to_value(details).unwrap_or_default())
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

/// Gives each of `items`' rows its kind where it has none: a row kept
/// before items had a kind, which `GET items` and trust policies read by.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub(crate) async fn keep_kinds(
    connection: &mut PgConnection,
    source: &str,
    items: &[&Item],
) -> Result<(), Refusal> {
    if items.is_empty() {
        return Ok(());
    }
    let keys: Vec<&str> = items.iter().map(|item| item.key.as_str()).collect();
    let kinds: Vec<&str> = items.iter().map(|item| item.kind.as_str()).collect();
    sqlx::query(
        "UPDATE source_items SET kind = sent.kind
         FROM unnest($2::text[], $3::text[]) AS sent (key, kind)
         WHERE source_items.source = $1 AND source_items.key = sent.key
           AND source_items.kind IS NULL",
    )
    .bind(source)
    .bind(&keys)
    .bind(&kinds)
    .execute(&mut *connection)
    .await
    .map_err(failed)?;
    Ok(())
}

/// Whether `item` carries details other than the ones `before` kept.
#[must_use]
pub(crate) fn details_differ(item: &Item, before: &Held) -> bool {
    before.details != details_json(&item.details)
}

/// Keeps each of `items`' details on its row, whose text is unchanged,
/// without writing the item again, stamped with the call's `batch` and the
/// time, as a written item is: forgetting the batch forgets it too.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub(crate) async fn keep_details(
    connection: &mut PgConnection,
    source: &str,
    items: &[&Item],
    batch: Uuid,
) -> Result<(), Refusal> {
    if items.is_empty() {
        return Ok(());
    }
    let keys: Vec<&str> = items.iter().map(|item| item.key.as_str()).collect();
    let details: Vec<Option<serde_json::Value>> = items
        .iter()
        .map(|item| details_json(&item.details))
        .collect();
    sqlx::query(
        "UPDATE source_items SET details = sent.details, batch = $4, written_at = $5
         FROM unnest($2::text[], $3::jsonb[]) AS sent (key, details)
         WHERE source_items.source = $1 AND source_items.key = sent.key
           AND EXISTS (SELECT 1 FROM episodes WHERE episodes.id = source_items.episode)",
    )
    .bind(source)
    .bind(&keys)
    .bind(&details)
    .bind(batch)
    .bind(Utc::now())
    .execute(&mut *connection)
    .await
    .map_err(failed)?;
    Ok(())
}

/// The scope an item is written within.
#[must_use]
pub fn scope(item: &Item) -> Scope {
    Scope::Project(item.scope.clone())
}

/// The trust every source item is written at.
pub const TRUST: Trust = Trust::Untrusted;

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
/// `changed` is held as it is.
pub(crate) fn sort<'a>(
    name: &str,
    items: &'a [Item],
    held: &HashMap<String, Held>,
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
    source: String,
    key: String,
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

/// Removes the rows of `items`, whose episodes the same write forgot.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub(crate) async fn unkeep(
    connection: &mut PgConnection,
    items: &[Written],
) -> Result<(), Refusal> {
    let sources: Vec<&str> = items.iter().map(|item| item.source.as_str()).collect();
    let keys: Vec<&str> = items.iter().map(|item| item.key.as_str()).collect();
    sqlx::query(
        "DELETE FROM source_items
         USING unnest($1::text[], $2::text[]) AS gone (source, key)
         WHERE source_items.source = gone.source AND source_items.key = gone.key",
    )
    .bind(&sources)
    .bind(&keys)
    .execute(&mut *connection)
    .await
    .map_err(failed)?;
    Ok(())
}

/// What forgetting `episodes` takes with them, in the write `connection`
/// holds: the texts they replaced, which would wait for them to be
/// consolidated for good, and are returned to be forgotten in the same
/// write; and the details beside their rows. The rows stay, without a word
/// of the source's, so the same text sent again is not written again.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub(crate) async fn forgetting(
    connection: &mut PgConnection,
    episodes: &[Id],
) -> Result<Vec<Id>, Refusal> {
    let ids: Vec<Uuid> = episodes.iter().map(|id| id.0).collect();
    let replaced: Vec<Option<Uuid>> = sqlx::query_scalar(
        "SELECT replaces FROM source_items WHERE episode = ANY($1::uuid[])
         ORDER BY source, key FOR UPDATE",
    )
    .bind(&ids)
    .fetch_all(&mut *connection)
    .await
    .map_err(failed)?;
    sqlx::query(
        "UPDATE source_items SET details = NULL, replaces = NULL
         WHERE episode = ANY($1::uuid[])",
    )
    .bind(&ids)
    .execute(&mut *connection)
    .await
    .map_err(failed)?;
    Ok(replaced
        .into_iter()
        .flatten()
        .map(Id)
        .filter(|id| !episodes.contains(id))
        .collect())
}

/// Whose text an item is about to replace, kept until the new text is
/// consolidated: the row's own `principal` is the new text's by then, and
/// forgetting either person takes the old.
const REPLACED: &str = "
    ALTER TABLE source_items ADD COLUMN IF NOT EXISTS replaced_principal TEXT;
";

/// Adds [`REPLACED`]'s column where a store has none, each time one is
/// opened. As with [`crate::trusted::prepare`] it is no step of the schema's
/// version, so an earlier release still opens the store, and never reads
/// it.
///
/// # Errors
///
/// [`Error::Storage`] where the column cannot be added.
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
    tx.commit().await.map_err(storage)
}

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

/// Removes the rows of `source` that name one of `episodes`, which the same
/// write forgot, or an episode forgotten before.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub(crate) async fn unkeep_episodes(
    connection: &mut PgConnection,
    source: &str,
    episodes: &[Id],
) -> Result<(), Refusal> {
    let ids: Vec<Uuid> = episodes.iter().map(|id| id.0).collect();
    sqlx::query(
        "DELETE FROM source_items
         WHERE source = $1
           AND (episode = ANY($2::uuid[])
                OR NOT EXISTS (SELECT 1 FROM episodes WHERE episodes.id = source_items.episode))",
    )
    .bind(source)
    .bind(&ids)
    .execute(&mut *connection)
    .await
    .map_err(failed)?;
    Ok(())
}

/// Forgets the source `name`'s approval, in the write `connection` holds.
/// Its write log stays, so forgetting and approving again does not reset its
/// limits.
///
/// # Errors
///
/// A refusal where the tables cannot be written.
pub(crate) async fn drop_grant(connection: &mut PgConnection, name: &str) -> Result<(), Refusal> {
    sqlx::query("DELETE FROM source_grants WHERE name = $1")
        .bind(name)
        .execute(&mut *connection)
        .await
        .map_err(failed)?;
    // A request to replace the writer it had has nothing left to replace.
    sqlx::query(
        "UPDATE source_requests SET state = 'superseded'
             WHERE name = $1 AND state = 'open' AND replaces_writer IS NOT NULL",
    )
    .bind(name)
    .execute(&mut *connection)
    .await
    .map_err(failed)?;
    Ok(())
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
fn principal_of(author: String) -> Option<String> {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_credential_in_any_shape_is_refused() {
        assert!(secret_like("token ghp_abcdefghijklmnop1234"));
        assert!(secret_like("key: sk-ant-api03-xyz"));
        assert!(secret_like(
            "a header eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.c2lnbmF0dXJlcw"
        ));
        assert!(!secret_like(
            "Moves the CLI to agent-client-protocol 5; tests pass."
        ));
        assert!(!secret_like("version 1.2.3 of the crate"));
    }

    #[test]
    fn a_name_is_plain_lowercase() {
        assert!(plain_name("fusion-work"));
        assert!(!plain_name("Fusion"));
        assert!(!plain_name("a:b"));
        assert!(!plain_name(""));
        assert_eq!(author("fusion-work"), "source:fusion-work");
        assert_eq!(
            principal_of("person:owner".to_owned()).as_deref(),
            Some("person:owner")
        );
        assert_eq!(principal_of("source:fusion-work".to_owned()), None);
        assert_eq!(principal_of("person:<b>x</b>".to_owned()), None);
    }

    fn feed() -> Grant {
        Grant {
            name: "feed".to_owned(),
            scopes: vec!["helix".to_owned()],
            kinds: vec!["pr".to_owned()],
            writer: Writer::Owner,
            repository: None,
            workflow: None,
            environment: None,
            hourly: 100,
            daily: 1_000,
            paused: false,
            approved_by: "account:carol".to_owned(),
            approved_at: Utc::now(),
            last_commit: None,
            workflow_changed: false,
            trusted_kinds: Vec::new(),
            trusted_by: None,
            trusted_at: None,
            trust_stopped: None,
        }
    }

    fn sent(title: &str, text: &str) -> Item {
        Item {
            key: "pr:1".to_owned(),
            kind: "pr".to_owned(),
            title: title.to_owned(),
            text: text.to_owned(),
            url: None,
            at: Utc::now(),
            scope: "helix".to_owned(),
            author: "github:alice".to_owned(),
            details: Details::new(),
        }
    }

    #[test]
    fn an_item_holds_no_character_a_person_cannot_see() {
        let grant = feed();
        let plain = sent("A \u{2764}\u{FE0F} title", "Two lines,\r\nand\ta tab.");
        assert!(admitted(&grant, &[plain]).is_ok());
        for (found, named) in [
            ('\0', "U+0000"),
            ('\u{200B}', "U+200B"),
            ('\u{202E}', "U+202E"),
            ('\u{3164}', "U+3164"),
            ('\u{E0041}', "U+E0041"),
        ] {
            let text = format!("Deploys{found} are on Fridays.");
            let mut detailed = sent("A title", "A text.");
            detailed
                .details
                .insert("status".to_owned(), Detail::List(vec![text.clone()]));
            for item in [sent(&text, "A text."), sent("A title", &text)] {
                let refusal = admitted(&grant, &[item]).unwrap_err();
                assert_eq!((refusal.status, refusal.code), (400, "bad_item"));
                assert!(refusal.message.contains(named), "{}", refusal.message);
            }
            let mut keyed = sent("A title", "A text.");
            keyed.key = format!("pr:{found}1");
            let refusal = admitted(&grant, &[keyed]).unwrap_err();
            assert_eq!((refusal.status, refusal.code), (400, "bad_item"), "{named}");
            let refusal = admitted(&grant, &[detailed]).unwrap_err();
            assert_eq!((refusal.status, refusal.code), (400, "bad_item"), "{named}");
        }
    }

    #[test]
    fn an_items_time_is_at_most_a_day_ahead() {
        let mut item = sent("A title", "A text.");
        item.at = Utc::now() + AHEAD - Duration::minutes(1);
        assert!(admitted(&feed(), std::slice::from_ref(&item)).is_ok());
        item.at = Utc::now() + AHEAD + Duration::minutes(1);
        let refusal = admitted(&feed(), &[item]).unwrap_err();
        assert_eq!((refusal.status, refusal.code), (400, "bad_item"));
    }
}
