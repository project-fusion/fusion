//! Organizations kept apart in one database, each in its own schema with
//! its own role, as a hosted team store keeps them. These make roles, a
//! login, schemas owned by roles and a database of their own, and switch
//! to those roles, so they need a superuser login, as CI's is. They skip,
//! with a message, under any other.

mod apart;
mod contests;
mod words;

use std::time::Duration;

use fusion_cortex_core::{
    postgres::{Database, TEST_DATABASE},
    storage, Error, Id, Result,
};
use sqlx::postgres::PgConnectOptions;

use super::claims::{Adopted, Claim};
use crate::{
    graph::Reading,
    store::{
        postgres::{Indexed, Postgres},
        Store,
    },
    Episode, Fact, Scope, Trust,
};

use contests::written;

/// The lock the hosted server takes around grants on a schema
/// organizations share, taken here too: tests beside its tests change
/// the same schema's privileges.
const SHARED_GRANTS: i64 = 0x636f_7274_6578_6163;

/// One organization's schema and the role that owns it.
struct Organization {
    schema: String,
    role: String,
}

impl Organization {
    fn store_on(&self, admin: &Database) -> Database {
        admin.within(&self.schema, &self.role).unwrap()
    }
}

/// Runs `run` with `count` organizations made in the database
/// [`TEST_DATABASE`] names, and drops them after, whether `run` passed or
/// panicked. Runs nothing where the variable is not set.
async fn with_organizations<F, Run>(count: usize, run: F)
where
    F: FnOnce(Database, Vec<Organization>) -> Run,
    Run: std::future::Future<Output = ()> + Send + 'static,
{
    let Ok(url) = std::env::var(TEST_DATABASE) else {
        eprintln!("skipped: set {TEST_DATABASE} to a Postgres database");
        return;
    };
    let Ok(storage::Location::Postgres(location)) = storage::Location::parse(&url) else {
        panic!("{TEST_DATABASE} is not a postgres:// URL");
    };
    let admin = Database::connect(&location)
        .await
        .expect("the test database");
    let superuser: bool =
        sqlx::query_scalar("SELECT rolsuper FROM pg_roles WHERE rolname = current_user")
            .fetch_one(admin.pool())
            .await
            .expect("the login's own role");
    if !superuser {
        eprintln!("skipped: {TEST_DATABASE} must log in as a superuser to make roles");
        admin.pool().close().await;
        return;
    }
    let mut made = Vec::new();
    for _ in 0..count {
        let schema = format!("org_{}", Id::new().0.simple());
        let role = format!("{schema}_rw");
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
            "CREATE ROLE {role} NOLOGIN; CREATE SCHEMA {schema} AUTHORIZATION {role}"
        )))
        .execute(admin.pool())
        .await
        .expect("an organization's schema and role");
        made.push(Organization { schema, role });
    }
    let names: Vec<(String, String)> = made
        .iter()
        .map(|made| (made.schema.clone(), made.role.clone()))
        .collect();
    let outcome = tokio::spawn(run(admin.clone(), made)).await;
    for (schema, role) in names {
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
            "SELECT pg_advisory_xact_lock({SHARED_GRANTS});
                 DROP SCHEMA {schema} CASCADE; DROP OWNED BY {role}; DROP ROLE {role};
                 DROP ROLE IF EXISTS {schema}_login"
        )))
        .execute(admin.pool())
        .await
        .expect("the organization dropped");
    }
    admin.pool().close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error.into_panic());
    }
}

fn ids(episodes: &[Episode]) -> Vec<Id> {
    episodes.iter().map(|episode| episode.id).collect()
}

/// An episode by `author` in project `project`, at workspace trust.
fn by(author: &str, project: &str, content: &str) -> Episode {
    Episode::new(content, Id::new())
        .within(Scope::Project(project.to_owned()))
        .trusted(Trust::Workspace)
        .by(author)
}

async fn shared(admin: &Database, organization: &Organization) -> Postgres {
    Postgres::opened(organization.store_on(admin), false)
        .await
        .unwrap()
        .shared()
        .await
        .unwrap()
}

fn refused(outcome: &Result<()>, because: &str) {
    assert!(
        matches!(
            outcome,
            Err(Error::Storage(why) | Error::Conflict(why)) if why.contains(because)
        ),
        "{because}: {outcome:?}"
    );
}

