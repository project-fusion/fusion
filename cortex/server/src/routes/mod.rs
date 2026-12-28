//! An organization's routes, under `/v1/{organization}/`.
//!
//! **Each route names the kinds of token it takes**, in [`Route::takes`],
//! which the dispatcher checks before any handler runs: a member token from a
//! Cortex client asks, reads, asks for the nearest, and forgets or withdraws
//! its own; a view token from a person's own session reads, approves,
//! confirms, and makes every decision about someone else's memory.

mod approved;
mod asking;
mod cache;
mod facts;
mod forget;
mod json;
mod nearest;
mod query;
mod review;
mod traces;

use std::fmt::Write as _;

use fusion_cortex_core::{postgres::Database, Error};
use fusion_cortex_engram::store::Postgres;
use hyper::{body::Bytes, Method, Request, Response, StatusCode};
use serde::Deserialize;
use serde_json::json;
use uuid::Uuid;

use crate::{
    http::{answer, Body, Server},
    settings,
    tokens::{Caller, Kind},
    Refusal,
};

use cache::{from_memory, UNKEPT};
use query::unescaped;

/// The most facts one `POST facts/known` asks about.
pub const KNOWN: usize = 500;

/// The most facts one `POST facts/confirm` or `POST facts/forget` answers.
pub const MANY: usize = 100;

/// The most scopes one `GET graph` names.
pub const GRAPH_SCOPES: usize = 200;

/// The most reinforcements `why` lists of one fact, the newest: the answer
/// says how many there are.
pub const REINFORCEMENTS: usize = 100;

/// The most questions one account asks `nearest` in a minute: each may pay
/// for an embedding.
pub const QUESTIONS: usize = 120;

/// The most facts and episodes one `GET graph` sends, superseded facts
/// included: past it the route refuses, for the caller to name fewer scopes.
pub const GRAPH_MOST: usize = 50_000;

/// The most current facts a caller can ask one graph for with `most`. What
/// they replaced and the episodes they rest on come with them, uncounted.
pub const GRAPH_ASKED: usize = 5_000;

/// An organization's route, as its method and path name it.
#[derive(Clone, Debug, Eq, PartialEq)]
pub(crate) enum Route {
    Me,
    /// `POST requests`: ask to share or ingest.
    Ask,
    /// `GET requests`: what waits for a yes.
    Waiting,
    /// `GET requests/{id}`: one of the caller's own requests, waiting or
    /// decided, for as long as the service keeps it.
    One(Uuid),
    /// `POST requests/{id}/approve`: the person's own yes.
    Approve(Uuid),
    /// `DELETE requests/{id}`.
    Withdraw(Uuid),
    /// `GET facts`.
    Facts,
    /// `GET facts/{id}/why`.
    Why(Uuid),
    /// `GET graph?scopes=`: the brain snapshot of what the caller reads.
    Graph,
    /// `POST facts/{id}/confirm`.
    Confirm(Uuid),
    /// `GET facts/held`: how many facts sources wrote are held for review.
    HeldCount,
    /// `POST contests/recheck`: an owner puts the facts whose contest check
    /// was parked back for the worker.
    RecheckParked,
    /// `PUT sources/{name}/trusted`: the kind of a source's items a trust policy raises.
    TrustSource(String),
    /// `GET policy-trusted`: what trust policies raised in the last day.
    PolicyTrusted,
    /// `POST policy-trusted/{fact}/forget`: forgets one, with the item it rests on.
    ForgetPolicyTrusted(Uuid),
    /// `GET unread`: the items the worker stopped trying to read.
    Unread,
    /// `POST unread/retry`: puts them back for the worker.
    RetryUnread,
    /// `GET settings`: the organization's choices about its team memory.
    Settings,
    /// `PUT settings`: an owner or admin changes them.
    ChangeSettings,
    /// `POST facts/confirm`: an owner's or admin's yes to up to [`MANY`] facts sources wrote.
    ConfirmMany,
    /// `POST facts/forget`: an owner's or admin's no to up to [`MANY`] held facts sources wrote.
    ForgetMany,
    /// `POST facts/{id}/resolve`, with the fact it stands over.
    Resolve(Uuid),
    /// `POST traces/heads`: a member gives the head of a trace of their own.
    GiveHead,
    /// `GET traces/heads`: the heads held, of one trace or the last of each.
    Heads,
    /// `DELETE episodes/{id}`.
    ForgetEpisode(Uuid),
    /// `DELETE authors/{account}`.
    ForgetAuthor(String),
    /// `GET usage`.
    Usage,
    /// `GET changes?after=`: the change stream.
    Changes,
    /// `GET activity?since=&until=`: a span of the change log, and the
    /// settings changed in it.
    Activity,
    /// `GET items?kind=`: the items sources wrote of one kind, with their
    /// details and the facts drawn from them.
    Items,
    /// `POST nearest`: the current facts nearest a question.
    Nearest,
    /// `POST facts/known`: which of some facts the organization no longer
    /// holds, so a reader drops its copies of them.
    Known,
    /// `GET sources`: each approved source, its counts and its last write.
    Sources,
    /// `PUT sources/{name}`: an owner's or admin's approval of a source.
    ApproveSource(String),
    /// `DELETE sources/{name}`: forgets a source, its items and its facts.
    ForgetSource(String),
    /// `POST sources/{name}/episodes`: a source's writer's items.
    Ingest(String),
    /// `POST sources/{name}/removals`: a source's writer forgets items by key.
    Remove(String),
    /// `DELETE sources/{name}/batches/{id}`: forgets one call's items.
    ForgetBatch(String, Uuid),
    /// `DELETE principals/{principal}`: forgets what sources wrote from one
    /// principal, such as `github:<login>`.
    ForgetPrincipal(String),
    /// `GET source-requests`: what sources ask, waiting for an owner or admin.
    SourceRequests,
    /// `POST source-requests/{id}/approve`: an owner's or admin's yes.
    ApproveSourceRequest(Uuid),
    /// `POST source-requests/{id}/decline`: an owner's or admin's no.
    DeclineSourceRequest(Uuid),
}

