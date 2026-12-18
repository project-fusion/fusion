//! Trust policies: a source's items of one kind, whose words are a person's
//! own, raised to [`Trust::Tool`] as their facts are drawn, so agents are
//! given them before anyone reviews them.
//!
//! **A policy is recorded as a policy, never as a person's confirmation.**
//! The service raises the item's episode with `set_trust`, and a row in
//! `policy_trusted` names the source, the kind, who turned the policy on and
//! when. No `person` episode is written, so `why` tells a policy's trust
//! from a person's judgment, and a person's own confirmation stays a
//! separate, stronger act.
//!
//! **Turning it off holds the facts again.** Each pass the worker lowers
//! every episode a policy raised back to [`Trust::Untrusted`] once the
//! policy no longer stands: turned off, the source paused or approved with
//! anything else, the person who turned it on no longer an owner or admin,
//! or a policy turned on again since. `set_trust` recomputes each fact, so
//! one a person confirmed stays confirmed.
//!
//! **What a policy can trust.** The unit is the provenance of the words,
//! not a label a sender chooses:
//!
//! - only kinds in [`TRUSTABLE`]: a decision's answer, sent as its own item,
//!   which is the owner's words; the question and context around it are an
//!   agent's, and are sent as another kind;
//! - only from a source approved for that one kind alone, so a sender cannot
//!   label another kind's text as it;
//! - only from a source a GitHub workflow writes. A source a person's
//!   sign-in writes is refused: its writer token is minted from a terminal,
//!   which an agent can drive. Once decisions are saved by the workbench's
//!   own server, authorship it attests is the unit.
//!
//! **What stays held, whatever the policy says.** An item's episode is
//! raised only when every fact drawn from it passes, or none is:
//!
//! - every episode under the fact was read apart in that pass
//!   (`Options::apart`), in a batch of trustable items shown only facts at
//!   [`Trust::Workspace`] or above, so no other words reach it: the model
//!   chooses which episodes a fact cites;
//! - it contests no fact the organization trusts more;
//! - it is in a project the source is approved for;
//! - it names nothing in [`ALWAYS_HELD`]: legal standing, money, people,
//!   clients, security;
//! - the organization's policies raised fewer than [`DAILY`] facts in the
//!   last day.
//!
//! **Forget stops a policy that is wrong.** Forgetting a fact a policy
//! trusted forgets the item it rests on, and once more than one in ten of a
//! source's policy-trusted items in a week are forgotten, the service turns
//! the policy off, which holds the rest again.

use std::{
    collections::{HashMap, HashSet},
    sync::LazyLock,
};

use chrono::{DateTime, Duration, Utc};
use fusion_cortex_core::{postgres::Database, Id};
use fusion_cortex_engram::{
    store::{Postgres, Store},
    Scope, Trust,
};
use regex::Regex;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use uuid::Uuid;

use crate::{sources, Authorizer, Refusal};