#[tokio::test]
async fn a_shared_store_keeps_nothing_personal_and_no_fact_without_sources() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let personal = Episode::new("my own note", Id::new()).by("alice");
        refused(&store.record(&personal).await, "no personal episode");

        let web = by("alice", "web", "the web app deploys on Fridays");
        let api = by("alice", "api", "the API deploys on Fridays");
        store.record(&web).await.unwrap();
        store.record(&api).await.unwrap();
        let spanning = Fact::new("everything deploys on Fridays", vec![web.id, api.id], 0.8);
        refused(
            &store.assert_fact(&spanning, None).await,
            "no personal fact",
        );
        let unsourced = Fact::new("nobody said this", vec![], 0.8).trusted(Trust::Person);
        refused(&store.assert_fact(&unsourced, None).await, "does not hold");

        let fact = Fact::new("the web app deploys on Fridays", vec![web.id], 0.8);
        store.assert_fact(&fact, None).await.unwrap();
        refused(
            &store.add_source(fact.id, api.id, None).await.map(drop),
            "no personal fact",
        );
        let unheld = Fact::new("the web app deploys", vec![web.id, Id::new()], 0.8);
        refused(&store.assert_fact(&unheld, None).await, "does not hold");
    })
    .await;
}

/// Asserts a fact of the project `web` by `author`, superseding `old`
/// where they may and contesting it where they may not. Returns the
/// episode it rests on, and the fact.
async fn states(store: &Postgres, author: &str, text: &str, old: Option<Id>) -> (Id, Id) {
    let said = by(author, "web", text);
    store.record(&said).await.unwrap();
    let fact = Fact::new(text, vec![said.id], 0.8);
    store.assert_fact(&fact, old).await.unwrap();
    (said.id, fact.id)
}

/// The fact `id` is superseded by.
async fn replaced_by(store: &Postgres, id: Id) -> Option<Id> {
    store.fact(id).await.unwrap().unwrap().superseded_by
}

#[tokio::test]
async fn an_earlier_server_that_ran_on_the_store_leaves_no_wrong_mark() {
    with_organizations(1, |admin, organizations| async move {
        let schema = &organizations[0].schema;
        let store = shared(&admin, &organizations[0]).await;
        // It settled a contest, and could not mark it.
        let (_, first) = states(&store, "alice", "deploys are on Fridays", None).await;
        let (said, second) = states(&store, "bob", "deploys are on Thursdays", Some(first)).await;
        assert!(store.resolve(second, first).await.unwrap());
        // It made a fact current again, and left the mark.
        let (_, before) = states(&store, "bob", "the review takes a day", None).await;
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
            "UPDATE {schema}.facts SET settled = superseded_by IS NULL;"
        )))
        .execute(admin.pool())
        .await
        .unwrap();

        let (again, after) = states(&store, "bob", "the review takes a week", Some(before)).await;
        assert_eq!(replaced_by(&store, before).await, Some(after));
        for account in ["alice", "bob"] {
            store
                .relabel(account, crate::DELETED_ACCOUNT)
                .await
                .unwrap();
        }
        for episode in [said, again] {
            store.set_trust(episode, Trust::Untrusted).await.unwrap();
        }
        assert_eq!(
            replaced_by(&store, first).await,
            Some(second),
            "it was settled"
        );
        assert_eq!(replaced_by(&store, before).await, None, "nobody settled it");
    })
    .await;
}

#[tokio::test]
async fn a_store_from_before_reads_what_was_settled_from_its_owners() {
    with_organizations(1, |admin, organizations| async move {
        let organization = &organizations[0];
        let store = shared(&admin, organization).await;
        let (_, first) = states(&store, "alice", "deploys are on Fridays", None).await;
        let (said, second) = states(&store, "bob", "deploys are on Thursdays", Some(first)).await;
        assert!(store.resolve(second, first).await.unwrap());
        let (_, before) = states(&store, "bob", "the review takes a day", None).await;
        let (again, after) = states(&store, "bob", "the review takes a week", Some(before)).await;
        assert_eq!(replaced_by(&store, before).await, Some(after));
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
            "ALTER TABLE {0}.facts DROP COLUMN settled;
                 UPDATE {0}.cortex_migrations SET version = 2 WHERE component = 'engram-shared';",
            organization.schema
        )))
        .execute(admin.pool())
        .await
        .unwrap();

        let store = shared(&admin, organization).await;
        for account in ["alice", "bob"] {
            store
                .relabel(account, crate::DELETED_ACCOUNT)
                .await
                .unwrap();
        }
        for episode in [said, again] {
            store.set_trust(episode, Trust::Untrusted).await.unwrap();
        }
        assert_eq!(replaced_by(&store, first).await, Some(second));
        assert_eq!(replaced_by(&store, before).await, None);
    })
    .await;
}