impl Route {
    pub(crate) fn of(method: &Method, rest: &[&str]) -> Option<Self> {
        let id = |text: &str| text.parse::<Uuid>().ok();
        let named = |text: &str| crate::sources::plain_name(text).then(|| text.to_owned());
        Some(match (method, rest) {
            (&Method::GET, ["me"]) => Self::Me,
            (&Method::POST, ["requests"]) => Self::Ask,
            (&Method::GET, ["requests"]) => Self::Waiting,
            (&Method::GET, ["requests", request]) => Self::One(id(request)?),
            (&Method::POST, ["requests", request, "approve"]) => Self::Approve(id(request)?),
            (&Method::DELETE, ["requests", request]) => Self::Withdraw(id(request)?),
            (&Method::GET, ["facts"]) => Self::Facts,
            (&Method::GET, ["facts", fact, "why"]) => Self::Why(id(fact)?),
            (&Method::GET, ["graph"]) => Self::Graph,
            (&Method::POST, ["facts", fact, "confirm"]) => Self::Confirm(id(fact)?),
            (&Method::POST, ["facts", fact, "resolve"]) => Self::Resolve(id(fact)?),
            (&Method::DELETE, ["episodes", episode]) => Self::ForgetEpisode(id(episode)?),
            (&Method::DELETE, ["authors", account]) => Self::ForgetAuthor(unescaped(account)?),
            (&Method::GET, ["usage"]) => Self::Usage,
            (&Method::GET, ["changes"]) => Self::Changes,
            (&Method::GET, ["activity"]) => Self::Activity,
            (&Method::GET, ["items"]) => Self::Items,
            (&Method::POST, ["nearest"]) => Self::Nearest,
            (&Method::POST, ["facts", "known"]) => Self::Known,
            (&Method::GET, ["facts", "held"]) => Self::HeldCount,
            (&Method::POST, ["contests", "recheck"]) => Self::RecheckParked,
            (&Method::PUT, ["sources", name, "trusted"]) => Self::TrustSource(named(name)?),
            (&Method::GET, ["policy-trusted"]) => Self::PolicyTrusted,
            (&Method::POST, ["policy-trusted", fact, "forget"]) => {
                Self::ForgetPolicyTrusted(id(fact)?)
            }
            (&Method::GET, ["unread"]) => Self::Unread,
            (&Method::POST, ["unread", "retry"]) => Self::RetryUnread,
            (&Method::GET, ["settings"]) => Self::Settings,
            (&Method::PUT, ["settings"]) => Self::ChangeSettings,
            (&Method::POST, ["facts", "confirm"]) => Self::ConfirmMany,
            (&Method::POST, ["facts", "forget"]) => Self::ForgetMany,
            (&Method::POST, ["traces", "heads"]) => Self::GiveHead,
            (&Method::GET, ["traces", "heads"]) => Self::Heads,
            (&Method::GET, ["sources"]) => Self::Sources,
            (&Method::GET, ["source-requests"]) => Self::SourceRequests,
            (&Method::POST, ["source-requests", request, "approve"]) => {
                Self::ApproveSourceRequest(id(request)?)
            }
            (&Method::POST, ["source-requests", request, "decline"]) => {
                Self::DeclineSourceRequest(id(request)?)
            }
            (&Method::DELETE, ["principals", principal]) => {
                Self::ForgetPrincipal(unescaped(principal)?)
            }
            (&Method::PUT, ["sources", name]) => Self::ApproveSource(named(name)?),
            (&Method::DELETE, ["sources", name]) => Self::ForgetSource(named(name)?),
            (&Method::POST, ["sources", name, "episodes"]) => Self::Ingest(named(name)?),
            (&Method::POST, ["sources", name, "removals"]) => Self::Remove(named(name)?),
            (&Method::DELETE, ["sources", name, "batches", batch]) => {
                Self::ForgetBatch(named(name)?, id(batch)?)
            }
            _ => return None,
        })
    }

