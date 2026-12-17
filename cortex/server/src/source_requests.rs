//! Source requests: a source's writer asks once, signed by itself, and an
//! owner or admin approves or declines what it asked.
//!
//! **The pins come from the signature, never the body.** A GitHub run's
//! request takes its repository, its workflow file and its environment from
//! the run's verified OIDC token; an owner's or admin's request, from their
//! Cortex sign-in, pins no repository at all. The body names only the source,
//! its projects, its kinds and its limits, and any other field refuses it, so
//! a request cannot say it comes from somewhere it does not.
//!
//! **A request is cheap to make and cheap to refuse.** Any GitHub run can
//! sign a request, so one name has one open request at a time, a run's
//! repository has at most [`PER_ASKER`] open and all runs at most [`OPEN`], a
//! run declined waits [`EXPIRY`] to ask for that name again, each request
//! closes after [`EXPIRY`], and declining needs no fresh sign-in. A run's
//! answer is the same whatever became of its request, so a run learns
//! nothing of an organization. Approving one needs the same recent sign-in
//! as approving a source by hand, and makes the same grant, and a grant made
//! by hand closes the name's request.
//!
//! **A source moves to another writer only by request.** A run may ask for a
//! source already approved for another writer: the request shows the writer
//! it would replace, and approving it changes the writer and its pins alone.
//! The source keeps the projects, kinds, limits and pause its owner or admin
//! approved, so a request cannot widen what a source writes.

use chrono::{DateTime, Duration, Utc};
use fusion_cortex_core::postgres::Database;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use uuid::Uuid;

use crate::sources::{Approval, Writer};
use crate::Refusal;

/// The server's table for source requests, a step after the sources' own.
/// One name has one open request: the partial index holds it.
pub(crate) const STEP: &str = "
    CREATE TABLE IF NOT EXISTS source_requests (
        id UUID PRIMARY KEY,
        name TEXT NOT NULL,
        scopes TEXT[] NOT NULL,
        kinds TEXT[] NOT NULL,
        writer TEXT NOT NULL,
        repository TEXT,
        workflow TEXT,
        environment TEXT,
        hourly INTEGER,
        daily INTEGER,
        asked_by TEXT NOT NULL,
        asked_at TIMESTAMPTZ NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        state TEXT NOT NULL DEFAULT 'open',
        decided_by TEXT,
        decided_at TIMESTAMPTZ
    );
    CREATE UNIQUE INDEX IF NOT EXISTS source_requests_one_open
        ON source_requests (name) WHERE state = 'open';
    ALTER TABLE source_requests ADD COLUMN IF NOT EXISTS replaces_writer TEXT;
    ALTER TABLE source_requests ADD COLUMN IF NOT EXISTS replaces_repository TEXT;
    ALTER TABLE source_requests ADD COLUMN IF NOT EXISTS replaces_workflow TEXT;
    ALTER TABLE source_requests ADD COLUMN IF NOT EXISTS replaces_environment TEXT;
";

/// How long a request waits for an owner or admin.
pub const EXPIRY: Duration = Duration::days(7);
/// The most requests GitHub runs have open in an organization at once.
/// Any run can sign a request, so an owner's or admin's own request is never
/// counted against it, nor refused by it.
pub const OPEN: i64 = 10;
/// The most requests one run's repository has open at once.
pub const PER_ASKER: i64 = 3;

/// `POST /v1/source-requests`'s body: what a writer asks for, and nothing
/// about who it is.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Asked {
    pub organization: Uuid,
    pub source: String,
    /// `github` for a GitHub Actions run's OIDC token, in place of a
    /// person's Cortex sign-in.
    #[serde(default)]
    pub via: Option<String>,
    pub scopes: Vec<String>,
    pub kinds: Vec<String>,
    #[serde(default)]
    pub hourly: Option<i32>,
    #[serde(default)]
    pub daily: Option<i32>,
}

/// A source request, as the service keeps it.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SourceRequest {
    pub id: Uuid,
    pub name: String,
    pub scopes: Vec<String>,
    pub kinds: Vec<String>,
    pub writer: Writer,
    /// For a GitHub writer, from the run's token: the repository's number.
    pub repository: Option<String>,
    /// For a GitHub writer, from the run's token: the workflow file, as
    /// `owner/repo/.github/workflows/file.yml`.
    pub workflow: Option<String>,
    /// For a GitHub writer, from the run's token: its environment.
    pub environment: Option<String>,
    pub hourly: Option<i32>,
    pub daily: Option<i32>,
    /// `github:<repository id>` for a run, `account:<id>` for a person.
    pub asked_by: String,
    pub asked_at: DateTime<Utc>,
    pub expires_at: DateTime<Utc>,
    /// `open`, `approved`, `declined`, `expired`, or `superseded` by a
    /// grant made by hand.
    pub state: String,
    /// For a request to change an approved source's writer, the writer it
    /// would replace, as the source's grant named it when the request was
    /// made. Approving it is refused where the grant names another since.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub replaces: Option<Replaced>,
}

