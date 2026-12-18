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
use fusion_cortex_core::Id;
use fusion_cortex_engram::{Scope, Trust};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use uuid::Uuid;

use crate::Refusal;
use fusion_cortex_core::postgres::Database;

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

fn failed(error: impl std::fmt::Display) -> Refusal {
    // The detail stays out of the answer: it names tables and columns.
    let _ = error;
    Refusal::new(
        500,
        "storage",
        "The organization's sources could not be read.",
    )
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
        writer: Writer::parse(&writer).ok_or_else(|| failed("an unknown writer"))?,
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
    let row = sqlx::query("SELECT * FROM source_grants WHERE name = $1")
        .bind(name)
        .fetch_optional(&mut *tx)
        .await
        .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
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

/// Gives `key`'s row the kind `kind` where it has none: a row kept before
/// items had a kind, which `GET items` and trust policies read by.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub async fn keep_kind(
    held: &Database,
    source: &str,
    key: &str,
    kind: &str,
) -> Result<(), Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    sqlx::query(
        "UPDATE source_items SET kind = $3 WHERE source = $1 AND key = $2 AND kind IS NULL",
    )
    .bind(source)
    .bind(key)
    .bind(kind)
    .execute(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)
}

/// Whether `item` carries details other than the ones `before` kept.
#[must_use]
pub fn details_differ(item: &Item, before: &Held) -> bool {
    before.details != details_json(&item.details)
}

/// Keeps `item`'s details on its row, whose text is unchanged, without
/// writing the item again, stamped with the call's `batch` and the time,
/// as a written item is: forgetting the batch forgets it too.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub async fn keep_details(
    held: &Database,
    source: &str,
    item: &Item,
    batch: Uuid,
) -> Result<(), Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    sqlx::query(
        "UPDATE source_items SET details = $3, batch = $4, written_at = $5
          WHERE source = $1 AND key = $2",
    )
    .bind(source)
    .bind(&item.key)
    .bind(details_json(&item.details))
    .bind(batch)
    .bind(Utc::now())
    .execute(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)
}

/// The scope an item is written within.
#[must_use]
pub fn scope(item: &Item) -> Scope {
    Scope::Project(item.scope.clone())
}

/// The trust every source item is written at.
pub const TRUST: Trust = Trust::Untrusted;

/// How many items `source` wrote since `since`.
///
/// # Errors
///
/// A refusal where the table cannot be read.
pub async fn written_since(
    held: &Database,
    source: &str,
    since: DateTime<Utc>,
) -> Result<i64, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let written: i64 = sqlx::query_scalar("SELECT COALESCE(SUM(items), 0)::BIGINT FROM source_writes WHERE source = $1 AND written_at > $2")
        .bind(source)
        .bind(since)
        .fetch_one(&mut *tx)
        .await
        .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    Ok(written)
}

