//! How facts, episodes, and requests read as JSON.

use std::collections::HashMap;

use fusion_cortex_core::Id;
use fusion_cortex_engram::{graph::Reading, Episode, Fact, Scope, Trust};
use serde_json::{json, Value};
use uuid::Uuid;

use super::{stored, On};
use crate::{
    requests::{marks, Pending},
    sources, Refusal,
};

/// The source that wrote each fact `owners` names, by the fact, for those a
/// source owns.
pub(super) fn sourced(owners: &HashMap<Id, String>) -> HashMap<Uuid, String> {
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
pub(super) async fn quoted(on: &On<'_>, facts: &[Id]) -> Result<HashMap<Uuid, String>, Refusal> {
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
pub(super) fn projects_of<'a>(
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

/// The graph's current facts as an answer sends them, each with the source
/// that wrote it; a compact read sends each fact's sources once, in `why`.
pub(super) fn nodes_of(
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
pub(super) fn only_lineage(why: &mut Value) {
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
pub(super) fn with_origins(mut why: Value, origins: &HashMap<Uuid, sources::Origin>) -> Value {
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
pub(super) fn with_source(mut value: Value, sources: &HashMap<Uuid, String>) -> Value {
    let id = value["id"].as_str().and_then(|id| id.parse::<Uuid>().ok());
    if let (Value::Object(fields), Some(id)) = (&mut value, id) {
        fields.insert("source".to_owned(), json!(sources.get(&id)));
    }
    value
}

/// `fact` as an answer gives it.
pub(super) fn fact_json(fact: &Fact) -> Value {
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

pub(super) fn episode_json(episode: &Episode) -> Value {
    json!({
        "id": episode.id.0,
        "content": episode.content,
        "author": episode.author,
        "scope": episode.scope,
        "trust": episode.trust,
        "occurred_at": episode.occurred_at,
    })
}

pub(super) fn request_json(pending: &Pending) -> Value {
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

/// Where `fact` stands: `superseded` by a later one, `contested` by the
/// facts `against` it, `unchecked` where it is not among those the worker
/// `checked` for a contest, or `current`. An agent uses only a current fact.
pub(super) fn standing(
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
pub(super) fn cites(fact: &Fact, origins: &HashMap<Uuid, sources::Origin>) -> Vec<Value> {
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
