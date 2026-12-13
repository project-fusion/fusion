//! The service's seams: its answers, and each organization's store in a
//! schema and role of its own. The store tests need `CORTEX_POSTGRES_URL` to
//! name a database whose login is a superuser, as CI's is, and skip without.

use std::sync::Arc;

use async_trait::async_trait;
use fusion_cortex_core::{
    postgres::{Database, TEST_DATABASE},
    storage, Id,
};
use fusion_cortex_engram::{store::Store, Episode, Scope, Trust};
use fusion_cortex_server::{
    Authorizer, Member, Organization, Refusal, Role, Server, Stores, SCHEMA,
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

async fn body(response: hyper::Response<http_body_util::Full<Bytes>>) -> serde_json::Value {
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
