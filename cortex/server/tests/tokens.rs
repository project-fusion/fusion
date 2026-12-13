//! The service's own tokens: exchanged from a platform sign-in, bound to one
//! organization, checked on every request with a fresh word on membership.

use std::{
    collections::{HashMap, HashSet},
    sync::{Arc, Mutex},
};

use async_trait::async_trait;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use chrono::{Duration, Utc};
use fusion_cortex_core::postgres::Database;
use fusion_cortex_server::{
    Authorizer, Claims, Keys, Kind, Member, Organization, Refusal, Role, Server, Stores,
};
use http_body_util::BodyExt;
use hyper::{body::Bytes, Request, StatusCode};
use serde_json::{json, Value};
use uuid::Uuid;

/// A platform with fixed sign-ins: client tokens and session tokens, each
/// naming a person, and the members of each organization, which a test can
/// change.
struct Platform {
    clients: HashMap<String, String>,
    sessions: HashMap<String, String>,
    members: Mutex<HashSet<(String, Uuid)>>,
}

impl Platform {
    fn person(&self, account: &str, organization: Uuid) -> Result<Member, Refusal> {
        if !self
            .members
            .lock()
            .unwrap()
            .contains(&(account.to_owned(), organization))
        {
            return Err(Refusal::forbidden("Not a member."));
        }
        Ok(Member {
            account: account.to_owned(),
            organization,
            role: Role::Member,
            signed_in_at: Utc::now() - Duration::minutes(2),
        })
    }
}

#[async_trait]
impl Authorizer for Platform {
    async fn member(&self, token: &str, organization: Uuid) -> Result<Member, Refusal> {
        let account = self
            .clients
            .get(token)
            .ok_or_else(|| Refusal::signed_out("Not a client token."))?;
        self.person(account, organization)
    }

    async fn viewer(&self, token: &str, organization: Uuid) -> Result<Member, Refusal> {
        let account = self
            .sessions
            .get(token)
            .ok_or_else(|| Refusal::signed_out("Not a person's own session."))?;
        self.person(account, organization)
    }

    async fn still(&self, account: &str, organization: Uuid) -> Result<Role, Refusal> {
        self.person(account, organization).map(|member| member.role)
    }

    async fn organization(&self, organization: Uuid) -> Result<Organization, Refusal> {
        Ok(Organization {
            id: organization,
            embedding_model: None,
            facts: 10_000,
        })
    }
}

struct World {
    server: Server,
    platform: Arc<Platform>,
    acme: Uuid,
    globex: Uuid,
}

fn world(keys: Keys) -> World {
    let (acme, globex) = (Uuid::now_v7(), Uuid::now_v7());
    let platform = Arc::new(Platform {
        clients: HashMap::from([("cli-alice".to_owned(), "alice".to_owned())]),
        sessions: HashMap::from([("page-alice".to_owned(), "alice".to_owned())]),
        members: Mutex::new(HashSet::from([
            ("alice".to_owned(), acme),
            ("alice".to_owned(), globex),
        ])),
    });
    let pool = sqlx::postgres::PgPoolOptions::new()
        .connect_lazy("postgres://nobody@127.0.0.1:1/nothing")
        .unwrap();
    let stores = Arc::new(Stores::new(Database::new(pool, false)));
    World {
        server: Server::new(platform.clone(), stores, keys),
        platform,
        acme,
        globex,
    }
}

fn keys(id: &str) -> Keys {
    Keys::generate(id).unwrap().0
}

async fn call(server: &Server, request: Request<Bytes>) -> (StatusCode, Value) {
    let response = server.respond(request).await;
    let status = response.status();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    (status, serde_json::from_slice(&bytes).unwrap())
}

async fn exchange(
    server: &Server,
    route: &str,
    bearer: Option<&str>,
    organization: Uuid,
) -> (StatusCode, Value) {
    let mut request = Request::post(route);
    if let Some(bearer) = bearer {
        request = request.header("authorization", format!("Bearer {bearer}"));
    }
    let body = json!({ "organization": organization }).to_string();
    call(server, request.body(Bytes::from(body)).unwrap()).await
}

async fn me(server: &Server, organization: Uuid, token: &str) -> (StatusCode, Value) {
    let request = Request::get(format!("/v1/{organization}/me"))
        .header("authorization", format!("Bearer {token}"))
        .body(Bytes::new())
        .unwrap();
    call(server, request).await
}

fn token(answer: &Value) -> String {
    answer["token"].as_str().unwrap().to_owned()
}

#[tokio::test]
async fn a_client_sign_in_becomes_a_member_token_for_one_organization() {
    let world = world(keys("k1"));
    let (status, answer) =
        exchange(&world.server, "/v1/token", Some("cli-alice"), world.acme).await;
    assert_eq!(status, StatusCode::OK, "{answer}");
    assert_eq!(answer["kind"], "member");
    let token = token(&answer);

    let (status, who) = me(&world.server, world.acme, &token).await;
    assert_eq!(status, StatusCode::OK, "{who}");
    assert_eq!(who["account"], "alice");
    assert_eq!(who["role"], "member");

    let (status, other) = me(&world.server, world.globex, &token).await;
    assert_eq!(
        status,
        StatusCode::FORBIDDEN,
        "a token is for its own organization only"
    );
    assert_eq!(other["error"]["code"], "forbidden");
}

