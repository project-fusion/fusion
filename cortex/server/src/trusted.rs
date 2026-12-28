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
//! - the worker finished checking each for a contest: until it has, the
//!   item waits in `policy_waiting`, for [`WAITS`] at most, and is asked
//!   about again after each pass that checks facts;
//! - it is in no open contest with a fact the organization trusts more. A
//!   contest found later holds the facts again;
//! - it is in a project the source is approved for;
//! - it names nothing in [`ALWAYS_HELD`]: legal standing, money, people,
//!   clients, security;
//! - the organization's policies raised fewer than [`DAILY`] facts in the
//!   last day.
//!
//! **Forget stops a policy that is wrong.** Forgetting a fact a policy
//! trusted forgets the item it rests on, and once more than one in ten of a
//! source's policy-trusted items in a week are forgotten, the service turns
//! the policy off, which holds the rest again. An item its source sent again
//! with other text is an edit, and counts as no forget ([`edited`]).

use std::{
    collections::{HashMap, HashSet},
    sync::LazyLock,
};

use chrono::{DateTime, Duration, Utc};
use fusion_cortex_core::{postgres::Database, Error, Id};
use fusion_cortex_engram::{
    store::{open_contests, Postgres, Store},
    Scope, Trust,
};
use regex::Regex;
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, Row};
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

/// The items a standing policy may yet raise: read apart, with a fact whose
/// contest check had not finished, or whose policy could not be asked.
/// `trusted_at` is the policy they were read under, so one turned off and on
/// again raises nothing from before.
const WAITING: &str = "
    CREATE TABLE IF NOT EXISTS policy_waiting (
        episode UUID PRIMARY KEY,
        trusted_at TIMESTAMPTZ NOT NULL,
        since TIMESTAMPTZ NOT NULL
    );
";

/// Makes the table of waiting items where a store has none, each time one is
/// opened.
///
/// **It is no step of the schema's version.** A release from before it
/// refuses a store at a version past its own, and would run correctly beside
/// this table: it never reads it, so an item that waits stays held. A store
/// this release opened can so be opened by that one, as a rollback needs.
///
/// # Errors
///
/// [`Error::Storage`] where the table cannot be made.
pub(crate) async fn prepare(held: &Database) -> fusion_cortex_core::Result<()> {
    let storage = |error: sqlx::Error| Error::Storage(error.to_string());
    let mut tx = held.begin().await?;
    let made: bool = sqlx::query_scalar("SELECT to_regclass('policy_waiting') IS NOT NULL")
        .fetch_one(&mut *tx)
        .await
        .map_err(storage)?;
    if !made {
        // Two services that open the store at once make it in turn.
        sqlx::query(
            "SELECT pg_advisory_xact_lock(hashtext('policy_waiting:' || current_schema()))",
        )
        .execute(&mut *tx)
        .await
        .map_err(storage)?;
        sqlx::raw_sql(WAITING)
            .execute(&mut *tx)
            .await
            .map_err(storage)?;
    }
    tx.commit().await.map_err(storage)
}

/// How long an item waits for its facts' contest checks before it is left
/// held for a person: a check that keeps failing is parked, and never
/// finishes by itself.
pub const WAITS: Duration = Duration::days(7);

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

