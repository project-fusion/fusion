//! Organizations in one database never read or block each other.

use std::time::Duration;

use fusion_cortex_core::{
    postgres::{Database, TEST_DATABASE},
    storage, Error, Id,
};
use sqlx::postgres::PgConnectOptions;

use super::{ids, with_organizations, SHARED_GRANTS};
use crate::{
    store::{
        postgres::{rows::identifier, vectors::extension, Postgres, Vectors, WRITE_LOCK},
        Store,
    },
    Episode, Fact, Scope, Trust,
};

#[tokio::test]
async fn two_organizations_in_one_database_read_only_their_own() {
    with_organizations(2, |admin, organizations| async move {
        let [acme, globex] = &organizations[..] else {
            unreachable!()
        };
        let first = Postgres::opened(acme.store_on(&admin), false)
            .await
            .unwrap();
        let second = Postgres::opened(globex.store_on(&admin), false)
            .await
            .unwrap();
        let theirs = Episode::new("acme ships on Fridays", Id::new());
        let ours = Episode::new("globex ships on Tuesdays", Id::new());
        first.record(&theirs).await.unwrap();
        second.record(&ours).await.unwrap();

        assert_eq!(ids(&first.episodes().await.unwrap()), vec![theirs.id]);
        assert_eq!(ids(&second.episodes().await.unwrap()), vec![ours.id]);

        let crossed = admin.within(&globex.schema, &acme.role).unwrap();
        let refused = Postgres::opened(crossed, false).await.err();
        assert!(
            matches!(&refused, Some(Error::Storage(why)) if why.contains("may not use it")),
            "one organization's role cannot open another's schema: {refused:?}"
        );
        let absent = admin.within("org_absent", &acme.role).unwrap();
        let refused = Postgres::opened(absent, false).await.err();
        assert!(
            matches!(&refused, Some(Error::Storage(why)) if why.contains("does not exist")),
            "a schema that does not exist holds no store: {refused:?}"
        );
    })
    .await;
}

/// The connection options of `location`, logged in as `user`.
fn as_user(location: &storage::Postgres, user: &str, password: &str) -> PgConnectOptions {
    location
        .url
        .parse::<PgConnectOptions>()
        .expect("the test database's URL")
        .username(user)
        .password(password)
}

#[tokio::test]
async fn changes_made_together_all_happen_or_none_do() {
    with_organizations(1, |admin, organizations| async move {
        let store = Postgres::opened(organizations[0].store_on(&admin), false)
            .await
            .unwrap()
            .shared()
            .await
            .unwrap();
        let said = |text: &str| {
            Episode::new(text, Id::new())
                .within(Scope::Project("helix".to_owned()))
                .trusted(Trust::Untrusted)
                .by("source:feed")
        };
        let all = [said("one"), said("two"), said("three")];
        let mut dropped = store.together().await.unwrap();
        dropped.record(&all).await.unwrap();
        drop(dropped);
        assert!(store.episodes().await.unwrap().is_empty(), "nothing stays");

        let mut written = store.together().await.unwrap();
        written.record(&all).await.unwrap();
        assert_eq!(
            written.holds(&[all[1].id, Id::new()]).await.unwrap(),
            [all[1].id]
        );
        written.finish().await.unwrap();
        let kept: Vec<Id> = store
            .episodes()
            .await
            .unwrap()
            .iter()
            .map(|one| one.id)
            .collect();
        assert_eq!(
            kept,
            all.iter().map(|one| one.id).collect::<Vec<_>>(),
            "in order"
        );
        let logged = store.changes(0, 10).await.unwrap();
        assert_eq!(logged.len(), 3, "each is in the change log");

        // A fact two of them support outlives one, and goes with both,
        // whoever confirmed it.
        let fact = Fact::new("Both say it.", vec![all[0].id, all[1].id], 0.8);
        store.assert_fact(&fact, None).await.unwrap();
        store.confirm(fact.id, "account:alice").await.unwrap();
        let mut first = store.together().await.unwrap();
        first.forget_quoted(&[all[0].id]).await.unwrap();
        first.finish().await.unwrap();
        assert!(store.fact(fact.id).await.unwrap().is_some());
        let mut second = store.together().await.unwrap();
        let gone = second.forget_quoted(&[all[1].id]).await.unwrap();
        assert!(gone.contains(&fact.id), "a yes to the text goes with it");
        second.finish().await.unwrap();
        assert!(store.fact(fact.id).await.unwrap().is_none());

        let personal = Episode::new("mine", Id::new()).by("account:alice");
        let mut refused = store.together().await.unwrap();
        assert!(refused.record(&[said("four"), personal]).await.is_err());
    })
    .await;
}