    /// The kinds of token the route takes.
    pub(crate) fn takes(&self) -> &'static [Kind] {
        match self {
            // A decision for the whole organization, or a yes, is made in a
            // person's own session, never from a terminal a model can drive.
            Self::Approve(_)
            | Self::Confirm(_)
            | Self::ConfirmMany
            | Self::ForgetMany
            | Self::TrustSource(_)
            | Self::ForgetPolicyTrusted(_)
            | Self::RetryUnread
            | Self::Resolve(_)
            | Self::ForgetAuthor(_)
            | Self::ApproveSource(_)
            | Self::ApproveSourceRequest(_)
            | Self::DeclineSourceRequest(_)
            | Self::ForgetSource(_)
            | Self::ForgetBatch(..)
            | Self::ForgetPrincipal(_)
            | Self::ChangeSettings => &[Kind::View],
            // A source's writer writes its items and does nothing else.
            Self::Ingest(_) | Self::Remove(_) => &[Kind::Source],
            // A trace is on its person's computer, where only a client is.
            Self::Ask | Self::GiveHead => &[Kind::Member],
            // Forgetting an episode: its own author from either, anyone
            // else's only from a session, as the handler checks.
            Self::Me
            | Self::ForgetEpisode(_)
            | Self::Waiting
            | Self::One(_)
            | Self::Withdraw(_)
            | Self::Facts
            | Self::HeldCount
            | Self::RecheckParked
            | Self::PolicyTrusted
            | Self::Unread
            | Self::Settings
            | Self::Why(_)
            | Self::Graph
            | Self::Usage
            | Self::Heads
            | Self::Changes
            | Self::Activity
            | Self::Items
            // A question is a read, asked by an agent with a member token or
            // by a person on the workbench's Ask with their view token, which
            // already reads the whole graph.
            | Self::Nearest
            | Self::Known
            | Self::Sources
            | Self::SourceRequests => &[Kind::Member, Kind::View],
        }
    }
}

impl Route {
    /// Whether answering the route over `method` may change the
    /// organization's memory: every route but a GET, the two that read by
    /// POST, `nearest` and `facts/known`, and a trace's head, which no kept
    /// answer holds.
    pub(crate) fn writes(&self, method: &Method) -> bool {
        *method != Method::GET && !matches!(self, Self::Nearest | Self::Known | Self::GiveHead)
    }

