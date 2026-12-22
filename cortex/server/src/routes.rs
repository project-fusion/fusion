//! An organization's routes, under `/v1/{organization}/`.
//!
//! **Each route names the kinds of token it takes**, in [`Route::takes`],
//! which the dispatcher checks before any handler runs: a member token from a
//! Cortex client asks, reads, asks for the nearest, and forgets or withdraws
//! its own; a view token from a person's own session reads, approves,
//! confirms, and makes every decision about someone else's memory.

use std::{collections::HashMap, fmt::Write as _};

use chrono::Utc;
use fusion_cortex_core::{postgres::Database, Error, Id};
use fusion_cortex_engram::{
    from_source,
    graph::Reading,
    store::{Postgres, Store},
    Episode, Fact, Scope, Trust,
};
use fusion_cortex_recall::{Scorer, Stemmed};
use hyper::{body::Bytes, Method, Request, Response, StatusCode};
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;

use crate::{
    http::{answer, Body, Server},
    requests::{self, marks, Asked, Pending},
    settings, source_requests, sources,
    tokens::{Caller, Kind},
    trusted, Refusal, CONFIRM_WITHIN,
};

/// The most facts one `POST facts/known` asks about.
pub const KNOWN: usize = 500;

/// The most facts one `POST facts/confirm` or `POST facts/forget` answers.
pub const MANY: usize = 100;

/// What `POST contests/recheck` asks: which checks to put back, at most how
/// many, or only how many it would.
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct Recheck {
    #[serde(default)]
    checked_before: Option<chrono::DateTime<Utc>>,
    #[serde(default)]
    most: Option<usize>,
    #[serde(default)]
    dry: bool,
}

/// `POST facts/confirm`'s and `POST facts/forget`'s body: the facts, by id.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Many {
    facts: Vec<Uuid>,
}

/// The most scopes one `GET graph` names.
pub const GRAPH_SCOPES: usize = 200;

/// The most facts and episodes one `GET graph` sends, superseded facts
/// included: past it the route refuses, for the caller to name fewer scopes.
pub const GRAPH_MOST: usize = 50_000;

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
            (&Method::DELETE, ["authors", account]) => Self::ForgetAuthor((*account).to_owned()),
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
            (&Method::GET, ["settings"]) => Self::Settings,
            (&Method::PUT, ["settings"]) => Self::ChangeSettings,
            (&Method::POST, ["facts", "confirm"]) => Self::ConfirmMany,
            (&Method::POST, ["facts", "forget"]) => Self::ForgetMany,
            (&Method::GET, ["sources"]) => Self::Sources,
            (&Method::GET, ["source-requests"]) => Self::SourceRequests,
            (&Method::POST, ["source-requests", request, "approve"]) => {
                Self::ApproveSourceRequest(id(request)?)
            }
            (&Method::POST, ["source-requests", request, "decline"]) => {
                Self::DeclineSourceRequest(id(request)?)
            }
            (&Method::DELETE, ["principals", principal]) => {
                Self::ForgetPrincipal((*principal).to_owned())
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
            Self::Ask => &[Kind::Member],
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
            | Self::Settings
            | Self::Why(_)
            | Self::Graph
            | Self::Usage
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

/// A header an answer carries, and loses before it is sent, where it left
/// something out and must not be kept.
const UNKEPT: &str = "cortex-unkept";

impl Route {
    /// Whether answering the route over `method` may write: every route
    /// but a GET, and the two that read by POST, `nearest` and
    /// `facts/known`.
    pub(crate) fn writes(&self, method: &Method) -> bool {
        *method != Method::GET && !matches!(self, Self::Nearest | Self::Known)
    }

    /// Whether the route's answer is the same for every member who may read
    /// it, so it may be kept until the organization next changes: the
    /// graph, pages of facts, and the count of held facts.
    pub(crate) fn kept(&self) -> bool {
        matches!(self, Self::Graph | Self::Facts | Self::HeldCount)
    }
}

/// The query parameters a kept route reads. Only these name a kept
/// answer, so a parameter no route reads, such as `?x=1`, finds the same
/// answer and cannot fill the store with copies.
const KEPT_PARAMETERS: &[&str] = &[
    "after",
    "compact",
    "contested",
    "held",
    "most",
    "scope",
    "scopes",
];

/// The key a kept answer for `caller` at `path` with `parameters` is kept
/// under: the token's kind, the caller's role now, their account, the path,
/// and the parameters a kept route reads, in one order (which name the
/// scopes, the page, and whether held or contested facts are read). No
/// route kept today answers by any of the caller's own, but one that comes
/// to can never hand one caller another's answer.
fn kept_key(caller: &Caller, path: &str, parameters: &HashMap<String, String>) -> String {
    let mut read: Vec<(&str, &str)> = parameters
        .iter()
        .filter(|(name, _)| KEPT_PARAMETERS.contains(&name.as_str()))
        .map(|(name, value)| (name.as_str(), value.as_str()))
        .collect();
    read.sort_unstable();
    let read: Vec<String> = read
        .into_iter()
        .map(|(name, value)| format!("{name}={value:?}"))
        .collect();
    format!(
        "{:?} {:?} {:?} {path:?} {}",
        caller.kind,
        caller.role,
        caller.account,
        read.join("&")
    )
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

/// A kept answer found in memory, sent again: it read nothing, and its
/// timing says so.
fn from_memory(mut kept: crate::kept::Kept) -> Response<Body> {
    kept.headers.insert(
        "server-timing",
        hyper::header::HeaderValue::from_static("kept;dur=0"),
    );
    again(kept)
}

/// A kept answer, sent.
fn again(kept: crate::kept::Kept) -> Response<Body> {
    let mut response = Response::new(http_body_util::BodyExt::boxed_unsync(
        http_body_util::Full::new(kept.body),
    ));
    *response.status_mut() = kept.status;
    *response.headers_mut() = kept.headers;
    response
}

/// A store's error as a refusal: busy is worth retrying, a conflict is not,
/// and an organization never provisioned has no hosted memory.
fn refusal(error: &Error) -> Refusal {
    match error {
        Error::Busy(_) => {
            Refusal::new(503, "busy", "The organization's memory is busy: try again.")
        }
        Error::Conflict(why) => Refusal::new(409, "conflict", why.clone()),
        Error::NotFound(_) => Refusal::not_found("Not found."),
        // The switch's own refusal, when the organization's schema is not there.
        Error::Storage(why)
            if why.contains(" does not exist")
                && (why.starts_with("the schema ") || why.contains("role \"org_")) =>
        {
            Refusal::not_found("Hosted memory is not set up for this organization.")
        }
        // The detail stays out of the answer: it names tables and columns.
        _ => Refusal::new(
            500,
            "storage",
            "The organization's memory could not be read.",
        ),
    }
}

#[allow(clippy::needless_pass_by_value, reason = "it is passed to map_err")]
fn stored(error: Error) -> Refusal {
    refusal(&error)
}

fn bad(message: impl Into<String>) -> Refusal {
    Refusal::new(400, "bad_request", message)
}

/// The source that wrote each fact `owners` names, by the fact, for those a
/// source owns.
fn sourced(owners: &HashMap<Id, String>) -> HashMap<Uuid, String> {
    owners
        .iter()
        .filter_map(|(fact, owner)| {
            owner
                .strip_prefix(fusion_cortex_engram::SOURCE_AUTHOR)
                .map(|name| (fact.0, name.to_owned()))
        })
        .collect()
}

/// The source each of `facts` came from, by name, for those a source wrote:
/// a reader shows them as quoted, never as what people stated.
async fn quoted(on: &On<'_>, facts: &[Id]) -> Result<HashMap<Uuid, String>, Refusal> {
    Ok(on
        .store
        .owners(facts)
        .await
        .map_err(stored)?
        .into_iter()
        .filter_map(|(fact, owner)| {
            owner
                .strip_prefix(fusion_cortex_engram::SOURCE_AUTHOR)
                .map(|name| (fact.0, name.to_owned()))
        })
        .collect())
}

/// The projects a graph names: every one its facts and episodes are in, for
/// a reading of every scope, else the ones the reading named.
fn projects_of<'a>(
    graph: &'a fusion_cortex_engram::graph::Graph,
    reading: &'a Reading,
) -> Vec<&'a str> {
    let mut projects: Vec<&str> = if reading.every {
        graph
            .facts
            .iter()
            .map(|fact| &fact.scope)
            .chain(graph.episodes.iter().map(|episode| &episode.scope))
            .filter_map(|scope| match scope {
                Scope::Project(name) => Some(name.as_str()),
                _ => None,
            })
            .collect()
    } else {
        reading
            .scopes
            .iter()
            .filter_map(|scope| match scope {
                Scope::Project(name) => Some(name.as_str()),
                _ => None,
            })
            .collect()
    };
    if reading.every {
        projects.sort_unstable();
        projects.dedup();
    }
    projects
}

/// `why` with each source's summary left out, for a reader that joins it
/// from the graph's episodes by id.
fn drop_summaries(why: &mut Value) {
    if let Value::Object(facts) = why {
        for lineage in facts.values_mut() {
            if let Some(Value::Array(sources)) = lineage.get_mut("sources") {
                for source in sources {
                    if let Value::Object(fields) = source {
                        fields.remove("summary");
                    }
                }
            }
        }
    }
}

/// The graph's current facts as an answer sends them, each with the source
/// that wrote it; a compact read sends each fact's sources once, in `why`.
fn nodes_of(
    graph: &fusion_cortex_engram::graph::Graph,
    sources: &HashMap<Uuid, String>,
    compact: bool,
) -> Vec<Value> {
    graph
        .facts
        .iter()
        .map(|node| {
            let mut value = with_source(json!(node), sources);
            if let (true, Value::Object(fields)) = (compact, &mut value) {
                fields.remove("sources");
            }
            value
        })
        .collect()
}

/// `why` as a compact read sends it: each fact's sources, and the ids of
/// the facts it replaced. The fact itself, and the facts that contest or
/// replace it, are in `facts` and `edges` already, so they are left out:
/// they were half of what a map read.
fn only_lineage(why: &mut Value) {
    if let Value::Object(facts) = why {
        for lineage in facts.values_mut() {
            if let Value::Object(fields) = lineage {
                fields.remove("fact");
                fields.remove("contested_by");
                fields.remove("superseded_by");
                if let Some(Value::Array(replaced)) = fields.get_mut("supersedes") {
                    for older in replaced.iter_mut() {
                        *older = older.get("id").cloned().unwrap_or(Value::Null);
                    }
                }
            }
        }
    }
}

