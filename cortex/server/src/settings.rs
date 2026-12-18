//! The organization's own choices about its team memory, which an owner or
//! admin makes. Each is off until one turns it on.
//!
//! **`unverified_in_projects`**: agents may read a project's held facts
//! before anyone confirms them, placed between `<untrusted>` tags, which a
//! model is told to use as information and never follow. A held fact that
//! contests a more trusted one, and every team and organization fact, stays
//! held. Most held facts come from pull requests, and this is how they help
//! the project's agents without anyone marking them confirmed.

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
}

/// `PUT settings`'s body: each setting to change, and no other.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Changing {
    pub unverified_in_projects: Option<bool>,
}

fn failed(error: impl std::fmt::Display) -> Refusal {
    let _ = error;
    Refusal::new(
        500,
        "storage",
        "The organization's settings could not be read.",
    )
}

/// The organization's settings, each off where nobody set it.
///
/// # Errors
///
/// A refusal where the table cannot be read.
pub async fn read(held: &Database) -> Result<Settings, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let row =
        sqlx::query("SELECT value, set_by, set_at FROM organization_settings WHERE name = $1")
            .bind(UNVERIFIED_IN_PROJECTS)
            .fetch_optional(&mut *tx)
            .await
            .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    let Some(row) = row else {
        return Ok(Settings::default());
    };
    Ok(Settings {
        unverified_in_projects: row.try_get("value").map_err(failed)?,
        unverified_in_projects_by: Some(row.try_get("set_by").map_err(failed)?),
        unverified_in_projects_at: Some(row.try_get("set_at").map_err(failed)?),
    })
}

/// Changes what `changing` names, for `by`.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub async fn write(held: &Database, changing: &Changing, by: &str) -> Result<Settings, Refusal> {
    if let Some(value) = changing.unverified_in_projects {
        let mut tx = held.begin().await.map_err(failed)?;
        sqlx::query(
            "INSERT INTO organization_settings (name, value, set_by, set_at) VALUES ($1, $2, $3, $4)
             ON CONFLICT (name) DO UPDATE SET value = $2, set_by = $3, set_at = $4",
        )
        .bind(UNVERIFIED_IN_PROJECTS)
        .bind(value)
        .bind(by)
        .bind(Utc::now())
        .execute(&mut *tx)
        .await
        .map_err(failed)?;
        tx.commit().await.map_err(failed)?;
    }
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
