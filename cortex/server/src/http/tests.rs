use async_trait::async_trait;
use chrono::{Duration, Utc};

use super::*;
use hyper::header::AUTHORIZATION;

use crate::tokens::Claims;

use crate::{Member, Organization, Role};

/// An authorizer for whom everyone is still a member.
struct Everyone;

#[async_trait]
impl Authorizer for Everyone {
    async fn member(&self, _: &str, _: Uuid) -> Result<Member, Refusal> {
        Err(Refusal::signed_out("unused"))
    }

    async fn viewer(&self, _: &str, _: Uuid) -> Result<Member, Refusal> {
        Err(Refusal::signed_out("unused"))
    }

    async fn still(&self, _: &str, _: Uuid) -> Result<Role, Refusal> {
        Ok(Role::Member)
    }

    async fn organization(&self, _: Uuid) -> Result<Organization, Refusal> {
        Err(Refusal::not_found("unused"))
    }
}

#[tokio::test]
async fn a_route_takes_only_the_kinds_of_token_it_names() {
    let (keys, pkcs8) = Keys::generate("k1").unwrap();
    let signer = Keys::from_pkcs8("k1", &pkcs8).unwrap();
    let pool = sqlx::postgres::PgPoolOptions::new()
        .connect_lazy("postgres://nobody@127.0.0.1:1/nothing")
        .unwrap();
    let stores = Arc::new(Stores::new(fusion_cortex_core::postgres::Database::new(
        pool, false,
    )));
    let server = Server::new(Arc::new(Everyone), stores, keys, "cortex");
    let organization = Uuid::now_v7();
    let token = |kind| {
        signer.sign(&Claims {
            kind,
            organization,
            account: "alice".to_owned(),
            signed_in_at: Utc::now(),
            issued_at: Utc::now(),
            expires_at: Utc::now() + Duration::minutes(5),
            source: None,
        })
    };
    let request = |kind| {
        Request::get("/")
            .header(AUTHORIZATION, format!("Bearer {}", token(kind)))
            .body(Bytes::new())
            .unwrap()
    };
    let member = server
        .caller(&request(Kind::Member), organization, &[Kind::View])
        .await;
    assert_eq!(
        member.unwrap_err().code,
        "wrong_kind",
        "a member token cannot approve"
    );
    let view = server
        .caller(&request(Kind::View), organization, &[Kind::Member])
        .await;
    assert_eq!(
        view.unwrap_err().code,
        "wrong_kind",
        "a view token cannot write"
    );
    assert!(server
        .caller(&request(Kind::View), organization, &[Kind::View])
        .await
        .is_ok());
}

/// A host whose sign-ins do what each token says, for a request's own
/// course, over a database that never answers.
#[derive(Default)]
pub(crate) struct Staged {
    finished: std::sync::atomic::AtomicBool,
}

#[async_trait]
impl Authorizer for Staged {
    async fn member(&self, token: &str, _: Uuid) -> Result<Member, Refusal> {
        assert!(token != "panics", "a staged panic");
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        self.finished
            .store(true, std::sync::atomic::Ordering::SeqCst);
        Err(Refusal::signed_out("No such sign-in."))
    }

    async fn viewer(&self, _: &str, _: Uuid) -> Result<Member, Refusal> {
        Err(Refusal::signed_out("unused"))
    }

    async fn still(&self, _: &str, _: Uuid) -> Result<Role, Refusal> {
        Ok(Role::Member)
    }

    async fn organization(&self, _: Uuid) -> Result<Organization, Refusal> {
        Err(Refusal::not_found("unused"))
    }

    async fn workflow(&self, _: &str) -> Result<crate::Workflow, Refusal> {
        Ok(crate::Workflow {
            repository: "123".to_owned(),
            workflow_ref: "a/b/.github/workflows/feed.yml@refs/heads/main".to_owned(),
            event: "schedule".to_owned(),
            environment: Some("memory-feed".to_owned()),
            git_ref: "refs/heads/main".to_owned(),
            caller_ref: "a/b/.github/workflows/feed.yml@refs/heads/main".to_owned(),
            commit: "abc123".to_owned(),
        })
    }
}

