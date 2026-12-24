//! The service's seams: its answers, and each organization's store in a
//! schema and role of its own. The store tests need `CORTEX_POSTGRES_URL` to
//! name a database whose login is a superuser, as CI's is, and skip without.

use std::sync::Arc;

use async_trait::async_trait;
use fusion_cortex_core::{
    postgres::{Database, TEST_DATABASE},
    storage, Id,
};
use fusion_cortex_engram::{
    store::{Postgres, Store},
    Episode, Fact, Scope, Trust,
};
use fusion_cortex_server::{
    Authorizer, Member, Organization, Refusal, Role, Server, Stores, DELETED_ACCOUNT, SCHEMA,
};
use hyper::{body::Bytes, Request, StatusCode};
use uuid::Uuid;

/// An authorizer that knows no one.
struct Nobody;

#[async_trait]
impl Authorizer for Nobody {
    async fn member(&self, _: &str, _: Uuid) -> Result<Member, Refusal> {
        Err(Refusal::signed_out("No one is signed in."))
    }

    async fn viewer(&self, _: &str, _: Uuid) -> Result<Member, Refusal> {
        Err(Refusal::signed_out("No one is signed in."))
    }

    async fn still(&self, _: &str, _: Uuid) -> Result<Role, Refusal> {
        Err(Refusal::forbidden("No one is a member."))
    }

    async fn organization(&self, _: Uuid) -> Result<Organization, Refusal> {
        Err(Refusal::not_found("No organization has hosted memory."))
    }
}

/// A database the stores use, connected lazily, so a test that never
/// touches it needs no server.
fn lazy() -> Database {
    let url = std::env::var(TEST_DATABASE)
        .unwrap_or_else(|_| "postgres://nobody@127.0.0.1:1/nothing".to_owned());
    let Ok(storage::Location::Postgres(location)) = storage::Location::parse(&url) else {
        panic!("{TEST_DATABASE} is not a postgres:// URL");
    };
    let pool = sqlx::postgres::PgPoolOptions::new()
        .connect_lazy(&location.url)
        .unwrap();
    Database::new(pool, location.pooled)
}

async fn body(response: hyper::Response<fusion_cortex_server::Body>) -> serde_json::Value {
    use http_body_util::BodyExt;
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    serde_json::from_slice(&bytes).unwrap()
}

#[tokio::test]
async fn every_answer_carries_the_schema_version_and_an_unknown_route_is_not_found() {
    let keys = fusion_cortex_server::Keys::generate("k1").unwrap().0;
    let server = Server::new(
        Arc::new(Nobody),
        Arc::new(Stores::new(lazy())),
        keys,
        "cortex",
    );
    let health = server
        .respond(Request::get("/health").body(Bytes::new()).unwrap())
        .await;
    assert_eq!(health.status(), StatusCode::OK);
    assert_eq!(
        health.headers()["cortex-schema"],
        SCHEMA.to_string().as_str()
    );
    assert_eq!(body(health).await["schema"], SCHEMA);

    let missing = server
        .respond(Request::get("/v1/nothing").body(Bytes::new()).unwrap())
        .await;
    assert_eq!(missing.status(), StatusCode::NOT_FOUND);
    let refused = body(missing).await;
    assert_eq!(refused["error"]["code"], "not_found");
    assert_eq!(refused["schema"], SCHEMA);
}

/// Whether the test database's login is a superuser, which provisioning
/// organizations needs here.
async fn superuser(database: &Database) -> bool {
    if std::env::var(TEST_DATABASE).is_err() {
        eprintln!("skipped: set {TEST_DATABASE} to a Postgres database");
        return false;
    }
    let superuser: bool =
        sqlx::query_scalar("SELECT rolsuper FROM pg_roles WHERE rolname = current_user")
            .fetch_one(database.pool())
            .await
            .unwrap();
    if !superuser {
        eprintln!("skipped: {TEST_DATABASE} must log in as a superuser to make roles");
    }
    superuser
}

