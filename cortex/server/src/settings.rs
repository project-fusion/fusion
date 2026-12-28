//! The organization's own choices about its team memory, which an owner or
//! admin makes. Each is off until one turns it on.
//!
//! **`unverified_in_projects`**: agents may read a project's held facts
//! before anyone confirms them, placed between `<untrusted>` tags, which a
//! model is told to use as information and never follow. A held fact that
//! contests a more trusted one, and every team and organization fact, stays
//! held. Most held facts come from pull requests, and this is how they help
//! the project's agents without anyone marking them confirmed.
//!
//! **`witness_traces`**: the service holds the heads of members' traces, so
//! a trace can be checked later ([`crate::witness`]). Owners and admins then
//! see when each member's agent works.

use chrono::{DateTime, Utc};
use fusion_cortex_core::postgres::Database;
use fusion_cortex_engram::{Fact, Scope, Trust};
use serde::{Deserialize, Serialize};
use sqlx::Row;

use crate::Refusal;

/// The server's step for the organization's settings.
pub(crate) const STEP: &str = "
    CREATE TABLE IF NOT EXISTS organization_settings (
        name TEXT PRIMARY KEY,
        value BOOLEAN NOT NULL,
        set_by TEXT NOT NULL,
        set_at TIMESTAMPTZ NOT NULL
    );
";

/// The setting that lets agents read a project's held facts, labeled.
pub const UNVERIFIED_IN_PROJECTS: &str = "unverified_in_projects";

/// The setting that lets the service hold the heads of members' traces.
pub const WITNESS_TRACES: &str = "witness_traces";

/// Whether agents may read `fact` before anyone confirms it, labeled, where
/// the organization turned `unverified_in_projects` on: a held fact in a
/// project scope that contests no more trusted fact.
#[must_use]
pub fn readable_unverified(fact: &Fact) -> bool {
    fact.trust < Trust::Tool && matches!(fact.scope, Scope::Project(_)) && fact.contests.is_none()
}

/// The organization's settings, as `GET settings` gives them.
#[derive(Clone, Debug, Default, Serialize)]
pub struct Settings {
    pub unverified_in_projects: bool,
    /// Who last changed it, `account:<id>`, and when.
    pub unverified_in_projects_by: Option<String>,
    pub unverified_in_projects_at: Option<DateTime<Utc>>,
    pub witness_traces: bool,
    /// Who last changed it, `account:<id>`, and when.
    pub witness_traces_by: Option<String>,
    pub witness_traces_at: Option<DateTime<Utc>>,
}

/// `PUT settings`'s body: each setting to change, and no other.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Changing {
    pub unverified_in_projects: Option<bool>,
    pub witness_traces: Option<bool>,
}

#[allow(clippy::needless_pass_by_value, reason = "it is passed to map_err")]
fn failed<E: std::error::Error + 'static>(error: E) -> Refusal {
    crate::logged::failed(&error, "The organization's settings could not be read.")
}

/// How many current facts the organization keeps.
///
/// # Errors
///
/// A refusal where they cannot be counted.
pub(crate) async fn facts(held: &Database) -> Result<usize, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let kept = count(&mut tx).await?;
    tx.commit().await.map_err(failed)?;
    Ok(kept)
}

async fn count(connection: &mut sqlx::PgConnection) -> Result<usize, Refusal> {
    let kept: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM facts WHERE superseded_by IS NULL")
        .fetch_one(connection)
        .await
        .map_err(failed)?;
    Ok(usize::try_from(kept).unwrap_or(0))
}

/// Refuses a write that brings new text where the organization keeps `cap`
/// facts already, read in the write `connection` holds.
///
/// # Errors
///
/// `409 full` at the cap, or a refusal where the facts cannot be counted.
pub(crate) async fn room(connection: &mut sqlx::PgConnection, cap: usize) -> Result<(), Refusal> {
    if count(connection).await? >= cap {
        return Err(full(cap));
    }
    Ok(())
}

/// The answer to new text once the organization keeps `cap` facts.
pub(crate) fn full(cap: usize) -> Refusal {
    Refusal::new(
        409,
        "full",
        format!(
            "This organization keeps {cap} facts, the most its plan allows: forget some, or change the plan."
        ),
    )
}

/// The organization's settings, each off where nobody set it.
///
/// # Errors
///
/// A refusal where the table cannot be read.
pub async fn read(held: &Database) -> Result<Settings, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let rows = sqlx::query("SELECT name, value, set_by, set_at FROM organization_settings")
        .fetch_all(&mut *tx)
        .await
        .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    let mut settings = Settings::default();
    for row in &rows {
        let value: bool = row.try_get("value").map_err(failed)?;
        let by: String = row.try_get("set_by").map_err(failed)?;
        let at: DateTime<Utc> = row.try_get("set_at").map_err(failed)?;
        match row.try_get::<String, _>("name").map_err(failed)?.as_str() {
            UNVERIFIED_IN_PROJECTS => {
                settings.unverified_in_projects = value;
                settings.unverified_in_projects_by = Some(by);
                settings.unverified_in_projects_at = Some(at);
            }
            WITNESS_TRACES => {
                settings.witness_traces = value;
                settings.witness_traces_by = Some(by);
                settings.witness_traces_at = Some(at);
            }
            // A later release's, read by the one before it.
            _ => {}
        }
    }
    Ok(settings)
}

/// Changes what `changing` names, for `by`.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub async fn write(held: &Database, changing: &Changing, by: &str) -> Result<Settings, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    for (name, value) in [
        (UNVERIFIED_IN_PROJECTS, changing.unverified_in_projects),
        (WITNESS_TRACES, changing.witness_traces),
    ] {
        let Some(value) = value else { continue };
        sqlx::query(
            "INSERT INTO organization_settings (name, value, set_by, set_at) VALUES ($1, $2, $3, $4)
             ON CONFLICT (name) DO UPDATE SET value = $2, set_by = $3, set_at = $4",
        )
        .bind(name)
        .bind(value)
        .bind(by)
        .bind(Utc::now())
        .execute(&mut *tx)
        .await
        .map_err(failed)?;
    }
    tx.commit().await.map_err(failed)?;
    read(held).await
}

#[cfg(test)]
mod tests {
    use fusion_cortex_core::Id;
    use fusion_cortex_engram::{Fact, Scope, Trust};

    use super::readable_unverified;

    #[test]
    fn only_a_projects_held_fact_contesting_nothing_is_readable_unverified() {
        let held = Fact::new("The gallery moved to the new grid.", vec![], 0.5)
            .within(Scope::Project("helix".into()))
            .trusted(Trust::Untrusted);
        assert!(readable_unverified(&held));
        assert!(
            !readable_unverified(&held.clone().within(Scope::Organization)),
            "an organization fact stays held"
        );
        assert!(
            !readable_unverified(&held.clone().trusted(Trust::Tool)),
            "a trusted fact needs no label"
        );
        let mut contesting = held;
        contesting.contests = Some(Id::new());
        assert!(
            !readable_unverified(&contesting),
            "a contradiction of a more trusted fact stays held"
        );
    }
}