    /// Whether the route's answer is the same for every member who may read
    /// it, so it may be kept until the organization next changes: the
    /// graph, pages of facts, and the count of held facts.
    pub(crate) fn kept(&self) -> bool {
        matches!(self, Self::Graph | Self::Facts | Self::HeldCount)
    }
}

/// A duration in milliseconds, as `Server-Timing` writes it.
pub(crate) fn ms(taken: std::time::Duration) -> f64 {
    taken.as_secs_f64() * 1000.0
}

/// `response` with `part` added to its `Server-Timing` header, before what
/// it says already.
pub(crate) fn add_timing(response: &mut Response<Body>, part: &str) {
    let joined = match response
        .headers()
        .get("server-timing")
        .and_then(|value| value.to_str().ok())
    {
        Some(already) if !already.is_empty() => format!("{part}, {already}"),
        _ => part.to_owned(),
    };
    if let Ok(value) = hyper::header::HeaderValue::from_str(&joined) {
        response.headers_mut().insert("server-timing", value);
    }
}

/// `sent` with a `Server-Timing` header saying how long each step of a
/// graph's read took, for a reader's tools: the snapshot's begin, the batch,
/// the commit, building the graph, shaping the answer, and writing it out.
fn timed(
    sent: &mut Response<Body>,
    times: &fusion_cortex_engram::store::ReadTimes,
    shaped: std::time::Duration,
    written: std::time::Duration,
) {
    let ms = |taken: std::time::Duration| taken.as_secs_f64() * 1000.0;
    let timing = format!(
        "begin;dur={:.1}, batch;dur={:.1}, commit;dur={:.1}, build;dur={:.1}, shape;dur={:.1}, write;dur={:.1}",
        ms(times.begin),
        ms(times.batch),
        ms(times.commit),
        ms(times.build),
        ms(shaped),
        ms(written),
    );
    // Each statement of the batch by name, in the order the store sends
    // them: what the database spent on each.
    let names = [
        "facts",
        "sources",
        "reinforcements",
        "episodes",
        "pending",
        "total",
        "contests",
        "newest",
        "touched",
        "links",
    ];
    let mut timing = timing;
    for (name, taken) in names.iter().zip(&times.statements) {
        let _ = write!(timing, ", q-{name};dur={:.1}", ms(*taken));
    }
    if let Ok(value) = hyper::header::HeaderValue::from_str(&timing) {
        sent.headers_mut().insert("server-timing", value);
    }
}

/// A store's error as a refusal: busy is worth retrying, a conflict is not,
/// and an organization never provisioned has no hosted memory.
fn refusal(error: &Error) -> Refusal {
    match error {
        Error::Conflict(why) => Refusal::new(409, "conflict", why.clone()),
        Error::NotFound(_) => Refusal::not_found("Not found."),
        _ => crate::logged::failed(error, "The organization's memory could not be read."),
    }
}

#[allow(clippy::needless_pass_by_value, reason = "it is passed to map_err")]
fn stored(error: Error) -> Refusal {
    refusal(&error)
}

fn bad(message: impl Into<String>) -> Refusal {
    Refusal::new(400, "bad_request", message)
}

#[derive(Deserialize)]
struct Over {
    over: Uuid,
}

type Answered = Result<Response<Body>, Refusal>;

/// What every route of an organization works with: who asks, what they
/// sent, and the organization's store and its own tables.
struct On<'a> {
    caller: &'a Caller,
    request: &'a Request<Bytes>,
    store: Postgres,
    held: Database,
}

impl Server {
    /// An organization's route, for a caller the dispatcher has checked.
    pub(crate) async fn route(
        &self,
        route: Route,
        caller: &Caller,
        request: &Request<Bytes>,
    ) -> Answered {
        // The route's name alone: what follows it in the variant is a
        // person's or a source's.
        let named = format!("{route:?}");
        let named = named.split('(').next().unwrap_or_default().to_owned();
        crate::logged::doing(
            caller.organization,
            named,
            self.route_as(route, caller, request, None),
        )
        .await
    }