#[tokio::test]
async fn a_read_up_to_now_holds_the_newest_change_where_this_clock_is_behind() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        store
            .record(&by("alice", "web", "deploys are on Fridays"))
            .await
            .unwrap();
        let behind = crate::now() - chrono::TimeDelta::minutes(5);
        let since = behind - chrono::TimeDelta::days(1);
        let missed = store.changes_between(since, behind, None, &[], 10).await;
        assert_eq!(missed.unwrap().len(), 0, "by this clock it is yet to come");
        let until = store.latest(behind).await.unwrap();
        let read = store.changes_between(since, until, None, &[], 10).await;
        assert_eq!(read.unwrap().len(), 1);
        let ahead = crate::now() + chrono::TimeDelta::minutes(5);
        assert_eq!(store.latest(ahead).await.unwrap(), ahead, "the later one");
    })
    .await;
}

#[tokio::test]
async fn the_change_log_follows_commits_places_each_item_and_forgets_text() {
    with_organizations(2, |admin, organizations| async move {
        let plain = Postgres::opened(organizations[1].store_on(&admin), false)
            .await
            .unwrap();
        refused(&plain.changes(0, 10).await.map(drop), "only a shared store");
        let store = shared(&admin, &organizations[0]).await;
        let said = by("alice", "web", "deploys are on Fridays");
        store.record(&said).await.unwrap();
        let heard = Episode::new("a page said deploys are on Sundays", Id::new())
            .within(Scope::Organization)
            .trusted(Trust::Untrusted)
            .by("bob");
        store.record(&heard).await.unwrap();
        let fact = Fact::new("deploys are on Fridays", vec![said.id], 0.8);
        store.assert_fact(&fact, None).await.unwrap();
        let rumor = Fact::new("deploys are on Sundays", vec![heard.id], 0.5);
        store.assert_fact(&rumor, None).await.unwrap();

        let log = store.changes(0, 100).await.unwrap();
        let kinds: Vec<&str> = log.iter().map(|change| change.kind.as_str()).collect();
        assert_eq!(
            kinds,
            [
                "episode.recorded",
                "episode.recorded",
                "fact.asserted",
                "fact.asserted"
            ]
        );
        assert!(log.windows(2).all(|pair| pair[0].seq < pair[1].seq));
        assert_eq!(log[0].episode, Some(said.id));
        assert_eq!(log[0].scope, Some(Scope::Project("web".to_owned())));
        assert_eq!(log[0].trust, Some(Trust::Workspace));
        assert_eq!(log[0].state, "recorded");
        assert_eq!(log[2].fact, Some(fact.id));
        assert_eq!(log[2].author.as_deref(), Some("alice"));
        assert_eq!(log[2].state, "current");
        assert_eq!(
            log[3].state, "held",
            "an untrusted shared fact waits for a yes"
        );
        assert_eq!(
            store.changes(log[1].seq, 1).await.unwrap(),
            vec![log[2].clone()]
        );

        store.forget_episode(said.id).await.unwrap();
        let after = store.changes(0, 100).await.unwrap();
        for change in &after {
            if change.fact == Some(fact.id) || change.episode == Some(said.id) {
                assert_eq!(change.summary, None, "forgotten text leaves the log");
            }
        }
        let tail: Vec<(&str, &str)> = after[4..]
            .iter()
            .map(|change| (change.kind.as_str(), change.state.as_str()))
            .collect();
        assert_eq!(
            tail,
            [
                ("fact.forgotten", "forgotten"),
                ("episode.forgotten", "forgotten")
            ]
        );
        assert!(after[0..4].iter().any(|change| change.summary.is_some()));
    })
    .await;
}

/// Makes every lease `worker` holds in `organization` lapse now.
async fn lapse(admin: &Database, organization: &Organization, worker: Option<&str>) {
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE {}.episodes SET claimed_until = clock_timestamp() - interval '1 second'
             WHERE claimed_by IS NOT DISTINCT FROM $1 AND claimed_until IS NOT NULL",
        organization.schema
    )))
    .bind(worker)
    .execute(admin.pool())
    .await
    .unwrap();
}