#[tokio::test]
async fn a_login_without_the_switch_reaches_no_organization() {
    with_organizations(1, |admin, organizations| async move {
        let acme = &organizations[0];
        let theirs = Episode::new("acme ships on Fridays", Id::new());
        Postgres::opened(acme.store_on(&admin), false)
            .await
            .unwrap()
            .record(&theirs)
            .await
            .unwrap();

        // The hosted service's login: no rights of its own, an empty
        // search_path, and each organization's role granted to it only to
        // switch to, as Postgres 16 and later grant it.
        let login = format!("{}_login", acme.schema);
        let password = Id::new().0.simple().to_string();
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
            "CREATE ROLE {login} LOGIN NOINHERIT PASSWORD '{password}';
                 GRANT {role} TO {login} WITH INHERIT FALSE, SET TRUE;
                 ALTER ROLE {login} SET search_path = ''",
            role = acme.role
        )))
        .execute(admin.pool())
        .await
        .unwrap();
        let Ok(storage::Location::Postgres(location)) =
            storage::Location::parse(&std::env::var(TEST_DATABASE).unwrap())
        else {
            unreachable!()
        };
        let pool = sqlx::postgres::PgPoolOptions::new()
            .max_connections(2)
            .connect_with(as_user(&location, &login, &password))
            .await
            .expect("the service's login");
        let service = Database::new(pool, location.pooled);

        let unswitched = Postgres::opened(service.clone(), false).await.err();
        assert!(
            matches!(&unswitched, Some(Error::Storage(why)) if why.contains("no schema")),
            "without the switch there is nowhere to write: {unswitched:?}"
        );
        let mut transaction = service.begin().await.unwrap();
        let read = sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
            "SELECT count(*) FROM {}.episodes",
            acme.schema
        )))
        .execute(&mut *transaction)
        .await
        .err()
        .map(|error| error.to_string());
        assert!(
            read.as_deref()
                .is_some_and(|why| why.contains("permission denied")),
            "and nothing to read, even by the schema's name: {read:?}"
        );
        drop(transaction);

        let switched = Postgres::opened(service.within(&acme.schema, &acme.role).unwrap(), false)
            .await
            .expect("the switch, by the right WITH SET TRUE gives");
        assert_eq!(ids(&switched.episodes().await.unwrap()), vec![theirs.id]);
        service.pool().close().await;
    })
    .await;
}

