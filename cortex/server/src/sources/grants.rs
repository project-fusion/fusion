//! What an approval lets a source write.

use chrono::{DateTime, Utc};
use fusion_cortex_core::{postgres::Database, Error};
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, Row};

use super::{failed, DAILY, HOURLY};
use crate::Refusal;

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
