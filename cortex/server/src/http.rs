//! The HTTP service: requests in, JSON answers out.

use std::{
    collections::HashMap,
    convert::Infallible,
    sync::{Arc, Mutex, PoisonError},
    time::Duration,
};

use http_body_util::{combinators::UnsyncBoxBody, BodyExt, Full, Limited};
use hyper::{
    body::{Bytes, Incoming},
    header::{HeaderMap, HeaderValue, AUTHORIZATION, CACHE_CONTROL, CONTENT_TYPE},
    Method, Request, Response, StatusCode,
};
use serde_json::{json, Value};
use tokio::net::TcpListener;

use chrono::Utc;
use serde::Deserialize;
use uuid::Uuid;

use crate::{
    routes::Route,
    stream::Notifier,
    tokens::{Caller, Claims, Keys, Kind, LIFETIME, SKEW},
    worker::Models,
    Authorizer, Refusal, Stores, SCHEMA,
};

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

/// The most of the [`WORKING`] places held by requests with another service's
/// sign-in: one exchanged for a token, or an ask for a source. Nobody is
/// known yet, so they count against no organization, and a flood of them
/// leaves the rest of the places to people signed in. More than
/// [`crate::REQUESTS_EACH`], so one address that waits for its answers never
/// holds them all.
const SIGNING_IN: usize = 128;

/// The service: an authorizer the host supplies, the organizations' stores,
/// the keys of its own tokens, and the platform client id Cortex signs in as.
pub struct Server {
    authorizer: Arc<dyn Authorizer>,
    stores: Arc<Stores>,
    keys: Keys,
    client: String,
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

/// What `POST /v1/token`, `POST /v1/view-token` and `POST /v1/source-token`
/// read: the organization the token is for, and for a source token, the
/// source it writes.
#[derive(Deserialize)]
struct Exchange {
    organization: Uuid,
    #[serde(default)]
    source: Option<String>,
    /// `github` for a GitHub Actions run's OIDC token, or `vercel` for a
    /// Vercel function's, in place of a person's sign-in.
    #[serde(default)]
    via: Option<String>,
    /// From a GitHub run: its workflow file's own git blob hash, which the
    /// run reports itself. Recorded and flagged when it changes; never
    /// trusted.
    #[serde(default)]
    workflow_hash: Option<String>,
}

/// The token in `request`'s one `Authorization` header, whose scheme is
/// `Bearer` in any case.
///
/// # Errors
///
/// `401 signed_out` for no header, more than one, another scheme, or an
/// empty token.
fn bearer(request: &Request<Bytes>) -> Result<&str, Refusal> {
    bearer_in(request.headers())
}

/// [`bearer`], from the headers alone.
fn bearer_in(headers: &HeaderMap) -> Result<&str, Refusal> {
    let refused = || Refusal::signed_out("Sign in to Fusion first.");
    let mut headers = headers.get_all(AUTHORIZATION).iter();
    let (Some(value), None) = (headers.next(), headers.next()) else {
        return Err(refused());
    };
    let value = value.to_str().map_err(|_| refused())?.trim();
    let (scheme, token) = value
        .split_once(|character: char| character.is_ascii_whitespace())
        .ok_or_else(refused)?;
    let token = token.trim();
    if scheme.eq_ignore_ascii_case("bearer") && !token.is_empty() {
        Ok(token)
    } else {
        Err(refused())
    }
}

/// Whether `account` may be written as an author: 1 to 128 letters,
/// digits, dots, hyphens, underscores and at signs.
pub(crate) fn plain_account(account: &str) -> bool {
    (1..=128).contains(&account.len())
        && account
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'_' | b'@'))
}

impl Server {
    /// The service: `authorizer` says who is asking, `stores` holds the
    /// organizations' memory, `keys` sign and check its own tokens, and
    /// `client` is the platform's id for the Cortex client, the only one
    /// whose sign-in becomes a member token.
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

    /// `GET /v1/sign-in`: how the Cortex client signs in to this service,
    /// and where a person approves. It names nothing secret and nothing of
    /// any organization, so it takes no token.
    fn sign_in(&self) -> Result<Response<Body>, Refusal> {
        let door = self
            .door
            .as_ref()
            .ok_or_else(|| Refusal::not_found("This service does not say how to sign in to it."))?;
        Ok(answer(
            StatusCode::OK,
            json!({
                "approvals": door.approvals,
                "client": self.client,
                "issuer": door.issuer,
            }),
        ))
    }

