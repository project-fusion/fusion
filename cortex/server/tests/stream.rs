//! The change stream against a real database: what is in the log, what
//! commits after, resuming, and closing when the token or the membership
//! ends. They need `CORTEX_POSTGRES_URL` to name a database whose login is a
//! superuser, as CI's is, and skip without.

use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};

use async_trait::async_trait;
use chrono::Utc;
use fusion_cortex_core::{
    postgres::{Database, TEST_DATABASE},
    storage,
};
use fusion_cortex_server::{
    Authorizer, Body, Claims, Keys, Kind, Member, Organization, Refusal, Role, Server, Stores,
};
use http_body_util::BodyExt;
use hyper::{body::Bytes, Method, Request, StatusCode};
use serde_json::{json, Value};
use uuid::Uuid;

const CORTEX: &str = "cortex-client";

struct Platform {
    organization: Uuid,
    members: Mutex<HashMap<String, Role>>,
    /// Whether the platform does not answer now.
    away: std::sync::atomic::AtomicBool,
}

impl Platform {
    fn sign_in(&self, token: &str, organization: Uuid) -> Result<Member, Refusal> {
        let (kind, name) = token
            .split_once('-')
            .ok_or_else(|| Refusal::signed_out("No such sign-in."))?;
        let role = self.still_of(name, organization)?;
        Ok(Member {
            account: name.to_owned(),
            organization,
            role,
            signed_in_at: Utc::now(),
            client: (kind == "cli").then(|| CORTEX.to_owned()),
        })
    }

    fn still_of(&self, account: &str, organization: Uuid) -> Result<Role, Refusal> {
        if self.away.load(std::sync::atomic::Ordering::SeqCst) {
            return Err(Refusal::unavailable("The platform is away."));
        }
        if organization != self.organization {
            return Err(Refusal::forbidden("Not a member."));
        }
        self.members
            .lock()
            .unwrap()
            .get(account)
            .copied()
            .ok_or_else(|| Refusal::forbidden("Not a member."))
    }
}

#[async_trait]
impl Authorizer for Platform {
    async fn member(&self, token: &str, organization: Uuid) -> Result<Member, Refusal> {
        self.sign_in(token, organization)
    }

    async fn viewer(&self, token: &str, organization: Uuid) -> Result<Member, Refusal> {
        self.sign_in(token, organization)
    }

    async fn still(&self, account: &str, organization: Uuid) -> Result<Role, Refusal> {
        self.still_of(account, organization)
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
    stores: Arc<Stores>,
    organization: Uuid,
    signer: Keys,
}

async fn world(recheck: Duration) -> Option<World> {
    let Ok(url) = std::env::var(TEST_DATABASE) else {
        eprintln!("skipped: set {TEST_DATABASE} to a Postgres database");
        return None;
    };
    let Ok(storage::Location::Postgres(location)) = storage::Location::parse(&url) else {
        panic!("{TEST_DATABASE} is not a postgres:// URL");
    };
    let database = Database::connect(&location).await.unwrap();
    let superuser: bool =
        sqlx::query_scalar("SELECT rolsuper FROM pg_roles WHERE rolname = current_user")
            .fetch_one(database.pool())
            .await
            .unwrap();
    if !superuser {
        eprintln!("skipped: {TEST_DATABASE} must log in as a superuser to make roles");
        return None;
    }
    let organization = Uuid::now_v7();
    let stores = Arc::new(Stores::new(database));
    stores.provision(organization).await.unwrap();
    let platform = Arc::new(Platform {
        organization,
        members: Mutex::new(HashMap::from([
            ("alice".to_owned(), Role::Member),
            ("bob".to_owned(), Role::Member),
            ("carol".to_owned(), Role::Admin),
        ])),
        away: std::sync::atomic::AtomicBool::new(false),
    });
    let (keys, pkcs8) = Keys::generate("k1").unwrap();
    let server =
        Server::new(platform.clone(), Arc::clone(&stores), keys, CORTEX).rechecking(recheck);
    Some(World {
        server,
        platform,
        stores,
        organization,
        signer: Keys::from_pkcs8("k1", &pkcs8).unwrap(),
    })
}

impl World {
    fn token(&self, kind: Kind, account: &str, lasting: chrono::Duration) -> String {
        let now = Utc::now();
        self.signer.sign(&Claims {
            kind,
            organization: self.organization,
            account: account.to_owned(),
            signed_in_at: now,
            issued_at: now,
            expires_at: now + lasting,
            source: None,
        })
    }