#[tokio::test]
async fn people_are_claimed_before_a_sources_older_backfill() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let backfill: Vec<Episode> = (0..3)
            .map(|n| {
                Episode::new(format!("an old PR, number {n}"), Id::new())
                    .within(Scope::Project("web".to_owned()))
                    .trusted(Trust::Untrusted)
                    .by("source:fusion-work")
            })
            .collect();
        for episode in &backfill {
            store.record(episode).await.unwrap();
        }
        let shared = by("alice", "web", "deploys are on Fridays");
        store.record(&shared).await.unwrap();
        let long = Duration::from_secs(600);

        let first = store.claim("w1", 10, long).await.unwrap();
        assert_eq!(
            ids(&first.episodes),
            vec![shared.id],
            "a person's share goes first"
        );
        let next = store.claim("w2", 10, long).await.unwrap();
        assert_eq!(next.episodes.len(), 3, "then the backfill");
    })
    .await;
}

#[tokio::test]
async fn a_worker_claims_one_authors_episodes_and_writes_only_under_its_own_live_lease() {
    with_organizations(1, |admin, organizations| async move {
        let organization = &organizations[0];
        let store = shared(&admin, organization).await;
        let alice = [by("alice", "web", "one"), by("alice", "web", "two")];
        let bob = by("bob", "web", "three");
        store.record(&alice[0]).await.unwrap();
        store.record(&bob).await.unwrap();
        store.record(&alice[1]).await.unwrap();
        let ids = |claim: &Claim| ids(&claim.episodes);
        let long = Duration::from_secs(600);
        refused(
            &store.unconsolidated().await.map(drop),
            "through claim and fenced",
        );

        let first = store.claim("w1", 10, long).await.unwrap();
        assert_eq!(ids(&first), vec![alice[0].id, alice[1].id], "one author's");
        assert!(store.reserve("w1", &ids(&first), "r-1").await.unwrap());
        let second = store.claim("w2", 10, long).await.unwrap();
        assert_eq!(
            ids(&second),
            vec![bob.id],
            "a live lease is not claimed again"
        );
        let nothing = store.claim("w3", 10, long).await.unwrap();
        assert_eq!(ids(&nothing), Vec::<Id>::new(), "nothing is left to claim");

        lapse(&admin, organization, Some("w1")).await;
        let lapsed = store.claim("w4", 10, long).await.unwrap();
        assert_eq!(
            ids(&lapsed),
            ids(&first),
            "a lapsed lease frees its episodes"
        );
        assert_eq!(
            lapsed.reservation.as_deref(),
            Some("r-1"),
            "and its reservation, now w4's"
        );
        assert!(
            !store.close("w1", "r-1", true).await.unwrap(),
            "the lapsed worker can no longer settle it"
        );

        // The worker whose lease lapsed writes nothing; the new one does.
        let fact = Fact::new("one and two", ids(&lapsed), 0.8);
        let late = store.clone().fenced("w1");
        assert_eq!(late.unconsolidated().await.unwrap(), Vec::new());
        refused(&late.assert_fact(&fact, None).await, "lapsed");
        refused(&late.mark_consolidated(&ids(&lapsed)).await, "lapsed");
        assert!(!store.reserve("w1", &ids(&first), "r-2").await.unwrap());
        let current = store.clone().fenced("w4");
        assert_eq!(
            ids(&Claim {
                episodes: current.unconsolidated().await.unwrap(),
                reservation: None,
            }),
            ids(&lapsed)
        );
        current.assert_fact(&fact, None).await.unwrap();
        current.mark_consolidated(&ids(&lapsed)).await.unwrap();
        assert!(
            store.close("w4", "r-1", true).await.unwrap(),
            "w4 settles it"
        );
        assert!(!store.close("w4", "r-1", true).await.unwrap(), "once");

        // Releasing hands back the reservation, and holds the episode
        // back a while, so one that keeps failing does not lead the queue.
        assert!(store.reserve("w2", &ids(&second), "r-2").await.unwrap());
        store
            .release("w2", &ids(&second), Duration::from_secs(600))
            .await
            .unwrap();
        let waiting = store.claim("w5", 10, long).await.unwrap();
        assert_eq!(ids(&waiting), Vec::<Id>::new(), "a released episode waits");
        lapse(&admin, organization, None).await;
        let again = store.claim("w6", 10, long).await.unwrap();
        assert_eq!(ids(&again), vec![bob.id], "consolidated episodes are done");
        assert_eq!(again.reservation, None, "released, it holds no reservation");
    })
    .await;
}