#[allow(clippy::needless_pass_by_value, reason = "it is passed to map_err")]
fn failed<E: std::error::Error + 'static>(error: E) -> Refusal {
    crate::logged::failed(
        &error,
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

/// What the facts drawn from an episode say about raising it.
enum Drawn {
    /// Every one passes: the current ones.
    Clean(Vec<Id>),
    /// Every one passes but for a contest check that has not finished.
    Unchecked,
    /// One fails, or none was drawn.
    Refused,
    /// They could not be read now.
    Unread,
}

/// The facts drawn from `episode`, where a policy may raise it: each one's
/// every episode read apart, in an approved project, saying nothing always
/// held, contesting nothing and contested by nothing trusted more, and the
/// contest check of each current one finished.
async fn drawn(
    held: &Database,
    store: &Postgres,
    grant: &sources::Grant,
    episode: Id,
    apart: &HashSet<Id>,
) -> Drawn {
    let Ok(facts) = store.derived_from(&[episode]).await else {
        return Drawn::Unread;
    };
    let mut clean = Vec::new();
    for fact in facts {
        // Every fact on the episode is raised with it, a replaced one too,
        // which a later change could bring back: each must pass.
        let found = match store.fact(fact).await {
            Ok(Some(found)) => found,
            Ok(None) => return Drawn::Refused,
            Err(_) => return Drawn::Unread,
        };
        let in_scope = matches!(&found.scope, Scope::Project(name) if grant.scopes.contains(name));
        let read_apart = found
            .derived_from
            .iter()
            .chain(found.reinforced_by.iter())
            .all(|one| apart.contains(one));
        if !in_scope || !read_apart || found.contests.is_some() || always_held(&found.content) {
            return Drawn::Refused;
        }
        if found.superseded_by.is_none() {
            clean.push(fact);
        }
    }
    if clean.is_empty() {
        return Drawn::Refused;
    }
    let ids: Vec<Uuid> = clean.iter().map(|fact| fact.0).collect();
    let (Ok(checked), Ok(outranked)) = (
        crate::contests::checked(held, &ids).await,
        outranked(held, &[episode.0]).await,
    ) else {
        return Drawn::Unread;
    };
    if !outranked.is_empty() {
        return Drawn::Refused;
    }
    if ids.iter().any(|id| !checked.contains(id)) {
        return Drawn::Unchecked;
    }
    Drawn::Clean(clean)
}

/// Of `episodes`, those a current fact of which is in an open contest,
/// whichever side began it, with a current fact trusted more than
/// [`Trust::Tool`] and more than itself: what a policy may not hold raised.
/// A contest of a replaced fact is of the fact that stands in its place.
async fn outranked(held: &Database, episodes: &[Uuid]) -> Result<HashSet<Uuid>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let found = outranked_in(&mut tx, episodes).await?;
    tx.commit().await.map_err(failed)?;
    Ok(found)
}

/// As [`outranked`], in the write `connection` holds.
async fn outranked_in(
    connection: &mut PgConnection,
    episodes: &[Uuid],
) -> Result<HashSet<Uuid>, Refusal> {
    if episodes.is_empty() {
        return Ok(HashSet::new());
    }
    let open = open_contests("SELECT fact FROM sources WHERE episode = ANY($1::uuid[])");
    let found: Vec<Uuid> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "WITH levels (trust, level) AS (
             VALUES ('untrusted', 0), ('tool', 1), ('workspace', 2), ('person', 3)
         ),
         open (fact, contested) AS ({open}),
         pairs (one, other) AS (
             SELECT fact, contested FROM open UNION SELECT contested, fact FROM open
         )
         SELECT DISTINCT s.episode
         FROM sources s
         JOIN facts mine ON mine.id = s.fact AND mine.superseded_by IS NULL
         JOIN pairs ON pairs.one = mine.id
         JOIN facts other ON other.id = pairs.other AND other.superseded_by IS NULL
         JOIN levels own ON own.trust = mine.trust
         JOIN levels theirs ON theirs.trust = other.trust
         WHERE s.episode = ANY($1::uuid[]) AND theirs.level > GREATEST(own.level, 1)"
    )))
    .bind(episodes)
    .fetch_all(&mut *connection)
    .await
    .map_err(failed)?;
    Ok(found.into_iter().collect())
}

/// The items that wait, each with the time of the policy it waits under,
/// once those that waited longer than [`WAITS`] are taken out.
async fn waiting(held: &Database) -> Result<HashMap<Id, DateTime<Utc>>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let past = Utc::now() - WAITS;
    sqlx::query("DELETE FROM policy_waiting WHERE since <= $1")
        .bind(past)
        .execute(&mut *tx)
        .await
        .map_err(failed)?;
    let rows: Vec<(Uuid, DateTime<Utc>)> =
        sqlx::query_as("SELECT episode, trusted_at FROM policy_waiting ORDER BY since, episode")
            .fetch_all(&mut *tx)
            .await
            .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    Ok(rows.into_iter().map(|(one, at)| (Id(one), at)).collect())
}