#[tokio::test]
async fn each_organization_is_provisioned_kept_apart_and_removed() {
    let database = lazy();
    if !superuser(&database).await {
        return;
    }
    let stores = Arc::new(Stores::new(database.clone()));
    let (acme, globex) = (Uuid::now_v7(), Uuid::now_v7());
    for organization in [acme, globex] {
        stores.provision(organization).await.unwrap();
        stores.provision(organization).await.unwrap();
    }
    let kept = Arc::clone(&stores);
    let outcome = async move {
        let stores = kept;
        let first = stores.store(acme).await.unwrap();
        let second = stores.store(globex).await.unwrap();
        assert!(first.is_shared() && second.is_shared());
        let said = Episode::new("acme ships on Fridays", Id::new())
            .within(Scope::Organization)
            .trusted(Trust::Workspace)
            .by("account:alice");
        first.record(&said).await.unwrap();
        assert_eq!(first.episodes().await.unwrap().len(), 1);
        assert!(
            second.episodes().await.unwrap().is_empty(),
            "nothing crosses"
        );
        let personal = Episode::new("mine", Id::new()).by("account:alice");
        assert!(
            first.record(&personal).await.is_err(),
            "shared: nothing personal"
        );
    };
    let result = tokio::spawn(outcome).await;
    for organization in [acme, globex] {
        stores.remove(organization).await.unwrap();
    }
    let left: i64 =
        sqlx::query_scalar("SELECT count(*) FROM pg_namespace WHERE nspname = ANY($1::text[])")
            .bind(vec![Stores::schema(acme), Stores::schema(globex)])
            .fetch_one(database.pool())
            .await
            .unwrap();
    assert_eq!(left, 0, "removing drops the schema");
    if let Err(error) = result {
        std::panic::resume_unwind(error.into_panic());
    }
}

/// Starts building `store`'s index of its change log, as another instance of
/// the service would: a removal here holds no handle on it.
fn elsewhere(store: Postgres) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        // Ended by the removal, or done before it.
        let _ = store.index_changes_by_time().await;
    })
}

#[tokio::test]
async fn a_removal_ends_an_index_build_that_would_hold_it_up() {
    let database = lazy();
    if !superuser(&database).await {
        return;
    }
    let stores = Stores::new(database.clone());
    let organization = Uuid::now_v7();
    stores.provision(organization).await.unwrap();
    let store = stores.store(organization).await.unwrap();
    // A build waits for every older snapshot in the database, so this one
    // keeps it part way for as long as the spec needs.
    let mut older = database.pool().begin().await.unwrap();
    sqlx::raw_sql("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ; SELECT 1")
        .execute(&mut *older)
        .await
        .unwrap();
    let build = elsewhere(store);
    let soon = std::time::Duration::from_secs(20);
    tokio::time::timeout(soon, async {
        loop {
            let begun: bool = sqlx::query_scalar(
                "SELECT EXISTS (SELECT 1 FROM pg_class
                 WHERE relname = 'changes_by_at' AND relnamespace::regnamespace::text = $1)",
            )
            .bind(Stores::schema(organization))
            .fetch_one(database.pool())
            .await
            .unwrap();
            if begun {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(5)).await;
        }
    })
    .await
    .expect("the build began");
    assert!(!build.is_finished(), "it is part way");

    tokio::time::timeout(soon, stores.remove(organization))
        .await
        .expect("the removal waits for no build")
        .unwrap();
    build.await.unwrap();
    older.rollback().await.unwrap();
    let left: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $1)")
            .bind(format!("{}_rw", Stores::schema(organization)))
            .fetch_one(database.pool())
            .await
            .unwrap();
    assert!(!left, "the schema and its role are gone");
}

#[tokio::test]
async fn a_removal_beside_an_index_build_never_fails_wherever_the_build_is() {
    let database = lazy();
    if !superuser(&database).await {
        return;
    }
    let stores = Stores::new(database.clone());
    for round in 0..30 {
        let organization = Uuid::now_v7();
        stores.provision(organization).await.unwrap();
        let store = stores.store(organization).await.unwrap();
        let build = elsewhere(store);
        // From before the build's connection to after its last step.
        tokio::time::sleep(std::time::Duration::from_millis(round)).await;
        let removed = stores.remove(organization).await;
        assert!(removed.is_ok(), "{round} ms into a build: {removed:?}");
        build.await.unwrap();
    }
}

