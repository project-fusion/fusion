//! The heads of members' traces: giving one, and reading them.

use chrono::{DateTime, Utc};
use hyper::StatusCode;
use serde_json::json;
use uuid::Uuid;

use super::{bad, query::query, Answered, On};
use crate::{
    http::{answer, Server},
    settings, witness, Refusal,
};

impl Server {
    /// `POST traces/heads`: a member gives the head of a trace of their own.
    pub(super) async fn give_head(on: &On<'_>) -> Answered {
        if !settings::read(&on.held).await?.witness_traces {
            return Err(Refusal::new(
                403,
                "off",
                "Your organization does not hold traces' heads. An owner or admin can turn it on.",
            ));
        }
        let giving: witness::Giving = serde_json::from_slice(on.request.body())
            .map_err(|_| bad("Give the trace, its last link's `seq`, and its `head`."))?;
        let (at, new) = witness::give(&on.held, &on.caller.account, &giving).await?;
        let status = if new {
            StatusCode::CREATED
        } else {
            StatusCode::OK
        };
        Ok(answer(status, json!({ "at": at })))
    }

    /// `GET traces/heads?trace=&account=&after=`: the heads held of one
    /// trace, a page at a time, where `next` is the `after` of the next. With
    /// no `trace`, the last head of each, from before `before`.
    ///
    /// **An owner or admin reads everyone's, and anyone else their own.** What
    /// was held stays readable after the setting is turned off.
    pub(super) async fn heads(on: &On<'_>) -> Answered {
        let asked = query(on.request);
        let own = on.caller.account.as_str();
        let account = match asked.get("account").map(String::as_str) {
            Some(account) if account != own && !on.caller.role.decides() => {
                return Err(Refusal::forbidden(
                    "Only an owner or admin reads the heads of someone else's traces.",
                ));
            }
            Some(account) => Some(account),
            None => (!on.caller.role.decides()).then_some(own),
        };
        let Some(trace) = asked.get("trace") else {
            let before = asked
                .get("before")
                .map(|text| {
                    DateTime::parse_from_rfc3339(text)
                        .map(|at| at.with_timezone(&Utc))
                        .map_err(|_| bad("`before` is a time, such as 2027-01-04T12:00:00Z."))
                })
                .transpose()?;
            let traces = witness::latest(&on.held, account, before).await?;
            return Ok(answer(StatusCode::OK, json!({ "traces": traces })));
        };
        let trace: Uuid = trace.parse().map_err(|_| bad("`trace` is a trace's id."))?;
        let after = match asked.get("after") {
            Some(text) => text
                .parse()
                .map_err(|_| bad("`after` is a whole number."))?,
            None => 0,
        };
        let mut heads = witness::of(&on.held, account, trace, after).await?;
        // A place two accounts gave a head for is never cut in two.
        let next = (heads.len() == witness::LISTED)
            .then(|| heads.last().map(|last| last.seq - 1))
            .flatten()
            .filter(|next| *next > after);
        if let Some(next) = next {
            heads.retain(|head| head.seq <= next);
        }
        Ok(answer(
            StatusCode::OK,
            json!({ "heads": heads, "next": next }),
        ))
    }
}