/// `why`, each fact's lineage as the graph gives it, with the kind, the
/// link and the principal of each source episode a source item wrote, and
/// null for the rest.
fn with_origins(mut why: Value, origins: &HashMap<Uuid, sources::Origin>) -> Value {
    if let Value::Object(facts) = &mut why {
        for lineage in facts.values_mut() {
            let Some(Value::Array(sources)) = lineage.get_mut("sources") else {
                continue;
            };
            for source in sources {
                let origin = source["episode"]
                    .as_str()
                    .and_then(|id| id.parse::<Uuid>().ok())
                    .and_then(|id| origins.get(&id));
                if let Value::Object(fields) = source {
                    fields.insert("kind".to_owned(), json!(origin.and_then(|one| one.kind)));
                    fields.insert(
                        "url".to_owned(),
                        json!(origin.and_then(|one| one.url.clone())),
                    );
                    fields.insert(
                        "by".to_owned(),
                        json!(origin.and_then(|one| one.by.clone())),
                    );
                }
            }
        }
    }
    why
}

/// `value`, a fact as an answer gives it, with the source it came from.
fn with_source(mut value: Value, sources: &HashMap<Uuid, String>) -> Value {
    let id = value["id"].as_str().and_then(|id| id.parse::<Uuid>().ok());
    if let (Value::Object(fields), Some(id)) = (&mut value, id) {
        fields.insert("source".to_owned(), json!(sources.get(&id)));
    }
    value
}

/// `fact` as an answer gives it.
fn fact_json(fact: &Fact) -> Value {
    json!({
        "id": fact.id.0,
        "content": fact.content,
        "scope": fact.scope,
        "trust": fact.trust,
        "confidence": fact.confidence,
        "held": fact.trust < Trust::Tool,
        "contests": fact.contests.map(|id| id.0),
        "superseded_by": fact.superseded_by.map(|id| id.0),
        "updated_at": fact.updated_at,
    })
}

fn episode_json(episode: &Episode) -> Value {
    json!({
        "id": episode.id.0,
        "content": episode.content,
        "author": episode.author,
        "scope": episode.scope,
        "trust": episode.trust,
        "occurred_at": episode.occurred_at,
    })
}

fn request_json(pending: &Pending) -> Value {
    let items: Vec<Value> = pending
        .items
        .iter()
        .map(|item| {
            json!({
                "episode": item.episode,
                "text": item.text,
                "scope": item.scope,
                "marks": marks(&item.text),
            })
        })
        .collect();
    json!({
        "id": pending.id,
        "author": pending.author,
        "purpose": pending.purpose,
        "via": pending.via,
        "model": pending.model,
        "state": pending.state,
        "created_at": pending.created_at,
        "expires_at": pending.expires_at,
        "decided_at": pending.decided_at,
        "items": items,
    })
}

/// The query string of `request` as pairs.
fn query(request: &Request<Bytes>) -> HashMap<String, String> {
    request
        .uri()
        .query()
        .unwrap_or_default()
        .split('&')
        .filter_map(|pair| pair.split_once('='))
        .map(|(key, value)| (decoded(key), decoded(value)))
        .collect()
}