/// An episode `author` shared with the organization.
fn said(text: &str, author: &str) -> Episode {
    Episode::new(text, Id::new())
        .within(Scope::Organization)
        .trusted(Trust::Workspace)
        .by(author)
}

/// Writes a request by `author` in each of `states`, as the service would.
async fn ask_as(held: &Database, author: &str, states: &[&str]) {
    let mut transaction = held.begin().await.unwrap();
    for state in states {
        sqlx::query(
            "INSERT INTO requests (id, author, kind, via, model, items, state, created_at, expires_at)
             VALUES ($1, $2, 'share', 'cortex share', NULL,
                     '[{\"text\": \"her words\"}]'::jsonb, $3, now(), now() + interval '1 day')",
        )
        .bind(Uuid::now_v7())
        .bind(author)
        .bind(state)
        .execute(&mut *transaction)
        .await
        .unwrap();
    }
    transaction.commit().await.unwrap();
}

/// Every request's author, state and items, by state.
async fn requests_in(held: &Database) -> Vec<(String, String, serde_json::Value)> {
    let mut transaction = held.begin().await.unwrap();
    let requests = sqlx::query_as("SELECT author, state, items FROM requests ORDER BY state")
        .fetch_all(&mut *transaction)
        .await
        .unwrap();
    transaction.commit().await.unwrap();
    requests
}

#[tokio::test]
async fn an_expired_request_goes_with_no_pass_over_its_organization() {
    let database = lazy();
    if !superuser(&database).await {
        return;
    }
    let stores = Stores::new(database);
    let organization = Uuid::now_v7();
    stores.provision(organization).await.unwrap();
    assert_eq!(
        stores.clear_requests(organization).await.unwrap(),
        0,
        "a store never opened has none"
    );
    let held = stores.held(organization).unwrap();
    ask_as(&held, "account:alice", &["pending"]).await;
    let mut transaction = held.begin().await.unwrap();
    sqlx::query("UPDATE requests SET expires_at = now() - interval '1 minute'")
        .execute(&mut *transaction)
        .await
        .unwrap();
    transaction.commit().await.unwrap();
    ask_as(&held, "account:bob", &["pending"]).await;
    assert_eq!(stores.clear_requests(organization).await.unwrap(), 1);
    let left = requests_in(&held).await;
    assert_eq!(left.len(), 1, "{left:?}");
    assert_eq!(left[0].0, "account:bob", "one that still waits stays");
    stores.remove(organization).await.unwrap();
}

/// Every place in `held`'s schema that still holds `text`, as `table.column`:
/// asked of the catalog, so a column added later is asked too.
async fn places_holding(held: &Database, text: &str) -> Vec<String> {
    let mut transaction = held.begin().await.unwrap();
    let columns: Vec<(String, String)> = sqlx::query_as(
        "SELECT c.table_name::text, c.column_name::text
             FROM information_schema.columns c
             JOIN information_schema.tables t USING (table_schema, table_name)
             WHERE c.table_schema = current_schema() AND t.table_type = 'BASE TABLE'",
    )
    .fetch_all(&mut *transaction)
    .await
    .unwrap();
    let mut places = Vec::new();
    for (table, column) in columns {
        let found: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            r#"SELECT EXISTS (SELECT 1 FROM "{table}" WHERE position($1 IN "{column}"::text) > 0)"#
        )))
        .bind(text)
        .fetch_one(&mut *transaction)
        .await
        .unwrap();
        if found {
            places.push(format!("{table}.{column}"));
        }
    }
    transaction.commit().await.unwrap();
    places.sort();
    places
}