#[tokio::test]
async fn a_view_token_comes_only_from_a_persons_own_session() {
    let world = world(keys("k1"));
    let (status, _) = exchange(
        &world.server,
        "/v1/view-token",
        Some("cli-alice"),
        world.acme,
    )
    .await;
    assert_eq!(
        status,
        StatusCode::UNAUTHORIZED,
        "a client's token makes no view token"
    );
    let (status, answer) = exchange(
        &world.server,
        "/v1/view-token",
        Some("page-alice"),
        world.acme,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{answer}");
    assert_eq!(answer["kind"], "view");
    let (_, who) = me(&world.server, world.acme, &token(&answer)).await;
    assert_eq!(who["kind"], "view");

    let (status, _) = exchange(&world.server, "/v1/token", Some("page-alice"), world.acme).await;
    assert_eq!(
        status,
        StatusCode::UNAUTHORIZED,
        "nor a session a member token"
    );
}

#[tokio::test]
async fn no_token_a_forged_one_or_an_old_one_is_refused() {
    let world = world(keys("k1"));
    let (status, _) = exchange(&world.server, "/v1/token", None, world.acme).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let request = Request::post("/v1/token")
        .header("authorization", "Bearer cli-alice")
        .body(Bytes::from_static(b"{}"))
        .unwrap();
    assert_eq!(
        call(&world.server, request).await.0,
        StatusCode::BAD_REQUEST
    );

    let (_, answer) = exchange(&world.server, "/v1/token", Some("cli-alice"), world.acme).await;
    let good = token(&answer);
    let parts: Vec<&str> = good.split('.').collect();

    // Another organization written into the claims breaks the signature.
    let mut claims: Value =
        serde_json::from_slice(&URL_SAFE_NO_PAD.decode(parts[1]).unwrap()).unwrap();
    claims["organization"] = json!(world.globex);
    let forged = format!(
        "{}.{}.{}",
        parts[0],
        URL_SAFE_NO_PAD.encode(claims.to_string()),
        parts[2]
    );
    assert_eq!(
        me(&world.server, world.globex, &forged).await.0,
        StatusCode::UNAUTHORIZED
    );

    // A key the service does not list, and a token signed by another key.
    let stranger = keys("k1").sign(&Claims {
        kind: Kind::Member,
        organization: world.acme,
        account: "alice".to_owned(),
        signed_in_at: Utc::now(),
        issued_at: Utc::now(),
        expires_at: Utc::now() + Duration::minutes(5),
    });
    assert_eq!(
        me(&world.server, world.acme, &stranger).await.0,
        StatusCode::UNAUTHORIZED
    );
    let renamed = format!("k9.{}.{}", parts[1], parts[2]);
    assert_eq!(
        me(&world.server, world.acme, &renamed).await.0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        me(&world.server, world.acme, "not-a-token").await.0,
        StatusCode::UNAUTHORIZED
    );
}

#[tokio::test]
async fn a_token_out_of_date_is_refused_as_expired() {
    let (signing, pkcs8) = Keys::generate("k1").unwrap();
    let world = world(signing);
    let old = Keys::from_pkcs8("k1", &pkcs8).unwrap().sign(&Claims {
        kind: Kind::Member,
        organization: world.acme,
        account: "alice".to_owned(),
        signed_in_at: Utc::now() - Duration::hours(1),
        issued_at: Utc::now() - Duration::minutes(20),
        expires_at: Utc::now() - Duration::minutes(5),
    });
    let (status, answer) = me(&world.server, world.acme, &old).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(answer["error"]["code"], "expired");
}

#[tokio::test]
async fn a_member_removed_is_refused_at_once_whatever_their_token_says() {
    let world = world(keys("k1"));
    let (_, answer) = exchange(&world.server, "/v1/token", Some("cli-alice"), world.acme).await;
    let token = token(&answer);
    assert_eq!(
        me(&world.server, world.acme, &token).await.0,
        StatusCode::OK
    );
    world
        .platform
        .members
        .lock()
        .unwrap()
        .remove(&("alice".to_owned(), world.acme));
    assert_eq!(
        me(&world.server, world.acme, &token).await.0,
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn a_rotated_key_checks_its_tokens_until_it_is_dropped() {
    let (old, _) = Keys::generate("k1").unwrap();
    let (old_id, old_public) = {
        let (id, public) = old.public();
        (id.to_owned(), public.to_vec())
    };
    let before = world(old);
    let (_, answer) = exchange(&before.server, "/v1/token", Some("cli-alice"), before.acme).await;
    let issued = token(&answer);

    // Another service, whose platform also has alice in the organization
    // the old token names, checks it while the old key is still listed.
    let named = before.acme;
    let rotated = world(keys("k2").also_checking(&old_id, &old_public).unwrap());
    rotated
        .platform
        .members
        .lock()
        .unwrap()
        .insert(("alice".to_owned(), named));
    assert_eq!(
        me(&rotated.server, named, &issued).await.0,
        StatusCode::OK,
        "still checked"
    );

    let dropped = world(keys("k2"));
    dropped
        .platform
        .members
        .lock()
        .unwrap()
        .insert(("alice".to_owned(), named));
    assert_eq!(
        me(&dropped.server, named, &issued).await.0,
        StatusCode::UNAUTHORIZED,
        "dropped"
    );
}
