//! The platform's tokens: asked for, renewed, and refused.

use std::path::Path;

use chrono::{DateTime, Utc};
use fusion_cortex_engram::shared::client;
use fusion_rules::error::{Failure, Outcome};
use serde_json::Value;

use super::{
    browser::{encoded, short},
    kept::{lock, read, write, Credentials},
    not_signed_in,
    place::{written, Place},
    MARGIN,
};

/// The kept access token for `place`, refreshed under the lock where it ends
/// within a minute.
pub(super) async fn fresh(place: &Place, data: &Path) -> Outcome<String> {
    let kept = read(data)?
        .filter(|kept| place.holds(kept))
        .ok_or_else(not_signed_in)?;
    if kept.expires_at - Utc::now() > MARGIN {
        return Ok(kept.access);
    }
    let _lock = lock(data).await?;
    // Another command may have refreshed while this one waited.
    let kept = read(data)?
        .filter(|kept| place.holds(kept))
        .ok_or_else(not_signed_in)?;
    if kept.expires_at - Utc::now() > MARGIN {
        return Ok(kept.access);
    }
    Ok(refresh(kept, data).await?.access)
}

pub(super) fn refreshing(kept: &Credentials) -> [(&'static str, String); 3] {
    [
        ("grant_type", "refresh_token".to_owned()),
        ("refresh_token", kept.refresh.clone()),
        ("client_id", kept.client.to_string()),
    ]
}

/// `kept`, refreshed at its platform and written to `data`. The caller holds
/// the lock.
async fn refresh(kept: Credentials, data: &Path) -> Outcome<Credentials> {
    let form = refreshing(&kept);
    let form: Vec<(&str, &str)> = form
        .iter()
        .map(|(name, value)| (*name, value.as_str()))
        .collect();
    let tokens = grant(&kept.issuer, &form).await.map_err(|failure| {
        // Only a refusal ends the sign-in. A platform that cannot be reached
        // leaves it as it was, for the next command.
        if failure.what == REFUSED {
            Failure::input("the sign-in has ended", failure.why).hint("cortex login")
        } else {
            Failure::input(
                failure.what,
                format!("{}; the sign-in is kept", failure.why),
            )
        }
    })?;
    let fresh = Credentials {
        access: tokens.access,
        expires_at: tokens.expires_at,
        refresh: tokens.refresh,
        ..kept
    };
    // The platform has turned the refresh token over: one lost here ends the
    // sign-in, and the error says so.
    write(data, &fresh).map_err(|failure| {
        Failure::input(
            "the refreshed sign-in could not be kept",
            format!("{}, so the sign-in has ended", failure.why),
        )
        .hint("cortex login")
    })?;
    Ok(fresh)
}

pub(super) struct Tokens {
    pub(super) access: String,
    pub(super) expires_at: DateTime<Utc>,
    pub(super) refresh: String,
}

const REFUSED: &str = "the platform refused the sign-in";

/// What the platform calls a refresh token it no longer renews: Supabase's
/// own codes, and OAuth's.
const SPENT: [&str; 5] = [
    "refresh_token_already_used",
    "refresh_token_not_found",
    "session_expired",
    "session_not_found",
    "invalid_grant",
];

/// Why the token endpoint gave no tokens.
pub(super) struct Unanswered {
    failure: Failure,
    /// Whether it said that the refresh token is no longer renewed, which a
    /// platform that is down, busy, or refuses for another reason does not.
    pub(super) spent: bool,
}

impl From<Failure> for Unanswered {
    fn from(failure: Failure) -> Self {
        Self {
            failure,
            spent: false,
        }
    }
}

/// The platform's token endpoint's answer to `form`.
pub(super) async fn grant(issuer: &str, form: &[(&str, &str)]) -> Outcome<Tokens> {
    ask(issuer, form).await.map_err(|why| why.failure)
}

pub(super) async fn ask(issuer: &str, form: &[(&str, &str)]) -> Result<Tokens, Unanswered> {
    let response = client()
        .post(format!("{}/oauth/token", written(issuer)))
        .header("content-type", "application/x-www-form-urlencoded")
        .header("accept", "application/json")
        .body(encoded(form))
        .send()
        .await
        .map_err(|error| {
            Failure::input("cannot reach the platform", error.without_url().to_string())
        })?;
    let status = response.status();
    let body: Value = response
        .bytes()
        .await
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or(Value::Null);
    if status.is_server_error() || status.as_u16() == 429 {
        return Err(Failure::input(
            "the platform did not answer the sign-in",
            format!("it answered {}: try again in a minute", status.as_u16()),
        )
        .into());
    }
    if !status.is_success() {
        let said = body["error_description"]
            .as_str()
            .or_else(|| body["error"].as_str())
            .or_else(|| body["msg"].as_str())
            .unwrap_or("nothing");
        let spent = status.as_u16() == 400
            && ["error_code", "code", "error"]
                .iter()
                .filter_map(|name| body[name].as_str())
                .any(|code| SPENT.contains(&code));
        return Err(Unanswered {
            failure: Failure::input(
                REFUSED,
                format!("it answered {} and {}", status.as_u16(), short(said)),
            ),
            spent,
        });
    }
    let text = |name: &str| {
        body[name]
            .as_str()
            .filter(|value| !value.is_empty())
            .map(str::to_owned)
            .ok_or_else(|| Failure::input(REFUSED, format!("it gave no {name}")))
    };
    // An answer that says nothing of when the token ends is taken to last
    // the platform's usual hour, so a missing field does not turn the
    // refresh token over on every command.
    let lasts = body["expires_in"].as_i64().unwrap_or(3600).clamp(0, 86_400);
    Ok(Tokens {
        access: text("access_token")?,
        expires_at: Utc::now() + chrono::TimeDelta::seconds(lasts),
        refresh: text("refresh_token")?,
    })
}