#[tokio::test]
async fn a_store_held_to_a_schema_never_creates_pgvector() {
    with_organizations(0, |admin, _| async move {
        let available: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector')",
        )
        .fetch_one(admin.pool())
        .await
        .unwrap();
        if !available {
            eprintln!("skipped: the server has no pgvector to refuse to create");
            return;
        }
        // A database of its own, where the extension is not installed,
        // and a role that could create it, so only the guard stops it.
        let name = format!("cortex_bare_{}", Id::new().0.simple());
        let role = format!("{name}_rw");
        for sql in [
            format!("CREATE DATABASE {name}"),
            format!("CREATE ROLE {role} NOLOGIN SUPERUSER"),
        ] {
            sqlx::raw_sql(sqlx::AssertSqlSafe(sql))
                .execute(admin.pool())
                .await
                .unwrap();
        }
        let Ok(storage::Location::Postgres(location)) =
            storage::Location::parse(&std::env::var(TEST_DATABASE).unwrap())
        else {
            unreachable!()
        };
        let options = location
            .url
            .parse::<PgConnectOptions>()
            .unwrap()
            .database(&name);
        let pool = sqlx::postgres::PgPoolOptions::new()
            .max_connections(2)
            .connect_with(options)
            .await
            .unwrap();
        let bare = Database::new(pool, location.pooled);
        let outcome = tokio::spawn({
            let bare = bare.clone();
            let role = role.clone();
            async move {
                sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
                    "CREATE SCHEMA org_bare AUTHORIZATION {role}"
                )))
                .execute(bare.pool())
                .await
                .unwrap();
                let installed = || async {
                    sqlx::query_scalar::<_, bool>(
                        "SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector')",
                    )
                    .fetch_one(bare.pool())
                    .await
                    .unwrap()
                };
                assert!(!installed().await, "a new database starts without it");
                let store = Postgres::opened(bare.within("org_bare", &role).unwrap(), true)
                    .await
                    .unwrap();
                assert_eq!(store.vectors(), &Vectors::Rust, "it scores in Rust instead");
                assert!(!installed().await, "and the extension was never created");
            }
        })
        .await;
        bare.pool().close().await;
        for sql in [
            format!("DROP DATABASE {name} WITH (FORCE)"),
            format!("DROP ROLE {role}"),
        ] {
            sqlx::raw_sql(sqlx::AssertSqlSafe(sql))
                .execute(admin.pool())
                .await
                .expect("the bare database dropped");
        }
        if let Err(error) = outcome {
            std::panic::resume_unwind(error.into_panic());
        }
    })
    .await;
}

#[tokio::test]
async fn each_organization_writes_under_its_own_lock() {
    with_organizations(2, |admin, organizations| async move {
        let [acme, globex] = &organizations[..] else {
            unreachable!()
        };
        let first = Postgres::opened(acme.store_on(&admin), false)
            .await
            .unwrap();
        let second = Postgres::opened(globex.store_on(&admin), false)
            .await
            .unwrap();

        // Whether a write in the organization `database` is held to could
        // take its lock now, asked without waiting for it.
        let free = |database: Database| async move {
            let mut transaction = database.begin().await.unwrap();
            let free: bool = database
                .scalar(
                    "SELECT pg_try_advisory_xact_lock(($1::bigint << 32) | oid::bigint)
                         FROM pg_namespace WHERE nspname = current_schema()",
                )
                .bind(WRITE_LOCK)
                .fetch_one(&mut *transaction)
                .await
                .unwrap();
            transaction.rollback().await.unwrap();
            free
        };

        // Opened first, since opening takes the write lock itself.
        let third = Postgres::opened(acme.store_on(&admin), false)
            .await
            .unwrap();
        let held = first.write().await.unwrap();
        assert!(!free(acme.store_on(&admin)).await, "its own lock is held");
        assert!(free(globex.store_on(&admin)).await, "another's is not");
        let elsewhere = Episode::new("written beside a held lock", Id::new());
        tokio::time::timeout(Duration::from_secs(10), second.record(&elsewhere))
            .await
            .expect("another organization does not wait")
            .unwrap();
        // A record in the same organization waits on the held lock: its
        // backend shows an advisory lock it has not been granted.
        let waiting = Episode::new("written after the lock", Id::new());
        let writer = {
            let waiting = waiting.clone();
            tokio::spawn(async move { third.record(&waiting).await })
        };
        let mut blocked = false;
        for _ in 0..100 {
            let mut transaction = admin.pool().begin().await.unwrap();
            blocked = sqlx::query_scalar(
                "SELECT EXISTS (
                         SELECT 1 FROM pg_locks
                         WHERE locktype = 'advisory' AND NOT granted
                           AND ((classid::bigint << 32) | objid::bigint) = (
                               SELECT ($1::bigint << 32) | oid::bigint
                               FROM pg_namespace WHERE nspname = $2
                           )
                     )",
            )
            .bind(WRITE_LOCK)
            .bind(&acme.schema)
            .fetch_one(&mut *transaction)
            .await
            .unwrap();
            transaction.rollback().await.unwrap();
            if blocked {
                break;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        assert!(blocked, "a record waits for its own organization's lock");
        assert!(!writer.is_finished());
        held.rollback().await.unwrap();
        writer.await.unwrap().unwrap();
        assert!(
            free(acme.store_on(&admin)).await,
            "and it ends with the transaction"
        );
        assert_eq!(ids(&first.episodes().await.unwrap()), vec![waiting.id]);
    })
    .await;
}

#[tokio::test]
async fn a_store_held_to_a_schema_uses_pgvector_where_it_is() {
    with_organizations(1, |admin, organizations| async move {
        let acme = &organizations[0];
        let mut transaction = admin.pool().begin().await.unwrap();
        let available: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector')",
        )
        .fetch_one(&mut *transaction)
        .await
        .unwrap();
        transaction.commit().await.unwrap();
        if !available {
            eprintln!("skipped: the server has no pgvector");
            return;
        }
        // Installed where the database keeps it, outside any
        // organization, as the conformance suites install it. Two suites
        // may race to create it, and the one that loses finds it made.
        let _ = sqlx::raw_sql("CREATE EXTENSION IF NOT EXISTS vector")
            .execute(admin.pool())
            .await;
        let mut connection = admin.pool().acquire().await.unwrap();
        let (home, _) = extension(&admin, &mut connection)
            .await
            .unwrap()
            .expect("pgvector installed");
        drop(connection);
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
            "SELECT pg_advisory_xact_lock({SHARED_GRANTS}); GRANT USAGE ON SCHEMA {} TO {}",
            identifier(&home),
            acme.role
        )))
        .execute(admin.pool())
        .await
        .unwrap();

        let store = Postgres::opened(acme.store_on(&admin), true).await.unwrap();
        assert_eq!(store.vectors(), &Vectors::Pgvector(home.clone()));
        let mut connection = admin.pool().acquire().await.unwrap();
        let (still, _) = extension(&admin, &mut connection).await.unwrap().unwrap();
        assert_eq!(still, home, "the extension stays where it was");
    })
    .await;
}

