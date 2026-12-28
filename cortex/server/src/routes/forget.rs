//! Forgetting an episode, an author, a source, or a principal.

use chrono::Utc;
use fusion_cortex_core::Id;
use fusion_cortex_engram::store::Store;
use hyper::StatusCode;
use serde_json::{json, Value};
use uuid::Uuid;

use super::{stored, Answered, On};
use crate::{
    http::{answer, Server},
    requests::{self},
    sources, Refusal, CONFIRM_WITHIN,
};

/// How many source items one write of a longer forget takes, so other
/// writers wait a moment and not for all of it: as many as one call to
/// remove items names, which goes in one write.
const FORGET_STEP: usize = sources::ITEMS;

/// `why` with each source's summary left out, for a reader that joins it
/// from the graph's episodes by id.
pub(super) fn drop_summaries(why: &mut Value) {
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

/// Refuses `what`, which takes more than one item and cannot be undone, to a
/// caller who signed in longer ago than [`CONFIRM_WITHIN`].
pub(super) fn recent(on: &On<'_>, what: &str) -> Result<(), Refusal> {
    if Utc::now() - on.caller.signed_in_at > CONFIRM_WITHIN {
        return Err(Refusal::new(
            403,
            "step_up",
            format!("{what} needs a sign-in in the last ten minutes: sign in again."),
        ));
    }
    Ok(())
}

impl Server {
    /// `DELETE episodes/{id}`: its author, an owner or an admin forgets an
    /// episode, and every fact resting on it alone.
    pub(super) async fn forget_episode(on: &On<'_>, id: Uuid) -> Answered {
        let Some(episode) = on.store.episode(Id(id)).await.map_err(stored)? else {
            return Self::forget_leftover(on, Id(id)).await;
        };
        let own = episode.author.as_deref() == Some(on.caller.author().as_str());
        if !own && !on.caller.decides_from_a_session() {
            return Err(Refusal::forbidden(
                "Only its author, or an owner or admin in their own session, forgets an episode.",
            ));
        }
        let gone = Self::forget_items(on, &[Id(id)], false).await?;
        let gone: Vec<Uuid> = gone.iter().map(|id| id.0).collect();
        Ok(answer(StatusCode::OK, json!({ "forgotten": gone })))
    }

    /// Takes the text of `episode`, which is gone, out of a request that
    /// still holds it: a release that forgot an episode in two writes could
    /// stop between them. The caller's own request, or anyone's for an owner
    /// or admin in their own session.
    async fn forget_leftover(on: &On<'_>, episode: Id) -> Answered {
        let author = on.caller.author();
        let whose = (!on.caller.decides_from_a_session()).then_some(author.as_str());
        let mut write = on.store.together().await.map_err(stored)?;
        if requests::forget_text(&mut write, &[episode], whose).await? == 0 {
            return Err(Refusal::not_found("No such episode."));
        }
        write.finish().await.map_err(stored)?;
        Ok(answer(StatusCode::OK, json!({ "forgotten": [] })))
    }

    /// `DELETE authors/{account}`: an owner or admin forgets everything one
    /// person shared.
    pub(super) async fn forget_author(on: &On<'_>, account: &str) -> Answered {
        if !on.caller.role.decides() {
            return Err(Refusal::forbidden(
                "Only an owner or admin forgets one person's memory.",
            ));
        }
        recent(on, "Forgetting a person")?;
        if !crate::http::plain_account(account) {
            return Err(Refusal::not_found("No such account."));
        }
        let author = format!("account:{account}");
        // Their waiting requests first, so nothing of theirs is written after.
        requests::withdraw_all(&on.held, &author).await?;
        // An owner or admin who forgets themselves keeps the heads they gave:
        // nobody takes back what was held of their own trace.
        if account != on.caller.account {
            crate::witness::forget(&on.held, &author).await?;
        }
        let mut gone = Vec::new();
        // What any source wrote from them, such as their pull requests.
        let (_, written) = Self::forget_written(on, sources::Which::Principal(&author)).await?;
        gone.extend(written);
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

    /// Forgets `episodes` and every fact resting on them alone, with all
    /// that is kept beside them: the text a source's item replaced and its
    /// details ([`sources::forgetting`]), and the request that wrote one.
    /// With `quoted`, every fact a source wrote that no source's text
    /// supports after goes too: a confirmation vouched for the text, and with
    /// the text gone it vouches for nothing. All of it happens in one write,
    /// or none of it does.
    pub(super) async fn forget_items(
        on: &On<'_>,
        episodes: &[Id],
        quoted: bool,
    ) -> Result<Vec<Id>, Refusal> {
        let mut write = on.store.together().await.map_err(stored)?;
        let mut all = episodes.to_vec();
        all.extend(sources::forgetting(&mut write, episodes).await?);
        requests::forget_text(&mut write, &all, None).await?;
        let gone = if quoted {
            write.forget_quoted(&all).await
        } else {
            write.forget(&all).await
        }
        .map_err(stored)?;
        write.finish().await.map_err(stored)?;
        Ok(gone)
    }

    /// Forgets the items `which` names, as [`Self::forget_items`] forgets
    /// episodes, with the rows that name them.
    ///
    /// **An item's episodes and its row go in one write**, [`FORGET_STEP`]
    /// items at a time, so a failure part way leaves every item either whole
    /// or gone, and asking again finds what is left by its row.
    ///
    /// Returns how many items went, and the ids of what went with them.
    pub(super) async fn forget_written(
        on: &On<'_>,
        which: sources::Which<'_>,
    ) -> Result<(usize, Vec<Id>), Refusal> {
        let mut forgotten = 0;
        let mut gone = Vec::new();
        loop {
            let mut write = on.store.together().await.map_err(stored)?;
            if let sources::Which::Keys(source, _) | sources::Which::Batch(source, _) = which {
                sources::take(&mut write, source).await?;
            }
            let items = sources::written(&mut write, which, FORGET_STEP).await?;
            // An earlier text of theirs that a later one is replacing.
            let replaced = sources::replaced(&mut write, which, FORGET_STEP).await?;
            if items.is_empty() && replaced.is_empty() {
                return Ok((forgotten, gone));
            }
            let mut episodes: Vec<Id> = items
                .iter()
                .flat_map(|item| item.episodes.iter().copied())
                .collect();
            episodes.extend(&replaced);
            gone.extend(write.forget_quoted(&episodes).await.map_err(stored)?);
            if matches!(which, sources::Which::Principal(_)) {
                sources::forget_for_good(&mut write, &items).await?;
            }
            sources::unkeep(&mut write, &items).await?;
            write.finish().await.map_err(stored)?;
            forgotten += items.len();
            if items.len() < FORGET_STEP && replaced.len() < FORGET_STEP {
                return Ok((forgotten, gone));
            }
        }
    }

    /// `DELETE principals/{principal}`: forgets what every source wrote from
    /// one principal, such as `github:<login>`, who has no account here.
    /// Those items stay forgotten when their source sends them again.
    pub(super) async fn forget_principal(on: &On<'_>, principal: &str) -> Answered {
        if !on.caller.role.decides() {
            return Err(Refusal::forbidden(
                "Only an owner or admin forgets what sources wrote from a person.",
            ));
        }
        recent(on, "Forgetting a person")?;
        if !sources::plain_principal(principal) {
            return Err(Refusal::not_found("No such principal."));
        }
        let (_, gone) = Self::forget_written(on, sources::Which::Principal(principal)).await?;
        let gone: Vec<Uuid> = gone.iter().map(|id| id.0).collect();
        Ok(answer(StatusCode::OK, json!({ "forgotten": gone })))
    }

    /// `DELETE sources/{name}`: forgets a source whole: its approval, every
    /// item it wrote, and every fact drawn from them. Asked again, it finishes
    /// what a failed first try left.
    pub(super) async fn forget_source(on: &On<'_>, name: &str) -> Answered {
        if !on.caller.role.decides() {
            return Err(Refusal::forbidden(
                "Only an owner or admin forgets a source.",
            ));
        }
        recent(on, "Forgetting a source")?;
        let author = sources::author(name);
        let written = on.store.authored(&author).await.map_err(stored)?;
        let owned = on.store.owned(&author).await.map_err(stored)?;
        if sources::grant(&on.held, name).await?.is_none() && written.is_empty() && owned.is_empty()
        {
            return Err(Refusal::not_found("No such source."));
        }
        // The approval first, so its writer writes nothing more: a call that
        // is writing now holds the source's lock, and refuses this.
        let mut write = on.store.together().await.map_err(stored)?;
        sources::take(&mut write, name).await?;
        sources::drop_grant(&mut write, name).await?;
        sources::unkeep_episodes(&mut write, name, &[]).await?;
        write.finish().await.map_err(stored)?;
        // Then its episodes with their rows, a step a write. Nothing is held
        // between the steps, so this never waits for a connection with
        // another in hand.
        let mut gone = Vec::new();
        loop {
            let mut write = on.store.together().await.map_err(stored)?;
            sources::take(&mut write, name).await?;
            let episodes = sources::authored(&mut write, name, FORGET_STEP).await?;
            if episodes.is_empty() {
                break;
            }
            gone.extend(write.forget_quoted(&episodes).await.map_err(stored)?);
            sources::unkeep_episodes(&mut write, name, &episodes).await?;
            write.finish().await.map_err(stored)?;
        }
        for fact in on.store.owned(&author).await.map_err(stored)? {
            if on.store.delete_fact(fact).await.map_err(stored)? {
                gone.push(fact);
            }
        }
        let gone: Vec<Uuid> = gone.iter().map(|id| id.0).collect();
        Ok(answer(StatusCode::OK, json!({ "forgotten": gone })))
    }

    /// `DELETE sources/{name}/batches/{id}`: forgets everything one call
    /// wrote, as after a writer's token was misused.
    pub(super) async fn forget_batch(on: &On<'_>, name: &str, batch: Uuid) -> Answered {
        if !on.caller.role.decides() {
            return Err(Refusal::forbidden(
                "Only an owner or admin forgets a source's batch.",
            ));
        }
        recent(on, "Forgetting a batch")?;
        let (_, gone) = Self::forget_written(on, sources::Which::Batch(name, batch)).await?;
        let gone: Vec<Uuid> = gone.iter().map(|id| id.0).collect();
        Ok(answer(StatusCode::OK, json!({ "forgotten": gone })))
    }
}
