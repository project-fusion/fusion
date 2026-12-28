//! What an owner or admin decides about facts and settings.

use chrono::Utc;
use fusion_cortex_core::{Error, Id};
use fusion_cortex_engram::{from_source, store::Store, Fact, Trust};
use hyper::StatusCode;
use serde::Deserialize;
use serde_json::json;
use uuid::Uuid;

use super::{bad, stored, Answered, On, Over, MANY};
use crate::{
    http::{answer, Server},
    requests::{self, Pending},
    settings,
    tokens::Kind,
    trusted, Refusal, CONFIRM_WITHIN,
};

/// What `POST unread/retry` names: some items, or none for every one.
#[derive(Default, Deserialize)]
#[serde(deny_unknown_fields)]
struct Retrying {
    items: Option<Vec<Uuid>>,
}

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

impl Server {
    /// `POST facts/{id}/confirm`: a person vouches for a fact from their own
    /// session, never from a terminal, with a sign-in no older than
    /// [`CONFIRM_WITHIN`]. Confirming one side of a contest ends it.
    pub(super) async fn confirm(on: &On<'_>, id: Uuid) -> Answered {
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
    pub(super) async fn change_settings(on: &On<'_>) -> Answered {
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
    pub(super) async fn held_count(on: &On<'_>) -> Answered {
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
    pub(super) async fn recheck_parked(on: &On<'_>) -> Answered {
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
        let most = most.min(crate::contests::RECHECK_MOST);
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
    pub(super) async fn trust_source(on: &On<'_>, name: &str) -> Answered {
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
        let left = if grant.trusted_kinds.is_empty() {
            Self::hold_again(on).await
        } else {
            Some(0)
        };
        Ok(answer(
            StatusCode::OK,
            json!({
                "source": grant.name,
                "trusted_kinds": grant.trusted_kinds,
                "waiting_to_lower": left,
            }),
        ))
    }

    /// `GET policy-trusted`: the facts trust policies raised in the last
    /// day, newest first, each with its words, its source and the policy:
    /// who turned it on and when.
    pub(super) async fn policy_trusted(on: &On<'_>) -> Answered {
        if !on.caller.role.decides() {
            return Err(Refusal::forbidden(
                "Only an owner or admin sees what trust policies raised.",
            ));
        }
        let mut listed = Vec::new();
        let recent = trusted::recent(&on.held).await?;
        let named: Vec<Id> = recent
            .iter()
            .flat_map(|one| one.facts.iter().copied().map(Id))
            .collect();
        let read = on.store.facts_in(&named).await.map_err(stored)?;
        for one in recent {
            for fact in &one.facts {
                let Some(found) = read.get(&Id(*fact)) else {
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
    pub(super) async fn forget_policy_trusted(on: &On<'_>, fact: Uuid) -> Answered {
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
        let resting = on
            .store
            .derived_from(&[Id(one.episode)])
            .await
            .map_err(stored)?;
        let behind: Vec<Id> = on
            .store
            .facts_in(&resting)
            .await
            .map_err(stored)?
            .into_values()
            .flat_map(|other| [other.derived_from, other.reinforced_by].concat())
            .collect();
        let read = on.store.episodes_in(&behind).await.map_err(stored)?;
        if read.values().any(|read| read.trust == Trust::Person) {
            return Err(Refusal::new(
                409,
                "vouched",
                "Someone confirmed a fact drawn from the same item: forget it on its own page.",
            ));
        }
        let gone = Self::forget_items(on, &[Id(one.episode)], true).await?;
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

    /// `GET unread`: the items the worker tried and stopped trying to read,
    /// the latest first, each with its words, who wrote it, why the last try
    /// failed, and how many there are in all. An owner or admin sees every
    /// one from their own session, and anyone else their own.
    pub(super) async fn unread(on: &On<'_>) -> Answered {
        let author = Self::whose_unread(on);
        let (items, total) = crate::unread::listed(&on.held, author.as_deref()).await?;
        Ok(answer(
            StatusCode::OK,
            json!({ "items": items, "total": total }),
        ))
    }

    /// `POST unread/retry` with `{"items": [id, …]}`, or `{}` for every one
    /// the caller sees: puts them back for the worker, which tries them as
    /// new. Each try a model answers is paid for, so it takes a person's own
    /// session.
    pub(super) async fn retry_unread(on: &On<'_>) -> Answered {
        let body = on.request.body();
        let Retrying { items } = if body.is_empty() {
            Retrying::default()
        } else {
            serde_json::from_slice(body)
                .map_err(|_| bad("Name the items as {\"items\": [id, …]}, or send {} for all."))?
        };
        if items
            .as_ref()
            .is_some_and(|items| items.is_empty() || items.len() > MANY)
        {
            return Err(bad(format!("Name between 1 and {MANY} items.")));
        }
        let author = Self::whose_unread(on);
        let retried = crate::unread::retry(&on.held, items.as_deref(), author.as_deref()).await?;
        Ok(answer(StatusCode::OK, json!({ "retried": retried })))
    }

    /// Whose unread items the caller sees: every author's for an owner or
    /// admin in their own session, as `GET requests` asks, and their own for
    /// anyone else and from a terminal.
    fn whose_unread(on: &On<'_>) -> Option<String> {
        let everyone = on.caller.role.decides() && on.caller.kind == Kind::View;
        (!everyone).then(|| on.caller.author())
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
        let ids: Vec<Id> = ids.into_iter().map(Id).collect();
        let owners = on.store.owners(&ids).await.map_err(stored)?;
        let mut read = on.store.facts_in(&ids).await.map_err(stored)?;
        let mut found = Vec::with_capacity(ids.len());
        for id in ids {
            let fact = read
                .remove(&id)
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
    pub(super) async fn confirm_many(on: &On<'_>) -> Answered {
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
    /// sent again is skipped and stays forgotten. More than one needs a
    /// sign-in in the last ten minutes, as every forget of more than one item
    /// does. The checks and the forget
    /// take no lock: a fact consolidation draws from those episodes in
    /// between goes with them, as with one episode's forget.
    pub(super) async fn forget_many(on: &On<'_>) -> Answered {
        if !on.caller.decides_from_a_session() {
            return Err(Refusal::forbidden(
                "Only an owner or admin, in their own session, forgets facts together.",
            ));
        }
        let facts = Self::many(on).await?;
        if facts.len() > 1 {
            super::forget::recent(on, "Forgetting facts together")?;
        }
        if facts.iter().any(|fact| fact.trust >= Trust::Tool) {
            return Err(Refusal::new(
                409,
                "vouched",
                "Someone vouched for one of the facts: only held facts are forgotten together.",
            ));
        }
        let behind: Vec<Id> = facts
            .iter()
            .flat_map(|fact| fact.derived_from.iter().copied())
            .collect();
        let quoted: Vec<Id> = on
            .store
            .episodes_in(&behind)
            .await
            .map_err(stored)?
            .into_values()
            .filter(|found| found.author.as_deref().is_some_and(from_source))
            .map(|found| found.id)
            .collect();
        // An episode can support more facts than were chosen, such as one a
        // person confirmed: forgetting it would take those too, unseen.
        let chosen: Vec<Id> = facts.iter().map(|fact| fact.id).collect();
        let mut resting = on.store.derived_from(&quoted).await.map_err(stored)?;
        resting.retain(|fact| !chosen.contains(fact));
        // A superseded fact is history, which forgetting an episode takes as one forget does.
        let shared = on
            .store
            .facts_in(&resting)
            .await
            .map_err(stored)?
            .values()
            .any(|other| other.superseded_by.is_none());
        if shared {
            return Err(Refusal::new(
                409,
                "shared",
                "A source item behind one of the facts also supports a fact you did not choose: forget it on its own page.",
            ));
        }
        let gone = Self::forget_items(on, &quoted, true).await?;
        let gone: Vec<Uuid> = gone.iter().map(|id| id.0).collect();
        Ok(answer(StatusCode::OK, json!({ "forgotten": gone })))
    }

    /// `POST facts/{id}/resolve` with `{"over": id}`: an owner or admin ends
    /// a contest, the fact `id` standing.
    pub(super) async fn resolve(on: &On<'_>, id: Uuid) -> Answered {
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
}

/// The items a person leaves out of an approval, from the body
/// `{"leave_out": [episode]}`, checked against the request `found`: only
/// its own items, never all of them, and none once a stopped approval is
/// resumed, which finishes as it began. An empty body leaves nothing out;
/// an unknown key is refused, so a misspelling never approves everything.
pub(super) fn chosen(body: &[u8], found: &Pending) -> Result<Vec<Uuid>, Refusal> {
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