#[tokio::test]
async fn an_owner_keeps_a_fact_when_others_restate_it_or_their_own_source_goes() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let said = by("alice", "web", "deploys are on Fridays");
        store.record(&said).await.unwrap();
        let original = Fact::new("deploys are on Fridays", vec![said.id], 0.8);
        store.assert_fact(&original, None).await.unwrap();

        // Bob restates it, as consolidation records a restatement.
        let restated = by("bob", "web", "we deploy on Fridays");
        store.record(&restated).await.unwrap();
        assert!(store
            .add_source(original.id, restated.id, None)
            .await
            .unwrap());

        // Alice still corrects her own fact.
        let again = by("alice", "web", "deploys are on Mondays now");
        store.record(&again).await.unwrap();
        let correction = Fact::new("deploys are on Mondays", vec![again.id], 0.8);
        store
            .assert_fact(&correction, Some(original.id))
            .await
            .unwrap();
        let replaced = store.fact(original.id).await.unwrap().unwrap();
        assert_eq!(
            replaced.superseded_by,
            Some(correction.id),
            "her own correction"
        );

        // Alice forgets her correction's episode: the correction goes, and
        // the original comes back, still hers, so Bob cannot replace it.
        store.forget_episode(again.id).await.unwrap();
        let back = store.fact(original.id).await.unwrap().unwrap();
        assert_eq!(back.superseded_by, None);
        let theirs = by("bob", "web", "deploys are on Thursdays");
        store.record(&theirs).await.unwrap();
        let challenge = Fact::new("deploys are on Thursdays", vec![theirs.id], 0.8);
        store
            .assert_fact(&challenge, Some(original.id))
            .await
            .unwrap();
        assert_eq!(
            store
                .fact(original.id)
                .await
                .unwrap()
                .unwrap()
                .superseded_by,
            None,
            "ownership never passes to whoever restated it"
        );
        store.forget_episode(said.id).await.unwrap();
        assert!(!store.supersede(original.id, challenge.id).await.unwrap());

        // The log saw the original come back.
        let log = store.changes(0, 100).await.unwrap();
        assert!(
            log.iter().any(|change| change.kind == "fact.reinstated"
                && change.fact == Some(original.id)
                && change.state == "current"),
            "a fact made current again by a forget is in the log"
        );
    })
    .await;
}

/// Three facts of one scope by one author, written in order: x, y, z.
async fn three(store: &Postgres) -> (Id, Id, Id) {
    let mut ids = Vec::new();
    for text in [
        "the addendum is signed",
        "the addendum is pending",
        "the addendum is void",
    ] {
        let said = by("alice", "web", text);
        store.record(&said).await.unwrap();
        let fact = Fact::new(text, vec![said.id], 0.8);
        store.assert_fact(&fact, None).await.unwrap();
        ids.push(fact.id);
    }
    (ids[0], ids[1], ids[2])
}

#[tokio::test]
async fn a_replaced_challengers_rows_mark_nothing_and_are_promoted_for_a_revival() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let (y, z, x) = three(&store).await;
        assert!(store.contest(x, y).await.unwrap());
        assert!(store.contest(x, z).await.unwrap());
        let newer = written(&store, "alice", "the addendum is final", Trust::Workspace).await;
        assert!(store.supersede(x, newer).await.unwrap(), "x is replaced");
        let graph = store.graph(&Reading::every()).await.unwrap();
        let node = |id: Id| {
            graph
                .facts
                .iter()
                .chain(&graph.superseded)
                .find(|node| node.id == id)
                .cloned()
        };
        assert!(
            node(z).is_none_or(|node| !node.contested),
            "a replaced fact's row marks nothing"
        );
        assert!(
            store
                .facts_in_contest()
                .await
                .unwrap()
                .iter()
                .all(|fact| fact.id != z),
            "nor reads as in contest"
        );
        // y forgotten: x's column clears, and its row is promoted though x
        // is replaced, so a revived x reads as contesting z.
        assert!(store.delete_fact(y).await.unwrap());
        assert_eq!(store.fact(x).await.unwrap().unwrap().contests, Some(z));
    })
    .await;
}

