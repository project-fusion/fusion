//! The HTTP service: requests in, JSON answers out.

mod caller;
mod exchange;

use std::{
    collections::HashMap,
    convert::Infallible,
    sync::{Arc, Mutex, PoisonError},
    time::Duration,
};

use http_body_util::{combinators::UnsyncBoxBody, BodyExt, Full, Limited};
use hyper::{
    body::{Bytes, Incoming},
    header::{HeaderValue, CACHE_CONTROL, CONTENT_TYPE},
    Method, Request, Response, StatusCode,
};
use serde_json::{json, Value};
use tokio::net::TcpListener;
use uuid::Uuid;

use crate::{
    routes::Route,
    stream::Notifier,
    tokens::{Keys, Kind},
    worker::Models,
    Authorizer, Refusal, Stores, SCHEMA,
};

pub(crate) use caller::plain_account;
use exchange::SIGNING_IN;

/// A future laid out by itself, for [`Server::boxed`].
type Boxed<'a, T> = std::pin::Pin<Box<dyn std::future::Future<Output = T> + Send + 'a>>;

/// How often an open stream asks the authorizer whether its person is still
/// a member.
pub const RECHECK: Duration = Duration::from_secs(60);

/// Every answer's body: a whole JSON document, or the change stream.
pub type Body = UnsyncBoxBody<Bytes, Infallible>;

/// The largest request body most routes read: an episode is short, and a
/// pending request holds at most a few of them.
const LARGEST_BODY: usize = 256 * 1024;

/// The largest body a request for `path` by `method` may carry, for whoever
/// reads it before [`Server::respond`]: a source's call of items may hold
/// [`crate::sources::BODY`], and everything else 256 KB.
#[must_use]
pub fn largest_body(method: &Method, path: &str) -> usize {
    let parts: Vec<&str> = path.trim_matches('/').split('/').collect();
    match (method, parts.as_slice()) {
        (&Method::POST, ["v1", _, "sources", _, "episodes"]) => crate::sources::BODY,
        _ => LARGEST_BODY,
    }
}

/// How long a connection may take to send a request's headers, which is
/// also how long one is kept open with no request on it.
pub const HEADERS_WITHIN: Duration = Duration::from_secs(60);

/// How long a request may take to send its body.
pub const BODY_WITHIN: Duration = Duration::from_secs(30);

/// The most connections [`serve`] holds open at once, each an open change
/// stream or a request: past it, a new one waits to be accepted, so a client
/// that opens many never takes every file the process may open.
pub const CONNECTIONS: usize = 1_000;

/// The most requests that may write a service works on at once. Each goes on
/// when its client hangs up, so its connection's place cannot count it, and
/// a client that sends and hangs up again and again starts no more than
/// these: past it, a request waits for one to end, for [`ROOM_WITHIN`].
const WORKING: usize = 256;

/// How long a request waits for one of the [`WORKING`] places before it is
/// refused as `503 unavailable`, so those that wait never hold every
/// connection.
const ROOM_WITHIN: Duration = Duration::from_secs(5);

/// The most of the [`WORKING`] places one organization's requests hold. Past
/// it a request is refused at once, as one that waited would hold a place.
const EACH: usize = 64;

/// The service: an authorizer the host supplies, the organizations' stores,
/// the keys of its own tokens, and the platform client id Cortex signs in as.
pub struct Server {
    authorizer: Arc<dyn Authorizer>,
    stores: Arc<Stores>,
    keys: Keys,
    client: String,
    /// The other clients whose sign-in becomes a member token, where the
    /// host named any with [`Server::also_from`].
    others: Vec<String>,
    /// The one listening connection, started with the first stream.
    notifier: std::sync::OnceLock<Arc<Notifier>>,
    /// How often an open stream asks the authorizer again.
    recheck: Duration,
    /// The models the host chooses for each organization, for `nearest`.
    models: Option<Arc<dyn Models>>,
    /// Reads kept until their organization next changes, where the host
    /// asked for it with [`Server::keeping`].
    kept: Option<crate::kept::Answers>,
    /// The service itself, for the tasks that refresh kept answers, where
    /// the host asked for it with [`Server::refreshes`].
    me: std::sync::OnceLock<std::sync::Weak<Server>>,
    /// Room for the requests that run in tasks of their own.
    working: Arc<tokio::sync::Semaphore>,
    /// How many of those places each organization's requests hold.
    shares: Mutex<HashMap<Uuid, usize>>,
    /// Room for the sign-ins exchanged for a token.
    signing_in: tokio::sync::Semaphore,
    /// What each account holds open and asks.
    accounts: crate::accounts::Accounts,
    /// Where a client signs in and a person approves, where the host said
    /// so with [`Server::signing_in`].
    door: Option<Door>,
}