    /// [`Server::route`], for a reader where `refreshed` is none, and for a
    /// refresh of an answer last asked for at `refreshed` otherwise: a
    /// refresh never makes an answer recent, so one nobody asks for is let
    /// go after [`crate::kept::RECENT`].
    #[allow(clippy::too_many_lines, reason = "one arm for each route")]
    async fn route_as(
        &self,
        route: Route,
        caller: &Caller,
        request: &Request<Bytes>,
        refreshed: Option<std::time::Instant>,
    ) -> Answered {
        // Who is asking needs no store, so it answers for an organization
        // whose memory is not set up too.
        if route == Route::Me {
            return Ok(answer(
                StatusCode::OK,
                json!({
                    "kind": caller.kind,
                    "organization": caller.organization,
                    "account": caller.account,
                    "role": format!("{:?}", caller.role).to_lowercase(),
                    "signed_in_at": caller.signed_in_at,
                }),
            ));
        }
        let opening = std::time::Instant::now();
        let on = self.opened(caller, request).await?;
        let organization = caller.organization;
        // A read every member is given alike is answered from memory while
        // the organization has not changed since it was read.
        let key = self.kept_key(&route, caller, request);
        let recipe = key.as_ref().map(|_| crate::kept::Recipe {
            route: route.clone(),
            caller: caller.clone(),
            uri: request.uri().clone(),
            asked_at: refreshed.unwrap_or_else(std::time::Instant::now),
        });
        let found = key
            .as_deref()
            .and_then(|key| self.kept()?.get(organization, key, refreshed.is_none()));
        if let Some((kept, (wake, unsure))) = found {
            // A refresh that let the organization go may find that a reader
            // put the answer back while it waited: with no task started
            // here, none would follow the organization's next change.
            self.refresh_on_change(organization, wake, unsure);
            return Ok(from_memory(kept));
        }
        let writes = route.writes(request.method());
        let opened = opening.elapsed();
        let beginning = std::time::Instant::now();
        let under = match &key {
            Some(_) => Some(self.under(&on).await?),
            None => None,
        };
        let begun = beginning.elapsed();
        let answered = match route {
            Route::Me => unreachable!("answered before the store opens"),
            Route::Ask => self.ask(&on).await,
            Route::Waiting => Self::waiting(&on).await,
            Route::One(id) => Self::one(&on, id).await,
            Route::Approve(id) => Self::approve(&on, id).await,
            Route::Withdraw(id) => Self::withdraw(&on, id).await,
            Route::Facts => Self::facts(&on).await,
            Route::Why(id) => Self::why(&on, id).await,
            Route::Graph => Self::graph(&on).await,
            Route::Confirm(id) => Self::confirm(&on, id).await,
            Route::HeldCount => Self::held_count(&on).await,
            Route::RecheckParked => Self::recheck_parked(&on).await,
            Route::TrustSource(name) => Self::trust_source(&on, &name).await,
            Route::PolicyTrusted => Self::policy_trusted(&on).await,
            Route::ForgetPolicyTrusted(fact) => Self::forget_policy_trusted(&on, fact).await,
            Route::Unread => Self::unread(&on).await,
            Route::RetryUnread => Self::retry_unread(&on).await,
            Route::Settings => Ok(answer(
                StatusCode::OK,
                json!(settings::read(&on.held).await?),
            )),
            Route::ChangeSettings => Self::change_settings(&on).await,
            Route::ConfirmMany => Self::confirm_many(&on).await,
            Route::ForgetMany => Self::forget_many(&on).await,
            Route::Resolve(id) => Self::resolve(&on, id).await,
            Route::ForgetEpisode(id) => Self::forget_episode(&on, id).await,
            Route::ForgetAuthor(account) => Self::forget_author(&on, &account).await,
            Route::Usage => self.usage(&on).await,
            Route::GiveHead => Self::give_head(&on).await,
            Route::Heads => Self::heads(&on).await,
            Route::Changes => self.changes(on).await,
            Route::Items => Self::items(&on).await,
            Route::Activity => {
                self.stores().index_by_time(organization, &on.store);
                Self::activity(&on).await
            }
            Route::Nearest => self.nearest(&on).await,
            Route::Known => Self::known(&on).await,
            Route::Sources => Self::sources(&on).await,
            Route::ApproveSource(name) => Self::approve_source(&on, &name).await,
            Route::ForgetSource(name) => Self::forget_source(&on, &name).await,
            Route::Ingest(name) => self.ingest(&on, &name).await,
            Route::Remove(name) => Self::remove(&on, &name).await,
            Route::ForgetBatch(name, batch) => Self::forget_batch(&on, &name, batch).await,
            Route::ForgetPrincipal(principal) => Self::forget_principal(&on, &principal).await,
            Route::SourceRequests => Self::source_requests(&on).await,
            Route::ApproveSourceRequest(id) => Self::decide_source_request(&on, id, true).await,
            Route::DeclineSourceRequest(id) => Self::decide_source_request(&on, id, false).await,
        };
        let keeping = match (key, under, recipe) {
            (Some(key), Some(under), Some(recipe)) => Some((key, under, recipe)),
            _ => None,
        };
        let answered = answered.map(|mut response| {
            add_timing(
                &mut response,
                &format!("open;dur={:.1}, under;dur={:.1}", ms(opened), ms(begun)),
            );
            response
        });
        self.finished(organization, writes, keeping, answered).await
    }