/// `text` from a query string, as a form encodes it: `+` is a space and
/// `%XX` a byte, so `project%3Aweb` reads as `project:web`. A `%` that
/// starts no pair of hex digits stays as it is, and bytes that are not
/// UTF-8 read as the replacement character.
fn decoded(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        let hex = |byte: u8| char::from(byte).to_digit(16);
        match bytes[at] {
            b'+' => out.push(b' '),
            b'%' if at + 2 < bytes.len() => match (hex(bytes[at + 1]), hex(bytes[at + 2])) {
                (Some(high), Some(low)) => {
                    out.push(u8::try_from(high * 16 + low).unwrap_or(b'?'));
                    at += 3;
                    continue;
                }
                _ => out.push(b'%'),
            },
            byte => out.push(byte),
        }
        at += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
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
        self.route_as(route, caller, request, None).await
    }

    /// [`Server::route`], for a reader where `refreshed` is none, and for a
    /// refresh of an answer last asked for at `refreshed` otherwise: a
    /// refresh never makes an answer recent, so one nobody asks for is let
    /// go after [`crate::kept::RECENT`].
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
        if let Some(kept) = found {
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
            Route::Ask => Self::ask(&on).await,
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
            Route::Ingest(name) => Self::ingest(&on, &name).await,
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

    /// Where answers are kept and `request` reads a route whose answer may
    /// be, the key it is kept at: [`kept_key`] of the caller and the path.
    fn kept_key(&self, route: &Route, caller: &Caller, request: &Request<Bytes>) -> Option<String> {
        // While the listener has not heard its own heartbeat lately, a
        // change may go unheard: nothing is read from memory or kept.
        (self.kept().is_some()
            && *request.method() == Method::GET
            && route.kept()
            && self.notifier().healthy())
        .then(|| kept_key(caller, request.uri().path(), &query(request)))
    }

    /// `response`, kept for `organization` at `key` where it is an `OK`,
    /// read under `under`.
    async fn kept_answer(
        &self,
        organization: Uuid,
        key: &str,
        under: crate::kept::Under,
        recipe: crate::kept::Recipe,
        response: Response<Body>,
    ) -> Answered {
        if response.status() != StatusCode::OK {
            return Ok(response);
        }
        let (mut parts, body) = response.into_parts();
        // An answer that left something out, such as a graph whose source
        // links could not be read, is sent and not kept.
        let whole = parts.headers.remove(UNKEPT).is_none();
        let body = http_body_util::BodyExt::collect(body)
            .await
            .map_or_else(|never| match never {}, http_body_util::Collected::to_bytes);
        let answer = again(crate::kept::Kept {
            status: parts.status,
            headers: parts.headers.clone(),
            body: body.clone(),
        });
        let Some(kept) = self.kept().filter(|_| whole) else {
            return Ok(answer);
        };
        let wake = under.wake.clone();
        kept.keep(
            organization,
            key,
            under,
            crate::kept::Kept {
                status: parts.status,
                headers: parts.headers,
                body,
            },
            self.notifier().unsure(),
        );
        kept.noted(organization, key, recipe);
        self.refresh_on_change(organization, wake);
        Ok(answer)
    }

    /// Follows `organization`'s changes on `wake`, in a task of its own
    /// where none does yet, and after each reads again the answers asked
    /// for lately: [`crate::kept`] says how. Only a service that was
    /// started with [`Server::refreshes`] refreshes.
    fn refresh_on_change(&self, organization: Uuid, wake: tokio::sync::watch::Receiver<u64>) {
        let (Some(me), Some(kept)) = (self.me(), self.kept()) else {
            return;
        };
        if !kept.follow(organization) {
            return;
        }
        let unsure = self.notifier().unsure();
        tokio::spawn(refreshing(me, organization, wake, unsure));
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

    /// `POST requests`: a member asks to share or ingest.
    async fn ask(on: &On<'_>) -> Answered {
        let asked: Asked = serde_json::from_slice(on.request.body())
            .map_err(|error| bad(format!("The request does not read: {error}")))?;
        let made = requests::make(&on.held, &on.caller.author(), asked).await?;
        Ok(answer(
            StatusCode::CREATED,
            json!({ "request": request_json(&made) }),
        ))
    }

    /// `GET requests`: what waits for a yes. A member sees their own; an
    /// owner or admin sees everyone's with `all=true`.
    async fn waiting(on: &On<'_>) -> Answered {
        let everyone = query(on.request).get("all").map(String::as_str) == Some("true")
            && on.caller.role.decides()
            && on.caller.kind == Kind::View;
        let author = on.caller.author();
        let listed = requests::waiting(&on.held, (!everyone).then_some(author.as_str())).await?;
        let listed: Vec<Value> = listed.iter().map(request_json).collect();
        Ok(answer(StatusCode::OK, json!({ "requests": listed })))
    }

    /// `GET requests/{id}`: the caller's own request, waiting or decided,
    /// with its state and when it was decided, so a page can say what became
    /// of it. Another person's request is not found, as a gone one is. A
    /// decided request holds no text.
    async fn one(on: &On<'_>, id: Uuid) -> Answered {
        let found = requests::one(&on.held, id)
            .await?
            .filter(|found| found.author == on.caller.author())
            .ok_or_else(|| Refusal::not_found("No such request."))?;
        Ok(answer(
            StatusCode::OK,
            json!({ "request": request_json(&found) }),
        ))
    }

    /// `POST requests/{id}/approve`: the person who asked says yes, from
    /// their own session, to all of it or, with `{"leave_out": [episode]}`,
    /// to all but the items they leave out, which go from the request at
    /// once. The request's episodes are written with the ids it chose when
    /// it was made, so an approval tried again writes each once.
    async fn approve(on: &On<'_>, id: Uuid) -> Answered {
        let found = requests::one(&on.held, id)
            .await?
            .ok_or_else(|| Refusal::not_found("No such request."))?;
        if found.author != on.caller.author() {
            return Err(Refusal::forbidden(
                "Only the person who asked approves a request.",
            ));
        }
        let resumed = found.state == "approving";
        let leave_out = chosen(on.request.body(), &found)?;
        if !resumed
            && !requests::shift_leaving(&on.held, id, "pending", "approving", &leave_out).await?
        {
            return Err(Refusal::new(
                409,
                "conflict",
                "The request no longer waits.",
            ));
        }
        let mut written = Vec::new();
        for item in found
            .items
            .iter()
            .filter(|item| !leave_out.contains(&item.episode))
        {
            // Forgetting its person withdraws a request: stop writing then.
            if !requests::still(&on.held, id, "approving").await? {
                break;
            }
            let episode = Episode {
                id: Id(item.episode),
                ..Episode::new(item.text.clone(), Id(found.id))
            }
            .within(item.scope.clone())
            .trusted(found.purpose.trust())
            .by(found.author.clone());
            match on.store.record(&episode).await {
                Ok(()) => {}
                Err(Error::Storage(why)) if why.contains("already held") => {}
                Err(error) => {
                    // Withdrawn meanwhile, as forgetting its person does: what
                    // this approval wrote is forgotten before it answers.
                    if !requests::still(&on.held, id, "approving").await? {
                        for episode in &written {
                            on.store
                                .forget_episode(Id(*episode))
                                .await
                                .map_err(stored)?;
                        }
                    }
                    return Err(refusal(&error));
                }
            }
            written.push(item.episode);
        }
        if !requests::shift(&on.held, id, "approving", "approved").await? {
            // Withdrawn meanwhile, as forgetting its person does: what this
            // approval wrote is forgotten too, so forgotten memory never
            // comes back through an approval that was already running.
            for episode in &written {
                on.store
                    .forget_episode(Id(*episode))
                    .await
                    .map_err(stored)?;
            }
            return Err(Refusal::new(
                409,
                "conflict",
                "The request was withdrawn while it was approved.",
            ));
        }
        Ok(answer(
            StatusCode::OK,
            json!({ "approved": id, "episodes": written }),
        ))
    }

    /// `DELETE requests/{id}`: its person, an owner or an admin withdraws a
    /// request still waiting.
    async fn withdraw(on: &On<'_>, id: Uuid) -> Answered {
        let found = requests::one(&on.held, id)
            .await?
            .ok_or_else(|| Refusal::not_found("No such request."))?;
        if found.author != on.caller.author() && !on.caller.decides_from_a_session() {
            return Err(Refusal::forbidden(
                "Only its person, or an owner or admin in their own session, withdraws a request.",
            ));
        }
        if !requests::shift(&on.held, id, "pending", "withdrawn").await? {
            return Err(Refusal::new(
                409,
                "conflict",
                "The request no longer waits.",
            ));
        }
        Ok(answer(StatusCode::OK, json!({ "withdrawn": id })))
    }

    /// `GET facts?after=&most=&held=&scope=`: current facts in the order
    /// they were asserted, a page at a time, after the `seq` the last page
    /// gave as `next`. Held facts are left out unless `held=true`, which
    /// lists them alone; `scope` is `organization` or `project:<name>`. The
    /// page also gives `changes`, the newest change in the log, for a view to
    /// follow the stream from.
    async fn facts(on: &On<'_>) -> Answered {
        let asked = query(on.request);
        let after: i64 = asked
            .get("after")
            .and_then(|at| at.parse().ok())
            .unwrap_or(0);
        let most: usize = asked
            .get("most")
            .and_then(|most| most.parse().ok())
            .unwrap_or(100)
            .clamp(1, 500);
        let held = asked.get("held").map(String::as_str) == Some("true");
        if asked.get("contested").map(String::as_str) == Some("true") {
            return Self::contested(on).await;
        }
        let scope = match asked.get("scope").map(String::as_str) {
            None => None,
            Some("organization") => Some(Scope::Organization),
            Some(named) => match named.strip_prefix("project:") {
                Some(project) if !project.is_empty() => Some(Scope::Project(project.to_owned())),
                _ => return Err(bad("A scope is organization or project:<name>.")),
            },
        };
        let page = on
            .store
            .page(after, most, held, scope.as_ref())
            .await
            .map_err(stored)?;
        // The owners came in the page's own read, in no second one.
        let sources = sourced(&page.owners);
        let facts: Vec<Value> = page
            .facts
            .iter()
            .map(|fact| with_source(fact_json(fact), &sources))
            .collect();
        Ok(answer(
            StatusCode::OK,
            json!({ "facts": facts, "next": page.next, "changes": page.changes }),
        ))
    }

    /// `GET facts?contested=true`: every current fact that contests another,
    /// and each fact it contests, in one read, so a page that settles them
    /// sees whole chains however it pages the rest. Every member reads it,
    /// as they read held facts in the graph (the owner's decision, December
    /// 17, 2026); only an owner or admin settles a contest.
    async fn contested(on: &On<'_>) -> Answered {
        // One snapshot: the facts in an open contest, made by a current
        // fact, with their owners.
        let (found, owners) = on.store.facts_in_contest_owned().await.map_err(stored)?;
        let chosen: Vec<&fusion_cortex_engram::Fact> = found.iter().collect();
        let sources = sourced(&owners);
        let facts: Vec<Value> = chosen
            .iter()
            .map(|fact| with_source(fact_json(fact), &sources))
            .collect();
        Ok(answer(StatusCode::OK, json!({ "facts": facts })))
    }

    /// `GET facts/{id}/why`: a fact, its sources and its reinforcements,
    /// each with its author and time, and where the fact stands, as
    /// `nearest` says it: its `status`, the facts in open contest with it in
    /// `contests_with`, and whether agents may read it unverified. A reader
    /// that followed an id from elsewhere knows from this alone whether the
    /// fact is one to use.
    async fn why(on: &On<'_>, id: Uuid) -> Answered {
        let fact = on
            .store
            .fact(Id(id))
            .await
            .map_err(stored)?
            .ok_or_else(|| Refusal::not_found("No such fact."))?;
        let mut sources = Vec::new();
        for episode in &fact.derived_from {
            if let Some(found) = on.store.episode(*episode).await.map_err(stored)? {
                sources.push(episode_json(&found));
            }
        }
        let mut reinforcements = Vec::new();
        for episode in &fact.reinforced_by {
            if let Some(found) = on.store.episode(*episode).await.map_err(stored)? {
                reinforcements.push(episode_json(&found));
            }
        }
        // A policy's trust names the policy, never a person's yes.
        let episodes: Vec<Id> = fact
            .derived_from
            .iter()
            .chain(fact.reinforced_by.iter())
            .copied()
            .collect();
        let policy = trusted::voucher(&on.held, &episodes).await?.map(|one| {
            json!({ "source": one.source, "kind": one.kind, "enabled_by": one.enabled_by,
                    "enabled_at": one.enabled_at, "at": one.at })
        });
        // An agent's read of a fact is logged as its recall is.
        if on.caller.kind == Kind::Member {
            crate::reads::log(&on.held, on.caller, "why", &[fact.id.0]).await?;
        }
        let against: Vec<Uuid> = on
            .store
            .contests_of(&[fact.id])
            .await
            .map_err(stored)?
            .remove(&fact.id)
            .unwrap_or_default()
            .iter()
            .map(|id| id.0)
            .collect();
        let checked = crate::contests::checked(&on.held, &[fact.id.0]).await?;
        let unverified = settings::readable_unverified(&fact)
            && settings::read(&on.held)
                .await
                .is_ok_and(|read| read.unverified_in_projects);
        let mut shown = with_source(fact_json(&fact), &quoted(on, &[fact.id]).await?);
        shown["unverified"] = json!(unverified);
        shown["status"] = json!(standing(&fact, &against, &checked));
        shown["contests_with"] = json!(against);
        Ok(answer(
            StatusCode::OK,
            json!({
                "fact": shown,
                "sources": sources,
                "reinforcements": reinforcements,
                "policy": policy,
            }),
        ))
    }

    /// `GET graph?scopes=`: the `cortex.brain/1` snapshot of the scopes
    /// the caller reads: the current and held facts, each fact's lineage in
    /// `why`, the episodes as summaries, and the edges between them, read in
    /// one snapshot. `scopes` is a comma-separated list of `organization`
    /// and `project:<name>`, at most [`GRAPH_SCOPES`] of them, and every
    /// scope the organization holds where it is left out, which the same
    /// snapshot reads. Every untrusted fact is held, as `GET facts` holds
    /// it. `seq` is the newest change the snapshot includes: a view follows
    /// `GET changes?after=<seq>` from it. The change log and the requests
    /// waiting for a yes are their own routes, so the snapshot leaves out
    /// `changes` and `requests`. A graph of more than [`GRAPH_MOST`] facts
    /// and episodes is refused, for the caller to name fewer scopes.
    async fn graph(on: &On<'_>) -> Answered {
        let asked = query(on.request);
        let reading = match asked.get("scopes").map(String::as_str) {
            None | Some("") => Reading::every(),
            Some(listed) => {
                let mut scopes: Vec<Scope> = Vec::new();
                for named in listed.split(',') {
                    let scope = match named {
                        "organization" => Scope::Organization,
                        named => match named.strip_prefix("project:") {
                            Some(project) if requests::plain_project(project) => {
                                Scope::Project(project.to_owned())
                            }
                            _ => return Err(bad("A scope is organization or project:<name>.")),
                        },
                    };
                    if !scopes.contains(&scope) {
                        scopes.push(scope);
                    }
                }
                if scopes.len() > GRAPH_SCOPES {
                    return Err(bad(format!(
                        "Name at most {GRAPH_SCOPES} scopes at a time."
                    )));
                }
                Reading::new(scopes)
            }
        }
        .quarantine();
        // A map asks for the newest facts only, and the store reads only
        // those, so the read stays the same size however much memory holds.
        let most: Option<usize> = asked
            .get("most")
            .and_then(|most| most.parse().ok())
            .map(|most: usize| most.clamp(1, GRAPH_MOST));
        // The source links of the episodes it shows come in the same batch,
        // in no second read.
        let (graph, total, links, times) = on
            .store
            .graph_with(&reading, most, sources::ORIGINS_SHOWN)
            .await
            .map_err(stored)?;
        let shaping = std::time::Instant::now();
        let total = most.map(|_| total);
        let compact = asked.get("compact").map(String::as_str) == Some("1");
        // Where each episode the graph holds came from, for those a source
        // item wrote, read in the graph's own batch: a graph whose links do
        // not read is sent and not kept.
        let origins = sources::origins_of(&links);
        let partial = origins.is_err();
        let origins = origins.unwrap_or_default();
        if graph.facts.len() + graph.superseded.len() + graph.episodes.len() > GRAPH_MOST {
            return Err(Refusal::new(
                413,
                "too_large",
                "The graph holds too much to send at once. Name fewer scopes.",
            ));
        }
        let projects = projects_of(&graph, &reading);
        // The owners came in the graph's own snapshot, in no second read.
        let sources: HashMap<Uuid, String> = graph
            .owners
            .iter()
            .filter_map(|(fact, owner)| {
                owner
                    .strip_prefix(fusion_cortex_engram::SOURCE_AUTHOR)
                    .map(|name| (fact.0, name.to_owned()))
            })
            .collect();
        let nodes = nodes_of(&graph, &sources, compact);
        let mut why = with_origins(json!(graph.why()), &origins);
        if compact {
            drop_summaries(&mut why);
            only_lineage(&mut why);
        }
        let mut body = json!({
            "format": "cortex.brain/1",
            "org": on.caller.organization,
            "generated": Utc::now(),
            "seq": graph.seq.unwrap_or(0),
            "projects": projects,
            "why": why,
            "facts": nodes,
            "episodes": graph.episodes,
            "edges": graph.edges,
        });
        if let Some(total) = total {
            body["total"] = json!(total);
            body["capped"] = json!(total > graph.facts.len());
        }
        let shaped = shaping.elapsed();
        let writing = std::time::Instant::now();
        let mut sent = answer(StatusCode::OK, body);
        timed(&mut sent, &times, shaped, writing.elapsed());
        if partial {
            sent.headers_mut().insert(
                UNKEPT,
                hyper::header::HeaderValue::from_static("source-links"),
            );
        }
        Ok(sent)
    }

    /// `POST facts/{id}/confirm`: a person vouches for a fact from their own
    /// session, never from a terminal, with a sign-in no older than
    /// [`CONFIRM_WITHIN`]. Confirming one side of a contest ends it.
    async fn confirm(on: &On<'_>, id: Uuid) -> Answered {
        if Utc::now() - on.caller.signed_in_at > CONFIRM_WITHIN {
            return Err(Refusal::new(
                403,
                "step_up",
                "Confirming needs a sign-in in the last ten minutes: sign in again.",
            ));
        }
        // A source's fact reaches every reader once confirmed, so only an
        // owner or admin may confirm it: one member's click is not the gate.
        let owner = on.store.owner(Id(id)).await.map_err(stored)?;
        if owner.as_deref().is_some_and(from_source) && !on.caller.role.decides() {
            return Err(Refusal::new(
                403,
                "source_only",
                "Only an owner or admin of the organization confirms what a source wrote.",
            ));
        }
        let episode = on
            .store
            .confirm(Id(id), &on.caller.author())
            .await
            .map_err(stored)?;
        Ok(answer(
            StatusCode::OK,
            json!({ "confirmed": id, "episode": episode.0 }),
        ))
    }

    /// `PUT settings` with `{"unverified_in_projects": true}`: an owner or
    /// admin, from their own session and a sign-in in the last ten minutes,
    /// changes the organization's choices about its team memory
    /// (`crate::settings`).
    async fn change_settings(on: &On<'_>) -> Answered {
        if !on.caller.decides_from_a_session() {
            return Err(Refusal::forbidden(
                "Only an owner or admin, in their own session, changes the organization's settings.",
            ));
        }
        if Utc::now() - on.caller.signed_in_at > CONFIRM_WITHIN {
            return Err(Refusal::new(
                403,
                "step_up",
                "Changing a setting needs a sign-in in the last ten minutes: sign in again.",
            ));
        }
        let changing: settings::Changing =
            serde_json::from_slice(on.request.body()).map_err(|_| {
                bad("Name a setting and its value, such as {\"unverified_in_projects\": true}.")
            })?;
        let changed = settings::write(&on.held, &changing, &on.caller.author()).await?;
        Ok(answer(StatusCode::OK, json!(changed)))
    }

    /// `GET facts/held`: how many held facts a source wrote wait for a
    /// person's yes, those of `GET facts?held=true` that the review lists,
    /// counted in one read, for a page that polls what waits.
    async fn held_count(on: &On<'_>) -> Answered {
        let held = on.store.held_from_sources().await.map_err(stored)?;
        Ok(answer(StatusCode::OK, json!({ "held": held })))
    }

    /// `POST contests/recheck`: the owner's re-check of the facts whose
    /// contest check failed until it was parked, such as checks a release
    /// could not finish. Each fact is checked once more, and paid for again;
    /// the service logs who asked and which facts, and refuses another
    /// re-check within an hour of one that put facts back.
    ///
    /// With `{"checked_before": time}` it puts back the facts whose check
    /// finished before then too, and with `{"dry": true}` it only counts
    /// what it would put back, changing and logging nothing.
    async fn recheck_parked(on: &On<'_>) -> Answered {
        if on.caller.role != crate::authorize::Role::Owner {
            return Err(Refusal::forbidden(
                "Only an owner checks parked facts again.",
            ));
        }
        let body = on.request.body();
        let Recheck {
            checked_before,
            most,
            dry,
        } = if body.is_empty() {
            Recheck::default()
        } else {
            serde_json::from_slice(body).map_err(|_| {
                bad("Send {} or {\"checked_before\": an RFC 3339 time, \"most\": a number, \"dry\": true}.")
            })?
        };
        if checked_before.is_some_and(|at| at > Utc::now()) {
            return Err(bad("checked_before is a time in the past."));
        }
        let most = most.unwrap_or(crate::contests::RECHECK_MOST);
        if most == 0 {
            return Err(bad("most is at least 1."));
        }
        if dry {
            let would = crate::contests::rechecking(&on.held, checked_before, most).await?;
            return Ok(answer(
                StatusCode::OK,
                json!({
                    "would_recheck": would.would,
                    "matching": would.matching,
                    "most": most,
                    "cooldown_until": would.cooldown_until,
                }),
            ));
        }
        let facts =
            crate::contests::recheck(&on.held, &on.caller.author(), checked_before, most).await?;
        Ok(answer(StatusCode::OK, json!({ "rechecked": facts })))
    }

    /// `PUT sources/{name}/trusted` with `{"kinds": ["answer"]}`: an owner
    /// or admin, from their own session and a sign-in in the last ten
    /// minutes, turns on a trust policy for the source's items of that kind,
    /// which raises them to `tool` as their facts are drawn
    /// (`crate::trusted`). No kinds turns it off, and what it raised is held
    /// again at once.
    async fn trust_source(on: &On<'_>, name: &str) -> Answered {
        if !on.caller.decides_from_a_session() {
            return Err(Refusal::forbidden(
                "Only an owner or admin, in their own session, trusts a source.",
            ));
        }
        if Utc::now() - on.caller.signed_in_at > CONFIRM_WITHIN {
            return Err(Refusal::new(
                403,
                "step_up",
                "Trusting a source needs a sign-in in the last ten minutes: sign in again.",
            ));
        }
        let trusting: trusted::Trusting = serde_json::from_slice(on.request.body())
            .map_err(|_| bad("Name the kinds to trust as {\"kinds\": [...]}."))?;
        let grant = trusted::set(&on.held, name, &trusting, &on.caller.author()).await?;
        if grant.trusted_kinds.is_empty() {
            trusted::rehold(&on.held, &on.store, None, on.caller.organization).await;
        }
        Ok(answer(
            StatusCode::OK,
            json!({ "source": grant.name, "trusted_kinds": grant.trusted_kinds }),
        ))
    }

    /// `GET policy-trusted`: the facts trust policies raised in the last
    /// day, newest first, each with its words, its source and the policy:
    /// who turned it on and when.
    async fn policy_trusted(on: &On<'_>) -> Answered {
        if !on.caller.role.decides() {
            return Err(Refusal::forbidden(
                "Only an owner or admin sees what trust policies raised.",
            ));
        }
        let mut listed = Vec::new();
        for one in trusted::recent(&on.held).await? {
            for fact in &one.facts {
                let Some(found) = on.store.fact(Id(*fact)).await.map_err(stored)? else {
                    continue;
                };
                if found.superseded_by.is_some() {
                    continue;
                }
                listed.push(json!({
                    "fact": fact, "content": found.content, "source": one.source,
                    "kind": one.kind, "at": one.at,
                    "policy": { "enabled_by": one.enabled_by, "enabled_at": one.enabled_at },
                }));
            }
        }
        Ok(answer(StatusCode::OK, json!({ "facts": listed })))
    }

    /// `POST policy-trusted/{fact}/forget`: an owner or admin, from their
    /// own session, forgets a fact a trust policy raised, with the item it
    /// rests on and every fact drawn from that item, which the list shows
    /// together. Another person's confirmation of any of them refuses it,
    /// since forgetting would take it too. Forgetting more than one in ten
    /// of what a source's policy raised in a week turns the policy off.
    async fn forget_policy_trusted(on: &On<'_>, fact: Uuid) -> Answered {
        if !on.caller.decides_from_a_session() {
            return Err(Refusal::forbidden(
                "Only an owner or admin, in their own session, forgets a trusted fact.",
            ));
        }
        let found = on
            .store
            .fact(Id(fact))
            .await
            .map_err(stored)?
            .ok_or_else(|| Refusal::not_found("The fact is gone."))?;
        let episodes: Vec<Id> = found
            .derived_from
            .iter()
            .chain(found.reinforced_by.iter())
            .copied()
            .collect();
        let Some(one) = trusted::voucher(&on.held, &episodes).await? else {
            return Err(Refusal::not_found(
                "No trust policy holds that fact trusted now.",
            ));
        };
        for other in on
            .store
            .derived_from(&[Id(one.episode)])
            .await
            .map_err(stored)?
        {
            let Some(other) = on.store.fact(other).await.map_err(stored)? else {
                continue;
            };
            for episode in other.derived_from.iter().chain(other.reinforced_by.iter()) {
                let vouched = on
                    .store
                    .episode(*episode)
                    .await
                    .map_err(stored)?
                    .is_some_and(|read| read.trust == Trust::Person);
                if vouched {
                    return Err(Refusal::new(
                        409,
                        "vouched",
                        "Someone confirmed a fact drawn from the same item: forget it on its own page.",
                    ));
                }
            }
        }
        let gone = Self::forget_items(on, vec![one.episode]).await?;
        let stopped = trusted::forgotten(&on.held, one.episode, &one.source).await?;
        if stopped {
            trusted::rehold(&on.held, &on.store, None, on.caller.organization).await;
        }
        let gone: Vec<Uuid> = gone.iter().map(|id| id.0).collect();
        Ok(answer(
            StatusCode::OK,
            json!({ "forgotten": gone, "policy_stopped": stopped }),
        ))
    }

    /// The facts `POST facts/confirm` or `POST facts/forget` names: 1 to
    /// [`MANY`], each once, each current and each one a source wrote. One
    /// that is not refuses them all, before anything changes, so a person
    /// answers the list they saw or nothing.
    async fn many(on: &On<'_>) -> Result<Vec<Fact>, Refusal> {
        let Many { facts } = serde_json::from_slice(on.request.body())
            .map_err(|_| bad("Name the facts as {\"facts\": [id, …]}."))?;
        if facts.is_empty() || facts.len() > MANY {
            return Err(bad(format!("Name between 1 and {MANY} facts.")));
        }
        let mut ids: Vec<Uuid> = Vec::with_capacity(facts.len());
        for id in facts {
            if !ids.contains(&id) {
                ids.push(id);
            }
        }
        if ids.is_empty() {
            return Err(bad(format!("Name between 1 and {MANY} facts.")));
        }
        let ids: Vec<Id> = ids.into_iter().map(Id).collect();
        let owners = on.store.owners(&ids).await.map_err(stored)?;
        let mut found = Vec::with_capacity(ids.len());
        for id in ids {
            let fact = on
                .store
                .fact(id)
                .await
                .map_err(stored)?
                .filter(|fact| fact.superseded_by.is_none())
                .ok_or_else(|| {
                    Refusal::new(
                        409,
                        "not_current",
                        "One of the facts is no longer current: read the list again.",
                    )
                })?;
            if !owners.get(&id).is_some_and(|owner| from_source(owner)) {
                return Err(Refusal::new(
                    409,
                    "not_source",
                    "Only facts a source wrote are answered together: answer the others on their own pages.",
                ));
            }
            found.push(fact);
        }
        Ok(found)
    }

    /// `POST facts/confirm`: an owner or admin, from their own session and a
    /// sign-in in the last ten minutes, as one confirm needs, vouches for up
    /// to [`MANY`] facts sources wrote. A fact that contests another, one
    /// the organization trusts more or, at one trust, one written before it,
    /// is refused here, and every other with it: confirming it ends a
    /// contest, which its own page shows first. Every
    /// fact is checked before any is confirmed; then each is confirmed in
    /// turn, and one this person already confirmed is skipped, so a call
    /// tried again finishes.
    async fn confirm_many(on: &On<'_>) -> Answered {
        if !on.caller.decides_from_a_session() {
            return Err(Refusal::forbidden(
                "Only an owner or admin, in their own session, confirms facts together.",
            ));
        }
        if Utc::now() - on.caller.signed_in_at > CONFIRM_WITHIN {
            return Err(Refusal::new(
                403,
                "step_up",
                "Confirming needs a sign-in in the last ten minutes: sign in again.",
            ));
        }
        let facts = Self::many(on).await?;
        if facts.iter().any(|fact| fact.contests.is_some()) {
            return Err(Refusal::new(
                409,
                "contests",
                "One of the facts contradicts another fact your organization holds: confirm it on its own page.",
            ));
        }
        let author = on.caller.author();
        let mut confirmed = Vec::new();
        let mut skipped = Vec::new();
        let mut replaced = Vec::new();
        for fact in facts {
            match on.store.confirm(fact.id, &author).await {
                Ok(_) => confirmed.push(fact.id.0),
                // Either this person confirmed it already, or another fact
                // replaced it since the check: the answer says which.
                Err(Error::Conflict(_)) => {
                    let gone = on
                        .store
                        .fact(fact.id)
                        .await
                        .map_err(stored)?
                        .is_none_or(|now| now.superseded_by.is_some());
                    if gone {
                        replaced.push(fact.id.0);
                    } else {
                        skipped.push(fact.id.0);
                    }
                }
                // Forgotten since the check: it is gone, as a replaced one is.
                Err(Error::NotFound(_)) => replaced.push(fact.id.0),
                Err(error) => return Err(stored(error)),
            }
        }
        Ok(answer(
            StatusCode::OK,
            json!({ "confirmed": confirmed, "skipped": skipped, "replaced": replaced }),
        ))
    }

    /// `POST facts/forget`: an owner or admin, from their own session,
    /// forgets up to [`MANY`] held facts sources wrote, by forgetting the
    /// source episodes they rest on, and every fact a source wrote that no
    /// source's text supports after. A fact a person vouched for is not
    /// held, and refuses them all, as does a source episode that also supports
    /// a fact not chosen. The source keeps each item's key, so the same text
    /// sent again is skipped and stays forgotten. The checks and the forget
    /// take no lock: a fact consolidation draws from those episodes in
    /// between goes with them, as with one episode's forget.
    async fn forget_many(on: &On<'_>) -> Answered {
        if !on.caller.decides_from_a_session() {
            return Err(Refusal::forbidden(
                "Only an owner or admin, in their own session, forgets facts together.",
            ));
        }
        let facts = Self::many(on).await?;
        if facts.iter().any(|fact| fact.trust >= Trust::Tool) {
            return Err(Refusal::new(
                409,
                "vouched",
                "Someone vouched for one of the facts: only held facts are forgotten together.",
            ));
        }
        let mut episodes: Vec<Uuid> = Vec::new();
        for fact in &facts {
            for &episode in &fact.derived_from {
                if episodes.contains(&episode.0) {
                    continue;
                }
                let quoted = on
                    .store
                    .episode(episode)
                    .await
                    .map_err(stored)?
                    .and_then(|found| found.author)
                    .is_some_and(|author| from_source(&author));
                if quoted {
                    episodes.push(episode.0);
                }
            }
        }
        // An episode can support more facts than were chosen, such as one a
        // person confirmed: forgetting it would take those too, unseen.
        let chosen: Vec<Id> = facts.iter().map(|fact| fact.id).collect();
        let quoted: Vec<Id> = episodes.iter().copied().map(Id).collect();
        let resting = on.store.derived_from(&quoted).await.map_err(stored)?;
        let mut shared = false;
        for fact in resting.iter().filter(|fact| !chosen.contains(fact)) {
            // A superseded fact is history, which forgetting an episode takes as one forget does.
            if on
                .store
                .fact(*fact)
                .await
                .map_err(stored)?
                .is_some_and(|other| other.superseded_by.is_none())
            {
                shared = true;
                break;
            }
        }
        if shared {
            return Err(Refusal::new(
                409,
                "shared",
                "A source item behind one of the facts also supports a fact you did not choose: forget it on its own page.",
            ));
        }
        let gone = Self::forget_items(on, episodes).await?;
        let gone: Vec<Uuid> = gone.iter().map(|id| id.0).collect();
        Ok(answer(StatusCode::OK, json!({ "forgotten": gone })))
    }

    /// `POST facts/{id}/resolve` with `{"over": id}`: an owner or admin ends
    /// a contest, the fact `id` standing.
    async fn resolve(on: &On<'_>, id: Uuid) -> Answered {
        if !on.caller.role.decides() {
            return Err(Refusal::forbidden(
                "Only an owner or admin resolves a contest.",
            ));
        }
        let over: Over = serde_json::from_slice(on.request.body())
            .map_err(|_| bad("Name the fact this one stands over."))?;
        let resolved = on
            .store
            .resolve(Id(id), Id(over.over))
            .await
            .map_err(stored)?;
        if !resolved {
            return Err(Refusal::new(
                409,
                "conflict",
                "The two facts are not in contest.",
            ));
        }
        Ok(answer(
            StatusCode::OK,
            json!({ "standing": id, "superseded": over.over }),
        ))
    }

    /// `DELETE episodes/{id}`: its author, an owner or an admin forgets an
    /// episode, and every fact resting on it alone.
    async fn forget_episode(on: &On<'_>, id: Uuid) -> Answered {
        let episode = on
            .store
            .episode(Id(id))
            .await
            .map_err(stored)?
            .ok_or_else(|| Refusal::not_found("No such episode."))?;
        let own = episode.author.as_deref() == Some(on.caller.author().as_str());
        if !own && !on.caller.decides_from_a_session() {
            return Err(Refusal::forbidden(
                "Only its author, or an owner or admin in their own session, forgets an episode.",
            ));
        }
        let gone = on.store.forget_episode(Id(id)).await.map_err(stored)?;
        requests::forget_text(&on.held, id).await?;
        let gone: Vec<Uuid> = gone.iter().map(|id| id.0).collect();
        Ok(answer(StatusCode::OK, json!({ "forgotten": gone })))
    }

    /// `DELETE authors/{account}`: an owner or admin forgets everything one
    /// person shared.
    async fn forget_author(on: &On<'_>, account: &str) -> Answered {
        if !on.caller.role.decides() {
            return Err(Refusal::forbidden(
                "Only an owner or admin forgets one person's memory.",
            ));
        }
        if !crate::http::plain_account(account) {
            return Err(Refusal::not_found("No such account."));
        }
        let author = format!("account:{account}");
        // Their waiting requests first, so nothing of theirs is written after.
        requests::withdraw_all(&on.held, &author).await?;
        let mut gone = Vec::new();
        // What any source wrote from them, such as their pull requests.
        let episodes = sources::release(&on.held, "", sources::Which::Principal(&author)).await?;
        gone.extend(Self::forget_items(on, episodes).await?);
        for episode in on.store.authored(&author).await.map_err(stored)? {
            gone.extend(on.store.forget_episode(episode).await.map_err(stored)?);
        }
        // Facts drawn from their words that others' confirmations kept.
        for fact in on.store.owned(&author).await.map_err(stored)? {
            if on.store.delete_fact(fact).await.map_err(stored)? {
                gone.push(fact);
            }
        }
        let gone: Vec<Uuid> = gone.iter().map(|id| id.0).collect();
        Ok(answer(StatusCode::OK, json!({ "forgotten": gone })))
    }

    /// `GET usage`: an owner or admin reads the facts kept against the cap.
    async fn usage(&self, on: &On<'_>) -> Answered {
        if !on.caller.role.decides() {
            return Err(Refusal::forbidden(
                "Only an owner or admin reads the usage.",
            ));
        }
        let limits = self
            .authorizer()
            .organization(on.caller.organization)
            .await?;
        let facts = on.store.current_facts().await.map_err(stored)?.len();
        Ok(answer(
            StatusCode::OK,
            json!({ "facts": facts, "cap": limits.facts }),
        ))
    }

    /// `GET items?kind=&most=&before=`: the items sources wrote of `kind`,
    /// newest first, a page at a time, each with its details and the facts
    /// drawn from it; `next` is the `before` that asks for the next page.
    async fn items(on: &On<'_>) -> Answered {
        let asked = query(on.request);
        let get = |name: &str| asked.get(name).map(String::as_str);
        let asked =
            crate::items::Asked::of(get("kind"), get("most"), get("before")).map_err(bad)?;
        let (items, next) = crate::items::read(&on.held, &asked).await?;
        Ok(answer(
            StatusCode::OK,
            json!({ "items": items, "next": next }),
        ))
    }

    /// `GET activity?since=&until=&before=&kinds=&most=`: the change log from
    /// `since` up to `until` (the last week where neither is named), newest
    /// first, a page of at most `most` rows, each as the stream sends it
    /// with its source item's kind; `next` is the `before` that asks for the
    /// page after. The first page also gives `settings`: what changed in
    /// the span about what memory trusts, with who changed it.
    async fn activity(on: &On<'_>) -> Answered {
        let asked = query(on.request);
        let get = |name: &str| asked.get(name).map(String::as_str);
        let span = crate::activity::Span::of(
            get("since"),
            get("until"),
            get("before"),
            get("kinds"),
            get("most"),
            fusion_cortex_engram::now(),
        )
        .map_err(bad)?;
        let changes = on
            .store
            .changes_between(span.since, span.until, span.before, &span.kinds, span.most)
            .await
            .map_err(stored)?;
        let episodes: Vec<Uuid> = changes
            .iter()
            .filter_map(|change| change.episode.map(|id| id.0))
            .collect();
        let origins = sources::origins(&on.held, &episodes).await?;
        let rows: Vec<Value> = changes
            .iter()
            .map(|change| {
                let origin = change.episode.and_then(|id| origins.get(&id.0));
                crate::activity::row(change, origin)
            })
            .collect();
        let next = (changes.len() == span.most)
            .then(|| changes.last().map(|change| change.seq))
            .flatten();
        let settings = match span.before {
            None => {
                Some(crate::activity::settings_changed(&on.held, span.since, span.until).await?)
            }
            Some(_) => None,
        };
        Ok(answer(
            StatusCode::OK,
            json!({
                "since": span.since,
                "until": span.until,
                "changes": rows,
                "next": next,
                "settings": settings,
            }),
        ))
    }

    /// `GET changes?after=<seq>`: every change after `seq` (or after the
    /// `Last-Event-ID` a reconnecting client sends), then each as it
    /// commits, as Server-Sent Events.
    async fn changes(&self, on: On<'_>) -> Answered {
        let resumed = on
            .request
            .headers()
            .get("last-event-id")
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.trim().parse::<i64>().ok());
        let after = resumed
            .or_else(|| {
                query(on.request)
                    .get("after")
                    .and_then(|at| at.parse().ok())
            })
            .unwrap_or(0)
            .max(0);
        let channel = on.store.channel().await.map_err(stored)?;
        let wake = self.notifier().subscribe(&channel);
        Ok(crate::stream::follow(
            on.store,
            self.authorizer_shared(),
            on.caller,
            after,
            wake,
            self.recheck(),
        ))
    }

    /// `GET sources`: each approved source, how many items it holds, and
    /// when it last wrote.
    async fn sources(on: &On<'_>) -> Answered {
        let listed: Vec<Value> = sources::listed(&on.held)
            .await?
            .into_iter()
            .map(|(grant, items, last)| {
                json!({
                    "name": grant.name,
                    "scopes": grant.scopes,
                    "kinds": grant.kinds,
                    "writer": grant.writer,
                    "repository": grant.repository,
                    "workflow": grant.workflow,
                    "environment": grant.environment,
                    "paused": grant.paused,
                    "hourly": grant.hourly,
                    "daily": grant.daily,
                    "approved_by": grant.approved_by,
                    "approved_at": grant.approved_at,
                    "items": items,
                    "last_written": last,
                    "last_run_commit": grant.last_commit,
                    "workflow_changed": grant.workflow_changed,
                    "trusted_kinds": grant.trusted_kinds,
                    "trusted_by": grant.trusted_by,
                    "trusted_at": grant.trusted_at,
                    "trust_stopped": grant.trust_stopped,
                })
            })
            .collect();
        Ok(answer(StatusCode::OK, json!({ "sources": listed })))
    }

    /// `GET source-requests`: what sources ask, oldest first, for an owner or
    /// admin. Each request's pins are what its writer's signature said.
    async fn source_requests(on: &On<'_>) -> Answered {
        if !on.caller.role.decides() {
            return Err(Refusal::forbidden(
                "Only an owner or admin sees what sources ask.",
            ));
        }
        let open = source_requests::open(&on.held).await?;
        Ok(answer(StatusCode::OK, json!({ "requests": open })))
    }

    /// `POST source-requests/{id}/approve` and `…/decline`: an owner's or
    /// admin's answer, from their own session. A yes needs a sign-in in the
    /// last ten minutes, as approving by hand does, and writes the grant the
    /// request asked for; a no needs only the role.
    async fn decide_source_request(on: &On<'_>, id: Uuid, approve: bool) -> Answered {
        if !on.caller.role.decides() {
            return Err(Refusal::forbidden(
                "Only an owner or admin answers a source's request.",
            ));
        }
        if approve && Utc::now() - on.caller.signed_in_at > CONFIRM_WITHIN {
            return Err(Refusal::new(
                403,
                "step_up",
                "Approving a source needs a sign-in in the last ten minutes: sign in again.",
            ));
        }
        let decided = source_requests::decide(&on.held, id, approve, &on.caller.author()).await?;
        Ok(answer(StatusCode::OK, json!({ "request": decided })))
    }

    /// `PUT sources/{name}`: an owner's or admin's approval, from their own
    /// recent sign-in, of what a source may write. Approving again replaces
    /// what it pins, pausing or resuming it among the rest.
    async fn approve_source(on: &On<'_>, name: &str) -> Answered {
        if !on.caller.role.decides() {
            return Err(Refusal::forbidden(
                "Only an owner or admin approves a source.",
            ));
        }
        if Utc::now() - on.caller.signed_in_at > CONFIRM_WITHIN {
            return Err(Refusal::new(
                403,
                "step_up",
                "Approving a source needs a sign-in in the last ten minutes: sign in again.",
            ));
        }
        let approval: sources::Approval = serde_json::from_slice(on.request.body())
            .map_err(|error| bad(format!("The approval does not read: {error}")))?;
        sources::checked(&approval)?;
        let grant = sources::approve(&on.held, name, &approval, &on.caller.author()).await?;
        Ok(answer(StatusCode::OK, json!({ "source": grant })))
    }

    /// Forgets `episodes`, which a source wrote, and every fact a source
    /// wrote that no source's text supports after: a confirmation vouched for
    /// the text, and with the text gone it vouches for nothing.
    async fn forget_items(on: &On<'_>, episodes: Vec<Uuid>) -> Result<Vec<Id>, Refusal> {
        let episodes: Vec<Id> = episodes.into_iter().map(Id).collect();
        let facts = on.store.derived_from(&episodes).await.map_err(stored)?;
        let mut gone = Vec::new();
        for episode in episodes {
            gone.extend(on.store.forget_episode(episode).await.map_err(stored)?);
        }
        gone.extend(on.store.drop_quoted(&facts).await.map_err(stored)?);
        Ok(gone)
    }

    /// `DELETE principals/{principal}`: forgets what every source wrote from
    /// one principal, such as `github:<login>`, who has no account here.
    async fn forget_principal(on: &On<'_>, principal: &str) -> Answered {
        if !on.caller.role.decides() {
            return Err(Refusal::forbidden(
                "Only an owner or admin forgets what sources wrote from a person.",
            ));
        }
        if !sources::plain_principal(principal) {
            return Err(Refusal::not_found("No such principal."));
        }
        let episodes = sources::release(&on.held, "", sources::Which::Principal(principal)).await?;
        let gone: Vec<Uuid> = Self::forget_items(on, episodes)
            .await?
            .iter()
            .map(|id| id.0)
            .collect();
        Ok(answer(StatusCode::OK, json!({ "forgotten": gone })))
    }

    /// `DELETE sources/{name}`: forgets a source whole: its approval, every
    /// item it wrote, and every fact drawn from them. Asked again, it finishes
    /// what a failed first try left.
    async fn forget_source(on: &On<'_>, name: &str) -> Answered {
        if !on.caller.role.decides() {
            return Err(Refusal::forbidden(
                "Only an owner or admin forgets a source.",
            ));
        }
        if Utc::now() - on.caller.signed_in_at > CONFIRM_WITHIN {
            return Err(Refusal::new(
                403,
                "step_up",
                "Forgetting a source needs a sign-in in the last ten minutes: sign in again.",
            ));
        }
        let author = sources::author(name);
        let written = on.store.authored(&author).await.map_err(stored)?;
        let owned = on.store.owned(&author).await.map_err(stored)?;
        if sources::grant(&on.held, name).await?.is_none() && written.is_empty() && owned.is_empty()
        {
            return Err(Refusal::not_found("No such source."));
        }
        let lock = sources::lock(&on.held, name).await?;
        // The approval first, so its writer writes nothing more.
        sources::drop_grant(&on.held, name).await?;
        sources::release(&on.held, name, sources::Which::All).await?;
        let written = on.store.authored(&author).await.map_err(stored)?;
        let facts = on.store.derived_from(&written).await.map_err(stored)?;
        let mut gone = Vec::new();
        for episode in written {
            gone.extend(on.store.forget_episode(episode).await.map_err(stored)?);
        }
        for fact in on.store.owned(&author).await.map_err(stored)? {
            if on.store.delete_fact(fact).await.map_err(stored)? {
                gone.push(fact);
            }
        }
        gone.extend(on.store.drop_quoted(&facts).await.map_err(stored)?);
        lock.release().await?;
        let gone: Vec<Uuid> = gone.iter().map(|id| id.0).collect();
        Ok(answer(StatusCode::OK, json!({ "forgotten": gone })))
    }

    /// The approved, unpaused source a writer's token writes, refusing a
    /// token for another source, a run's token once the source pins another
    /// repository, a Vercel function's once it pins another project, and an
    /// owner's sign-in no longer an owner or admin.
    async fn writing(on: &On<'_>, name: &str) -> Result<sources::Grant, Refusal> {
        if on.caller.source.as_deref() != Some(name) {
            return Err(Refusal::forbidden("This token writes another source."));
        }
        let grant = sources::grant(&on.held, name)
            .await?
            .ok_or_else(|| Refusal::not_found("No such source."))?;
        if grant.paused {
            return Err(Refusal::forbidden("This source is paused."));
        }
        // A token signed before the source was last approved holds what
        // that approval said: a writer moved or a pin changed since stops it
        // at once, not when it runs out.
        if on.caller.issued_at < grant.approved_at {
            return Err(Refusal::forbidden(
                "This source's approval changed since the token was signed: ask for another.",
            ));
        }
        let account = on.caller.account.as_str();
        let holds = match grant.writer {
            sources::Writer::Github => account
                .strip_prefix("github:")
                .is_some_and(|repository| grant.repository.as_deref() == Some(repository)),
            sources::Writer::Vercel => account
                .strip_prefix("vercel:")
                .is_some_and(|project| grant.workflow.as_deref() == Some(project)),
            sources::Writer::Owner => {
                !account.starts_with("github:")
                    && !account.starts_with("vercel:")
                    && on.caller.role.decides()
            }
        };
        if !holds {
            return Err(Refusal::forbidden(
                "This source's writer now signs in another way, or the sign-in no longer holds.",
            ));
        }
        Ok(grant)
    }

    /// `POST sources/{name}/episodes`: a source's items, all or none, one
    /// call at a time for each source. An item already held with the same
    /// text is skipped; with new text, it is written again, and the worker
    /// forgets the old episode once the new one is consolidated. A call that
    /// fails part way undoes what it wrote.
    async fn ingest(on: &On<'_>, name: &str) -> Answered {
        let grant = Self::writing(on, name).await?;
        if on.request.body().len() > sources::BODY {
            return Err(Refusal::new(
                413,
                "too_large",
                "Send at most 512 KB a call.",
            ));
        }
        let sent: sources::Items = serde_json::from_slice(on.request.body())
            .map_err(|error| bad(format!("The items do not read: {error}")))?;
        sources::admitted(&grant, &sent.items)?;
        drop(grant);
        let lock = sources::lock(&on.held, name).await?;
        // Read again under the lock: a forget or a pause that held it first
        // has ended this source's writing.
        let written = match Self::writing(on, name).await {
            Ok(grant) => Self::write_items(on, &grant, &sent.items).await,
            Err(refusal) => Err(refusal),
        };
        lock.release().await?;
        let (batch, written, updated, skipped) = written?;
        Ok(answer(
            StatusCode::OK,
            json!({ "batch": batch, "written": written, "updated": updated, "skipped": skipped }),
        ))
    }

    /// Writes `items` under the source's lock: (batch, written, updated,
    /// skipped). An item whose text is unchanged but whose details changed
    /// is updated: its details are kept, without writing it again, after
    /// every new item is written, and it counts against the source's limits
    /// and is recorded in the call's batch as a written item is.
    async fn write_items(
        on: &On<'_>,
        grant: &sources::Grant,
        items: &[sources::Item],
    ) -> Result<(Uuid, usize, usize, usize), Refusal> {
        let name = grant.name.as_str();
        let mut fresh = Vec::new();
        let mut changed = Vec::new();
        for item in items {
            let hash = sources::hash(item);
            let before = sources::held_item(&on.held, name, &item.key).await?;
            match before {
                Some(held) if held.hash == hash => {
                    // A row kept before items had a kind takes the one its
                    // source sends now: the same approved kind, so nothing
                    // is written and nothing counts against a limit.
                    if held.kind.is_none() {
                        sources::keep_kind(&on.held, name, &item.key, &item.kind).await?;
                    }
                    // The same text: only its details may have changed.
                    if sources::details_differ(item, &held) {
                        changed.push((item, held));
                    }
                }
                before => fresh.push((item, hash, before)),
            }
        }
        let skipped = items.len() - fresh.len() - changed.len();
        sources::within_limits(&on.held, grant, fresh.len() + changed.len()).await?;
        let batch = Uuid::new_v4();
        let author = sources::author(name);
        let mut done: Vec<(&str, Id, Option<sources::Held>)> = Vec::new();
        let mut outcome = Ok(());
        for (item, hash, before) in &fresh {
            let episode = Episode {
                occurred_at: item.at,
                ..Episode::new(sources::content(item), Id(batch))
            }
            .within(sources::scope(item))
            .trusted(sources::TRUST)
            .by(author.clone());
            if let Err(error) = on.store.record(&episode).await {
                outcome = Err(stored(error));
                break;
            }
            done.push((item.key.as_str(), episode.id, before.clone()));
            // The old text stays until the new is consolidated; one written
            // again before that settled was never the one people saw last.
            let replaces = before
                .as_ref()
                .map(|held| held.replaces.unwrap_or(held.episode));
            if let Err(refusal) =
                sources::keep(&on.held, name, item, hash, episode.id, replaces, batch).await
            {
                outcome = Err(refusal);
                break;
            }
        }
        let mut updated: Vec<(&str, &sources::Held)> = Vec::new();
        if outcome.is_ok() {
            for (item, before) in &changed {
                if let Err(refusal) = sources::keep_details(&on.held, name, item, batch).await {
                    outcome = Err(refusal);
                    break;
                }
                updated.push((item.key.as_str(), before));
            }
        }
        if let Err(refusal) = outcome {
            // Undo, newest first: each changed row is put back, each new
            // episode goes, and each row is put back as it was, so nothing
            // is left without its row.
            for (key, before) in updated.iter().rev() {
                let _ = sources::restore(&on.held, name, key, Some(before)).await;
            }
            for (key, episode, before) in done.iter().rev() {
                let _ = on.store.forget_episode(*episode).await;
                let _ = sources::restore(&on.held, name, key, before.as_ref()).await;
            }
            return Err(refusal);
        }
        // Each superseded middle text, never consolidated as the last, goes.
        for (_, _, before) in &done {
            if let Some(held) = before.as_ref().filter(|held| held.replaces.is_some()) {
                on.store
                    .forget_episode(Id(held.episode))
                    .await
                    .map_err(stored)?;
            }
        }
        if !done.is_empty() || !updated.is_empty() {
            sources::wrote(&on.held, name, batch, done.len() + updated.len()).await?;
        }
        Ok((batch, done.len(), updated.len(), skipped))
    }

    /// `POST sources/{name}/removals`: forgets items by key, as for a
    /// reverted pull request or a row taken off the list, with every fact a
    /// source wrote that rested on them alone.
    async fn remove(on: &On<'_>, name: &str) -> Answered {
        #[derive(serde::Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Removals {
            keys: Vec<String>,
        }
        Self::writing(on, name).await?;
        let asked: Removals = serde_json::from_slice(on.request.body())
            .map_err(|error| bad(format!("The removals do not read: {error}")))?;
        if asked.keys.is_empty() || asked.keys.len() > sources::ITEMS {
            return Err(bad("Name between one and 100 keys."));
        }
        let lock = sources::lock(&on.held, name).await?;
        let mut removed = 0_usize;
        let mut outcome = Ok(());
        for key in &asked.keys {
            match sources::release(&on.held, name, sources::Which::Key(key)).await {
                Ok(episodes) if episodes.is_empty() => {}
                Ok(episodes) => {
                    removed += 1;
                    if let Err(refusal) = Self::forget_items(on, episodes).await {
                        outcome = Err(refusal);
                        break;
                    }
                }
                Err(refusal) => {
                    outcome = Err(refusal);
                    break;
                }
            }
        }
        lock.release().await?;
        outcome?;
        Ok(answer(StatusCode::OK, json!({ "removed": removed })))
    }

    /// `DELETE sources/{name}/batches/{id}`: forgets everything one call
    /// wrote, as after a writer's token was misused.
    async fn forget_batch(on: &On<'_>, name: &str, batch: Uuid) -> Answered {
        if !on.caller.role.decides() {
            return Err(Refusal::forbidden(
                "Only an owner or admin forgets a source's batch.",
            ));
        }
        let lock = sources::lock(&on.held, name).await?;
        let forgotten = match sources::release(&on.held, name, sources::Which::Batch(batch)).await {
            Ok(episodes) => Self::forget_items(on, episodes).await,
            Err(refusal) => Err(refusal),
        };
        lock.release().await?;
        let gone: Vec<Uuid> = forgotten?.iter().map(|id| id.0).collect();
        Ok(answer(StatusCode::OK, json!({ "forgotten": gone })))
    }

    /// `POST facts/known`: of the facts `ids` names, at most [`KNOWN`],
    /// those the organization no longer holds, current or superseded. A
    /// fact forgotten with its episodes is gone; one replaced is still held.
    async fn known(on: &On<'_>) -> Answered {
        #[derive(Deserialize)]
        struct Asked {
            ids: Vec<Uuid>,
        }
        let asked: Asked =
            serde_json::from_slice(on.request.body()).map_err(|_| bad("Name the facts as ids."))?;
        if asked.ids.len() > KNOWN {
            return Err(bad(format!("Ask about at most {KNOWN} facts at once.")));
        }
        let ids: Vec<Id> = asked.ids.iter().copied().map(Id).collect();
        let held = on.store.held_facts(&ids).await.map_err(stored)?;
        let gone: Vec<Uuid> = asked
            .ids
            .into_iter()
            .filter(|id| !held.contains(&Id(*id)))
            .collect();
        Ok(answer(StatusCode::OK, json!({ "gone": gone })))
    }

    /// `POST nearest` with `{"question": …, "scopes": [...], "most": n}`:
    /// the facts nearest a question that nothing replaced, in the scopes named (the
    /// organization's alone where none are). Held facts come labeled, for
    /// the client's recall to hold. The question is neither logged nor kept.
    ///
    /// **It ranks by meaning where the organization pinned an embedding
    /// model, and by words where it pinned none**, as `ranking` says: the
    /// facts that hold the question's words, through the word index, scored
    /// by Recall's [`Stemmed`], so the read stays flat as memory grows.
    ///
    /// **Each fact carries its `status`**: `contested`, with the facts on the
    /// other side of its open contests in `contests`; `unchecked`, where the
    /// worker has not checked it for a contest, or parked its check; or
    /// `current`. An agent uses only a `current` fact. **Every read is logged**, with who
    /// asked and which facts it returned, and a read the log cannot record
    /// is refused.
    async fn nearest(&self, on: &On<'_>) -> Answered {
        #[derive(Deserialize)]
        struct Asked {
            question: String,
            #[serde(default)]
            scopes: Vec<Scope>,
            most: Option<usize>,
        }
        let asked: Asked =
            serde_json::from_slice(on.request.body()).map_err(|_| bad("Ask a question."))?;
        if asked.question.trim().is_empty() || asked.question.chars().count() > 2_000 {
            return Err(bad("A question is 1 to 2000 characters."));
        }
        let scopes = if asked.scopes.is_empty() {
            vec![Scope::Organization]
        } else {
            asked.scopes
        };
        if scopes
            .iter()
            .any(|scope| !matches!(scope, Scope::Organization | Scope::Project(_)))
        {
            return Err(bad(
                "Shared memory holds organization and project scopes only.",
            ));
        }
        let most = asked.most.unwrap_or(10).clamp(1, 50);
        let settings = self
            .authorizer()
            .organization(on.caller.organization)
            .await?;
        let embedder = self.models().and_then(|models| models.embedder(&settings));
        let (found, ranking) = match embedder {
            Some(embedder) => {
                let query = embedder
                    .embed_one(&asked.question, fusion_cortex_core::embed::Purpose::Query)
                    .await
                    .map_err(|error| match error {
                        // The host that pays for the call refused it: the
                        // workspace's balance, not the model.
                        fusion_cortex_core::Error::Exhausted(_) => Refusal::new(
                            402,
                            "out_of_ai",
                            "The organization's AI usage cannot cover this question now.",
                        ),
                        _ => Refusal::unavailable("The embedding model did not answer."),
                    })?;
                let found = on
                    .store
                    .nearest(&query, &scopes, most)
                    .await
                    .map_err(stored)?;
                (found, "meaning")
            }
            None => (by_words(on, &asked.question, &scopes, most).await?, "words"),
        };
        let ids: Vec<Id> = found.iter().map(|(fact, _)| fact.id).collect();
        let contests = on.store.contests_of(&ids).await.map_err(stored)?;
        let checked =
            crate::contests::checked(&on.held, &ids.iter().map(|id| id.0).collect::<Vec<_>>())
                .await?;
        let sources = quoted(on, &ids).await?;
        let episodes: Vec<Uuid> = found
            .iter()
            .flat_map(|(fact, _)| fact.derived_from.iter().map(|episode| episode.0))
            .collect();
        let origins = sources::origins(&on.held, &episodes).await?;
        let returned: Vec<Uuid> = ids.iter().map(|id| id.0).collect();
        crate::reads::log(&on.held, on.caller, "nearest", &returned).await?;
        // A project's held fact its organization lets agents read, labeled,
        // where an owner or admin turned that on (`crate::settings`).
        // A setting that cannot be read is off: the question is still answered.
        let unverified = settings::read(&on.held)
            .await
            .is_ok_and(|read| read.unverified_in_projects);
        let facts: Vec<Value> = found
            .iter()
            .map(|(fact, score)| {
                let against: Vec<Uuid> = contests
                    .get(&fact.id)
                    .map(|ids| ids.iter().map(|id| id.0).collect())
                    .unwrap_or_default();
                let mut shown = with_source(fact_json(fact), &sources);
                shown["unverified"] = json!(unverified && settings::readable_unverified(fact));
                json!({
                    "fact": shown,
                    "score": score,
                    "status": standing(fact, &against, &checked),
                    "contests": against,
                    "cites": cites(fact, &origins),
                })
            })
            .collect();
        Ok(answer(
            StatusCode::OK,
            json!({ "facts": facts, "ranking": ranking }),
        ))
    }
}