/// What `account` read, approved, asked and set, one row in each table that
/// keeps who did it.
async fn acted(held: &Database, account: &str) {
    let mut transaction = held.begin().await.unwrap();
    let source = account.replace(':', "-");
    let sql = format!(
        "INSERT INTO reads (author, kind, route, facts) VALUES ('{account}', 'member', 'nearest', '{{}}');
         INSERT INTO contest_rechecks (author, facts) VALUES ('{account}', '{{}}');
         INSERT INTO organization_settings (name, value, set_by, set_at)
             VALUES ('{source}', true, '{account}', now());
         INSERT INTO source_grants (name, scopes, kinds, writer, hourly, daily, approved_by, approved_at,
                 trusted_kinds, trusted_by, trusted_at)
             VALUES ('{source}', '{{helix}}', '{{pr}}', 'github', 1, 1, '{account}', now(),
                 '{{pr}}', '{account}', now());
         INSERT INTO policy_trusted (episode, source, key, kind, enabled_by, enabled_at, raised_at, facts)
             VALUES (gen_random_uuid(), '{source}', '1', 'pr', '{account}', now(), now(), '{{}}');
         INSERT INTO source_items (source, key, hash, episode, principal, replaced_principal, batch, written_at)
             VALUES ('{source}', '1', 'h', gen_random_uuid(), '{account}', '{account}', gen_random_uuid(), now());
         INSERT INTO source_requests (id, name, writer, asked_by, asked_at, expires_at, state, replaces_writer, decided_by)
             VALUES (gen_random_uuid(), 'shared-name', 'github', '{account}', now(), now() + interval '1 day',
                     'open', 'owner', NULL),
                    (gen_random_uuid(), 'decided-name', 'github', 'github:acme/web', now(), now(),
                     'declined', NULL, '{account}');"
    );
    sqlx::raw_sql(sqlx::AssertSqlSafe(sql))
        .execute(&mut *transaction)
        .await
        .unwrap();
    transaction.commit().await.unwrap();
}

#[tokio::test]
async fn a_deleted_account_is_named_nowhere_in_what_it_read_approved_or_set() {
    let database = lazy();
    if !superuser(&database).await {
        return;
    }
    let stores = Stores::new(database);
    let organization = Uuid::now_v7();
    stores.provision(organization).await.unwrap();
    let store = stores.store(organization).await.unwrap();
    let held = stores.held(organization).unwrap();
    let accounts = ["alice-1f0c", "bob-77d2", "carol-93ab"];
    for account in accounts {
        let author = format!("account:{account}");
        store
            .record(&said("we ship on Fridays", &author))
            .await
            .unwrap();
        ask_as(&held, &author, &["pending"]).await;
        acted(&held, &author).await;
    }
    assert!(
        places_holding(&held, "account:alice-1f0c").await.len() >= 12,
        "each table that keeps who did it was written"
    );
    // Two people who each had a request open for one source take one name.
    for account in ["alice-1f0c", "bob-77d2"] {
        stores.relabel(organization, account).await.unwrap();
        let author = format!("account:{account}");
        assert_eq!(places_holding(&held, &author).await, Vec::<String>::new());
    }
    let mut transaction = held.begin().await.unwrap();
    let open: Vec<String> =
        sqlx::query_scalar("SELECT asked_by FROM source_requests WHERE state = 'open'")
            .fetch_all(&mut *transaction)
            .await
            .unwrap();
    transaction.commit().await.unwrap();
    assert_eq!(open, ["account:carol-93ab"], "another person's stays");
    stores.remove(organization).await.unwrap();
}

/// Two deleted accounts share one name, and one's fact never replaces the
/// other's: a person decides between them.
#[tokio::test]
async fn a_deleted_accounts_fact_contests_and_never_replaces() {
    let database = lazy();
    if !superuser(&database).await {
        return;
    }
    let stores = Stores::new(database);
    let organization = Uuid::now_v7();
    stores.provision(organization).await.unwrap();
    let store = stores.store(organization).await.unwrap();
    let hers = said("We ship on Fridays.", "account:alice");
    let his = said("We ship on Mondays.", "account:bob");
    for episode in [&hers, &his] {
        store.record(episode).await.unwrap();
    }
    let friday = Fact::new("We ship on Fridays.", vec![hers.id], 0.9).within(Scope::Organization);
    store.assert_fact(&friday, None).await.unwrap();
    // Both are deleted before his note is read.
    stores.relabel(organization, "alice").await.unwrap();
    stores.relabel(organization, "bob").await.unwrap();
    let monday = Fact::new("We ship on Mondays.", vec![his.id], 0.9).within(Scope::Organization);
    store.assert_fact(&monday, Some(friday.id)).await.unwrap();
    let first = store.fact(friday.id).await.unwrap().unwrap();
    let second = store.fact(monday.id).await.unwrap().unwrap();
    stores.remove(organization).await.unwrap();
    assert_eq!(first.superseded_by, None, "hers stands");
    assert_eq!(second.contests, Some(friday.id), "and his contests it");
}