    async fn send(
        &self,
        token: &str,
        method: Method,
        path: &str,
        body: Value,
    ) -> hyper::Response<Body> {
        let request = Request::builder()
            .method(method)
            .uri(format!("/v1/{}/{path}", self.organization))
            .header("authorization", format!("Bearer {token}"))
            .body(Bytes::from(body.to_string()))
            .unwrap();
        self.server.respond(request).await
    }

    /// Alice shares `text` and approves it.
    async fn share(&self, text: &str) {
        let member = self.token(Kind::Member, "alice", chrono::Duration::minutes(10));
        let asked = self
            .send(
                &member,
                Method::POST,
                "requests",
                json!({ "purpose": "share", "items": [{ "text": text, "scope": { "kind": "organization" } }] }),
            )
            .await;
        let asked: Value =
            serde_json::from_slice(&asked.into_body().collect().await.unwrap().to_bytes()).unwrap();
        let request = asked["request"]["id"].as_str().unwrap().to_owned();
        let view = self.token(Kind::View, "alice", chrono::Duration::minutes(10));
        let approved = self
            .send(
                &view,
                Method::POST,
                &format!("requests/{request}/approve"),
                json!({}),
            )
            .await;
        assert_eq!(approved.status(), StatusCode::OK);
    }

    async fn open(&self, token: &str, last: Option<i64>) -> Body {
        let mut request = Request::get(format!("/v1/{}/changes", self.organization))
            .header("authorization", format!("Bearer {token}"));
        if let Some(last) = last {
            request = request.header("last-event-id", last.to_string());
        }
        let response = self
            .server
            .respond(request.body(Bytes::new()).unwrap())
            .await;
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(response.headers()["content-type"], "text/event-stream");
        response.into_body()
    }
}

/// The events `body` sends within `wait`, until `enough` says so: each its
/// event name and its data.
async fn events(
    body: &mut Body,
    wait: Duration,
    enough: impl Fn(&[(String, Value)]) -> bool,
) -> Vec<(String, Value)> {
    let mut text = String::new();
    let mut seen = Vec::new();
    let until = tokio::time::Instant::now() + wait;
    while !enough(&seen) {
        let Ok(Some(frame)) = tokio::time::timeout_at(until, body.frame()).await else {
            break;
        };
        if let Ok(data) = frame.unwrap().into_data() {
            text.push_str(std::str::from_utf8(&data).unwrap());
        }
        while let Some(end) = text.find("\n\n") {
            let block: String = text.drain(..end + 2).collect();
            let name = block
                .lines()
                .find_map(|line| line.strip_prefix("event: "))
                .map(str::to_owned);
            let data = block.lines().find_map(|line| line.strip_prefix("data: "));
            if let (Some(name), Some(data)) = (name, data) {
                seen.push((name, serde_json::from_str(data).unwrap()));
            }
        }
    }
    seen
}

async fn within<F, Run>(recheck: Duration, test: F)
where
    F: FnOnce(Arc<World>) -> Run,
    Run: std::future::Future<Output = ()> + Send + 'static,
{
    let Some(world) = world(recheck).await else {
        return;
    };
    let world = Arc::new(world);
    let outcome = tokio::spawn(test(Arc::clone(&world))).await;
    let stores = Arc::clone(&world.stores);
    let organization = world.organization;
    drop(world);
    stores.remove(organization).await.unwrap();
    if let Err(error) = outcome {
        std::panic::resume_unwind(error.into_panic());
    }
}

fn kinds(seen: &[(String, Value)]) -> Vec<String> {
    seen.iter()
        .map(|(_, data)| data["kind"].as_str().unwrap_or_default().to_owned())
        .collect()
}

#[tokio::test]
async fn a_stream_sends_the_log_then_each_change_as_it_commits() {
    // Asking every minute, a quiet stream reads the log only every
    // KEEPALIVE: a change within five seconds came by its notification.
    within(Duration::from_secs(60), |world| async move {
        world.share("Deploys are on Fridays.").await;
        let view = world.token(Kind::View, "bob", chrono::Duration::minutes(10));
        let mut body = world.open(&view, None).await;
        let first = events(&mut body, Duration::from_secs(5), |seen| !seen.is_empty()).await;
        assert_eq!(kinds(&first), ["episode.recorded"]);
        assert_eq!(first[0].1["scope"]["kind"], "organization");
        assert_eq!(first[0].1["trust"], "workspace");
        assert_eq!(first[0].1["state"], "recorded");
        assert_eq!(first[0].1["schema"], 1);

        // Sooner than a keepalive's read: the notification woke it.
        world.share("The train leaves at noon.").await;
        let next = events(&mut body, Duration::from_secs(5), |seen| !seen.is_empty()).await;
        assert_eq!(kinds(&next), ["episode.recorded"]);
        assert!(next[0].1["seq"].as_i64() > first[0].1["seq"].as_i64());
    })
    .await;
}

#[tokio::test]
async fn a_stream_resumes_after_the_last_event_it_sent() {
    within(Duration::from_secs(60), |world| async move {
        world.share("one").await;
        world.share("two").await;
        let view = world.token(Kind::View, "bob", chrono::Duration::minutes(10));
        let mut body = world.open(&view, None).await;
        let both = events(&mut body, Duration::from_secs(5), |seen| seen.len() >= 2).await;
        assert_eq!(both.len(), 2);
        let last = both[0].1["seq"].as_i64().unwrap();
        let mut resumed = world.open(&view, Some(last)).await;
        let rest = events(&mut resumed, Duration::from_secs(5), |seen| {
            !seen.is_empty()
        })
        .await;
        assert_eq!(rest.len(), 1);
        assert_eq!(rest[0].1["summary"], "two");
    })
    .await;
}

#[tokio::test]
async fn a_stream_closes_when_its_person_is_removed_or_its_token_runs_out() {
    within(Duration::from_millis(200), |world| async move {
        let view = world.token(Kind::View, "bob", chrono::Duration::minutes(10));
        let mut body = world.open(&view, None).await;
        world.platform.members.lock().unwrap().remove("bob");
        let seen = events(&mut body, Duration::from_secs(5), |seen| {
            seen.iter().any(|(name, _)| name == "closed")
        })
        .await;
        assert_eq!(seen.last().unwrap().1["why"], "removed");

        // A platform that does not answer removes no one.
        let still = world.token(Kind::View, "carol", chrono::Duration::minutes(10));
        let mut body = world.open(&still, None).await;
        let away = |to| {
            world
                .platform
                .away
                .store(to, std::sync::atomic::Ordering::SeqCst);
        };
        away(true);
        let seen = events(&mut body, Duration::from_secs(5), |seen| {
            seen.iter().any(|(name, _)| name == "closed")
        })
        .await;
        away(false);
        assert_eq!(seen.last().unwrap().1["why"], "unavailable");

        let short = world.token(Kind::View, "alice", chrono::Duration::seconds(1));
        let mut body = world.open(&short, None).await;
        let seen = events(&mut body, Duration::from_secs(5), |seen| {
            seen.iter().any(|(name, _)| name == "closed")
        })
        .await;
        assert_eq!(seen.last().unwrap().1["why"], "expired");
    })
    .await;
}

impl World {
    async fn activity(&self, token: &str, query: &str) -> (StatusCode, Value) {
        let response = self
            .send(token, Method::GET, &format!("activity{query}"), json!({}))
            .await;
        let status = response.status();
        let body = response.into_body().collect().await.unwrap().to_bytes();
        (status, serde_json::from_slice(&body).unwrap_or(Value::Null))
    }
}

#[tokio::test]
async fn activity_reads_a_span_of_the_log_newest_first_in_pages() {
    within(Duration::from_secs(60), |world| async move {
        world.share("The staging site resets every Sunday").await;
        world.share("Deploys freeze on Fridays").await;
        let member = world.token(Kind::Member, "bob", chrono::Duration::minutes(10));
        let (status, week) = world.activity(&member, "").await;
        assert_eq!(status, StatusCode::OK);
        let rows = week["changes"].as_array().unwrap();
        assert_eq!(
            rows.len(),
            2,
            "two episodes, with no worker to draw facts: {week}"
        );
        let seqs: Vec<i64> = rows
            .iter()
            .map(|row| row["seq"].as_i64().unwrap())
            .collect();
        assert!(
            seqs.windows(2).all(|pair| pair[0] > pair[1]),
            "newest first"
        );
        assert_eq!(week["next"], Value::Null, "one page holds it");
        assert!(week["settings"].is_array(), "the first page names settings");

        let (_, first) = world.activity(&member, "?most=1").await;
        let next = first["next"].as_i64().expect("a full page names the next");
        assert_eq!(first["changes"][0]["seq"].as_i64(), Some(seqs[0]));
        let span = format!(
            "since={}&until={}",
            first["since"].as_str().unwrap(),
            first["until"].as_str().unwrap()
        );
        let (status, moving) = world
            .activity(&member, &format!("?most=1&before={next}"))
            .await;
        assert_eq!(
            status,
            StatusCode::BAD_REQUEST,
            "a later page names its span: {moving}"
        );
        let (_, second) = world
            .activity(&member, &format!("?most=1&before={next}&{span}"))
            .await;
        assert_eq!(second["changes"][0]["seq"].as_i64(), Some(seqs[1]));
        assert_eq!(
            second["settings"],
            Value::Null,
            "only the first page names settings"
        );

        let (_, recorded) = world.activity(&member, "?kinds=episode.recorded").await;
        let recorded = recorded["changes"].as_array().unwrap();
        assert_eq!(recorded.len(), 2);
        assert!(recorded[0]["summary"]
            .as_str()
            .is_some_and(|text| text.contains("Fridays")));
        assert_eq!(
            recorded[0]["source"],
            Value::Null,
            "a person shared it, no source"
        );
        let (_, none) = world.activity(&member, "?kinds=fact.contested").await;
        assert_eq!(none["changes"], json!([]));

        let (_, before) = world
            .activity(
                &member,
                "?since=2020-01-01T00:00:00Z&until=2020-01-08T00:00:00Z",
            )
            .await;
        assert_eq!(before["changes"], json!([]), "nothing outside the span");
    })
    .await;
}

#[tokio::test]
async fn activity_refuses_a_bad_span_and_anyone_not_a_member() {
    within(Duration::from_secs(60), |world| async move {
        let member = world.token(Kind::Member, "bob", chrono::Duration::minutes(10));
        for query in [
            "?since=yesterday",
            "?since=2026-01-01T00:00:00Z&until=2026-12-01T00:00:00Z",
            "?kinds=fact.made-up",
            "?most=0",
            "?since=2026-12-11T00:00:00Z&until=2026-12-12T00:00:00Z&before=-3",
        ] {
            let (status, _) = world.activity(&member, query).await;
            assert_eq!(status, StatusCode::BAD_REQUEST, "{query}");
        }
        let stranger = world.token(Kind::Member, "mallory", chrono::Duration::minutes(10));
        let (status, _) = world.activity(&stranger, "").await;
        assert_eq!(status, StatusCode::FORBIDDEN);
    })
    .await;
}

#[tokio::test]
async fn activity_names_a_setting_changed_in_the_span_and_who_changed_it() {
    within(Duration::from_secs(60), |world| async move {
        let admin = world.token(Kind::View, "carol", chrono::Duration::minutes(10));
        let changed = world
            .send(
                &admin,
                Method::PUT,
                "settings",
                json!({ "unverified_in_projects": true }),
            )
            .await;
        assert_eq!(changed.status(), StatusCode::OK);
        let member = world.token(Kind::Member, "bob", chrono::Duration::minutes(10));
        let (_, week) = world.activity(&member, "").await;
        let settings = week["settings"].as_array().unwrap();
        assert_eq!(settings.len(), 1, "{week}");
        assert_eq!(settings[0]["kind"], "setting.changed");
        assert_eq!(settings[0]["setting"], "unverified_in_projects");
        assert_eq!(settings[0]["value"], true);
        assert!(settings[0]["by"].as_str().unwrap().contains("carol"));
    })
    .await;
}
