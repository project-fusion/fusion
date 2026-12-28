//! Requests to share: asking, approving, and withdrawing.

use fusion_cortex_core::Id;
use fusion_cortex_engram::Episode;
use hyper::StatusCode;
use serde_json::{json, Value};
use uuid::Uuid;

use super::{bad, json::request_json, query::query, review::chosen, stored, Answered, On};
use crate::{
    http::{answer, Server},
    requests::{self, Asked},
    settings,
    tokens::Kind,
    Refusal,
};

impl Server {
    /// `POST requests`: a member asks to share or ingest. Refused once the
    /// organization keeps as many facts as its plan allows: a yes would write
    /// words no fact can be drawn from.
    pub(super) async fn ask(&self, on: &On<'_>) -> Answered {
        let asked: Asked = serde_json::from_slice(on.request.body())
            .map_err(|error| bad(format!("The request does not read: {error}")))?;
        let cap = self.cap(on).await?;
        if settings::facts(&on.held).await? >= cap {
            return Err(settings::full(cap));
        }
        let made = requests::make(&on.held, &on.caller.author(), asked).await?;
        Ok(answer(
            StatusCode::CREATED,
            json!({ "request": request_json(&made) }),
        ))
    }

    /// `GET requests`: what waits for a yes. A member sees their own; an
    /// owner or admin sees everyone's with `all=true`.
    pub(super) async fn waiting(on: &On<'_>) -> Answered {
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
    pub(super) async fn one(on: &On<'_>, id: Uuid) -> Answered {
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
    /// to all but the items they leave out.
    ///
    /// **The episodes and the request change in one write**, so an approval
    /// happens whole or not at all: of two at once, the second waits for the
    /// first and finds the request decided, and one a withdrawal beat writes
    /// nothing. Neither ever forgets what the other wrote.
    pub(super) async fn approve(on: &On<'_>, id: Uuid) -> Answered {
        let found = requests::one(&on.held, id)
            .await?
            .ok_or_else(|| Refusal::not_found("No such request."))?;
        let author = on.caller.author();
        if found.author != author {
            return Err(Refusal::forbidden(
                "Only the person who asked approves a request.",
            ));
        }
        let mut write = on.store.together().await.map_err(stored)?;
        let Some(found) = requests::approving(&mut write, id, &author).await? else {
            return Err(Refusal::new(
                409,
                "conflict",
                "The request no longer waits.",
            ));
        };
        let leave_out = chosen(on.request.body(), &found)?;
        let episodes: Vec<Episode> = found
            .items
            .iter()
            .filter(|item| !leave_out.contains(&item.episode))
            .map(|item| {
                Episode {
                    id: Id(item.episode),
                    ..Episode::new(item.text.clone(), Id(found.id))
                }
                .within(item.scope.clone())
                .trusted(found.purpose.trust())
                .by(found.author.clone())
            })
            .collect();
        // An approval an older release left half written holds some of its
        // episodes already: each is written once.
        let ids: Vec<Id> = episodes.iter().map(|episode| episode.id).collect();
        let already = write.holds(&ids).await.map_err(stored)?;
        let rest: Vec<Episode> = episodes
            .into_iter()
            .filter(|episode| !already.contains(&episode.id))
            .collect();
        write.record(&rest).await.map_err(stored)?;
        requests::approved(&mut write, id).await?;
        write.finish().await.map_err(stored)?;
        let written: Vec<Uuid> = ids.iter().map(|id| id.0).collect();
        Ok(answer(
            StatusCode::OK,
            json!({ "approved": id, "episodes": written }),
        ))
    }

    /// `DELETE requests/{id}`: its person, an owner or an admin withdraws a
    /// request still waiting.
    pub(super) async fn withdraw(on: &On<'_>, id: Uuid) -> Answered {
        let found = requests::one(&on.held, id)
            .await?
            .ok_or_else(|| Refusal::not_found("No such request."))?;
        if found.author != on.caller.author() && !on.caller.decides_from_a_session() {
            return Err(Refusal::forbidden(
                "Only its person, or an owner or admin in their own session, withdraws a request.",
            ));
        }
        if !requests::withdraw(&on.held, id).await? {
            return Err(Refusal::new(
                409,
                "conflict",
                "The request no longer waits.",
            ));
        }
        Ok(answer(StatusCode::OK, json!({ "withdrawn": id })))
    }
}