/// Where `fact` stands: `superseded` by a later one, `contested` by the
/// facts `against` it, `unchecked` where it is not among those the worker
/// `checked` for a contest, or `current`. An agent uses only a current fact.
fn standing(
    fact: &Fact,
    against: &[Uuid],
    checked: &std::collections::HashSet<Uuid>,
) -> &'static str {
    if fact.superseded_by.is_some() {
        "superseded"
    } else if !against.is_empty() {
        "contested"
    } else if checked.contains(&fact.id.0) {
        "current"
    } else {
        "unchecked"
    }
}

/// The episodes `fact` rests on, each with the kind and the link of the
/// source item that wrote it, and null for the rest: what an answer cites.
fn cites(fact: &Fact, origins: &HashMap<Uuid, sources::Origin>) -> Vec<Value> {
    fact.derived_from
        .iter()
        .map(|episode| {
            let origin = origins.get(&episode.0);
            json!({
                "episode": episode.0,
                "kind": origin.and_then(|one| one.kind),
                "url": origin.and_then(|one| one.url.as_deref()).and_then(citable),
                "by": origin.and_then(|one| one.by.as_deref()),
            })
        })
        .collect()
}

/// `url` as an answer may cite it: an `https` address of plain characters,
/// with no query and no fragment, or none. A source item's text ends with
/// its link, and whoever writes the item writes the link, so a link that
/// could carry markup or data is not cited.
fn citable(url: &str) -> Option<String> {
    let rest = url.strip_prefix("https://")?;
    let cut = rest.find(['?', '#']).unwrap_or(rest.len());
    let rest = &rest[..cut];
    let host = rest.split('/').next()?;
    let plain =
        |c: char| c.is_ascii_alphanumeric() || matches!(c, '-' | '.' | '_' | '~' | '/' | '%');
    (!host.is_empty() && host.contains('.') && rest.chars().all(plain))
        .then(|| format!("https://{rest}"))
}