/// Has `episode` wait under the policy turned on at `trusted_at`.
async fn wait(held: &Database, episode: Id, trusted_at: DateTime<Utc>) -> Result<(), Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    sqlx::query(
        "INSERT INTO policy_waiting (episode, trusted_at, since) VALUES ($1, $2, $3)
         ON CONFLICT (episode) DO NOTHING",
    )
    .bind(episode.0)
    .bind(trusted_at)
    .bind(Utc::now())
    .execute(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)
}

/// Ends the wait of each of `episodes`.
async fn waited(held: &Database, episodes: &[Uuid]) -> Result<(), Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    sqlx::query("DELETE FROM policy_waiting WHERE episode = ANY($1::uuid[])")
        .bind(episodes)
        .execute(&mut *tx)
        .await
        .map_err(failed)?;
    tx.commit().await.map_err(failed)
}

/// What asking about one episode came to.
enum Asked {
    Raised,
    /// It waits for a contest check, under the policy turned on then.
    Waits(DateTime<Utc>),
    /// It stays held, whatever a later pass finds.
    Held,
    /// It could not be decided now, under the policy turned on then where
    /// that much was read.
    Undecided(Option<DateTime<Utc>>),
}

/// Raises each of `consolidated` that a standing policy trusts, read apart
/// in this pass (`apart`), and each item that waited for a contest check
/// which has finished since, and records it. Returns the episodes raised.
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
    // Where the waiting items cannot be read, this pass's own are asked
    // about all the same.
    let waiting = waiting(held).await.unwrap_or_default();
    // An item that waits was read apart in the pass that drew its facts.
    let apart: HashSet<Id> = apart.iter().chain(waiting.keys()).copied().collect();
    let mut asked: Vec<Id> = consolidated
        .iter()
        .filter(|one| apart.contains(one))
        .copied()
        .collect();
    for one in waiting.keys() {
        if !asked.contains(one) {
            asked.push(*one);
        }
    }
    let mut raised = Vec::new();
    let mut over = Vec::new();
    let mut roles: HashMap<String, Option<bool>> = HashMap::new();
    for episode in asked {
        let under = waiting.get(&episode).copied();
        let done = raise_one(
            held,
            store,
            authorizer,
            organization,
            (episode, under),
            &apart,
            &mut roles,
        )
        .await;
        match done {
            Asked::Raised => raised.push(episode),
            // A platform or a store that did not answer decides nothing: the
            // item is asked about again, as one that waits for a check is.
            Asked::Waits(at) | Asked::Undecided(Some(at)) if under.is_none() => {
                // Not written, it is held until a person reviews it.
                let _ = wait(held, episode, at).await;
            }
            Asked::Waits(_) | Asked::Undecided(_) => continue,
            Asked::Held => {}
        }
        if under.is_some() {
            over.push(episode.0);
        }
    }
    if !over.is_empty() {
        let _ = waited(held, &over).await;
    }
    raised
}

/// Raises `episode` where a standing policy trusts it, and records it: see
/// [`raise`]. One that waited is raised only under the policy it waited
/// under.
async fn raise_one(
    held: &Database,
    store: &Postgres,
    authorizer: &dyn Authorizer,
    organization: Uuid,
    (episode, under): (Id, Option<DateTime<Utc>>),
    apart: &HashSet<Id>,
    roles: &mut HashMap<String, Option<bool>>,
) -> Asked {
    let item = match item_of(held, episode).await {
        Ok(Some(item)) => item,
        Ok(None) => return Asked::Held,
        Err(_) => return Asked::Undecided(None),
    };
    // An answer is trusted once, as first sent, and only one a person
    // is named as writing: an edited or resent one, or an agent's, waits.
    // **The name is the writer's word, not proof** (T8): the source's
    // pinned writer, its repository and workflow, is what is trusted to
    // say who wrote an answer, until the workbench attests authors.
    let (Some(kind), true, true) = (item.kind.clone(), item.first, item.by_a_person) else {
        return Asked::Held;
    };
    let name = item.source.clone();
    let grant = match sources::grant(held, &name).await {
        Ok(Some(grant)) => grant,
        Ok(None) => return Asked::Held,
        Err(_) => return Asked::Undecided(None),
    };
    if !stands(&grant, &kind) {
        return Asked::Held;
    }
    let (Some(by), Some(at)) = (grant.trusted_by.clone(), grant.trusted_at) else {
        return Asked::Held;
    };
    if under.is_some_and(|under| under != at) {
        return Asked::Held;
    }
    match decides(authorizer, organization, &by, roles).await {
        Some(true) => {}
        Some(false) => return Asked::Held,
        None => return Asked::Undecided(Some(at)),
    }
    let facts = match drawn(held, store, &grant, episode, apart).await {
        Drawn::Clean(facts) => facts,
        Drawn::Unchecked => return Asked::Waits(at),
        Drawn::Refused => return Asked::Held,
        Drawn::Unread => return Asked::Undecided(Some(at)),
    };
    let facts: Vec<Uuid> = facts.iter().map(|fact| fact.0).collect();
    let policy = Standing {
        episode: episode.0,
        source: name,
        kind,
        enabled_by: by,
        enabled_at: at,
    };
    match lift(store, &policy, &item.key, &facts).await {
        Ok(true) => Asked::Raised,
        Ok(false) => Asked::Held,
        // Written whole or not at all, whichever it was: asked again, an
        // item it did raise is raised once.
        Err(_) => Asked::Undecided(Some(at)),
    }
}