/// The writer an approved source has now, which a request would replace.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Replaced {
    pub writer: Writer,
    pub repository: Option<String>,
    pub workflow: Option<String>,
    pub environment: Option<String>,
}

impl SourceRequest {
    /// The approval approving the request makes.
    #[must_use]
    pub fn approval(&self) -> Approval {
        Approval {
            scopes: self.scopes.clone(),
            kinds: self.kinds.clone(),
            writer: self.writer,
            repository: self.repository.clone(),
            workflow: self.workflow.clone(),
            environment: self.environment.clone(),
            hourly: self.hourly,
            daily: self.daily,
            paused: false,
            acknowledge: false,
        }
    }

    /// Whether `other` asks for the same thing from the same writer.
    fn same(&self, approval: &Approval, asked_by: &str) -> bool {
        self.asked_by == asked_by && self.approval() == *approval
    }
}

fn failed(error: impl std::fmt::Display) -> Refusal {
    // The detail stays out of the answer: it names tables and columns.
    let _ = error;
    Refusal::new(
        500,
        "storage",
        "The organization's source requests could not be read.",
    )
}

fn request_of(row: &sqlx::postgres::PgRow) -> Result<SourceRequest, Refusal> {
    let writer: String = row.try_get("writer").map_err(failed)?;
    Ok(SourceRequest {
        id: row.try_get("id").map_err(failed)?,
        name: row.try_get("name").map_err(failed)?,
        scopes: row.try_get("scopes").map_err(failed)?,
        kinds: row.try_get("kinds").map_err(failed)?,
        writer: Writer::parse(&writer).ok_or_else(|| failed("an unknown writer"))?,
        repository: row.try_get("repository").map_err(failed)?,
        workflow: row.try_get("workflow").map_err(failed)?,
        environment: row.try_get("environment").map_err(failed)?,
        hourly: row.try_get("hourly").map_err(failed)?,
        daily: row.try_get("daily").map_err(failed)?,
        asked_by: row.try_get("asked_by").map_err(failed)?,
        asked_at: row.try_get("asked_at").map_err(failed)?,
        expires_at: row.try_get("expires_at").map_err(failed)?,
        state: row.try_get("state").map_err(failed)?,
        replaces: replaced_of(row)?,
    })
}

/// The writer a request would replace, where it asked to replace one.
fn replaced_of(row: &sqlx::postgres::PgRow) -> Result<Option<Replaced>, Refusal> {
    let Some(writer) = row
        .try_get::<Option<String>, _>("replaces_writer")
        .map_err(failed)?
    else {
        return Ok(None);
    };
    Ok(Some(Replaced {
        writer: Writer::parse(&writer).ok_or_else(|| failed("an unknown writer"))?,
        repository: row.try_get("replaces_repository").map_err(failed)?,
        workflow: row.try_get("replaces_workflow").map_err(failed)?,
        environment: row.try_get("replaces_environment").map_err(failed)?,
    }))
}

/// The writer and pins `name`'s grant has now, in `tx`, or `None` for a
/// source not approved. Read for update, so a decision sees the grant it
/// changes.
async fn current(
    tx: &mut sqlx::Transaction<'static, sqlx::Postgres>,
    name: &str,
) -> Result<Option<crate::sources::Grant>, Refusal> {
    let row = sqlx::query("SELECT * FROM source_grants WHERE name = $1 FOR UPDATE")
        .bind(name)
        .fetch_optional(&mut **tx)
        .await
        .map_err(failed)?;
    row.as_ref().map(crate::sources::grant_of).transpose()
}

/// Whether `approval` names the writer and pins `grant` has already.
fn same_writer(grant: &crate::sources::Grant, approval: &Approval) -> bool {
    grant.writer == approval.writer
        && grant.repository == approval.repository
        && grant.workflow == approval.workflow
        && grant.environment == approval.environment
}

/// The writer and pins `grant` has, as a request to replace them keeps them.
fn replaced_by(grant: &crate::sources::Grant) -> Replaced {
    Replaced {
        writer: grant.writer,
        repository: grant.repository.clone(),
        workflow: grant.workflow.clone(),
        environment: grant.environment.clone(),
    }
}