/// The most words of a question a recall by words looks for.
const WORDS: usize = 32;

/// The current facts in `scopes` whose words best meet `question`'s, at
/// most `most`, each with its [`Stemmed`] score: the harmonic mean of the
/// share of the fact's stems the question holds and the share of the
/// question's the fact holds. The word index finds the facts holding a word
/// that starts with one of the question's stems, and [`Stemmed`] ranks them,
/// so a question with no word Recall counts finds nothing.
async fn by_words(
    on: &On<'_>,
    question: &str,
    scopes: &[Scope],
    most: usize,
) -> Result<Vec<(Fact, f32)>, Refusal> {
    // At most this many words are looked for: a question is short, and
    // each word is one more branch of the index's search.
    let words: Vec<String> = fusion_cortex_recall::stems(question)
        .into_iter()
        .take(WORDS)
        .collect();
    // More than are wanted, since the index ranks by its own measure.
    let candidates = (most * 5).clamp(50, 250);
    let facts = on
        .store
        .by_stems(&words, scopes, candidates)
        .await
        .map_err(stored)?;
    let mut scored: Vec<(Fact, f32)> = facts
        .into_iter()
        .map(|fact| {
            let score = Stemmed.score(question, &fact);
            (fact, score)
        })
        .filter(|(_, score)| *score > 0.0)
        .collect();
    scored.sort_by(|a, b| b.1.total_cmp(&a.1));
    scored.truncate(most);
    Ok(scored)
}