/// Raises the episode of `policy`, sent as `key`, and records it with the
/// `facts` drawn from it, in one write. Returns whether it did.
///
/// **What was read before is read again inside the write**, which every
/// contest and every change of trust waits for: the item was not lowered or
/// forgotten since, the policy still stands as it did, and no fact of the
/// item contests another or is contested by one trusted more. The approval
/// is locked until the write ends, so turning the policy off waits, and what
/// lowers the policy's items after it finds this one. So nothing is raised
/// that a lowering has already passed over, and an answer that is lost
/// leaves the trust and its record saying the same.
///
/// It raises nothing that would take the day past [`DAILY`].
async fn lift(
    store: &Postgres,
    policy: &Standing,
    key: &str,
    facts: &[Uuid],
) -> Result<bool, Refusal> {
    let mut write = store.together().await.map_err(failed)?;
    let ended: Option<bool> = sqlx::query_scalar(
        "SELECT reheld_at IS NOT NULL OR forgotten_at IS NOT NULL FROM policy_trusted
         WHERE episode = $1 FOR UPDATE",
    )
    .bind(policy.episode)
    .fetch_optional(&mut *write)
    .await
    .map_err(failed)?;
    if ended == Some(true) {
        return Ok(false);
    }
    sqlx::query("SELECT name FROM source_grants WHERE name = $1 FOR SHARE")
        .bind(&policy.source)
        .execute(&mut *write)
        .await
        .map_err(failed)?;
    let grant = sources::grant_in(&mut write, &policy.source).await?;
    if !grant.is_some_and(|grant| policy.under(&grant)) {
        return Ok(false);
    }
    let contests: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM sources s JOIN facts f ON f.id = s.fact
                        WHERE s.episode = $1 AND f.contests IS NOT NULL)",
    )
    .bind(policy.episode)
    .fetch_one(&mut *write)
    .await
    .map_err(failed)?;
    if contests
        || !outranked_in(&mut write, &[policy.episode])
            .await?
            .is_empty()
    {
        return Ok(false);
    }
    if !record(&mut write, policy, key, facts).await? {
        return Ok(false);
    }
    if !write
        .set_trust(Id(policy.episode), Trust::Tool)
        .await
        .map_err(failed)?
    {
        return Ok(false);
    }
    write.finish().await.map_err(failed)?;
    Ok(true)
}

/// Lowers `episode` and records why, in one write. Returns whether it did:
/// not where the episode is gone.
async fn lower(store: &Postgres, episode: Uuid, why: &str) -> Result<bool, Refusal> {
    let mut write = store.together().await.map_err(failed)?;
    if !write
        .set_trust(Id(episode), Trust::Untrusted)
        .await
        .map_err(failed)?
    {
        return Ok(false);
    }
    reheld(&mut write, episode, why).await?;
    write.finish().await.map_err(failed)?;
    Ok(true)
}