/// The server's step for trust policies, after the source requests'.
pub(crate) const STEP: &str = "
    ALTER TABLE source_grants ADD COLUMN IF NOT EXISTS trusted_kinds TEXT[] NOT NULL DEFAULT '{}';
    ALTER TABLE source_grants ADD COLUMN IF NOT EXISTS trusted_by TEXT;
    ALTER TABLE source_grants ADD COLUMN IF NOT EXISTS trusted_at TIMESTAMPTZ;
    ALTER TABLE source_grants ADD COLUMN IF NOT EXISTS trust_stopped TEXT;
    ALTER TABLE source_items ADD COLUMN IF NOT EXISTS kind TEXT;
    CREATE INDEX IF NOT EXISTS source_items_by_episode ON source_items (episode);
    CREATE TABLE IF NOT EXISTS policy_trusted (
        episode UUID PRIMARY KEY,
        source TEXT NOT NULL,
        key TEXT NOT NULL,
        kind TEXT NOT NULL,
        enabled_by TEXT NOT NULL,
        enabled_at TIMESTAMPTZ NOT NULL,
        raised_at TIMESTAMPTZ NOT NULL,
        facts UUID[] NOT NULL,
        reheld_at TIMESTAMPTZ,
        reheld_why TEXT,
        forgotten_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS policy_trusted_by_time ON policy_trusted (raised_at);
    ALTER TABLE policy_trusted ADD COLUMN IF NOT EXISTS key TEXT NOT NULL DEFAULT '';
    CREATE INDEX IF NOT EXISTS policy_trusted_by_key ON policy_trusted (source, key);
    CREATE TABLE IF NOT EXISTS trust_keys (
        source TEXT NOT NULL,
        key TEXT NOT NULL,
        episode UUID NOT NULL,
        PRIMARY KEY (source, key)
    );
";

/// Every key a source wrote before its first text was recorded, whatever its
/// kind (an item kept before items had a kind has none), is given an unknown
/// first (the nil episode), so a policy never trusts what it holds or what is
/// sent under it later: that may be an edit or a resend, and nothing says
/// which was sent first. A one-time step; a record is never cleared, so a
/// key removed and sent again keeps it, and later writes record their own
/// first (`keep`).
pub const FIRST_SENT_STEP: &str = "
    INSERT INTO trust_keys (source, key, episode)
    SELECT source, key, '00000000-0000-0000-0000-000000000000'::uuid FROM source_items
    ON CONFLICT (source, key) DO NOTHING;
";

/// The kinds of item a policy can trust: a decision's answer, sent as its
/// own item, the owner's words alone.
pub const TRUSTABLE: &[&str] = &["answer"];

/// The most facts an organization's policies raise in a day. Past it, the
/// rest wait for review: a writer that went wrong writes this many at most.
pub const DAILY: usize = 30;

/// How far back the "trusted today" list reads.
pub const RECENT: Duration = Duration::hours(24);

/// How far back the share of forgotten items that stops a policy is read.
pub const FORGET_WINDOW: Duration = Duration::days(7);

/// Claims no policy trusts, whatever the source: legal standing and
/// signatures, money, people, client commitments and security. A model can
/// state a claim the sender's own keyword check never saw, so the facts it
/// draws are read again here. Erring toward holding is the point.
pub static ALWAYS_HELD: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?ix)
        \b(
          legal | lawyers? | attorneys? | counsel | lawsuits? | courts? | litigat\w* | llc | gdpr | dpa
        | contracts? | contractual | agreements? | addend\w* | nda | terms | licen[cs]\w* | sign(ed|s|ing|atures?)?
        | complian\w* | money | prices? | pricing | paid | pay | pays | paying | payments? | invoices? | refunds?
        | revenue | budgets? | costs? | fees? | salary | salaries | payroll | tax\w* | banks? | banking | stripe
        | billing | dollars? | hire[sd]? | hiring | fired | firing | employees? | contractors? | staff
        | wife | husband | family | clients? | customers? | hollymont | blocnav | commitments? | committed
        | promised? | promises | deadlines? | secur\w* | passwords? | secrets? | tokens? | credentials?
        | keys? | vulnerab\w* | breach\w* | cve | exploits? | permissions? | access
        )\b
        | [$€£¥]
        ",
    )
    .expect("the always-held pattern compiles")
});

/// Whether no policy may trust a fact that says `content`.
#[must_use]
pub fn always_held(content: &str) -> bool {
    ALWAYS_HELD.is_match(content)
}

/// `PUT sources/{name}/trusted`'s body: the kinds to trust, none to turn it off.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Trusting {
    pub kinds: Vec<String>,
}

fn failed(error: impl std::fmt::Display) -> Refusal {
    let _ = error;
    Refusal::new(
        500,
        "storage",
        "The organization's trust policies could not be read.",
    )
}

fn refused(line: &str) -> Refusal {
    Refusal::new(400, "bad_request", line)
}