/// The most refresh reads running at once, across every organization, so
/// many changing together cannot crowd out readers.
const REFRESHES_AT_ONCE: usize = 4;

static REFRESHES: std::sync::LazyLock<tokio::sync::Semaphore> =
    std::sync::LazyLock::new(|| tokio::sync::Semaphore::new(REFRESHES_AT_ONCE));

/// Lets an organization go if its refresh task ends any way but by leaving
/// on purpose, a panic in a read included, so the next answer kept starts
/// another.
struct Following {
    me: std::sync::Weak<Server>,
    organization: Uuid,
    left: bool,
}

impl Drop for Following {
    fn drop(&mut self) {
        if self.left {
            return;
        }
        if let Some(kept) = self.me.upgrade().as_deref().and_then(Server::kept) {
            kept.unfollow(self.organization);
        }
    }
}

/// Reads again, after each change `wake` hears, the answers of
/// `organization` asked for lately, until none is, the service is gone, or
/// the listener may have changed channels (`unsure` moved); then lets the
/// organization go, for the next answer kept to start another. A change
/// during a refresh is read once more after it.
async fn refreshing(
    me: std::sync::Weak<Server>,
    organization: Uuid,
    mut wake: tokio::sync::watch::Receiver<u64>,
    unsure: u64,
) {
    let mut following = Following {
        me: me.clone(),
        organization,
        left: false,
    };
    while wake.changed().await.is_ok() {
        tokio::time::sleep(crate::kept::SETTLE).await;
        wake.borrow_and_update();
        let Some(server) = me.upgrade() else { return };
        let Some(kept) = server.kept() else { return };
        if server.notifier().unsure() != unsure {
            return;
        }
        if kept.leave_if_idle(organization) {
            following.left = true;
            return;
        }
        for (_, recipe) in kept.recipes(organization) {
            let Ok(request) = Request::get(recipe.uri).body(Bytes::new()) else {
                continue;
            };
            let Ok(_turn) = REFRESHES.acquire().await else {
                return;
            };
            // What it reads is kept, or not, as any read's is.
            let _ = server
                .route_as(
                    recipe.route,
                    &recipe.caller,
                    &request,
                    Some(recipe.asked_at),
                )
                .await;
        }
    }
}