/// Records that `policy` raises its episode, sent as `key`, and the `facts`
/// drawn from it, in the write `connection` holds, unless that would take
/// the day past [`DAILY`]. The day's count and the record are one write
/// under the organization's lock, so two workers at once keep to the cap.
async fn record(
    connection: &mut PgConnection,
    policy: &Standing,
    key: &str,
    facts: &[Uuid],
) -> Result<bool, Refusal> {
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('policy_trusted:' || current_schema()))")
        .execute(&mut *connection)
        .await
        .map_err(failed)?;
    let today: i64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(cardinality(facts)), 0)::BIGINT FROM policy_trusted
         WHERE raised_at > $1 AND episode <> $2",
    )
    .bind(Utc::now() - Duration::days(1))
    .bind(policy.episode)
    .fetch_one(&mut *connection)
    .await
    .map_err(failed)?;
    if usize::try_from(today)
        .unwrap_or(usize::MAX)
        .saturating_add(facts.len())
        > DAILY
    {
        return Ok(false);
    }
    sqlx::query(
        "INSERT INTO policy_trusted (episode, source, kind, enabled_by, enabled_at, raised_at, facts, key)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (episode) DO UPDATE SET source = $2, kind = $3, enabled_by = $4,
             enabled_at = $5, raised_at = $6, facts = $7, key = $8",
    )
    .bind(policy.episode)
    .bind(&policy.source)
    .bind(&policy.kind)
    .bind(&policy.enabled_by)
    .bind(policy.enabled_at)
    .bind(Utc::now())
    .bind(facts)
    .bind(key)
    .execute(&mut *connection)
    .await
    .map_err(failed)?;
    Ok(true)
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

impl Standing {
    /// Whether `grant` is still the policy this was raised under.
    fn under(&self, grant: &sources::Grant) -> bool {
        stands(grant, &self.kind)
            && grant.trusted_at == Some(self.enabled_at)
            && grant.trusted_by.as_deref() == Some(self.enabled_by.as_str())
    }
}

/// One episode [`rehold`] asks about.
struct Raised {
    policy: Standing,
    /// Whether the store still holds it.
    present: bool,
    /// Whether it was recorded as held again and is raised all the same, as
    /// a release that raised and recorded in two writes could leave it.
    marked: bool,
}

/// What [`rehold`] did.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub struct Reheld {
    /// How many items it lowered, or found gone.
    pub lowered: usize,
    /// How many could not be asked about or lowered now, which the next
    /// pass tries again: none where the items could not be read at all.
    pub left: Option<usize>,
}

/// Lowers every episode a policy raised that it may no longer hold raised,
/// so its facts are held again, unless a person confirmed them: its policy
/// no longer stands, or a fact of it is in an open contest with one the
/// organization trusts more. One recorded as held again that is still raised
/// is lowered whatever its policy says. With no `authorizer`, only the policy itself is
/// asked, not the person's role. One that cannot be lowered now is tried
/// again on the next pass.
pub async fn rehold(
    held: &Database,
    store: &Postgres,
    authorizer: Option<&dyn Authorizer>,
    organization: Uuid,
) -> Reheld {
    let Ok(standing) = standing(held).await else {
        return Reheld::default();
    };
    let episodes: Vec<Uuid> = standing.iter().map(|one| one.policy.episode).collect();
    // Where the contests cannot be read, the policies are asked all the
    // same, and what they raised counts as left.
    let outranked = outranked(held, &episodes).await.ok();
    let mut left = 0;
    let mut grants: HashMap<String, Option<sources::Grant>> = HashMap::new();
    let mut roles: HashMap<String, Option<bool>> = HashMap::new();
    let mut lowered = 0;
    for Raised {
        policy: one,
        present,
        marked,
    } in standing
    {
        if marked {
            let why = "it was raised after it was held again";
            if matches!(lower(store, one.episode, why).await, Ok(true)) {
                lowered += 1;
            } else {
                left += 1;
            }
            continue;
        }
        if !grants.contains_key(&one.source) {
            // An approval that could not be read is not one that is gone.
            let Ok(grant) = sources::grant(held, &one.source).await else {
                left += 1;
                continue;
            };
            grants.insert(one.source.clone(), grant);
        }
        let grant = grants.get(&one.source).and_then(Option::as_ref);
        let mut still = grant.is_some_and(|grant| one.under(grant));
        if still {
            if let Some(authorizer) = authorizer {
                let role = decides(authorizer, organization, &one.enabled_by, &mut roles).await;
                let Some(answer) = role else {
                    // The platform did not answer: asked again next pass.
                    left += 1;
                    continue;
                };
                still = answer;
            }
        }
        // Gone by any path, a person's forget of the episode, its batch, its
        // principal or its source included: a forget all the same, which
        // counts toward turning the policy off, as Forget on the list does.
        if !present {
            if forgotten(held, one.episode, &one.source).await.is_ok() {
                lowered += 1;
            } else {
                left += 1;
            }
            continue;
        }
        let contested = if let Some(outranked) = &outranked {
            outranked.contains(&one.episode)
        } else {
            left += usize::from(still);
            false
        };
        if still && !contested {
            continue;
        }
        let why = if grant.is_none() {
            "the source was forgotten"
        } else if still {
            "it is in a contest with a fact the organization trusts more"
        } else {
            "the policy no longer stands"
        };
        // One forgotten just now is found gone by the next pass.
        if matches!(lower(store, one.episode, why).await, Ok(true)) {
            lowered += 1;
        } else {
            left += 1;
        }
    }
    Reheld {
        lowered,
        left: Some(left),
    }
}