/// A token of `server`'s own for `account`.
pub(crate) fn token_of(server: &Server, account: &str) -> String {
    server.keys.sign(&Claims {
        kind: Kind::Member,
        organization: Uuid::now_v7(),
        account: account.to_owned(),
        signed_in_at: Utc::now(),
        issued_at: Utc::now(),
        expires_at: Utc::now() + Duration::minutes(5),
        source: None,
    })
}

pub(crate) fn staged() -> (Arc<Staged>, Arc<Server>) {
    let pool = sqlx::postgres::PgPoolOptions::new()
        .acquire_timeout(std::time::Duration::from_millis(50))
        .connect_lazy("postgres://nobody@127.0.0.1:1/nothing")
        .unwrap();
    let stores = Arc::new(Stores::new(fusion_cortex_core::postgres::Database::new(
        pool, false,
    )));
    let host = Arc::new(Staged::default());
    let server = Arc::new(Server::new(
        host.clone(),
        stores,
        Keys::generate("k1").unwrap().0,
        "cortex",
    ));
    server.refreshes();
    (host, server)
}

fn exchange(token: &str) -> Request<Bytes> {
    Request::post("/v1/token")
        .header(AUTHORIZATION, format!("Bearer {token}"))
        .body(Bytes::from(
            json!({ "organization": Uuid::now_v7() }).to_string(),
        ))
        .unwrap()
}

#[test]
fn a_sources_call_may_be_larger_than_any_other_body() {
    assert_eq!(
        largest_body(&Method::POST, "/v1/one/sources/feed/episodes"),
        crate::sources::BODY
    );
    for (method, path) in [
        (Method::GET, "/v1/one/sources/feed/episodes"),
        (Method::POST, "/v1/one/sources/feed/removals"),
        (Method::POST, "/v1/one/requests"),
        (Method::POST, "/v1/token"),
    ] {
        assert_eq!(largest_body(&method, path), LARGEST_BODY, "{path}");
    }
}

#[tokio::test]
async fn a_request_that_may_write_finishes_when_its_client_hangs_up() {
    let (host, server) = staged();
    let asked = tokio::time::timeout(
        std::time::Duration::from_millis(10),
        server.respond(exchange("slow")),
    )
    .await;
    assert!(asked.is_err(), "the client stopped waiting");
    assert!(!host.finished.load(std::sync::atomic::Ordering::SeqCst));
    tokio::time::sleep(std::time::Duration::from_millis(400)).await;
    assert!(
        host.finished.load(std::sync::atomic::Ordering::SeqCst),
        "the work went on"
    );
}