/// Closes every open request past its expiry, so its name can be asked
/// again.
async fn expire(
    tx: &mut sqlx::Transaction<'static, sqlx::Postgres>,
    now: DateTime<Utc>,
) -> Result<(), Refusal> {
    sqlx::query(
        "UPDATE source_requests SET state = 'expired' WHERE state = 'open' AND expires_at <= $1",
    )
    .bind(now)
    .execute(&mut **tx)
    .await
    .map_err(failed)?;
    Ok(())
}

/// Refuses a run's request past its caps: a name its asker was declined for
/// in the last [`EXPIRY`], [`PER_ASKER`] open from one asker, or [`OPEN`]
/// open from every run. An owner's or admin's own request takes none of
/// them, so runs anywhere cannot keep the organization's own from asking.
async fn within_caps(
    tx: &mut sqlx::Transaction<'static, sqlx::Postgres>,
    name: &str,
    asked_by: &str,
    now: DateTime<Utc>,
) -> Result<(), Refusal> {
    let declined: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM source_requests
             WHERE name = $1 AND asked_by = $2 AND state = 'declined' AND decided_at > $3)",
    )
    .bind(name)
    .bind(asked_by)
    .bind(now - EXPIRY)
    .fetch_one(&mut **tx)
    .await
    .map_err(failed)?;
    if declined {
        return Err(Refusal::new(
            409,
            "declined",
            "This source's request was declined: it can ask again seven days after.",
        ));
    }
    let (mine, runs): (i64, i64) = sqlx::query_as(
        "SELECT COUNT(*) FILTER (WHERE asked_by = $1), COUNT(*)
             FROM source_requests WHERE state = 'open' AND writer IN ('github', 'vercel')",
    )
    .bind(asked_by)
    .fetch_one(&mut **tx)
    .await
    .map_err(failed)?;
    if mine >= PER_ASKER || runs >= OPEN {
        return Err(Refusal::new(
            429,
            "too_many",
            "Too many source requests wait for an owner or admin: ask again later.",
        ));
    }
    Ok(())
}

/// Records a request for `name`, as `approval` says, from `asked_by`. The
/// same request asked again by the same writer is the one already open, and
/// the answer says it is not new.
///
/// # Errors
///
/// `409 approved` for a source already approved for this writer, or asked
/// for by a person's sign-in, `409 asked` for one with
/// another open request, and for a run's request `409 declined` and `429
/// too_many` (`within_caps`), or a refusal where the table cannot be written.
pub async fn ask(
    held: &Database,
    name: &str,
    approval: &Approval,
    asked_by: &str,
) -> Result<(SourceRequest, bool), Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    // One ask at a time in the organization, so the caps hold under
    // parallel asks.
    sqlx::query("LOCK TABLE source_requests IN SHARE ROW EXCLUSIVE MODE")
        .execute(&mut *tx)
        .await
        .map_err(failed)?;
    let now = Utc::now();
    expire(&mut tx, now).await?;
    // An approved source takes a run's request to change its writer, and
    // nothing else: a person changes a source on its own page.
    let grant = current(&mut tx, name).await?;
    if let Some(grant) = &grant {
        if same_writer(grant, approval) || matches!(approval.writer, Writer::Owner) {
            return Err(Refusal::new(
                409,
                "approved",
                "This source is approved already.",
            ));
        }
    }
    let replaces = grant.as_ref().map(replaced_by);
    let open = sqlx::query("SELECT * FROM source_requests WHERE name = $1 AND state = 'open'")
        .bind(name)
        .fetch_optional(&mut *tx)
        .await
        .map_err(failed)?;
    if let Some(open) = open.as_ref().map(request_of).transpose()? {
        tx.commit().await.map_err(failed)?;
        return if open.same(approval, asked_by) {
            Ok((open, false))
        } else {
            Err(Refusal::new(
                409,
                "asked",
                "Another request for this source waits for an owner or admin.",
            ))
        };
    }
    if matches!(approval.writer, Writer::Github | Writer::Vercel) {
        within_caps(&mut tx, name, asked_by, now).await?;
    }
    let row = sqlx::query(
        "INSERT INTO source_requests
             (id, name, scopes, kinds, writer, repository, workflow, environment,
              hourly, daily, asked_by, asked_at, expires_at, replaces_writer,
              replaces_repository, replaces_workflow, replaces_environment)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
         RETURNING *",
    )
    .bind(Uuid::now_v7())
    .bind(name)
    .bind(&approval.scopes)
    .bind(&approval.kinds)
    .bind(approval.writer.as_str())
    .bind(&approval.repository)
    .bind(&approval.workflow)
    .bind(&approval.environment)
    .bind(approval.hourly)
    .bind(approval.daily)
    .bind(asked_by)
    .bind(now)
    .bind(now + EXPIRY)
    .bind(replaces.as_ref().map(|one| one.writer.as_str()))
    .bind(replaces.as_ref().and_then(|one| one.repository.clone()))
    .bind(replaces.as_ref().and_then(|one| one.workflow.clone()))
    .bind(replaces.as_ref().and_then(|one| one.environment.clone()))
    .fetch_one(&mut *tx)
    .await
    .map_err(failed)?;
    let made = request_of(&row)?;
    tx.commit().await.map_err(failed)?;
    Ok((made, true))
}

