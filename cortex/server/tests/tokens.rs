//! The service's own tokens: exchanged from a platform sign-in, bound to one
//! organization, checked on every request with a fresh word on membership.

use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};

use async_trait::async_trait;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use chrono::{DateTime, Duration, Utc};
use fusion_cortex_core::postgres::Database;
use fusion_cortex_server::{
    Authorizer, Claims, Keys, Kind, Member, Membership, Memberships, Organization, Refusal, Role,
    Server, Stores, LIFETIME,
};
use http_body_util::BodyExt;
use hyper::{body::Bytes, Request, StatusCode};
use serde_json::{json, Value};
use uuid::Uuid;

/// The Cortex client's id at the test platform.
const CORTEX: &str = "cortex-client";

/// A sign-in the test platform knows: who it is, the client it was issued
/// to, and the organization it answers for, which a careless platform may
/// get wrong.
#[derive(Clone)]
struct SignIn {
    account: String,
    client: Option<String>,
    answers_for: Option<Uuid>,
    signed_in_at: DateTime<Utc>,
}

/// A platform with fixed sign-ins and members a test can change. Like a
/// careless authorizer, its `member` and `viewer` accept any sign-in it
/// knows, client or session alike, so the service's own checks are what
/// the tests see.
struct Platform {
    sign_ins: HashMap<String, SignIn>,
    members: Mutex<HashMap<(String, Uuid), Role>>,
}

impl Platform {
    fn answer(&self, token: &str, organization: Uuid) -> Result<Member, Refusal> {
        // Like a platform that says so, an organization no one is in does
        // not exist.
        let known = self
            .members
            .lock()
            .unwrap()
            .keys()
            .any(|(_, held)| *held == organization);
        if !known {
            return Err(Refusal::not_found("No such organization."));
        }
        let sign_in = self
            .sign_ins
            .get(token)
            .ok_or_else(|| Refusal::signed_out("No such sign-in."))?;
        let role = self.still_of(&sign_in.account, organization)?;
        Ok(Member {
            account: sign_in.account.clone(),
            organization: sign_in.answers_for.unwrap_or(organization),
            role,
            signed_in_at: sign_in.signed_in_at,
            client: sign_in.client.clone(),
        })
    }

    fn still_of(&self, account: &str, organization: Uuid) -> Result<Role, Refusal> {
        self.members
            .lock()
            .unwrap()
            .get(&(account.to_owned(), organization))
            .copied()
            .ok_or_else(|| Refusal::forbidden("Not a member."))
    }
}

#[async_trait]
impl Authorizer for Platform {
    async fn member(&self, token: &str, organization: Uuid) -> Result<Member, Refusal> {
        self.answer(token, organization)
    }

    async fn viewer(&self, token: &str, organization: Uuid) -> Result<Member, Refusal> {
        self.answer(token, organization)
    }

    async fn still(&self, account: &str, organization: Uuid) -> Result<Role, Refusal> {
        self.still_of(account, organization)
    }

    async fn memberships(&self, token: &str) -> Result<Memberships, Refusal> {
        let sign_in = self
            .sign_ins
            .get(token)
            .ok_or_else(|| Refusal::signed_out("No such sign-in."))?;
        let organizations = self
            .members
            .lock()
            .unwrap()
            .iter()
            .filter(|((account, _), _)| *account == sign_in.account)
            .map(|((_, id), role)| Membership {
                id: *id,
                name: "Acme".to_owned(),
                role: *role,
            })
            .collect();
        Ok(Memberships {
            client: sign_in.client.clone(),
            organizations,
        })
    }

    async fn organization(&self, organization: Uuid) -> Result<Organization, Refusal> {
        Err(Refusal::not_found(format!("{organization}")))
    }
}

struct World {
    server: Server,
    platform: Arc<Platform>,
    acme: Uuid,
    globex: Uuid,
}