/// One of the places an organization's requests hold.
struct Share<'a> {
    shares: &'a Mutex<HashMap<Uuid, usize>>,
    organization: Uuid,
}

impl Drop for Share<'_> {
    fn drop(&mut self) {
        let mut shares = self.shares.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(held) = shares.get_mut(&self.organization) {
            *held -= 1;
            if *held == 0 {
                shares.remove(&self.organization);
            }
        }
    }
}

/// What `GET /v1/sign-in` answers, but the client's id.
struct Door {
    approvals: String,
    issuer: String,
}

impl Server {
    /// The service: `authorizer` says who is asking, `stores` holds the
    /// organizations' memory, `keys` sign and check its own tokens, and
    /// `client` is the platform's id for the Cortex client, the only one
    /// whose sign-in becomes a member token, unless the host names another
    /// with [`Server::also_from`].
    #[must_use]
    pub fn new(
        authorizer: Arc<dyn Authorizer>,
        stores: Arc<Stores>,
        keys: Keys,
        client: impl Into<String>,
    ) -> Self {
        Self {
            authorizer,
            stores,
            keys,
            client: client.into(),
            others: Vec::new(),
            notifier: std::sync::OnceLock::new(),
            recheck: RECHECK,
            models: None,
            kept: None,
            me: std::sync::OnceLock::new(),
            working: Arc::new(tokio::sync::Semaphore::new(WORKING)),
            shares: Mutex::default(),
            signing_in: tokio::sync::Semaphore::new(SIGNING_IN),
            accounts: crate::accounts::Accounts::default(),
            door: None,
        }
    }

    /// The same service, taking the sign-in of `client` too, the platform's
    /// id for another application of the host's own, such as an agent that
    /// reads its person's team memory. That sign-in lists their organizations
    /// and becomes a member token, which asks and reads as the Cortex
    /// client's does. **It never writes or asks for a source**: that stays
    /// with the Cortex client. An empty `client` names none.
    #[must_use]
    pub fn also_from(mut self, client: impl Into<String>) -> Self {
        let client = client.into();
        if !client.is_empty() {
            self.others.push(client);
        }
        self
    }

    /// Whether `client`'s sign-in is one a member token is made from.
    fn takes(&self, client: Option<&str>) -> bool {
        client.is_some_and(|client| {
            client == self.client || self.others.iter().any(|other| other == client)
        })
    }

    /// The same service, telling a client that asks how to sign in to it:
    /// `issuer` is the platform's sign-in, which serves `/oauth/authorize`
    /// and `/oauth/token` under it, and `approvals` the page an
    /// organization's requests are decided on, before the organization's id.
    /// With this, `cortex login` needs no config file.
    ///
    /// **Register three return addresses for the client at the platform, and
    /// no others**: `http://127.0.0.1:47310/callback/` and the service's host,
    /// such as `/callback/memory.example.com`, and the same on ports 47311 and
    /// 47312. A port of the service's own follows a `~`, and a path follows
    /// the host. A wildcard, or another service's path, would let that service
    /// be given sign-ins to this one.
    #[must_use]
    pub fn signing_in(mut self, issuer: impl Into<String>, approvals: impl Into<String>) -> Self {
        self.door = Some(Door {
            approvals: approvals.into(),
            issuer: issuer.into(),
        });
        self
    }

    /// The same service, answering the graph, pages of facts, and the count
    /// of held facts from memory while their organization has not changed
    /// since they were read, for at most 15 seconds. A hosted service far
    /// from its database saves each read's round trips; a test that writes
    /// to a store directly and reads at once leaves it off.
    #[must_use]
    pub fn keeping(mut self) -> Self {
        self.kept = Some(crate::kept::Answers::default());
        self
    }

    /// Refreshes kept answers after each change to their organization, so
    /// the read after a change finds them already read again. A service
    /// that keeps answers calls this once it is shared; [`serve`] does.
    pub fn refreshes(self: &Arc<Self>) {
        let _ = self.me.set(Arc::downgrade(self));
    }

    /// How many answers are kept for `organization` now that no change has
    /// ended: none where the service keeps none.
    #[must_use]
    pub fn kept_now(&self, organization: Uuid) -> usize {
        self.kept
            .as_ref()
            .map_or(0, |kept| kept.count(organization))
    }

    /// The service itself, where it refreshes kept answers.
    pub(crate) fn me(&self) -> Option<std::sync::Weak<Server>> {
        self.me.get().cloned()
    }