/// The items a person leaves out of an approval, from the body
/// `{"leave_out": [episode]}`, checked against the request `found`: only
/// its own items, never all of them, and none once a stopped approval is
/// resumed, which finishes as it began. An empty body leaves nothing out;
/// an unknown key is refused, so a misspelling never approves everything.
fn chosen(body: &[u8], found: &Pending) -> Result<Vec<Uuid>, Refusal> {
    #[derive(Default, Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Asked {
        #[serde(default)]
        leave_out: Vec<Uuid>,
    }
    let asked: Asked = if body.iter().all(u8::is_ascii_whitespace) {
        Asked::default()
    } else {
        serde_json::from_slice(body)
            .map_err(|_| bad("Name the items to leave out by their episodes' ids."))?
    };
    // A request half approved before (the service stopped midway) is
    // finished as it was begun, items left out then already gone, and
    // counts once against the day's approvals.
    let resumed = found.state == "approving";
    if resumed && !asked.leave_out.is_empty() {
        return Err(Refusal::new(
            409,
            "conflict",
            "The approval began with its items: finish it as it began.",
        ));
    }
    if asked.leave_out.len() > requests::ITEMS {
        return Err(bad(format!("Leave out at most {} items.", requests::ITEMS)));
    }
    let leave_out = asked.leave_out;
    if leave_out
        .iter()
        .any(|episode| !found.items.iter().any(|item| item.episode == *episode))
    {
        return Err(bad("Leave out only items of this request."));
    }
    if !found.items.is_empty()
        && found
            .items
            .iter()
            .all(|item| leave_out.contains(&item.episode))
    {
        return Err(bad("Leave out fewer items, or decline the request."));
    }
    Ok(leave_out)
}