/// Whether `grant` stands as a policy for its items of `kind`.
fn stands(grant: &sources::Grant, kind: &str) -> bool {
    grant.writer == sources::Writer::Github
        && !grant.paused
        && !grant.workflow_changed
        && TRUSTABLE.contains(&kind)
        && grant.trusted_kinds.iter().any(|one| one == kind)
        && grant.kinds.len() == 1
        && grant.kinds[0] == kind
        && grant.trusted_by.is_some()
        && grant.trusted_at.is_some()
}

/// Turns `name`'s policy on for `kinds`, for `by`, or off for none. The
/// source must be one a GitHub workflow writes, approved for exactly the
/// one kind, and that kind one of [`TRUSTABLE`]. The policy is written only
/// over the approval read here, so a change to it in between refuses this.
///
/// # Errors
///
/// `400 bad_request` for a source or kind a policy cannot trust, `404
/// not_found` for no such source, `409 conflict` where the approval changed,
/// or a refusal where the table cannot be written.
pub async fn set(
    held: &Database,
    name: &str,
    trusting: &Trusting,
    by: &str,
) -> Result<sources::Grant, Refusal> {
    let grant = sources::grant(held, name)
        .await?
        .ok_or_else(|| Refusal::not_found("No such source."))?;
    let mut kinds: Vec<String> = trusting.kinds.clone();
    kinds.sort();
    kinds.dedup();
    if !kinds.is_empty() {
        if grant.writer != sources::Writer::Github {
            return Err(refused(
                "A source a person's sign-in writes cannot be trusted: an agent in their terminal can write as it.",
            ));
        }
        if kinds.len() != 1 || !TRUSTABLE.contains(&kinds[0].as_str()) {
            return Err(refused(
                "Only a decision's answer, the owner's own words, can be trusted.",
            ));
        }
        if grant.kinds != kinds {
            return Err(refused(
                "A trusted source is approved for that one kind alone: approve another source for its other kinds.",
            ));
        }
    }
    let on = !kinds.is_empty();
    let mut tx = held.begin().await.map_err(failed)?;
    let written = sqlx::query(
        "UPDATE source_grants SET trusted_kinds = $2, trusted_by = $3, trusted_at = $4,
             trust_stopped = CASE WHEN $5 THEN NULL ELSE trust_stopped END
         WHERE name = $1 AND kinds = $6 AND scopes = $7 AND writer = $8
           AND repository IS NOT DISTINCT FROM $9 AND workflow IS NOT DISTINCT FROM $10
           AND environment IS NOT DISTINCT FROM $11",
    )
    .bind(name)
    .bind(&kinds)
    .bind(on.then_some(by))
    .bind(on.then(Utc::now))
    .bind(on)
    .bind(&grant.kinds)
    .bind(&grant.scopes)
    .bind(grant.writer.as_str())
    .bind(&grant.repository)
    .bind(&grant.workflow)
    .bind(&grant.environment)
    .execute(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    if written.rows_affected() == 0 {
        return Err(Refusal::new(
            409,
            "conflict",
            "The source's approval changed while the policy was set. Read it again.",
        ));
    }
    sources::grant(held, name)
        .await?
        .ok_or_else(|| Refusal::not_found("No such source."))
}

/// The source item an episode is, or none for an episode no source wrote.
struct Item {
    source: String,
    key: String,
    kind: Option<String>,
    /// Whether it is the first text ever written under its key: not an
    /// edit, nor a removal sent again.
    first: bool,
    /// Whether a person, not an agent, is named as its author.
    by_a_person: bool,
}

async fn item_of(held: &Database, episode: Id) -> Result<Option<Item>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let row = sqlx::query(
        "SELECT source, key, kind,
                COALESCE((SELECT t.episode = source_items.episode FROM trust_keys t
                          WHERE t.source = source_items.source AND t.key = source_items.key), FALSE) AS first,
                (principal LIKE 'person:%' OR principal LIKE 'account:%') AS by_a_person
         FROM source_items WHERE episode = $1",
    )
    .bind(episode.0)
    .fetch_optional(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    row.map(|row| -> Result<_, Refusal> {
        Ok(Item {
            source: row.try_get("source").map_err(failed)?,
            key: row.try_get("key").map_err(failed)?,
            kind: row.try_get("kind").map_err(failed)?,
            first: row.try_get("first").map_err(failed)?,
            by_a_person: row.try_get("by_a_person").map_err(failed)?,
        })
    })
    .transpose()
}

/// Of `episodes`, those that are a source's items of a kind a policy can
/// trust, to be consolidated apart. Where the table cannot be read, none,
/// and nothing is raised, since nothing was read apart.
pub async fn apart(held: &Database, episodes: &[Id]) -> HashSet<Id> {
    let ids: Vec<Uuid> = episodes.iter().map(|id| id.0).collect();
    let kinds: Vec<String> = TRUSTABLE.iter().map(|kind| (*kind).to_owned()).collect();
    let read = async {
        let mut tx = held.begin().await.ok()?;
        let rows: Vec<Uuid> = sqlx::query_scalar(
            "SELECT episode FROM source_items WHERE episode = ANY($1) AND kind = ANY($2)",
        )
        .bind(&ids)
        .bind(&kinds)
        .fetch_all(&mut *tx)
        .await
        .ok()?;
        tx.commit().await.ok()?;
        Some(rows)
    };
    read.await.unwrap_or_default().into_iter().map(Id).collect()
}

/// The facts drawn from `episode`, where a policy may raise it: each one's
/// every episode read apart in this pass, contesting nothing, in an approved
/// project, and saying nothing always held. None where any fails.
async fn clean_facts(
    store: &Postgres,
    grant: &sources::Grant,
    episode: Id,
    apart: &HashSet<Id>,
) -> Option<Vec<Id>> {
    let mut clean = Vec::new();
    for fact in store.derived_from(&[episode]).await.ok()? {
        // Every fact on the episode is raised with it, a replaced one too,
        // which a later change could bring back: each must pass.
        let found = store.fact(fact).await.ok()??;
        let in_scope = matches!(&found.scope, Scope::Project(name) if grant.scopes.contains(name));
        let read_apart = found
            .derived_from
            .iter()
            .chain(found.reinforced_by.iter())
            .all(|one| apart.contains(one));
        if !in_scope || !read_apart || found.contests.is_some() || always_held(&found.content) {
            return None;
        }
        if found.superseded_by.is_none() {
            clean.push(fact);
        }
    }
    (!clean.is_empty()).then_some(clean)
}

/// Raises each of `consolidated` that a standing policy trusts, read apart
/// in this pass (`apart`), and records it. Returns the episodes raised.
/// Anything that cannot be decided now stays held.
#[allow(clippy::implicit_hasher)]
pub async fn raise(
    held: &Database,
    store: &Postgres,
    authorizer: &dyn Authorizer,
    organization: Uuid,
    consolidated: &[Id],
    apart: &HashSet<Id>,
) -> Vec<Id> {
    let mut raised = Vec::new();
    let mut roles: HashMap<String, Option<bool>> = HashMap::new();
    for &episode in consolidated.iter().filter(|one| apart.contains(one)) {
        let Ok(Some(item)) = item_of(held, episode).await else {
            continue;
        };
        // An answer is trusted once, as first sent, and only one a person
        // is named as writing: an edited or resent one, or an agent's, waits.
        // **The name is the writer's word, not proof** (T8): the source's
        // pinned writer, its repository and workflow, is what is trusted to
        // say who wrote an answer, until the workbench attests authors.
        let (Some(kind), true, true) = (item.kind.clone(), item.first, item.by_a_person) else {
            continue;
        };
        let name = item.source.clone();
        let Ok(Some(grant)) = sources::grant(held, &name).await else {
            continue;
        };
        if !stands(&grant, &kind) {
            continue;
        }
        let (Some(by), Some(at)) = (grant.trusted_by.clone(), grant.trusted_at) else {
            continue;
        };
        if decides(authorizer, organization, &by, &mut roles).await != Some(true) {
            continue;
        }
        let Some(facts) = clean_facts(store, &grant, episode, apart).await else {
            continue;
        };
        let ids: Vec<Uuid> = facts.iter().map(|fact| fact.0).collect();
        // The record first, then the raise: trust with no record is trust
        // nobody can see or undo, where a record with no raise lowers
        // nothing. The day's count and the record are one transaction under
        // the organization's lock, so two workers at once keep to the cap.
        let recorded = async {
            let mut tx = held.begin().await.map_err(failed)?;
            sqlx::query("SELECT pg_advisory_xact_lock(hashtext('policy_trusted:' || current_schema()))")
                .execute(&mut *tx)
                .await
                .map_err(failed)?;
            let today: i64 = sqlx::query_scalar(
                "SELECT COALESCE(SUM(cardinality(facts)), 0)::BIGINT FROM policy_trusted
                 WHERE raised_at > $1",
            )
            .bind(Utc::now() - Duration::days(1))
            .fetch_one(&mut *tx)
            .await
            .map_err(failed)?;
            if usize::try_from(today).unwrap_or(usize::MAX).saturating_add(ids.len()) > DAILY {
                tx.commit().await.map_err(failed)?;
                return Ok(false);
            }
            sqlx::query(
                "INSERT INTO policy_trusted (episode, source, kind, enabled_by, enabled_at, raised_at, facts, key)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                 ON CONFLICT (episode) DO UPDATE SET source = $2, kind = $3, enabled_by = $4,
                     enabled_at = $5, raised_at = $6, facts = $7, key = $8,
                     reheld_at = NULL, reheld_why = NULL, forgotten_at = NULL"
            )
            .bind(episode.0)
            .bind(&name)
            .bind(&kind)
            .bind(&by)
            .bind(at)
            .bind(Utc::now())
            .bind(&ids)
            .bind(&item.key)
            .execute(&mut *tx)
            .await
            .map_err(failed)?;
            tx.commit().await.map_err(failed)?;
            Ok::<bool, Refusal>(true)
        }
        .await;
        if !matches!(recorded, Ok(true)) {
            continue;
        }
        if !matches!(store.set_trust(episode, Trust::Tool).await, Ok(true)) {
            // Recorded and not raised: the record says so, and counts no more.
            let _ = reheld(held, episode.0, "it could not be raised").await;
            continue;
        }
        // Turned off or changed while this was raised: the turn-off's own
        // rehold ran before this row existed, so this one lowers it now.
        let still = sources::grant(held, &name)
            .await
            .ok()
            .flatten()
            .is_some_and(|grant| stands(&grant, &kind) && grant.trusted_at == Some(at));
        if !still {
            if store.set_trust(episode, Trust::Untrusted).await.is_ok() {
                let _ = reheld(held, episode.0, "the policy changed as it raised this").await;
            }
            continue;
        }
        raised.push(episode);
    }
    raised
}

/// Whether `by` (`account:<id>`) is an owner or admin of `organization` now,
/// asked once a pass for each: none where the platform did not answer, so an
/// outage neither raises nor lowers anything.
async fn decides(
    authorizer: &dyn Authorizer,
    organization: Uuid,
    by: &str,
    roles: &mut HashMap<String, Option<bool>>,
) -> Option<bool> {
    if let Some(known) = roles.get(by) {
        return *known;
    }
    let decides = match by.strip_prefix("account:") {
        Some(account) => match authorizer.still(account, organization).await {
            Ok(role) => Some(role.decides()),
            // Not a member, or no such account, is an answer; anything else
            // is the platform not answering.
            Err(refusal) if matches!(refusal.status, 401 | 403 | 404) => Some(false),
            Err(_) => None,
        },
        None => Some(false),
    };
    roles.insert(by.to_owned(), decides);
    decides
}

/// One episode a policy raised and still holds raised.
struct Standing {
    episode: Uuid,
    source: String,
    kind: String,
    enabled_by: String,
    enabled_at: DateTime<Utc>,
}

/// Lowers every episode a policy raised whose policy no longer stands, so
/// its facts are held again, unless a person confirmed them. With no
/// `authorizer`, only the policy itself is asked, not the person's role.
/// Returns how many were lowered. One that cannot be lowered now is tried
/// again on the next pass.
pub async fn rehold(
    held: &Database,
    store: &Postgres,
    authorizer: Option<&dyn Authorizer>,
    organization: Uuid,
) -> usize {
    let Ok(standing) = standing(held).await else {
        return 0;
    };
    let mut grants: HashMap<String, Option<sources::Grant>> = HashMap::new();
    let mut roles: HashMap<String, Option<bool>> = HashMap::new();
    let mut lowered = 0;
    for one in standing {
        if !grants.contains_key(&one.source) {
            let grant = sources::grant(held, &one.source).await.ok().flatten();
            grants.insert(one.source.clone(), grant);
        }
        let grant = grants.get(&one.source).and_then(Option::as_ref);
        let mut still = grant.is_some_and(|grant| {
            stands(grant, &one.kind)
                && grant.trusted_at == Some(one.enabled_at)
                && grant.trusted_by.as_deref() == Some(one.enabled_by.as_str())
        });
        if still {
            if let Some(authorizer) = authorizer {
                match decides(authorizer, organization, &one.enabled_by, &mut roles).await {
                    Some(answer) => still = answer,
                    // The platform did not answer: asked again next pass.
                    None => continue,
                }
            }
        }
        // An item forgotten or removed by any path is no longer raised.
        let present = match store.episode(Id(one.episode)).await {
            Ok(found) => found.is_some(),
            // The store did not answer: asked again next pass.
            Err(_) => continue,
        };
        // Gone by any path, a person's forget of the episode, its batch, its
        // principal or its source included: a forget all the same, which
        // counts toward turning the policy off, as Forget on the list does.
        if !present {
            if forgotten(held, one.episode, &one.source).await.is_ok() {
                lowered += 1;
            }
            continue;
        }
        if still {
            continue;
        }
        if store
            .set_trust(Id(one.episode), Trust::Untrusted)
            .await
            .is_err()
        {
            continue;
        }
        let why = if grant.is_none() {
            "the source was forgotten"
        } else {
            "the policy no longer stands"
        };
        if reheld(held, one.episode, why).await.is_ok() {
            lowered += 1;
        }
    }
    lowered
}

async fn standing(held: &Database) -> Result<Vec<Standing>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let rows = sqlx::query(
        "SELECT episode, source, kind, enabled_by, enabled_at FROM policy_trusted
         WHERE reheld_at IS NULL AND forgotten_at IS NULL",
    )
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    rows.iter()
        .map(|row| {
            Ok(Standing {
                episode: row.try_get("episode").map_err(failed)?,
                source: row.try_get("source").map_err(failed)?,
                kind: row.try_get("kind").map_err(failed)?,
                enabled_by: row.try_get("enabled_by").map_err(failed)?,
                enabled_at: row.try_get("enabled_at").map_err(failed)?,
            })
        })
        .collect()
}