/// Refuses a call that would take `source` over its hourly or daily limit.
///
/// # Errors
///
/// A 429 refusal, or a refusal where the table cannot be read.
pub async fn within_limits(held: &Database, grant: &Grant, adding: usize) -> Result<(), Refusal> {
    let now = Utc::now();
    let adding = i64::try_from(adding).unwrap_or(i64::MAX);
    let hour = written_since(held, &grant.name, now - Duration::hours(1)).await?;
    let day = written_since(held, &grant.name, now - Duration::days(1)).await?;
    if hour + adding > i64::from(grant.hourly) || day + adding > i64::from(grant.daily) {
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
pub struct Held {
    pub hash: String,
    pub episode: Uuid,
    pub replaces: Option<Uuid>,
    pub principal: String,
    pub batch: Uuid,
    pub written_at: DateTime<Utc>,
    /// The item's kind, which `restore` puts back with the rest, since
    /// whether its facts can be trusted follows it.
    pub kind: Option<String>,
    /// Its details as kept, which `restore` puts back too.
    pub details: Option<serde_json::Value>,
}

/// What the source already holds for `key`.
///
/// # Errors
///
/// A refusal where the table cannot be read.
pub async fn held_item(held: &Database, source: &str, key: &str) -> Result<Option<Held>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let row = sqlx::query("SELECT * FROM source_items WHERE source = $1 AND key = $2")
        .bind(source)
        .bind(key)
        .fetch_optional(&mut *tx)
        .await
        .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    row.map(|row| {
        Ok(Held {
            hash: row.try_get("hash").map_err(failed)?,
            episode: row.try_get("episode").map_err(failed)?,
            replaces: row.try_get("replaces").map_err(failed)?,
            principal: row.try_get("principal").map_err(failed)?,
            batch: row.try_get("batch").map_err(failed)?,
            written_at: row.try_get("written_at").map_err(failed)?,
            kind: row.try_get("kind").map_err(failed)?,
            details: row.try_get("details").map_err(failed)?,
        })
    })
    .transpose()
}

/// Puts `key`'s row back as `before` held it, or removes it where it held
/// none: how a call that failed part way undoes what it wrote.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub async fn restore(
    held: &Database,
    source: &str,
    key: &str,
    before: Option<&Held>,
) -> Result<(), Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    match before {
        None => {
            sqlx::query("DELETE FROM source_items WHERE source = $1 AND key = $2")
                .bind(source)
                .bind(key)
                .execute(&mut *tx)
                .await
        }
        Some(row) => {
            sqlx::query(
                "UPDATE source_items SET hash = $3, episode = $4, replaces = $5, principal = $6,
                     batch = $7, written_at = $8, kind = $9, details = $10
                 WHERE source = $1 AND key = $2",
            )
            .bind(source)
            .bind(key)
            .bind(&row.hash)
            .bind(row.episode)
            .bind(row.replaces)
            .bind(&row.principal)
            .bind(row.batch)
            .bind(row.written_at)
            .bind(&row.kind)
            .bind(&row.details)
            .execute(&mut *tx)
            .await
        }
    }
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    Ok(())
}

/// A lock on one source's items, held until it is dropped: one call at a
/// time writes, removes or settles a source's items, so two cannot both pass
/// its limits, nor leave an episode without its row.
pub struct Lock(sqlx::Transaction<'static, sqlx::Postgres>);

impl Lock {
    /// Releases the lock.
    ///
    /// # Errors
    ///
    /// A refusal where the transaction cannot end.
    pub async fn release(self) -> Result<(), Refusal> {
        self.0.commit().await.map_err(failed)
    }
}

/// Takes the lock on `source`'s items in this organization, or refuses at
/// once where another call holds it: nothing waits holding a connection the
/// holder may need.
///
/// # Errors
///
/// A 409 refusal where the source is busy, or a refusal where the lock cannot
/// be asked for.
pub async fn lock(held: &Database, source: &str) -> Result<Lock, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let taken: bool = sqlx::query_scalar(
        "SELECT pg_try_advisory_xact_lock(hashtextextended(current_schema() || ':' || $1, 0))",
    )
    .bind(format!("cortex-source:{source}"))
    .fetch_one(&mut *tx)
    .await
    .map_err(failed)?;
    if !taken {
        let _ = tx.rollback().await;
        return Err(Refusal::new(
            409,
            "busy",
            "Another call is writing this source: try again in a moment.",
        ));
    }
    Ok(Lock(tx))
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

/// Keeps `key` as written to `episode`, replacing an earlier episode if it
/// held one, which the worker forgets once `episode` is consolidated.
///
/// # Errors
///
/// A refusal where the table cannot be written.
#[allow(clippy::too_many_arguments, reason = "one row's columns")]
pub async fn keep(
    held: &Database,
    source: &str,
    item: &Item,
    hash: &str,
    episode: Id,
    replaces: Option<Uuid>,
    batch: Uuid,
) -> Result<(), Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    // A key written before its first text was recorded: the text it holds
    // now is recorded as its first, before this one replaces it, so a resend
    // is never taken for the first sent.
    if crate::trusted::TRUSTABLE.contains(&item.kind.as_str()) {
        sqlx::query(
            "INSERT INTO trust_keys (source, key, episode)
             SELECT source, key, episode FROM source_items WHERE source = $1 AND key = $2
             ON CONFLICT (source, key) DO NOTHING",
        )
        .bind(source)
        .bind(&item.key)
        .execute(&mut *tx)
        .await
        .map_err(failed)?;
    }
    sqlx::query(
        "INSERT INTO source_items (source, key, hash, episode, replaces, principal, batch, written_at, kind, details)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (source, key) DO UPDATE SET
             hash = $3, episode = $4,
             replaces = $5,
             principal = $6, batch = $7, written_at = $8, kind = $9, details = $10",
    )
    .bind(source)
    .bind(&item.key)
    .bind(hash)
    .bind(episode.0)
    .bind(replaces)
    .bind(&item.author)
    .bind(batch)
    .bind(Utc::now())
    .bind(&item.kind)
    .bind(details_json(&item.details))
    .execute(&mut *tx)
    .await
    .map_err(failed)?;
    // The first text ever written under a key a trust policy can raise,
    // never cleared: an edit, or a removal and resend, is not it, so a
    // policy trusts an answer once, as first sent (`crate::trusted`).
    if crate::trusted::TRUSTABLE.contains(&item.kind.as_str()) {
        sqlx::query(
            "INSERT INTO trust_keys (source, key, episode) VALUES ($1, $2, $3)
             ON CONFLICT (source, key) DO NOTHING",
        )
        .bind(source)
        .bind(&item.key)
        .bind(episode.0)
        .execute(&mut *tx)
        .await
        .map_err(failed)?;
    }
    tx.commit().await.map_err(failed)?;
    Ok(())
}

