//! The sources an organization approves, and what they write.

use chrono::Utc;
use fusion_cortex_core::Id;
use hyper::StatusCode;
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;

use super::{bad, stored, Answered, On, KNOWN};
use crate::{
    http::{answer, Server},
    settings, source_requests, sources, trusted, Refusal, CONFIRM_WITHIN,
};

impl Server {
    /// `GET sources`: each approved source, how many items it holds, and
    /// when it last wrote.
    pub(super) async fn sources(on: &On<'_>) -> Answered {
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
    pub(super) async fn source_requests(on: &On<'_>) -> Answered {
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
    pub(super) async fn decide_source_request(on: &On<'_>, id: Uuid, approve: bool) -> Answered {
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
        if !approve {
            return Ok(answer(StatusCode::OK, json!({ "request": decided })));
        }
        let left = Self::hold_again(on).await;
        Ok(answer(
            StatusCode::OK,
            json!({ "request": decided, "waiting_to_lower": left }),
        ))
    }

    /// `PUT sources/{name}`: an owner's or admin's approval, from their own
    /// recent sign-in, of what a source may write. Approving again replaces
    /// what it pins, pausing or resuming it among the rest.
    pub(super) async fn approve_source(on: &On<'_>, name: &str) -> Answered {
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
        // A pause, or an approval of anything else, ends the source's trust
        // policy: what it raised is held again now, before the worker's next pass.
        let left = Self::hold_again(on).await;
        Ok(answer(
            StatusCode::OK,
            json!({ "source": grant, "waiting_to_lower": left }),
        ))
    }

    /// Holds again at once what trust policies that no longer stand raised.
    /// Returns how many items could not be lowered yet, which the worker's
    /// next pass tries again, or none where that is not known: the change
    /// that ended the policy is written either way.
    pub(super) async fn hold_again(on: &On<'_>) -> Option<usize> {
        trusted::rehold(&on.held, &on.store, None, on.caller.organization)
            .await
            .left
    }

    /// The approved, unpaused source a writer's token writes, refusing a
    /// token for another source, a run's token once the source pins another
    /// repository, a Vercel function's once it pins another project, and an
    /// owner's sign-in no longer an owner or admin.
    async fn writing(on: &On<'_>, name: &str) -> Result<sources::Grant, Refusal> {
        if on.caller.source.as_deref() != Some(name) {
            return Err(Refusal::forbidden("This token writes another source."));
        }
        let grant = sources::grant(&on.held, name).await?;
        Self::may_write(on, grant)
    }

    /// `grant`, the approval of the source the caller's token names, where
    /// it lets the caller write now.
    fn may_write(on: &On<'_>, grant: Option<sources::Grant>) -> Result<sources::Grant, Refusal> {
        let grant = grant.ok_or_else(|| Refusal::not_found("No such source."))?;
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
    /// forgets the old episode once the new one is consolidated. An item
    /// forgotten with the person it came from is skipped, whatever its text.
    ///
    /// **The whole call is one write**: the count against the source's
    /// limits, each episode, and each row that names one, so a call that
    /// fails part way wrote nothing.
    pub(super) async fn ingest(&self, on: &On<'_>, name: &str) -> Answered {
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
        let cap = self.cap(on).await?;
        let mut write = on.store.together().await.map_err(stored)?;
        sources::take(&mut write, name).await?;
        // Read again under the lock: a forget or a pause that held it first
        // has ended this source's writing.
        let grant = Self::may_write(on, sources::grant_in(&mut write, name).await?)?;
        let keys: Vec<&str> = sent.items.iter().map(|item| item.key.as_str()).collect();
        let held = sources::held_items(&mut write, name, &keys).await?;
        let forgotten = sources::stay(&mut write, name, &keys).await?;
        let batch = Uuid::new_v4();
        let call = sources::sort(name, &sent.items, &held, &forgotten, batch);
        let writing = call.fresh.len() + call.changed.len();
        if writing > 0 {
            sources::within_limits(&mut write, &grant, writing).await?;
            if !call.fresh.is_empty() {
                settings::room(&mut write, cap).await?;
            }
            sources::wrote(&mut write, name, batch, writing).await?;
        }
        sources::keep_kinds(&mut write, name, &call.unnamed).await?;
        write.record(&call.episodes).await.map_err(stored)?;
        sources::keep(&mut write, name, &call.fresh, batch).await?;
        sources::keep_details(&mut write, name, &call.changed, batch).await?;
        write.forget(&call.middle).await.map_err(stored)?;
        write.finish().await.map_err(stored)?;
        Ok(answer(
            StatusCode::OK,
            json!({
                "batch": batch,
                "written": call.fresh.len(),
                "updated": call.changed.len(),
                "skipped": sent.items.len() - writing,
            }),
        ))
    }

    /// The most facts the organization may keep, which its plan sets.
    pub(super) async fn cap(&self, on: &On<'_>) -> Result<usize, Refusal> {
        Ok(self
            .authorizer()
            .organization(on.caller.organization)
            .await?
            .facts)
    }

    /// `POST sources/{name}/removals`: forgets items by key, as for a
    /// reverted pull request or a row taken off the list, with every fact a
    /// source wrote that rested on them alone. All of them go in one write,
    /// so a call that fails part way removed none and may be sent again.
    pub(super) async fn remove(on: &On<'_>, name: &str) -> Answered {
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
        let (removed, _) =
            Self::forget_written(on, sources::Which::Keys(name, &asked.keys)).await?;
        Ok(answer(StatusCode::OK, json!({ "removed": removed })))
    }

    /// `POST facts/known`: of the facts `ids` names, at most [`KNOWN`],
    /// those the organization no longer holds, current or superseded. A
    /// fact forgotten with its episodes is gone; one replaced is still held.
    pub(super) async fn known(on: &On<'_>) -> Answered {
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
}