fn sign_in(account: &str, client: Option<&str>) -> SignIn {
    SignIn {
        account: account.to_owned(),
        client: client.map(str::to_owned),
        answers_for: None,
        signed_in_at: Utc::now() - Duration::minutes(2),
    }
}

fn world_with(keys: Keys, extra: &[(&str, SignIn)]) -> World {
    let (acme, globex) = (Uuid::now_v7(), Uuid::now_v7());
    let mut sign_ins = HashMap::from([
        ("cli-alice".to_owned(), sign_in("alice", Some(CORTEX))),
        ("page-alice".to_owned(), sign_in("alice", None)),
        (
            "folio-alice".to_owned(),
            sign_in("alice", Some("folio-mcp")),
        ),
    ]);
    for (token, sign_in) in extra {
        sign_ins.insert((*token).to_owned(), sign_in.clone());
    }
    let platform = Arc::new(Platform {
        sign_ins,
        members: Mutex::new(HashMap::from([
            (("alice".to_owned(), acme), Role::Member),
            (("alice".to_owned(), globex), Role::Member),
        ])),
    });
    let pool = sqlx::postgres::PgPoolOptions::new()
        .connect_lazy("postgres://nobody@127.0.0.1:1/nothing")
        .unwrap();
    let stores = Arc::new(Stores::new(Database::new(pool, false)));
    World {
        server: Server::new(platform.clone(), stores, keys, CORTEX),
        platform,
        acme,
        globex,
    }
}

fn world(keys: Keys) -> World {
    world_with(keys, &[])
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

fn claims(organization: Uuid, issued_at: DateTime<Utc>, expires_at: DateTime<Utc>) -> Claims {
    Claims {
        kind: Kind::Member,
        organization,
        account: "alice".to_owned(),
        signed_in_at: issued_at,
        issued_at,
        expires_at,
        source: None,
    }
}

#[tokio::test]
async fn a_cortex_sign_in_becomes_a_member_token_for_one_organization() {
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
        "a token is for its own organization"
    );
    assert_eq!(other["error"]["code"], "forbidden");
}