async fn reheld(held: &Database, episode: Uuid, why: &str) -> Result<(), Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    sqlx::query("UPDATE policy_trusted SET reheld_at = $2, reheld_why = $3 WHERE episode = $1")
        .bind(episode)
        .bind(Utc::now())
        .bind(why)
        .execute(&mut *tx)
        .await
        .map_err(failed)?;
    tx.commit().await.map_err(failed)
}

/// One item a policy trusted, with the facts drawn from it, as `GET
/// policy-trusted` lists it.
#[derive(Clone, Debug, Serialize)]
pub struct PolicyTrusted {
    pub episode: Uuid,
    pub facts: Vec<Uuid>,
    pub source: String,
    pub kind: String,
    pub enabled_by: String,
    pub enabled_at: DateTime<Utc>,
    pub at: DateTime<Utc>,
}

fn listed(row: &sqlx::postgres::PgRow) -> Result<PolicyTrusted, Refusal> {
    Ok(PolicyTrusted {
        episode: row.try_get("episode").map_err(failed)?,
        facts: row.try_get("facts").map_err(failed)?,
        source: row.try_get("source").map_err(failed)?,
        kind: row.try_get("kind").map_err(failed)?,
        enabled_by: row.try_get("enabled_by").map_err(failed)?,
        enabled_at: row.try_get("enabled_at").map_err(failed)?,
        at: row.try_get("raised_at").map_err(failed)?,
    })
}