    /// `GET /v1/organizations`: the organizations with hosted memory the
    /// person belongs to, for a platform sign-in of the Cortex client, which
    /// has no service token until one is chosen. Another client's sign-in is
    /// refused, as [`Server::exchange`] refuses it, so no other application
    /// a person signed in to learns where they belong.
    async fn organizations(&self, request: &Request<Bytes>) -> Result<Response<Body>, Refusal> {
        let held = self.authorizer.memberships(bearer(request)?).await?;
        if held.client.as_deref() != Some(self.client.as_str()) {
            return Err(Refusal::signed_out(
                "Only the Cortex client's sign-in lists your organizations.",
            ));
        }
        let organizations: Vec<Value> = held
            .organizations
            .iter()
            .map(|one| {
                json!({
                    "id": one.id,
                    "name": one.name,
                    "role": match one.role {
                        crate::Role::Owner => "owner",
                        crate::Role::Admin => "admin",
                        crate::Role::Member => "member",
                    },
                })
            })
            .collect();
        Ok(answer(
            StatusCode::OK,
            json!({ "organizations": organizations }),
        ))
    }

    /// What each account holds open and asks.
    pub(crate) fn each_account(&self) -> &crate::accounts::Accounts {
        &self.accounts
    }

    /// [`Server::exchange`], laid out by itself, as [`Server::boxed`] is, in
    /// one of the [`SIGNING_IN`] places: refused at once where none is free,
    /// as one that waited would hold a place everyone shares.
    fn exchanged<'a>(
        &'a self,
        request: &'a Request<Bytes>,
        kind: Kind,
    ) -> Boxed<'a, Result<Response<Body>, Refusal>> {
        Box::pin(async move {
            let Ok(_place) = self.signing_in.try_acquire() else {
                return Err(Refusal::unavailable(
                    "Too many people are signing in at once. Try again in a moment.",
                ));
            };
            self.exchange(request, kind).await
        })
    }

    /// `POST /v1/token` and `POST /v1/view-token`: a platform sign-in, in
    /// the `Authorization` header, exchanged for the service's own token for
    /// one organization.
    ///
    /// The service checks the platform token's client itself, whatever the
    /// authorizer answers: a member token comes only from the Cortex
    /// client's sign-in, a view token only from a person's own session, which
    /// names no client.
    async fn exchange(
        &self,
        request: &Request<Bytes>,
        kind: Kind,
    ) -> Result<Response<Body>, Refusal> {
        let token = bearer(request)?;
        let wanted: Exchange = serde_json::from_slice(request.body()).map_err(|_| {
            Refusal::new(
                400,
                "bad_request",
                "Name the organization the token is for.",
            )
        })?;
        if kind == Kind::Source && wanted.via.as_deref() == Some("github") {
            return self.workflow_exchange(token, &wanted).await;
        }
        if kind == Kind::Source && wanted.via.as_deref() == Some("vercel") {
            return self.vercel_exchange(token, &wanted).await;
        }
        // One answer for an organization that does not exist and one the
        // person is not in, so a signed-in person cannot probe for ids.
        let hidden = |refusal: Refusal| match refusal.code {
            "not_found" | "forbidden" => {
                Refusal::forbidden("No such organization, or you are not a member of it.")
            }
            _ => refusal,
        };
        let member = match kind {
            Kind::Member | Kind::Source => self.authorizer.member(token, wanted.organization).await,
            Kind::View => self.authorizer.viewer(token, wanted.organization).await,
        }
        .map_err(hidden)?;
        let client_holds = match kind {
            Kind::Member | Kind::Source => member.client.as_deref() == Some(self.client.as_str()),
            Kind::View => member.client.is_none(),
        };
        if !client_holds {
            return Err(Refusal::signed_out(match kind {
                Kind::Member => "Only the Cortex client's sign-in makes a member token.",
                Kind::Source => "Only the Cortex client's sign-in makes a source token.",
                Kind::View => "Only a person's own session makes a view token.",
            }));
        }
        let source = match kind {
            Kind::Source => Some(
                self.source_writer(&member, wanted.source.as_deref())
                    .await?,
            ),
            Kind::Member | Kind::View => None,
        };
        if member.organization != wanted.organization {
            return Err(Refusal::forbidden(
                "The sign-in is for another organization.",
            ));
        }
        if !plain_account(&member.account) {
            return Err(Refusal::new(
                502,
                "bad_platform",
                "The platform named an account Cortex cannot write.",
            ));
        }
        let now = Utc::now();
        if member.signed_in_at > now + SKEW {
            return Err(Refusal::signed_out(
                "The sign-in time is in the future: sign in again.",
            ));
        }
        let claims = Claims {
            kind,
            organization: member.organization,
            account: member.account,
            signed_in_at: member.signed_in_at,
            issued_at: now,
            expires_at: now + LIFETIME,
            source,
        };
        Ok(answer(
            StatusCode::OK,
            json!({
                "token": self.keys.sign(&claims),
                "kind": claims.kind,
                "organization": claims.organization,
                "account": claims.account,
                "expires_at": claims.expires_at,
            }),
        ))
    }

    /// `POST /v1/source-token` from a GitHub Actions run: its OIDC token,
    /// verified by the host, for a source whose approval pins this run.
    async fn workflow_exchange(
        &self,
        token: &str,
        wanted: &Exchange,
    ) -> Result<Response<Body>, Refusal> {
        let run = self.authorizer.workflow(token).await?;
        let Some(name) = wanted
            .source
            .as_deref()
            .filter(|name| crate::sources::plain_name(name))
        else {
            return Err(Refusal::new(
                400,
                "bad_request",
                "Name the source the token writes.",
            ));
        };
        // One answer for every way it fails, so a run cannot probe sources.
        let refused = || Refusal::forbidden("No source here is approved for this run.");
        let (held, grant) = self
            .approved(wanted.organization, name)
            .await
            .map_err(|refusal| unless_unavailable(&refusal, refused))?;
        if grant.paused || !crate::sources::pinned(&grant, &run) {
            return Err(refused());
        }
        let hash = wanted.workflow_hash.as_deref().filter(|hash| {
            (7..=64).contains(&hash.len()) && hash.bytes().all(|byte| byte.is_ascii_hexdigit())
        });
        let saw = crate::sources::saw_run(&held, &grant.name, &run.commit, hash);
        crate::logged::doing(wanted.organization, "SourceToken", saw)
            .await
            .map_err(|refusal| unless_unavailable(&refusal, refused))?;
        let now = Utc::now();
        let claims = Claims {
            kind: Kind::Source,
            organization: wanted.organization,
            account: format!("github:{}", run.repository),
            signed_in_at: now,
            issued_at: now,
            expires_at: now + LIFETIME,
            source: Some(grant.name),
        };
        Ok(answer(
            StatusCode::OK,
            json!({
                "token": self.keys.sign(&claims),
                "kind": claims.kind,
                "organization": claims.organization,
                "expires_at": claims.expires_at,
            }),
        ))
    }

    /// `POST /v1/source-token` from a Vercel function: its OIDC token,
    /// verified by the host, for a source whose approval pins this team,
    /// project and the production environment.
    async fn vercel_exchange(
        &self,
        token: &str,
        wanted: &Exchange,
    ) -> Result<Response<Body>, Refusal> {
        let run = self.authorizer.vercel(token).await?;
        let Some(name) = wanted
            .source
            .as_deref()
            .filter(|name| crate::sources::plain_name(name))
        else {
            return Err(Refusal::new(
                400,
                "bad_request",
                "Name the source the token writes.",
            ));
        };
        // One answer for every way it fails, so a function cannot probe sources.
        let refused = || Refusal::forbidden("No source here is approved for this function.");
        let (_, grant) = self
            .approved(wanted.organization, name)
            .await
            .map_err(|refusal| unless_unavailable(&refusal, refused))?;
        if grant.paused || !crate::sources::pinned_vercel(&grant, &run) {
            return Err(refused());
        }
        let now = Utc::now();
        let claims = Claims {
            kind: Kind::Source,
            organization: wanted.organization,
            account: format!("vercel:{}", run.project),
            signed_in_at: now,
            issued_at: now,
            expires_at: now + LIFETIME,
            source: Some(grant.name),
        };
        Ok(answer(
            StatusCode::OK,
            json!({
                "token": self.keys.sign(&claims),
                "kind": claims.kind,
                "organization": claims.organization,
                "expires_at": claims.expires_at,
            }),
        ))
    }

    /// What a run asking for a source would pin, from its own verified
    /// token, never the body: a GitHub run's repository, workflow file and
    /// environment, or a Vercel function's team, project and production
    /// environment. Returns who asks.
    async fn run_asking(
        &self,
        via: &str,
        token: &str,
        approval: &mut crate::sources::Approval,
    ) -> Result<(String, String), Refusal> {
        use crate::sources::{self, Writer};
        if via == "github" {
            let run = self.authorizer.workflow(token).await?;
            // The run a grant would pin, so approving the request lets
            // the same run sign in: its file run from main on main, not
            // called from another workflow, in an environment, started
            // by an event no one else's input starts.
            let workflow = run
                .workflow_ref
                .strip_suffix("@refs/heads/main")
                .filter(|_| {
                    run.git_ref == "refs/heads/main"
                        && run.caller_ref == run.workflow_ref
                        && sources::EVENTS.contains(&run.event.as_str())
                });
            let (Some(workflow), Some(environment)) = (workflow, run.environment.clone()) else {
                return Err(Refusal::forbidden(
                        "A request comes only from a workflow run on main, in an environment, started by a schedule, a push or a person.",
                    ));
            };
            approval.writer = Writer::Github;
            approval.repository = Some(run.repository.clone());
            approval.workflow = Some(workflow.to_owned());
            // The owner and repository, in words, from the file's path.
            let from = workflow
                .splitn(3, '/')
                .take(2)
                .collect::<Vec<_>>()
                .join("/");
            approval.environment = Some(environment);
            Ok((format!("github:{}", run.repository), from))
        } else {
            let run = self.authorizer.vercel(token).await?;
            if run.environment != sources::VERCEL_ENVIRONMENT {
                return Err(Refusal::forbidden(
                    "A request comes only from a production deployment.",
                ));
            }
            approval.writer = Writer::Vercel;
            approval.repository = Some(run.team.clone());
            approval.workflow = Some(run.project.clone());
            approval.environment = Some(run.environment.clone());
            let from = format!(
                "{}/{}",
                run.team_name.as_deref().unwrap_or(&run.team),
                run.project_name.as_deref().unwrap_or(&run.project)
            );
            Ok((format!("vercel:{}", run.project), from))
        }
    }

    /// `POST /v1/source-requests`: a source's writer asks an owner or admin
    /// to approve it, signed by itself. A GitHub run's OIDC token (`via:
    /// "github"`) gives the repository, the workflow file and the environment
    /// the approval would pin, and a Vercel function's (`via: "vercel"`) its
    /// team, project and production environment, read from the token's
    /// claims and never from the body; an owner's or admin's Cortex sign-in asks for a source its
    /// writer signs in to with that sign-in, and pins nothing. A person is
    /// answered `201` for a new request, `200` for the same request asked
    /// again, or the refusal; a run or function is answered `202` whatever
    /// became of it.
    async fn ask_source(&self, request: &Request<Bytes>) -> Result<Response<Body>, Refusal> {
        use crate::source_requests::{self, Asked};
        use crate::sources::{self, Approval, Writer};
        let Ok(_place) = self.signing_in.try_acquire() else {
            return Err(Refusal::unavailable(
                "Too many people are asking at once. Try again in a moment.",
            ));
        };
        let token = bearer(request)?;
        let asked: Asked = serde_json::from_slice(request.body()).map_err(|_| {
            Refusal::new(
                400,
                "bad_request",
                "Name the organization, the source, its projects and its kinds, and nothing that says who asks: that comes from the sign-in.",
            )
        })?;
        if !sources::plain_name(&asked.source) {
            return Err(Refusal::new(
                400,
                "bad_request",
                "A source's name is lowercase letters, digits and dashes.",
            ));
        }
        let mut approval = Approval {
            scopes: asked.scopes,
            kinds: asked.kinds,
            writer: Writer::Owner,
            repository: None,
            workflow: None,
            environment: None,
            hourly: asked.hourly,
            daily: asked.daily,
            paused: false,
            acknowledge: false,
        };
        let (asked_by, asked_from) = match asked.via.as_deref() {
            Some(via @ ("github" | "vercel")) => {
                let (by, from) = self.run_asking(via, token, &mut approval).await?;
                (by, Some(from))
            }
            None => (self.owner_asking(token, asked.organization).await?, None),
            Some(_) => {
                return Err(Refusal::new(
                    400,
                    "bad_request",
                    "A request comes from a person's sign-in or, with via github or vercel, a GitHub run or a Vercel function.",
                ))
            }
        };
        sources::checked(&approval)?;
        let organization = asked.organization;
        let asking = async {
            let held = self.held_open(organization).await?;
            source_requests::ask(
                &held,
                &asked.source,
                &approval,
                &asked_by,
                asked_from.as_deref(),
            )
            .await
        };
        // An organization with no hosted memory is not found. Memory that
        // cannot answer now is said to be, so whoever asks asks again.
        let asked = crate::logged::doing(organization, "AskSource", asking)
            .await
            .map_err(|refusal| match refusal.status {
                404 => Refusal::not_found("No hosted memory takes source requests here."),
                500.. => unavailable(),
                _ => refusal,
            });
        // A run is answered the same whatever became of its request, so a
        // run anywhere learns nothing of an organization: whether it exists,
        // which sources it approved, or what waits. The person who asks with
        // their own sign-in is a member, and is told.
        if matches!(approval.writer, Writer::Github | Writer::Vercel) {
            return match asked {
                Ok(_) => Ok(answer(StatusCode::ACCEPTED, json!({ "asked": true }))),
                Err(refusal) if refusal.status < 500 => {
                    Ok(answer(StatusCode::ACCEPTED, json!({ "asked": true })))
                }
                Err(refusal) => Err(refusal),
            };
        }
        let (made, new) = asked?;
        Ok(answer(
            if new {
                StatusCode::CREATED
            } else {
                StatusCode::OK
            },
            json!({ "request": made }),
        ))
    }

    /// Who asks for a source a person's sign-in writes: an owner or admin
    /// of `organization`, through the Cortex client, as `account:<id>`.
    async fn owner_asking(&self, token: &str, organization: Uuid) -> Result<String, Refusal> {
        let member = self
            .authorizer
            .member(token, organization)
            .await
            .map_err(|refusal| match refusal.code {
                "not_found" | "forbidden" => {
                    Refusal::forbidden("No such organization, or you are not a member of it.")
                }
                _ => refusal,
            })?;
        if member.client.as_deref() != Some(self.client.as_str()) {
            return Err(Refusal::signed_out(
                "Only the Cortex client's sign-in asks for a source.",
            ));
        }
        if member.organization != organization {
            return Err(Refusal::forbidden(
                "The sign-in is for another organization.",
            ));
        }
        if !member.role.decides() {
            return Err(Refusal::forbidden(
                "Only an owner or admin asks for a source their sign-in writes.",
            ));
        }
        if !plain_account(&member.account) {
            return Err(Refusal::new(
                502,
                "bad_platform",
                "The platform named an account Cortex cannot write.",
            ));
        }
        Ok(format!("account:{}", member.account))
    }

    /// `organization`'s store, opened, and a handle on the server's own
    /// tables there.
    ///
    /// # Errors
    ///
    /// `404 not_found` for an organization never provisioned, or `503
    /// unavailable` where its store cannot be opened now, once the log says
    /// why.
    async fn held_open(
        &self,
        organization: Uuid,
    ) -> Result<fusion_cortex_core::postgres::Database, Refusal> {
        let failed = |error: fusion_cortex_core::Error| {
            let refusal =
                crate::logged::failed(&error, "The organization's memory could not be read.");
            if refusal.status == 404 {
                refusal
            } else {
                unavailable()
            }
        };
        if let Err(error) = self.stores.store(organization).await {
            // Opened afresh next time.
            self.stores.forget(organization).await;
            return Err(failed(error));
        }
        self.stores.held(organization).map_err(failed)
    }

    /// The approval of `organization`'s source `name`, with a handle on the
    /// tables that hold it.
    ///
    /// # Errors
    ///
    /// `404 not_found` where the organization has no hosted memory or no
    /// such source, or `503 unavailable` where neither can be read now.
    async fn approved(
        &self,
        organization: Uuid,
        name: &str,
    ) -> Result<
        (
            fusion_cortex_core::postgres::Database,
            crate::sources::Grant,
        ),
        Refusal,
    > {
        let reading = async {
            let held = self.held_open(organization).await?;
            let grant = crate::sources::grant(&held, name)
                .await
                .map_err(|refusal| {
                    if refusal.status >= 500 {
                        unavailable()
                    } else {
                        refusal
                    }
                })?
                .ok_or_else(|| Refusal::not_found("No such source."))?;
            Ok((held, grant))
        };
        crate::logged::doing(organization, "SourceToken", reading).await
    }

    /// The source `member` may have a writer's token for: one an owner or
    /// admin approved for an owner's sign-in, not paused, and `member` an
    /// owner or admin now.
    async fn source_writer(
        &self,
        member: &crate::Member,
        source: Option<&str>,
    ) -> Result<String, Refusal> {
        let Some(name) = source.filter(|name| crate::sources::plain_name(name)) else {
            return Err(Refusal::new(
                400,
                "bad_request",
                "Name the source the token writes.",
            ));
        };
        if !member.role.decides() {
            return Err(Refusal::forbidden(
                "Only an owner or admin signs in as a source's writer.",
            ));
        }
        let (_, grant) = self.approved(member.organization, name).await?;
        if grant.writer != crate::sources::Writer::Owner {
            return Err(Refusal::forbidden(
                "This source's writer signs in another way, not with a person's sign-in.",
            ));
        }
        if grant.paused {
            return Err(Refusal::forbidden("This source is paused."));
        }
        Ok(grant.name)
    }

    /// The account a request with `headers` counts against: the one a token
    /// the service signed names, in date. It says nothing of whether the
    /// person is still a member, which [`Server::caller`] asks.
    pub(crate) fn account_of(&self, headers: &HeaderMap) -> Option<String> {
        let token = bearer_in(headers).ok()?;
        Some(self.keys.check(token, Utc::now()).ok()?.account)
    }

    /// Who is asking at `organization`'s routes: a token the service signed,
    /// in date, for this organization and no other, of a kind the route
    /// takes, from a person the authorizer says is a member now.
    ///
    /// # Errors
    ///
    /// `401` for no token or one that does not hold, `403` for a token for
    /// another organization, of a kind the route does not take, or of a
    /// person no longer a member.
    pub(crate) async fn caller(
        &self,
        request: &Request<Bytes>,
        organization: Uuid,
        takes: &[Kind],
    ) -> Result<Caller, Refusal> {
        let claims = self.keys.check(bearer(request)?, Utc::now())?;
        if claims.organization != organization {
            return Err(Refusal::forbidden("The token is for another organization."));
        }
        if !takes.contains(&claims.kind) {
            return Err(Refusal::new(
                403,
                "wrong_kind",
                format!("This route does not take a {:?} token.", claims.kind).to_lowercase(),
            ));
        }
        // A workflow's or a function's token names no person; its source's
        // approval, checked on each write, is what holds it.
        let run = claims.account.starts_with("github:") || claims.account.starts_with("vercel:");
        let role = if claims.kind == Kind::Source && run {
            crate::Role::Member
        } else {
            self.authorizer.still(&claims.account, organization).await?
        };
        Ok(Caller {
            kind: claims.kind,
            organization,
            account: claims.account,
            role,
            signed_in_at: claims.signed_in_at,
            issued_at: claims.issued_at,
            expires_at: claims.expires_at,
            source: claims.source,
        })
    }
}

/// The answer where a database could not be read: worth asking again, and
/// never one about whether what was asked for is there.
fn unavailable() -> Refusal {
    Refusal::unavailable("Team memory cannot answer now: try again in a moment.")
}

/// `refusal` where it says the service could not answer now, else the one
/// answer `otherwise` gives for everything else.
fn unless_unavailable(refusal: &Refusal, otherwise: impl FnOnce() -> Refusal) -> Refusal {
    if refusal.status >= 500 {
        unavailable()
    } else {
        otherwise()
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
pub(crate) mod tests {
    use async_trait::async_trait;
    use chrono::{Duration, Utc};

    use super::*;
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
}