#[tokio::test]
async fn requests_that_outlive_their_client_have_a_most() {
    let (_, server) = staged();
    let most = u32::try_from(WORKING).unwrap();
    let busy = Arc::clone(&server.working)
        .acquire_many_owned(most)
        .await
        .unwrap();
    let soon = std::time::Duration::from_millis(50);
    assert!(
        tokio::time::timeout(soon, server.respond(exchange("waits")))
            .await
            .is_err(),
        "past the most, one waits"
    );
    let healthy = server
        .respond(Request::get("/health").body(Bytes::new()).unwrap())
        .await;
    assert_eq!(healthy.status(), StatusCode::OK, "a read does not");
    drop(busy);
    let answered = server.respond(exchange("goes on")).await;
    assert_eq!(answered.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(server.working.available_permits(), WORKING);
}

#[tokio::test(start_paused = true)]
async fn a_request_that_finds_no_room_is_refused_and_not_kept_waiting() {
    let (_, server) = staged();
    let most = u32::try_from(WORKING).unwrap();
    let _busy = Arc::clone(&server.working)
        .acquire_many_owned(most)
        .await
        .unwrap();
    let answered = server.respond(exchange("waits")).await;
    assert_eq!(answered.status(), StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn one_organization_never_holds_every_place() {
    let (_, server) = staged();
    let (full, other) = (Uuid::from_u128(1), Uuid::from_u128(2));
    let mut held: Vec<_> = (0..EACH).map(|_| server.share(full).unwrap()).collect();
    let refused = server.share(full).err().expect("past its share");
    assert_eq!((refused.status, refused.code), (429, "too_many"));
    drop(server.share(other).expect("another has its own"));
    held.pop();
    drop(server.share(full).expect("one ended"));
    held.clear();
    assert!(server.shares.lock().unwrap().is_empty(), "none is kept");
}

#[tokio::test]
async fn a_request_that_panics_is_answered_and_no_answer_is_stored() {
    let (_, server) = staged();
    let response = server.respond(exchange("panics")).await;
    assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
    assert_eq!(response.headers()[CACHE_CONTROL], "no-store");
    let healthy = server
        .respond(Request::get("/health").body(Bytes::new()).unwrap())
        .await;
    assert_eq!(healthy.status(), StatusCode::OK, "the service goes on");
    assert_eq!(healthy.headers()[CACHE_CONTROL], "no-store");
}

#[tokio::test]
async fn a_run_is_told_the_database_is_away_and_not_that_it_is_refused() {
    let (_, server) = staged();
    for path in ["/v1/source-token", "/v1/source-requests"] {
        let body = json!({
            "organization": Uuid::now_v7(),
            "source": "feed",
            "scopes": ["helix"],
            "kinds": ["pr"],
            "via": "github",
        });
        let request = Request::post(path)
            .header(AUTHORIZATION, "Bearer run")
            .body(Bytes::from(body.to_string()))
            .unwrap();
        let response = server.respond(request).await;
        assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE, "{path}");
        let read = response.into_body().collect().await.unwrap().to_bytes();
        let answer: Value = serde_json::from_slice(&read).unwrap();
        assert_eq!(answer["error"]["code"], "unavailable", "{answer}");
        assert!(
            !answer.to_string().contains("nobody"),
            "it names nothing of the database: {answer}"
        );
    }
}

/// What `address` answers to `sent`, reading until it closes the
/// connection or `within` passes.
async fn spoken(
    address: std::net::SocketAddr,
    sent: String,
    within: std::time::Duration,
) -> String {
    tokio::task::spawn_blocking(move || {
        use std::io::{Read as _, Write as _};
        let mut stream = std::net::TcpStream::connect(address).unwrap();
        stream.set_read_timeout(Some(within)).unwrap();
        stream.write_all(sent.as_bytes()).unwrap();
        let mut read = Vec::new();
        let _ = stream.read_to_end(&mut read);
        String::from_utf8_lossy(&read).into_owned()
    })
    .await
    .unwrap()
}

#[tokio::test]
async fn a_slow_or_large_body_is_refused_and_an_idle_connection_gives_up_its_place() {
    let (_, server) = staged();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let front = crate::Front::new(Arc::clone(&server))
        .at_most(1)
        .headers_within(std::time::Duration::from_millis(500));
    let serving = tokio::spawn(serve_from(
        front,
        listener,
        server,
        std::time::Duration::from_millis(200),
    ));
    let within = std::time::Duration::from_secs(5);
    let health = "GET /health HTTP/1.1\r\nhost: a\r\nconnection: close\r\n\r\n";
    let post = |length: usize| {
        format!("POST /v1/token HTTP/1.1\r\nhost: a\r\nconnection: close\r\ncontent-length: {length}\r\n\r\n")
    };
    let slow = spoken(address, post(10), within).await;
    assert!(slow.starts_with("HTTP/1.1 408"), "{slow}");
    let over = LARGEST_BODY + 1;
    let large = spoken(address, post(over) + &"a".repeat(over), within).await;
    assert!(large.starts_with("HTTP/1.1 413"), "{large}");

    // One place, and a connection that sends nothing holds it.
    let idle = std::net::TcpStream::connect(address).unwrap();
    tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    let early = spoken(
        address,
        health.to_owned(),
        std::time::Duration::from_millis(100),
    )
    .await;
    assert_eq!(early, "", "past the most connections, a new one waits");
    let later = spoken(address, health.to_owned(), within).await;
    assert!(
        later.starts_with("HTTP/1.1 200"),
        "the idle one was closed: {later}"
    );
    drop(idle);
    serving.abort();
}