/// The items policies raised in the last [`RECENT`] and still hold raised,
/// newest first.
///
/// # Errors
///
/// A refusal where the table cannot be read.
pub async fn recent(held: &Database) -> Result<Vec<PolicyTrusted>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let rows = sqlx::query(
        "SELECT * FROM policy_trusted WHERE raised_at > $1
           AND reheld_at IS NULL AND forgotten_at IS NULL ORDER BY raised_at DESC",
    )
    .bind(Utc::now() - RECENT)
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    rows.iter().map(listed).collect()
}

/// The item a policy raised, and still holds raised, that one of `episodes`
/// is: what `why` names as a fact's voucher, and what Forget takes.
///
/// # Errors
///
/// A refusal where the table cannot be read.
pub async fn voucher(held: &Database, episodes: &[Id]) -> Result<Option<PolicyTrusted>, Refusal> {
    let ids: Vec<Uuid> = episodes.iter().map(|id| id.0).collect();
    let mut tx = held.begin().await.map_err(failed)?;
    let row = sqlx::query(
        "SELECT * FROM policy_trusted WHERE episode = ANY($1)
           AND reheld_at IS NULL AND forgotten_at IS NULL LIMIT 1",
    )
    .bind(&ids)
    .fetch_optional(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    row.as_ref().map(listed).transpose()
}

/// Records that the item `episode` a policy raised was forgotten, and turns
/// the source's policy off once more than one in ten of the items it raised
/// in [`FORGET_WINDOW`] were forgotten. Returns whether it turned it off.
///
/// # Errors
///
/// A refusal where the tables cannot be written.
pub async fn forgotten(held: &Database, episode: Uuid, source: &str) -> Result<bool, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    sqlx::query("UPDATE policy_trusted SET forgotten_at = $2 WHERE episode = $1")
        .bind(episode)
        .bind(Utc::now())
        .execute(&mut *tx)
        .await
        .map_err(failed)?;
    let row = sqlx::query(
        "SELECT COUNT(*)::BIGINT AS raised, COUNT(forgotten_at)::BIGINT AS forgotten
         FROM policy_trusted WHERE source = $1 AND raised_at > $2",
    )
    .bind(source)
    .bind(Utc::now() - FORGET_WINDOW)
    .fetch_one(&mut *tx)
    .await
    .map_err(failed)?;
    let raised: i64 = row.try_get("raised").map_err(failed)?;
    let forgotten: i64 = row.try_get("forgotten").map_err(failed)?;
    let stop = forgotten * 10 > raised;
    if stop {
        sqlx::query(
            "UPDATE source_grants SET trusted_kinds = '{}', trusted_by = NULL, trusted_at = NULL,
                 trust_stopped = $2 WHERE name = $1",
        )
        .bind(source)
        .bind(format!(
            "Turned off by the service: {forgotten} of the {raised} items it trusted in the last week were forgotten."
        ))
        .execute(&mut *tx)
        .await
        .map_err(failed)?;
    }
    tx.commit().await.map_err(failed)?;
    Ok(stop)
}

#[cfg(test)]
mod tests {
    use super::always_held;

    #[test]
    fn claims_about_law_money_people_clients_and_security_are_always_held() {
        for held in [
            "Fly.io's data processing addendum is signed.",
            "Folio costs $12 a month.",
            "The contractor starts on Monday.",
            "Hollymont's site launches on Friday.",
            "The deploy token is kept in the memory-feed environment.",
            "The customer agreed to the new terms.",
        ] {
            assert!(always_held(held), "{held}");
        }
        for trusted in [
            "The memory map follows the workspace accent.",
            "Settings pages use two columns with hairline sections.",
            "The legend leads with the organization's own facts.",
        ] {
            assert!(!always_held(trusted), "{trusted}");
        }
    }
}
