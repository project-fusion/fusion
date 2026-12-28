//! Facts, their lineage, and the graph.

use std::collections::HashMap;

use chrono::{DateTime, Utc};
use fusion_cortex_core::Id;
use fusion_cortex_engram::{graph::Reading, store::Store, Scope};
use hyper::StatusCode;
use serde_json::{json, Value};
use uuid::Uuid;

use super::{
    bad,
    cache::UNKEPT,
    forget::drop_summaries,
    json::{
        episode_json, fact_json, nodes_of, only_lineage, projects_of, quoted, sourced, standing,
        with_origins, with_source,
    },
    query::{fits, numbered, query},
    stored, timed, Answered, On, GRAPH_ASKED, GRAPH_MOST, GRAPH_SCOPES, REINFORCEMENTS,
};
use crate::{
    http::{answer, Server},
    requests::{self},
    settings, sources,
    tokens::Kind,
    trusted, Refusal,
};

impl Server {
    /// `GET facts?after=&most=&held=&scope=`: current facts in the order
    /// they were asserted, a page at a time, after the `seq` the last page
    /// gave as `next`. Held facts are left out unless `held=true`, which
    /// lists them alone; `scope` is `organization` or `project:<name>`. The
    /// page also gives `changes`, the newest change in the log, for a view to
    /// follow the stream from.
    pub(super) async fn facts(on: &On<'_>) -> Answered {
        let asked = query(on.request);
        let after: i64 = numbered(&asked, "after")?.unwrap_or(0);
        let most: usize = numbered(&asked, "most")?.unwrap_or(100).clamp(1, 500);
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
    pub(super) async fn why(on: &On<'_>, id: Uuid) -> Answered {
        let fact = on
            .store
            .fact(Id(id))
            .await
            .map_err(stored)?
            .ok_or_else(|| Refusal::not_found("No such fact."))?;
        // The newest of a fact many people restated, and how many there are.
        let skipped = fact.reinforced_by.len().saturating_sub(REINFORCEMENTS);
        let shown = &fact.reinforced_by[skipped..];
        let read = on
            .store
            .episodes_in(&[fact.derived_from.as_slice(), shown].concat())
            .await
            .map_err(stored)?;
        let listed = |ids: &[Id]| -> Vec<Value> {
            ids.iter()
                .filter_map(|id| read.get(id).map(episode_json))
                .collect()
        };
        let (sources, reinforcements) = (listed(&fact.derived_from), listed(shown));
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
                "reinforcements_total": fact.reinforced_by.len(),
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
    pub(super) async fn graph(on: &On<'_>) -> Answered {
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
        let most: Option<usize> =
            numbered(&asked, "most")?.map(|most: usize| most.clamp(1, GRAPH_ASKED));
        // Everything is counted before any of it is read: a graph too large
        // to send would otherwise be held whole only to be refused.
        if most.is_none() {
            let held = on.store.graph_size(&reading, GRAPH_MOST + 1).await;
            fits(held.map_err(stored)?)?;
        }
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
        fits(graph.facts.len() + graph.superseded.len() + graph.episodes.len())?;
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

    /// `GET usage`: an owner or admin reads the facts kept against the cap.
    pub(super) async fn usage(&self, on: &On<'_>) -> Answered {
        if !on.caller.role.decides() {
            return Err(Refusal::forbidden(
                "Only an owner or admin reads the usage.",
            ));
        }
        let cap = self.cap(on).await?;
        let facts = settings::facts(&on.held).await?;
        Ok(answer(
            StatusCode::OK,
            json!({ "facts": facts, "cap": cap }),
        ))
    }

    /// `GET items?kind=&most=&before=`: the items sources wrote of `kind`,
    /// newest first, a page at a time, each with its details and the facts
    /// drawn from it; `next` is the `before` that asks for the next page.
    pub(super) async fn items(on: &On<'_>) -> Answered {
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
    pub(super) async fn activity(on: &On<'_>) -> Answered {
        let asked = query(on.request);
        let get = |name: &str| asked.get(name).map(String::as_str);
        // The database stamps each change, and this server each setting, so
        // the span ends at the later clock. One that ended before now, as a
        // later page's does, needs no question.
        let now = fusion_cortex_engram::now();
        let ended = get("until")
            .and_then(|text| DateTime::parse_from_rfc3339(text).ok())
            .is_some_and(|until| until <= now);
        let now = if ended {
            now
        } else {
            on.store.latest(now).await.map_err(stored)?
        };
        let span = crate::activity::Span::of(
            get("since"),
            get("until"),
            get("before"),
            get("kinds"),
            get("most"),
            now,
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
    pub(super) async fn changes(&self, on: On<'_>) -> Answered {
        let resumed = on
            .request
            .headers()
            .get("last-event-id")
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.trim().parse::<i64>().ok());
        let after = match resumed {
            Some(resumed) => resumed,
            None => numbered(&query(on.request), "after")?.unwrap_or(0),
        }
        .max(0);
        let open = self
            .each_account()
            .opens(on.caller.organization, &on.caller.account)?;
        let channel = on.store.channel().await.map_err(stored)?;
        let wake = self.notifier().subscribe(&channel);
        Ok(crate::stream::follow(
            open,
            on.store,
            self.authorizer_shared(),
            on.caller,
            after,
            wake,
            self.recheck(),
        ))
    }
}