#[tokio::test]
async fn every_handle_on_a_shared_schema_keeps_its_rules_and_its_log() {
    with_organizations(1, |admin, organizations| async move {
        let organization = &organizations[0];
        let store = shared(&admin, organization).await;
        let said = by("alice", "web", "the release is on Friday");
        store.record(&said).await.unwrap();
        let other = Postgres::over(organization.store_on(&admin)).await.unwrap();
        assert!(other.is_shared());
        let personal = Episode::new("mine", Id::new()).by("alice");
        refused(&other.record(&personal).await, "no personal episode");
        other.forget_episode(said.id).await.unwrap();
        let log = store.changes(0, 100).await.unwrap();
        assert!(log.iter().all(|change| change.summary.is_none()), "{log:?}");
        assert_eq!(log.last().unwrap().kind, "episode.forgotten");
    })
    .await;
}

#[tokio::test]
async fn listeners_hear_of_a_change_at_commit_and_never_before_or_after_a_rollback() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let oid: String =
            sqlx::query_scalar("SELECT oid::text FROM pg_namespace WHERE nspname = $1")
                .bind(&organizations[0].schema)
                .fetch_one(admin.pool())
                .await
                .unwrap();
        let mut listener = sqlx::postgres::PgListener::connect_with(admin.pool())
            .await
            .unwrap();
        let channel = store.channel().await.unwrap();
        assert_eq!(
            channel,
            format!("cortex_changes_{oid}"),
            "one channel per schema"
        );
        listener.listen(&channel).await.unwrap();
        // Whether this schema is heard of within `wait`. Other tests'
        // schemas notify the same channel, so their payloads are passed
        // over.
        let mut heard = async |wait: Duration| {
            let until = tokio::time::Instant::now() + wait;
            while let Ok(note) = tokio::time::timeout_at(until, listener.recv()).await {
                if note.unwrap().payload() == oid {
                    return true;
                }
            }
            false
        };

        // Nothing is heard while the transaction is open, or after it
        // rolls back; a commit is heard.
        let open = store.write().await.unwrap();
        let mut open = open;
        store.notify(&mut open).await.unwrap();
        assert!(
            !heard(Duration::from_millis(300)).await,
            "not before commit"
        );
        open.rollback().await.unwrap();
        assert!(
            !heard(Duration::from_millis(300)).await,
            "not after a rollback"
        );
        let said = by("alice", "web", "deploys are on Fridays");
        store.record(&said).await.unwrap();
        assert!(
            heard(Duration::from_secs(10)).await,
            "a commit tells listeners"
        );
        drop(listener);
    })
    .await;
}

#[tokio::test]
async fn only_a_recorded_episode_notifies_the_episodes_channel() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let oid: String =
            sqlx::query_scalar("SELECT oid::text FROM pg_namespace WHERE nspname = $1")
                .bind(&organizations[0].schema)
                .fetch_one(admin.pool())
                .await
                .unwrap();
        let channel = store.episodes_channel().await.unwrap();
        assert_eq!(channel, format!("cortex_episodes_{oid}"));
        let mut listener = sqlx::postgres::PgListener::connect_with(admin.pool())
            .await
            .unwrap();
        listener.listen(&channel).await.unwrap();
        let mut heard = async |wait: Duration| {
            let until = tokio::time::Instant::now() + wait;
            while let Ok(note) = tokio::time::timeout_at(until, listener.recv()).await {
                if note.unwrap().payload() == oid {
                    return true;
                }
            }
            false
        };
        let said = by("alice", "web", "deploys are on Fridays");
        store.record(&said).await.unwrap();
        assert!(
            heard(Duration::from_secs(10)).await,
            "a recorded episode wakes a worker"
        );
        let fact = Fact::new("deploys are on Fridays", vec![said.id], 0.8);
        store.assert_fact(&fact, None).await.unwrap();
        assert!(
            !heard(Duration::from_millis(500)).await,
            "a fact, as a pass writes, does not"
        );
        drop(listener);
    })
    .await;
}