    /// `answered`, after a route ran: a write ends what is kept at once,
    /// before its notification arrives, so a page that writes and then reads
    /// sees its write; and an `OK` read with a key is kept under it.
    async fn finished(
        &self,
        organization: Uuid,
        writes: bool,
        keeping: Option<(String, crate::kept::Under, crate::kept::Recipe)>,
        answered: Answered,
    ) -> Answered {
        if let (Some(kept), true) = (self.kept(), writes) {
            kept.forget(organization);
        }
        match keeping {
            Some((key, under, recipe)) => {
                self.kept_answer(organization, &key, under, recipe, answered?)
                    .await
            }
            // The marker that keeps an answer out of memory is the service's
            // own, and never sent.
            None => answered.map(|mut response| {
                response.headers_mut().remove(UNKEPT);
                response
            }),
        }
    }

    /// The organization's store and its own tables, for `caller`'s
    /// `request`. A schema another instance removed is opened afresh next
    /// time, as is a store whose opening failed.
    async fn opened<'a>(
        &self,
        caller: &'a Caller,
        request: &'a Request<Bytes>,
    ) -> Result<On<'a>, Refusal> {
        Ok(On {
            caller,
            request,
            store: match self.stores().store(caller.organization).await {
                Ok(store) => store,
                Err(error) => {
                    // A schema another instance removed is opened afresh next
                    // time, as is a store whose opening failed.
                    self.stores().forget(caller.organization).await;
                    if let Some(kept) = self.kept() {
                        kept.forget(caller.organization);
                        kept.forget_channel(caller.organization);
                    }
                    return Err(refusal(&error));
                }
            },
            held: self.stores().held(caller.organization).map_err(stored)?,
        })
    }

    /// What a read for the organization `on` reads is begun under: the
    /// count of its change channel and of the writes this service answered,
    /// read before the answer is, so a change or a write that lands during
    /// the read ends what is kept of it. The channel's name is kept a minute,
    /// and read again at once after a schema is heard dropped.
    async fn under(&self, on: &On<'_>) -> Result<crate::kept::Under, Refusal> {
        let organization = on.caller.organization;
        let generation = self.kept().map_or(0, |kept| kept.generation(organization));
        // Read before the channel is, so a drop heard during the read
        // leaves the name unkept.
        let unsure = self.notifier().unsure();
        let known = self
            .kept()
            .and_then(|kept| kept.channel(organization, unsure));
        let channel = if let Some(channel) = known {
            channel
        } else {
            on.store.channel().await.map_err(stored)?
        };
        let wake = self.notifier().subscribe(&channel);
        let seen = *wake.borrow();
        // Until the listener confirms it listens on the channel, a change
        // may go unheard: nothing read now is kept, nor the channel's name.
        let listening = self.notifier().listening(&channel);
        if let (Some(kept), true) = (self.kept(), listening) {
            kept.learned(organization, channel, unsure);
        }
        Ok(crate::kept::Under {
            wake,
            seen,
            generation,
            unsure,
            listening,
        })
    }
}

#[cfg(test)]
mod tests;