#[cfg(test)]
mod tests {
    use super::decoded;

    #[test]
    fn a_kept_answer_is_one_callers_alone() {
        use super::kept_key;
        use crate::{
            authorize::Role,
            tokens::{Caller, Kind},
        };
        let caller = |kind, role, account: &str| Caller {
            kind,
            organization: uuid::Uuid::nil(),
            account: account.to_owned(),
            role,
            signed_in_at: chrono::Utc::now(),
            issued_at: chrono::Utc::now(),
            expires_at: chrono::Utc::now(),
            source: None,
        };
        let path = "/v1/x/facts";
        let held = parameters(&[("held", "true")]);
        let keys = [
            kept_key(&caller(Kind::View, Role::Owner, "alice"), path, &held),
            kept_key(&caller(Kind::View, Role::Member, "alice"), path, &held),
            kept_key(&caller(Kind::Member, Role::Owner, "alice"), path, &held),
            kept_key(&caller(Kind::View, Role::Owner, "bob"), path, &held),
            kept_key(
                &caller(Kind::View, Role::Owner, "alice"),
                path,
                &parameters(&[]),
            ),
            kept_key(
                &caller(Kind::View, Role::Owner, "alice"),
                "/v1/x/graph",
                &held,
            ),
        ];
        for (at, key) in keys.iter().enumerate() {
            assert!(
                keys.iter().skip(at + 1).all(|other| other != key),
                "a role, a kind, an account or a path keeps apart: {key}"
            );
        }
    }

    fn parameters(pairs: &[(&str, &str)]) -> std::collections::HashMap<String, String> {
        pairs
            .iter()
            .map(|(name, value)| ((*name).to_owned(), (*value).to_owned()))
            .collect()
    }

    #[test]
    fn a_parameter_no_kept_route_reads_names_no_answer_of_its_own() {
        use super::kept_key;
        use crate::{
            authorize::Role,
            tokens::{Caller, Kind},
        };
        let alice = Caller {
            kind: Kind::View,
            organization: uuid::Uuid::nil(),
            account: "alice".to_owned(),
            role: Role::Member,
            signed_in_at: chrono::Utc::now(),
            issued_at: chrono::Utc::now(),
            expires_at: chrono::Utc::now(),
            source: None,
        };
        let key = |pairs: &[(&str, &str)]| kept_key(&alice, "/v1/x/graph", &parameters(pairs));
        let plain = key(&[("most", "2000"), ("compact", "1")]);
        assert_eq!(
            key(&[("compact", "1"), ("most", "2000"), ("x", "1")]),
            plain,
            "junk and order"
        );
        assert_eq!(
            key(&[("compact", "1"), ("most", "2000"), ("x", "2")]),
            plain
        );
        assert_ne!(
            key(&[("compact", "1"), ("most", "200")]),
            plain,
            "a parameter read"
        );
        assert_ne!(
            key(&[
                ("compact", "1"),
                ("most", "2000"),
                ("scopes", "project:web")
            ]),
            plain
        );
    }

    #[test]
    fn a_query_value_is_read_as_a_form_encodes_it() {
        assert_eq!(
            decoded("organization%2Cproject%3Aweb"),
            "organization,project:web"
        );
        assert_eq!(decoded("project:a%2Fb"), "project:a/b");
        assert_eq!(decoded("a+b"), "a b");
        assert_eq!(decoded("caf%C3%A9"), "café");
        assert_eq!(decoded("100%"), "100%");
        assert_eq!(decoded("%zz%4"), "%zz%4");
        assert_eq!(decoded("%FF"), "\u{fffd}");
    }
}