#[tokio::test]
async fn a_table_named_changes_that_cortex_did_not_make_never_makes_a_store_shared() {
    with_organizations(1, |admin, organizations| async move {
        let acme = &organizations[0];
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
            "CREATE TABLE {schema}.changes (id INTEGER);
                 ALTER TABLE {schema}.changes OWNER TO {role}",
            schema = acme.schema,
            role = acme.role
        )))
        .execute(admin.pool())
        .await
        .unwrap();
        let store = Postgres::opened(acme.store_on(&admin), false)
            .await
            .unwrap();
        assert!(
            !store.is_shared(),
            "an application's own table is not Cortex's mark"
        );
        let personal = Episode::new("mine", Id::new()).by("alice");
        store.record(&personal).await.unwrap();
        refused(
            &store.shared().await.map(drop),
            "a table named changes that Cortex did not make",
        );
    })
    .await;
}

#[tokio::test]
async fn a_fenced_retry_skips_episodes_that_already_became_facts() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        let first = by("alice", "web", "deploys are on Fridays");
        let again = by("alice", "web", "we still deploy on Fridays");
        let second = by("alice", "web", "the release train leaves at noon");
        store.record(&first).await.unwrap();
        store.record(&again).await.unwrap();
        store.record(&second).await.unwrap();
        let claim = store
            .claim("w1", 10, Duration::from_secs(600))
            .await
            .unwrap();
        assert_eq!(ids(&claim.episodes), vec![first.id, again.id, second.id]);
        let worker = store.clone().fenced("w1");
        let fact = Fact::new("deploys are on Fridays", vec![first.id], 0.8);
        worker.assert_fact(&fact, None).await.unwrap();
        assert!(worker.reinforce(fact.id, again.id).await.unwrap());

        // The pass stops here (a Busy error, say) and runs again.
        let left = worker.unconsolidated().await.unwrap();
        assert_eq!(
            ids(&left),
            vec![second.id],
            "neither a fact's source nor its reinforcement comes back"
        );
    })
    .await;
}

#[tokio::test]
async fn two_first_opens_of_a_shared_store_at_once_both_succeed() {
    with_organizations(1, |admin, organizations| async move {
        let acme = &organizations[0];
        let one = Postgres::opened(acme.store_on(&admin), false)
            .await
            .unwrap();
        let other = Postgres::opened(acme.store_on(&admin), false)
            .await
            .unwrap();
        assert!(!one.is_shared() && !other.is_shared());
        // Hold the schema's write lock while both start, so both read the
        // mark as missing before either can make the store.
        let holder = Postgres::opened(acme.store_on(&admin), false)
            .await
            .unwrap();
        let held = holder.write().await.unwrap();
        let both = tokio::spawn(async move { tokio::join!(one.shared(), other.shared()) });
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert!(!both.is_finished(), "both wait on the lock");
        held.rollback().await.unwrap();
        let (one, other) = both.await.unwrap();
        assert!(one.unwrap().is_shared());
        assert!(other.unwrap().is_shared());
    })
    .await;
}

#[tokio::test]
async fn the_change_log_is_indexed_by_time_concurrently_once_and_again_after_a_failed_build() {
    with_organizations(1, |admin, organizations| async move {
        let store = shared(&admin, &organizations[0]).await;
        store.record(&by("alice", "site", "an episode for the log")).await.unwrap();
        assert_eq!(store.index_changes_by_time().await.unwrap(), Indexed::Built);
        assert_eq!(store.index_changes_by_time().await.unwrap(), Indexed::Already);
        let valid = |store: Postgres| async move {
            let mut transaction = store.database.begin().await.unwrap();
            let valid: Option<bool> = sqlx::query_scalar(
                "SELECT i.indisvalid FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
                      WHERE c.relname = 'changes_by_at' AND c.relnamespace = current_schema()::regnamespace",
            )
            .fetch_optional(&mut *transaction)
            .await
            .unwrap();
            transaction.rollback().await.unwrap();
            valid
        };
        assert_eq!(valid(store.clone()).await, Some(true));

        // A build that failed leaves the index invalid, as Postgres does.
        let mut transaction = admin.pool().begin().await.unwrap();
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
            "UPDATE pg_index SET indisvalid = false WHERE indexrelid = '\"{}\".changes_by_at'::regclass",
            store.database.schema().unwrap()
        )))
        .execute(&mut *transaction)
        .await
        .unwrap();
        transaction.commit().await.unwrap();
        assert_eq!(valid(store.clone()).await, Some(false));
        assert_eq!(
            store.index_changes_by_time().await.unwrap(),
            Indexed::Built,
            "dropped and built again"
        );
        assert_eq!(valid(store.clone()).await, Some(true));
    })
    .await;
}