/// Records that `batch` wrote `items` items for `source`.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub async fn wrote(
    held: &Database,
    source: &str,
    batch: Uuid,
    items: usize,
) -> Result<(), Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    sqlx::query(
        "INSERT INTO source_writes (source, batch, items, written_at) VALUES ($1, $2, $3, $4)",
    )
    .bind(source)
    .bind(batch)
    .bind(i32::try_from(items).unwrap_or(i32::MAX))
    .bind(Utc::now())
    .execute(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    Ok(())
}

/// The episodes of `source` that `rows` select, removing them from the
/// table: every one for the source, one key's, or one batch's.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub async fn release(
    held: &Database,
    source: &str,
    which: Which<'_>,
) -> Result<Vec<Uuid>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let rows = match which {
        Which::All => {
            sqlx::query("DELETE FROM source_items WHERE source = $1 RETURNING episode, replaces")
                .bind(source)
                .fetch_all(&mut *tx)
                .await
        }
        Which::Key(key) => sqlx::query(
            "DELETE FROM source_items WHERE source = $1 AND key = $2 RETURNING episode, replaces",
        )
        .bind(source)
        .bind(key)
        .fetch_all(&mut *tx)
        .await,
        Which::Batch(batch) => sqlx::query(
            "DELETE FROM source_items WHERE source = $1 AND batch = $2 RETURNING episode, replaces",
        )
        .bind(source)
        .bind(batch)
        .fetch_all(&mut *tx)
        .await,
        Which::Principal(principal) => {
            sqlx::query("DELETE FROM source_items WHERE principal = $1 RETURNING episode, replaces")
                .bind(principal)
                .fetch_all(&mut *tx)
                .await
        }
    }
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    let mut episodes = Vec::new();
    for row in &rows {
        episodes.push(row.try_get::<Uuid, _>("episode").map_err(failed)?);
        if let Some(old) = row.try_get::<Option<Uuid>, _>("replaces").map_err(failed)? {
            episodes.push(old);
        }
    }
    Ok(episodes)
}

/// Which of a source's items [`release`] takes.
#[derive(Clone, Copy, Debug)]
pub enum Which<'a> {
    All,
    Key(&'a str),
    Batch(Uuid),
    /// Every source's items from one principal, such as `github:<login>`.
    Principal(&'a str),
}

/// Forgets the source `name`'s approval. Its write log stays, so forgetting
/// and approving again does not reset its limits.
///
/// # Errors
///
/// A refusal where the tables cannot be written.
pub async fn drop_grant(held: &Database, name: &str) -> Result<(), Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    sqlx::query("DELETE FROM source_grants WHERE name = $1")
        .bind(name)
        .execute(&mut *tx)
        .await
        .map_err(failed)?;
    // A request to replace the writer it had has nothing left to replace.
    sqlx::query(
        "UPDATE source_requests SET state = 'superseded'
             WHERE name = $1 AND state = 'open' AND replaces_writer IS NOT NULL",
    )
    .bind(name)
    .execute(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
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

/// Marks `key`'s replaced episode as settled.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub async fn settled(
    held: &Database,
    source: &str,
    key: &str,
    episode: Uuid,
) -> Result<(), Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    sqlx::query(
        "UPDATE source_items SET replaces = NULL WHERE source = $1 AND key = $2 AND episode = $3",
    )
    .bind(source)
    .bind(key)
    .bind(episode)
    .execute(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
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
}