#[tokio::test]
async fn a_deleted_account_is_relabeled_and_its_organizations_are_listed() {
    let database = lazy();
    if !superuser(&database).await {
        return;
    }
    let stores = Arc::new(Stores::new(database.clone()));
    let (acme, globex, unopened) = (Uuid::now_v7(), Uuid::now_v7(), Uuid::now_v7());
    for organization in [acme, globex, unopened] {
        stores.provision(organization).await.unwrap();
    }
    let kept = Arc::clone(&stores);
    let outcome = async move {
        let stores = kept;
        let listed = stores.organizations().await.unwrap();
        assert!(
            [acme, globex, unopened]
                .iter()
                .all(|one| listed.contains(one)),
            "{listed:?}"
        );
        let store = stores.store(acme).await.unwrap();
        let hers = said("acme ships on Fridays", "account:alice");
        store.record(&hers).await.unwrap();
        store
            .record(&said("acme is in Leeds", "account:bob"))
            .await
            .unwrap();
        let fact =
            Fact::new("acme ships on Fridays", vec![hers.id], 0.9).within(Scope::Organization);
        store.assert_fact(&fact, None).await.unwrap();
        assert_eq!(store.owned("account:alice").await.unwrap(), vec![fact.id]);
        let held = stores.held(acme).unwrap();
        ask_as(&held, "account:alice", &["pending", "approved"]).await;
        let theirs = stores.store(globex).await.unwrap();
        theirs
            .record(&said("globex ships on Mondays", "account:alice"))
            .await
            .unwrap();

        stores.relabel(acme, "alice").await.unwrap();
        stores.relabel(acme, "alice").await.unwrap();
        stores
            .relabel(unopened, "alice")
            .await
            .expect("a store never opened relabels too");

        assert_eq!(store.authored("account:alice").await.unwrap(), Vec::new());
        assert_eq!(
            store.authored(DELETED_ACCOUNT).await.unwrap(),
            vec![hers.id]
        );
        assert_eq!(
            store.authored("account:bob").await.unwrap().len(),
            1,
            "only theirs"
        );
        assert_eq!(store.owned(DELETED_ACCOUNT).await.unwrap(), vec![fact.id]);
        let logged: Vec<String> = store
            .changes(0, 100)
            .await
            .unwrap()
            .into_iter()
            .filter_map(|change| change.author)
            .collect();
        assert!(
            !logged.iter().any(|author| author == "account:alice"),
            "{logged:?}"
        );
        let requests = requests_in(&held).await;
        assert_eq!(
            requests,
            vec![
                (
                    DELETED_ACCOUNT.to_owned(),
                    "approved".to_owned(),
                    serde_json::json!([])
                ),
                (
                    DELETED_ACCOUNT.to_owned(),
                    "withdrawn".to_owned(),
                    serde_json::json!([])
                ),
            ],
            "every request loses her words, and a waiting one is withdrawn"
        );
        assert_eq!(
            theirs.authored("account:alice").await.unwrap().len(),
            1,
            "another organization is not touched"
        );
        assert!(stores.relabel(acme, "not an account").await.is_err());
    };
    let result = tokio::spawn(outcome).await;
    for organization in [acme, globex, unopened] {
        stores.remove(organization).await.unwrap();
    }
    assert!(!stores.organizations().await.unwrap().contains(&acme));
    if let Err(error) = result {
        std::panic::resume_unwind(error.into_panic());
    }
}