#[tokio::test]
async fn a_handle_held_to_a_shared_schema_by_its_search_path_is_shared_too() {
    with_organizations(1, |admin, organizations| async move {
        let acme = &organizations[0];
        let store = shared(&admin, acme).await;
        let said = by("alice", "web", "the release is on Friday");
        store.record(&said).await.unwrap();
        let Ok(storage::Location::Postgres(location)) =
            storage::Location::parse(&std::env::var(TEST_DATABASE).unwrap())
        else {
            unreachable!()
        };
        let pool = sqlx::postgres::PgPoolOptions::new()
            .max_connections(2)
            .connect_with(
                location
                    .url
                    .parse::<PgConnectOptions>()
                    .unwrap()
                    .options([("search_path", acme.schema.as_str())]),
            )
            .await
            .unwrap();
        let by_path = Postgres::opened(Database::new(pool, location.pooled), false)
            .await
            .unwrap();
        assert!(by_path.is_shared());
        by_path.forget_episode(said.id).await.unwrap();
        let log = store.changes(0, 100).await.unwrap();
        assert!(log.iter().all(|change| change.summary.is_none()), "{log:?}");
    })
    .await;
}

#[tokio::test]
async fn a_reservation_is_never_split_and_one_left_behind_is_adopted_once() {
    with_organizations(1, |admin, organizations| async move {
        let organization = &organizations[0];
        let store = shared(&admin, organization).await;
        let older = by("alice", "web", "zero");
        let held = [by("alice", "web", "one"), by("alice", "web", "two")];
        for episode in [&older, &held[0], &held[1]] {
            store.record(episode).await.unwrap();
        }
        let long = Duration::from_secs(600);
        // w1 claims the two newer ones, after the older is claimed apart.
        let first = store.claim("w0", 1, long).await.unwrap();
        assert_eq!(ids(&first.episodes), vec![older.id]);
        let claimed = store.claim("w1", 2, long).await.unwrap();
        assert_eq!(ids(&claimed.episodes), ids(&held));
        assert!(store.reserve("w1", &ids(&held), "r-1").await.unwrap());
        store
            .release("w0", &ids(&first.episodes), Duration::ZERO)
            .await
            .unwrap();
        lapse(&admin, organization, Some("w1")).await;

        // A claim of one takes the older alone; the next takes both of
        // r-1's, never one of them.
        let one = store.claim("w2", 1, long).await.unwrap();
        assert_eq!(ids(&one.episodes), vec![older.id]);
        assert_eq!(one.reservation, None);
        let whole = store.claim("w3", 1, long).await.unwrap();
        assert_eq!(
            ids(&whole.episodes),
            ids(&held),
            "a reservation's episodes go whole"
        );
        assert_eq!(whole.reservation.as_deref(), Some("r-1"));

        // w3 makes one a fact's source, then its lease lapses: releasing
        // and adopting mark that one done, and r-1 is adopted once, when
        // nothing of it is left to do.
        let fact = Fact::new("one", vec![held[0].id], 0.8);
        store
            .clone()
            .fenced("w3")
            .assert_fact(&fact, None)
            .await
            .unwrap();
        store
            .release("w3", &[held[1].id], Duration::ZERO)
            .await
            .unwrap();
        lapse(&admin, organization, Some("w3")).await;
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE {}.reservations SET created_at = now() - interval '5 minutes'",
            organization.schema
        )))
        .execute(admin.pool())
        .await
        .unwrap();
        let adopted = store.adopt("w4").await.unwrap();
        assert_eq!(
            adopted,
            vec![Adopted {
                reservation: "r-1".to_owned(),
                episodes: 2
            }],
            "its work done, r-1 is w4's to settle"
        );
        assert_eq!(store.adopt("w6").await.unwrap(), Vec::new(), "once");
        assert!(!store.close("w3", "r-1", true).await.unwrap());
        let rest = store.claim("w5", 10, long).await.unwrap();
        assert_eq!(ids(&rest.episodes), vec![held[1].id], "the source is done");
        assert_eq!(rest.reservation, None, "the released one holds none");
        assert!(store.reserved_this_hour().await.unwrap() >= 2);
    })
    .await;
}