    /// The same service, embedding questions to `nearest` with the model
    /// each organization pinned, as `models` gives it.
    #[must_use]
    pub fn with_models(mut self, models: Arc<dyn Models>) -> Self {
        self.models = Some(models);
        self
    }

    /// The models the host gave, where it gave any.
    pub(crate) fn models(&self) -> Option<&Arc<dyn Models>> {
        self.models.as_ref()
    }

    /// The same service, asking about an open stream's person every
    /// `recheck` rather than every [`RECHECK`].
    #[must_use]
    pub fn rechecking(mut self, recheck: Duration) -> Self {
        self.recheck = recheck;
        self
    }

    /// The authorizer, shared, for a stream to keep asking.
    pub(crate) fn authorizer_shared(&self) -> Arc<dyn Authorizer> {
        Arc::clone(&self.authorizer)
    }

    /// The listening connection, started the first time a stream asks.
    pub(crate) fn notifier(&self) -> &Notifier {
        self.notifier
            .get_or_init(|| Notifier::start(self.stores.pool()))
    }

    /// The reads kept until their organization next changes, where they
    /// are kept.
    pub(crate) fn kept(&self) -> Option<&crate::kept::Answers> {
        self.kept.as_ref()
    }

    /// How often an open stream asks the authorizer again.
    pub(crate) fn recheck(&self) -> Duration {
        self.recheck
    }

    /// The organizations' stores this service writes in.
    #[must_use]
    pub fn stores(&self) -> &Stores {
        &self.stores
    }

    /// The authorizer this service asks.
    #[must_use]
    pub fn authorizer(&self) -> &dyn Authorizer {
        self.authorizer.as_ref()
    }

    /// The answer to `request`, whose body has been read whole.
    ///
    /// **A write is finished once it has begun.** Where the service was
    /// given itself ([`Server::refreshes`], which [`serve`] calls), a
    /// request that may write runs in a task of its own, so a client that
    /// hangs up, or a host that stops waiting for this, stops the answer and
    /// never the work half way.
    pub async fn respond(&self, request: Request<Bytes>) -> Response<Body> {
        let Some(me) = self.me().and_then(|me| me.upgrade()) else {
            return self.boxed(request).await;
        };
        if request.method() == Method::GET {
            return self.boxed(request).await;
        }
        // A client that hangs up here, waiting for room, has begun nothing.
        let room = Arc::clone(&self.working).acquire_owned();
        let Ok(place) = tokio::time::timeout(ROOM_WITHIN, room).await else {
            return refused(&Refusal::unavailable(
                "Team memory is busy. Try again in a moment.",
            ));
        };
        let working = async move {
            let _place = place;
            me.boxed(request).await
        };
        match tokio::spawn(working).await {
            Ok(response) => response,
            Err(stopped) => {
                // A panic's message is on the log already, from the panic.
                crate::logged::line(if stopped.is_panic() {
                    "a request's task panicked"
                } else {
                    "a request's task was stopped"
                });
                refused(&Refusal::new(
                    500,
                    "internal",
                    "The request could not be answered.",
                ))
            }
        }
    }