#[tokio::test]
async fn the_service_itself_checks_which_client_a_sign_in_was_issued_to() {
    let world = world(keys("k1"));
    // The platform answers for every sign-in it knows; the service refuses
    // the wrong client for each kind.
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
        "a client's sign-in makes no view token"
    );
    let (status, _) = exchange(&world.server, "/v1/token", Some("page-alice"), world.acme).await;
    assert_eq!(
        status,
        StatusCode::UNAUTHORIZED,
        "a session makes no member token"
    );
    let (status, _) = exchange(&world.server, "/v1/token", Some("folio-alice"), world.acme).await;
    assert_eq!(
        status,
        StatusCode::UNAUTHORIZED,
        "another client's sign-in makes none"
    );
    let (status, _) = exchange(
        &world.server,
        "/v1/view-token",
        Some("folio-alice"),
        world.acme,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    let (status, answer) = exchange(
        &world.server,
        "/v1/view-token",
        Some("page-alice"),
        world.acme,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{answer}");
    let (_, who) = me(&world.server, world.acme, &token(&answer)).await;
    assert_eq!(who["kind"], "view");
}

#[tokio::test]
async fn a_platform_answering_for_another_organization_or_from_the_future_is_refused() {
    let mut astray = sign_in("alice", Some(CORTEX));
    let elsewhere = Uuid::now_v7();
    astray.answers_for = Some(elsewhere);
    let mut ahead = sign_in("alice", Some(CORTEX));
    ahead.signed_in_at = Utc::now() + Duration::minutes(30);
    let mut odd = sign_in("al:ice", Some(CORTEX));
    odd.answers_for = None;
    let world = world_with(
        keys("k1"),
        &[("astray", astray), ("ahead", ahead), ("odd", odd)],
    );
    world
        .platform
        .members
        .lock()
        .unwrap()
        .insert(("al:ice".to_owned(), world.acme), Role::Member);

    let (status, _) = exchange(&world.server, "/v1/token", Some("astray"), world.acme).await;
    assert_eq!(
        status,
        StatusCode::FORBIDDEN,
        "the sign-in's organization must be the one asked"
    );
    let (status, _) = exchange(&world.server, "/v1/token", Some("ahead"), world.acme).await;
    assert_eq!(
        status,
        StatusCode::UNAUTHORIZED,
        "a sign-in time in the future"
    );
    let (status, _) = exchange(&world.server, "/v1/token", Some("odd"), world.acme).await;
    assert_eq!(
        status,
        StatusCode::BAD_GATEWAY,
        "an account it cannot write"
    );
}

#[tokio::test]
async fn an_organization_one_is_not_in_looks_like_one_that_does_not_exist() {
    let world = world(keys("k1"));
    let (status, absent) = exchange(
        &world.server,
        "/v1/token",
        Some("cli-alice"),
        Uuid::now_v7(),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    // Globex exists (bob is in it); alice is not in it.
    world
        .platform
        .members
        .lock()
        .unwrap()
        .insert(("bob".to_owned(), world.globex), Role::Member);
    world
        .platform
        .members
        .lock()
        .unwrap()
        .remove(&("alice".to_owned(), world.globex));
    let (status, outside) =
        exchange(&world.server, "/v1/token", Some("cli-alice"), world.globex).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(absent["error"], outside["error"], "one answer for both");
}

#[tokio::test]
async fn the_bearer_scheme_is_read_in_any_case_and_once() {
    let world = world(keys("k1"));
    let body = || Bytes::from(json!({ "organization": world.acme }).to_string());
    for header in [
        "BEARER cli-alice",
        "bearer\tcli-alice",
        "Bearer   cli-alice  ",
    ] {
        let request = Request::post("/v1/token")
            .header("authorization", header)
            .body(body())
            .unwrap();
        assert_eq!(
            call(&world.server, request).await.0,
            StatusCode::OK,
            "{header:?}"
        );
    }
    for header in ["Basic cli-alice", "Bearer", "cli-alice"] {
        let request = Request::post("/v1/token")
            .header("authorization", header)
            .body(body())
            .unwrap();
        assert_eq!(
            call(&world.server, request).await.0,
            StatusCode::UNAUTHORIZED,
            "{header:?}"
        );
    }
    let twice = Request::post("/v1/token")
        .header("authorization", "Bearer cli-alice")
        .header("authorization", "Bearer page-alice")
        .body(body())
        .unwrap();
    assert_eq!(call(&world.server, twice).await.0, StatusCode::UNAUTHORIZED);
    let unnamed = Request::post("/v1/token")
        .header("authorization", "Bearer cli-alice")
        .body(Bytes::from_static(b"{}"))
        .unwrap();
    assert_eq!(
        call(&world.server, unnamed).await.0,
        StatusCode::BAD_REQUEST
    );
}

#[tokio::test]
async fn a_forged_malformed_or_overlong_token_is_refused() {
    let (signing, pkcs8) = Keys::generate("k1").unwrap();
    let world = world(signing);
    let same = Keys::from_pkcs8("k1", &pkcs8).unwrap();
    let (_, answer) = exchange(&world.server, "/v1/token", Some("cli-alice"), world.acme).await;
    let good = token(&answer);
    let parts: Vec<&str> = good.split('.').collect();
    // The same key's signature over the same body, without the audience,
    // as a signature this key made for anything else would be.
    let unaddressed = {
        use aws_lc_rs::signature::Ed25519KeyPair;
        let pair = Ed25519KeyPair::from_pkcs8(&pkcs8).unwrap();
        let bare = pair.sign(format!("{}.{}", parts[0], parts[1]).as_bytes());
        format!(
            "{}.{}.{}",
            parts[0],
            parts[1],
            URL_SAFE_NO_PAD.encode(bare.as_ref())
        )
    };

    let mut changed: Value =
        serde_json::from_slice(&URL_SAFE_NO_PAD.decode(parts[1]).unwrap()).unwrap();
    changed["organization"] = json!(world.globex);
    let forged = format!(
        "{}.{}.{}",
        parts[0],
        URL_SAFE_NO_PAD.encode(changed.to_string()),
        parts[2]
    );
    let padded = format!("{}.{}=.{}", parts[0], parts[1], parts[2]);
    let now = Utc::now();
    let stranger = keys("k1").sign(&claims(world.acme, now, now + LIFETIME));
    let overlong = same.sign(&claims(
        world.acme,
        Utc::now(),
        Utc::now() + Duration::days(30),
    ));
    let ahead = same.sign(&claims(
        world.acme,
        Utc::now() + Duration::hours(1),
        Utc::now() + Duration::hours(1) + LIFETIME,
    ));
    for (token, why) in [
        (forged, "another organization written in"),
        (unaddressed, "a signature without the audience"),
        (
            format!("k9.{}.{}", parts[1], parts[2]),
            "a key it does not list",
        ),
        (format!("{good}.extra"), "four parts"),
        (format!("{}.{}.", parts[0], parts[1]), "an empty signature"),
        (padded, "a changed body"),
        (stranger, "another key under the same id"),
        (overlong, "a longer life than the service gives"),
        (ahead, "issued in the future"),
        ("not-a-token".to_owned(), "no token"),
    ] {
        let organization = if why.starts_with("another organization") {
            world.globex
        } else {
            world.acme
        };
        let (status, answer) = me(&world.server, organization, &token).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{why}: {answer}");
        assert_eq!(answer["error"]["code"], "signed_out", "{why}");
    }
}

#[tokio::test]
async fn a_token_out_of_date_is_refused_as_expired() {
    let (signing, pkcs8) = Keys::generate("k1").unwrap();
    let world = world(signing);
    let now = Utc::now();
    let old = Keys::from_pkcs8("k1", &pkcs8).unwrap().sign(&claims(
        world.acme,
        now - Duration::minutes(20),
        now - Duration::minutes(5),
    ));
    let (status, answer) = me(&world.server, world.acme, &old).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(answer["error"]["code"], "expired");
}

#[tokio::test]
async fn membership_and_role_are_asked_again_on_every_request() {
    let world = world(keys("k1"));
    let (_, answer) = exchange(&world.server, "/v1/token", Some("cli-alice"), world.acme).await;
    let token = token(&answer);
    assert_eq!(
        me(&world.server, world.acme, &token).await.1["role"],
        "member"
    );
    world
        .platform
        .members
        .lock()
        .unwrap()
        .insert(("alice".to_owned(), world.acme), Role::Admin);
    assert_eq!(
        me(&world.server, world.acme, &token).await.1["role"],
        "admin"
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
    assert!(
        keys("k1").also_checking("k1", &old_public).is_err(),
        "an id already listed is refused"
    );

    // Another service, whose platform also has alice in the organization the
    // old token names, checks it while the old key is still listed.
    let named = before.acme;
    for (service, holds) in [
        (
            world(keys("k2").also_checking(&old_id, &old_public).unwrap()),
            true,
        ),
        (world(keys("k2")), false),
    ] {
        service
            .platform
            .members
            .lock()
            .unwrap()
            .insert(("alice".to_owned(), named), Role::Member);
        let status = me(&service.server, named, &issued).await.0;
        assert_eq!(status == StatusCode::OK, holds, "{status}");
    }
}

async fn get(server: &Server, path: &str, bearer: Option<&str>) -> (StatusCode, Value) {
    let mut request = Request::get(path);
    if let Some(bearer) = bearer {
        request = request.header("authorization", format!("Bearer {bearer}"));
    }
    call(server, request.body(Bytes::new()).unwrap()).await
}

#[tokio::test]
async fn a_client_the_host_names_gets_a_member_token_and_nothing_of_a_sources() {
    let agent = ("agent-alice", sign_in("alice", Some("agent-client")));
    let world = world_with(keys("k1"), &[agent]);
    let agent = Some("agent-alice");
    let (status, _) = exchange(&world.server, "/v1/token", agent, world.acme).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "not until it is named");

    let server = world.server.also_from("agent-client").also_from("");
    let (status, answer) = exchange(&server, "/v1/token", agent, world.acme).await;
    assert_eq!(status, StatusCode::OK, "{answer}");
    assert_eq!(answer["kind"], "member");
    let (status, _) = get(&server, "/v1/organizations", agent).await;
    assert_eq!(status, StatusCode::OK);

    // Not a source's token, a request for one, or a page's token.
    for (route, asked) in [
        (
            "/v1/source-token",
            json!({ "organization": world.acme, "source": "work" }),
        ),
        (
            "/v1/source-requests",
            json!({
                "organization": world.acme,
                "source": "work",
                "scopes": ["workspace"],
                "kinds": ["issue"],
            }),
        ),
        ("/v1/view-token", json!({ "organization": world.acme })),
    ] {
        let request = Request::post(route)
            .header("authorization", "Bearer agent-alice")
            .body(Bytes::from(asked.to_string()))
            .unwrap();
        let (status, refused) = call(&server, request).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{route} {refused}");
    }

    // The Cortex client's sign-in goes on as before, and no other's starts.
    let (status, _) = exchange(&server, "/v1/token", Some("cli-alice"), world.acme).await;
    assert_eq!(status, StatusCode::OK);
    for other in ["folio-alice", "page-alice"] {
        let (status, _) = exchange(&server, "/v1/token", Some(other), world.acme).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{other}");
    }
}

#[tokio::test]
async fn a_service_says_how_to_sign_in_only_where_its_host_told_it() {
    let world = world(keys("k1"));
    let (status, _) = get(&world.server, "/v1/sign-in", None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    let server = world.server.signing_in(
        "https://auth.example.com/auth/v1",
        "https://app.example.com/memory",
    );
    let (status, door) = get(&server, "/v1/sign-in", None).await;
    assert_eq!(status, StatusCode::OK, "{door}");
    assert_eq!(door["client"], CORTEX);
    assert_eq!(door["issuer"], "https://auth.example.com/auth/v1");
    assert_eq!(door["approvals"], "https://app.example.com/memory");
}

#[tokio::test]
async fn only_the_cortex_client_lists_the_organizations_a_person_belongs_to() {
    let world = world(keys("k1"));
    let elsewhere = Uuid::now_v7();
    world
        .platform
        .members
        .lock()
        .unwrap()
        .insert(("bob".to_owned(), elsewhere), Role::Owner);
    let (status, listed) = get(&world.server, "/v1/organizations", Some("cli-alice")).await;
    assert_eq!(status, StatusCode::OK, "{listed}");
    let mut ids: Vec<&str> = listed["organizations"]
        .as_array()
        .unwrap()
        .iter()
        .map(|one| one["id"].as_str().unwrap())
        .collect();
    ids.sort_unstable();
    let mut mine = [world.acme.to_string(), world.globex.to_string()];
    mine.sort_unstable();
    assert_eq!(ids, mine, "her own, and not the one bob is in");
    assert_eq!(listed["organizations"][0]["role"], "member");

    for bearer in [
        None,
        Some("folio-alice"),
        Some("page-alice"),
        Some("nobody"),
    ] {
        let (status, refused) = get(&world.server, "/v1/organizations", bearer).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{bearer:?} {refused}");
    }
    // The service's own token is not a platform sign-in.
    let (_, answer) = exchange(&world.server, "/v1/token", Some("cli-alice"), world.acme).await;
    let (status, _) = get(&world.server, "/v1/organizations", Some(&token(&answer))).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}
