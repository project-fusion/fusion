//! An organization's routes, under `/v1/{organization}/`.
//!
//! **Each route names the kinds of token it takes**, in [`Route::takes`],
//! which the dispatcher checks before any handler runs: a member token from a
//! Cortex client asks, reads, asks for the nearest, and forgets or withdraws
//! its own; a view token from a person's own session reads, approves,
//! confirms, and makes every decision about someone else's memory.

use std::collections::HashMap;

use chrono::Utc;
use fusion_cortex_core::{postgres::Database, Error, Id};
use fusion_cortex_engram::{
    from_source,
    graph::Reading,
    store::{Postgres, Store},
    Episode, Fact, Scope, Trust,
};
use hyper::{body::Bytes, Method, Request, Response, StatusCode};
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;

use crate::{
    http::{answer, Body, Server},
    requests::{self, marks, Asked, Pending},
    tokens::{Caller, Kind},
    Refusal, CONFIRM_WITHIN,
};

/// The most facts one `POST facts/known` asks about.
pub const KNOWN: usize = 500;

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
    /// `POST nearest`: the current facts nearest a question.
    Nearest,
    /// `POST facts/known`: which of some facts the organization no longer
    /// holds, so a reader drops its copies of them.
    Known,
}

impl Route {
    pub(crate) fn of(method: &Method, rest: &[&str]) -> Option<Self> {
        let id = |text: &str| text.parse::<Uuid>().ok();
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
            (&Method::POST, ["nearest"]) => Self::Nearest,
            (&Method::POST, ["facts", "known"]) => Self::Known,
            _ => return None,
        })
    }

    /// The kinds of token the route takes.
    pub(crate) fn takes(&self) -> &'static [Kind] {
        match self {
            // A decision for the whole organization, or a yes, is made in a
            // person's own session, never from a terminal a model can drive.
            Self::Approve(_) | Self::Confirm(_) | Self::Resolve(_) | Self::ForgetAuthor(_) => {
                &[Kind::View]
            }
            Self::Ask | Self::Nearest => &[Kind::Member],
            // Forgetting an episode: its own author from either, anyone
            // else's only from a session, as the handler checks.
            Self::Me
            | Self::ForgetEpisode(_)
            | Self::Waiting
            | Self::One(_)
            | Self::Withdraw(_)
            | Self::Facts
            | Self::Why(_)
            | Self::Graph
            | Self::Usage
            | Self::Changes
            | Self::Known => &[Kind::Member, Kind::View],
        }
    }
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
        let on = On {
            caller,
            request,
            store: match self.stores().store(caller.organization).await {
                Ok(store) => store,
                Err(error) => {
                    // A schema another instance removed is opened afresh next
                    // time, as is a store whose opening failed.
                    self.stores().forget(caller.organization).await;
                    return Err(refusal(&error));
                }
            },
            held: self.stores().held(caller.organization).map_err(stored)?,
        };
        match route {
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
            Route::Resolve(id) => Self::resolve(&on, id).await,
            Route::ForgetEpisode(id) => Self::forget_episode(&on, id).await,
            Route::ForgetAuthor(account) => Self::forget_author(&on, &account).await,
            Route::Usage => self.usage(&on).await,
            Route::Changes => self.changes(on).await,
            Route::Nearest => self.nearest(&on).await,
            Route::Known => Self::known(&on).await,
        }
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
        let facts: Vec<Value> = page.facts.iter().map(fact_json).collect();
        Ok(answer(
            StatusCode::OK,
            json!({ "facts": facts, "next": page.next, "changes": page.changes }),
        ))
    }

    /// `GET facts/{id}/why`: a fact, its sources and its reinforcements,
    /// each with its author and time.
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
        Ok(answer(
            StatusCode::OK,
            json!({
                "fact": fact_json(&fact),
                "sources": sources,
                "reinforcements": reinforcements,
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
        let graph = on.store.graph(&reading).await.map_err(stored)?;
        if graph.facts.len() + graph.superseded.len() + graph.episodes.len() > GRAPH_MOST {
            return Err(Refusal::new(
                413,
                "too_large",
                "The graph holds too much to send at once. Name fewer scopes.",
            ));
        }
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
        Ok(answer(
            StatusCode::OK,
            json!({
                "format": "cortex.brain/1",
                "org": on.caller.organization,
                "generated": Utc::now(),
                "seq": graph.seq.unwrap_or(0),
                "projects": projects,
                "why": graph.why(),
                "facts": graph.facts,
                "episodes": graph.episodes,
                "edges": graph.edges,
            }),
        ))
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
            return Err(Refusal::forbidden(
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
    /// the current facts nearest a question, in the scopes named (the
    /// organization's alone where none are), embedded with the model the
    /// organization pinned. Held facts come labeled, for the client's recall
    /// to hold. The question is neither logged nor kept.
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
        let settings = self
            .authorizer()
            .organization(on.caller.organization)
            .await?;
        let embedder = self
            .models()
            .and_then(|models| models.embedder(&settings))
            .ok_or_else(|| {
                Refusal::new(
                    409,
                    "no_model",
                    "The organization has pinned no embedding model.",
                )
            })?;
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
            .nearest(&query, &scopes, asked.most.unwrap_or(10).clamp(1, 50))
            .await
            .map_err(stored)?;
        let facts: Vec<Value> = found
            .iter()
            .map(|(fact, score)| json!({ "fact": fact_json(fact), "score": score }))
            .collect();
        Ok(answer(StatusCode::OK, json!({ "facts": facts })))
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