#[tokio::test]
async fn a_writer_waits_a_bounded_time_and_queues_before_it_takes_a_connection() {
    with_organizations(1, |admin, organizations| async move {
        let acme = &organizations[0];
        let short = Duration::from_millis(200);
        let first = Postgres::opened(acme.store_on(&admin), false)
            .await
            .unwrap();
        let other = Postgres::opened(acme.store_on(&admin).waiting(short), false)
            .await
            .unwrap();

        // Behind another store's held lock, the database stops the wait.
        let held = first.write().await.unwrap();
        let blocked = tokio::time::timeout(
            Duration::from_secs(10),
            other.record(&Episode::new("behind a held lock", Id::new())),
        )
        .await
        .expect("the wait is bounded")
        .err();
        assert!(
            matches!(&blocked, Some(Error::Busy(why)) if why.contains("lock timeout")),
            "the lock wait ends at lock_timeout: {blocked:?}"
        );
        held.rollback().await.unwrap();

        // Behind its own busy writers, a store turns the next one away
        // before it takes a connection.
        let single = Postgres::opened(acme.store_on(&admin).waiting(short), false)
            .await
            .unwrap()
            .writers(1);
        let busy = single.write().await.unwrap();
        let turned = single
            .record(&Episode::new("one writer too many", Id::new()))
            .await
            .err();
        assert!(
            matches!(&turned, Some(Error::Busy(why)) if why.contains("writers are all busy")),
            "the queue is bounded too: {turned:?}"
        );
        busy.rollback().await.unwrap();
        let after = Episode::new("written once the turn is free", Id::new());
        single.record(&after).await.unwrap();
        assert_eq!(ids(&single.episodes().await.unwrap()), vec![after.id]);
    })
    .await;
}