/// Every episode a policy raised and holds raised, and every one recorded as
/// held again whose episode is raised all the same: a source's item is
/// written held, and only a policy raises it.
async fn standing(held: &Database) -> Result<Vec<Raised>, Refusal> {
    let mut tx = held.begin().await.map_err(failed)?;
    let rows = sqlx::query(
        "SELECT p.episode, p.source, p.kind, p.enabled_by, p.enabled_at,
                e.id IS NOT NULL AS present, p.reheld_at IS NOT NULL AS marked
         FROM policy_trusted p LEFT JOIN episodes e ON e.id = p.episode
         WHERE p.forgotten_at IS NULL AND (p.reheld_at IS NULL OR e.trust = $1)",
    )
    .bind(Trust::Tool.as_str())
    .fetch_all(&mut *tx)
    .await
    .map_err(failed)?;
    tx.commit().await.map_err(failed)?;
    rows.iter()
        .map(|row| {
            Ok(Raised {
                policy: Standing {
                    episode: row.try_get("episode").map_err(failed)?,
                    source: row.try_get("source").map_err(failed)?,
                    kind: row.try_get("kind").map_err(failed)?,
                    enabled_by: row.try_get("enabled_by").map_err(failed)?,
                    enabled_at: row.try_get("enabled_at").map_err(failed)?,
                },
                present: row.try_get("present").map_err(failed)?,
                marked: row.try_get("marked").map_err(failed)?,
            })
        })
        .collect()
}

async fn reheld(connection: &mut PgConnection, episode: Uuid, why: &str) -> Result<(), Refusal> {
    sqlx::query("UPDATE policy_trusted SET reheld_at = $2, reheld_why = $3 WHERE episode = $1")
        .bind(episode)
        .bind(Utc::now())
        .bind(why)
        .execute(&mut *connection)
        .await
        .map_err(failed)?;
    Ok(())
}

/// Records that `new`, a later text of the same item, took the place of
/// `episode`, in the write that forgets `episode`: the source's own edit, so
/// [`rehold`] does not read it as a person's forget. Where either text is
/// gone already, someone forgot it, and it counts.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub(crate) async fn edited(
    connection: &mut PgConnection,
    episode: Uuid,
    new: Uuid,
) -> Result<(), Refusal> {
    sqlx::query(
        "UPDATE policy_trusted SET reheld_at = $3, reheld_why = $4
         WHERE episode = $1 AND reheld_at IS NULL AND forgotten_at IS NULL
           AND EXISTS (SELECT 1 FROM episodes WHERE id = $1)
           AND EXISTS (SELECT 1 FROM episodes WHERE id = $2)",
    )
    .bind(episode)
    .bind(new)
    .bind(Utc::now())
    .bind("its source sent another text")
    .execute(&mut *connection)
    .await
    .map_err(failed)?;
    Ok(())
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