/// Every request that waits, oldest first.
///
/// # Errors
///
/// A refusal where the table cannot be read.
pub async fn open(held: &Database) -> Result<Vec<SourceRequest>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let rows = sqlx::query(
        "SELECT * FROM source_requests WHERE state = 'open' AND expires_at > $1 ORDER BY asked_at",
    )
    .bind(Utc::now())
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    rows.iter().map(request_of).collect()
}

/// Approves or declines the open request `id`, for `by`: approving writes its
/// grant in the same transaction, and is refused where the name has a grant
/// already.
///
/// # Errors
///
/// `404 not_found` for a request that does not wait, decided or expired,
/// `409 approved` for a person's request whose source was approved since, or
/// for one whose source has its writer already, or a refusal where the
/// tables cannot be written.
pub async fn decide(
    held: &Database,
    id: Uuid,
    approve: bool,
    by: &str,
) -> Result<SourceRequest, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let now = Utc::now();
    // The source's grant is locked before the request, in the order a grant
    // written by hand locks them, so the two never wait on each other.
    let name: Option<String> = sqlx::query_scalar("SELECT name FROM source_requests WHERE id = $1")
        .bind(id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(failed)?;
    let name = name.ok_or_else(|| Refusal::not_found("No such request waits."))?;
    let grant = current(&mut tx, &name).await?;
    let row = sqlx::query(
        "UPDATE source_requests SET state = $2, decided_by = $3, decided_at = $4
             WHERE id = $1 AND state = 'open' AND expires_at > $4
             RETURNING *",
    )
    .bind(id)
    .bind(if approve { "approved" } else { "declined" })
    .bind(by)
    .bind(now)
    .fetch_optional(&mut *tx)
    .await
    .map_err(failed)?
    .ok_or_else(|| Refusal::not_found("No such request waits."))?;
    let decided = request_of(&row)?;
    if approve {
        let asked = decided.approval();
        let approval = match (&decided.replaces, grant) {
            (None, None) => asked,
            // A request to replace a writer approves only the writer it
            // showed: a source changed, removed or approved since closes it.
            (Some(replaces), Some(grant)) if replaced_by(&grant) == *replaces => Approval {
                scopes: grant.scopes,
                kinds: grant.kinds,
                writer: asked.writer,
                repository: asked.repository,
                workflow: asked.workflow,
                environment: asked.environment,
                hourly: Some(grant.hourly),
                daily: Some(grant.daily),
                paused: grant.paused,
                acknowledge: false,
            },
            _ => {
                sqlx::query("UPDATE source_requests SET state = 'superseded' WHERE id = $1")
                    .bind(id)
                    .execute(&mut *tx)
                    .await
                    .map_err(failed)?;
                tx.commit().await.map_err(failed)?;
                return Err(Refusal::new(
                    409,
                    "approved",
                    "This source changed since the request asked: its own page changes it.",
                ));
            }
        };
        crate::sources::write_grant(&mut tx, &decided.name, &approval, by, now).await?;
    }
    tx.commit().await.map_err(failed)?;
    Ok(decided)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_requests_body_names_no_pins() {
        let organization = Uuid::now_v7();
        let asked = |extra: &str| {
            serde_json::from_str::<Asked>(&format!(
                r#"{{"organization":"{organization}","source":"fusion-work","via":"github","scopes":["helix"],"kinds":["pr"]{extra}}}"#
            ))
        };
        assert!(asked("").is_ok());
        for pin in [
            r#","repository":"123""#,
            r#","workflow":"a/b/.github/workflows/c.yml""#,
            r#","environment":"memory-feed""#,
            r#","writer":"github""#,
        ] {
            assert!(asked(pin).is_err(), "{pin} is refused");
        }
    }
}