    /// One of `organization`'s places, held until it is dropped.
    ///
    /// # Errors
    ///
    /// `429 too_many` past [`EACH`].
    fn share(&self, organization: Uuid) -> Result<Share<'_>, Refusal> {
        let mut shares = self.shares.lock().unwrap_or_else(PoisonError::into_inner);
        let held = shares.entry(organization).or_default();
        if *held >= EACH {
            return Err(Refusal::new(
                429,
                "too_many",
                "Your organization has too many requests under way. Try again in a moment.",
            ));
        }
        *held += 1;
        Ok(Share {
            shares: &self.shares,
            organization,
        })
    }

    /// [`Server::answered`], laid out by itself. The compiler works out a
    /// future's layout through every future inside it, to a set depth, and a
    /// host's own around these passed it. Boxed as `dyn`, they end there.
    fn boxed(&self, request: Request<Bytes>) -> Boxed<'_, Response<Body>> {
        Box::pin(self.answered(request))
    }

    async fn answered(&self, request: Request<Bytes>) -> Response<Body> {
        let started = std::time::Instant::now();
        let mut checked = None;
        let path: Vec<&str> = request.uri().path().trim_matches('/').split('/').collect();
        let answered = match (request.method(), path.as_slice()) {
            (&Method::GET, ["health"]) => Ok(answer(StatusCode::OK, json!({ "ok": true }))),
            (&Method::GET, ["v1", "sign-in"]) => self.sign_in(),
            (&Method::GET, ["v1", "organizations"]) => self.organizations(&request).await,
            (&Method::POST, ["v1", "token"]) => self.exchanged(&request, Kind::Member).await,
            (&Method::POST, ["v1", "view-token"]) => self.exchanged(&request, Kind::View).await,
            (&Method::POST, ["v1", "source-token"]) => self.exchanged(&request, Kind::Source).await,
            (&Method::POST, ["v1", "source-requests"]) => self.ask_source(&request).await,
            (method, ["v1", organization, rest @ ..]) => {
                match (organization.parse::<Uuid>(), Route::of(method, rest)) {
                    (Ok(organization), Some(route)) => {
                        let asking = std::time::Instant::now();
                        let caller = self.caller(&request, organization, route.takes()).await;
                        checked = Some(asking.elapsed());
                        match caller {
                            Ok(caller) => {
                                let share = match *method {
                                    Method::GET => Ok(None),
                                    _ => self.share(organization).map(Some),
                                };
                                match share {
                                    Ok(_share) => {
                                        let routed: Boxed<'_, _> =
                                            Box::pin(self.route(route, &caller, &request));
                                        routed.await
                                    }
                                    Err(refusal) => Err(refusal),
                                }
                            }
                            Err(refusal) => Err(refusal),
                        }
                    }
                    _ => Err(Refusal::not_found("No such route.")),
                }
            }
            _ => Err(Refusal::not_found("No such route.")),
        };
        let mut response = answered.unwrap_or_else(|refusal| refused(&refusal));
        // The whole request, and checking who asks, for a reader's tools:
        // what the steps after them do not account for is the service's
        // own waiting.
        if let Some(checked) = checked {
            crate::routes::add_timing(
                &mut response,
                &format!(
                    "total;dur={:.1}, auth;dur={:.1}",
                    crate::routes::ms(started.elapsed()),
                    crate::routes::ms(checked)
                ),
            );
        }
        response
    }

    /// What each account holds open and asks.
    pub(crate) fn each_account(&self) -> &crate::accounts::Accounts {
        &self.accounts
    }
}

/// `body` as a JSON answer with `status`, carrying the schema version. An
/// answer is one caller's, a token's among them, so nothing between the
/// service and them stores it.
pub(crate) fn answer(status: StatusCode, mut body: Value) -> Response<Body> {
    if let Value::Object(fields) = &mut body {
        fields.insert("schema".to_owned(), json!(SCHEMA));
    }
    let mut response = Response::new(Full::new(Bytes::from(body.to_string())).boxed_unsync());
    *response.status_mut() = status;
    let headers = response.headers_mut();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    headers.insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert("cortex-schema", HeaderValue::from(SCHEMA));
    response
}

/// `refusal` as an answer: its status, and its code and message.
pub(crate) fn refused(refusal: &Refusal) -> Response<Body> {
    answer(
        StatusCode::from_u16(refusal.status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR),
        json!({ "error": { "code": refusal.code, "message": refusal.message } }),
    )
}

/// Serves `server` on `listener` until the process ends, one task for each
/// connection, at most [`CONNECTIONS`] at once, with no proxy in front:
/// [`crate::Front`] with every default, for the service's own routes alone.
///
/// # Errors
///
/// None today: it returns only if the runtime stops it.
pub async fn serve(listener: TcpListener, server: Arc<Server>) -> std::io::Result<()> {
    let front = crate::Front::new(Arc::clone(&server));
    serve_from(front, listener, server, BODY_WITHIN).await
}

async fn serve_from(
    front: crate::Front,
    listener: TcpListener,
    server: Arc<Server>,
    body_within: Duration,
) -> std::io::Result<()> {
    front
        .serve(listener, move |request| {
            let server = Arc::clone(&server);
            async move { read_then_respond(&server, request, body_within).await }
        })
        .await
}

/// Reads `request`'s body, at most [`largest_body`] and within `within`,
/// then answers it.
async fn read_then_respond(
    server: &Server,
    request: Request<Incoming>,
    within: Duration,
) -> Response<Body> {
    let (parts, body) = request.into_parts();
    let largest = largest_body(&parts.method, parts.uri.path());
    match tokio::time::timeout(within, Limited::new(body, largest).collect()).await {
        Ok(Ok(read)) => {
            server
                .respond(Request::from_parts(parts, read.to_bytes()))
                .await
        }
        Ok(Err(_)) => refused(&Refusal::new(
            413,
            "too_large",
            format!("A request body holds at most {largest} bytes here."),
        )),
        Err(_) => refused(&Refusal::new(
            408,
            "too_slow",
            "The request's body took too long to arrive: send it again.",
        )),
    }
}

#[cfg(test)]
pub(crate) mod tests;
