//! Who is calling: the token a request carries, and what it may do.

use chrono::Utc;
use hyper::{
    body::Bytes,
    header::{HeaderMap, AUTHORIZATION},
    Request,
};
use uuid::Uuid;

use super::Server;
use crate::{
    tokens::{Caller, Kind},
    Refusal,
};

/// The token in `request`'s one `Authorization` header, whose scheme is
/// `Bearer` in any case.
///
/// # Errors
///
/// `401 signed_out` for no header, more than one, another scheme, or an
/// empty token.
pub(super) fn bearer(request: &Request<Bytes>) -> Result<&str, Refusal> {
    bearer_in(request.headers())
}

/// [`bearer`], from the headers alone.
fn bearer_in(headers: &HeaderMap) -> Result<&str, Refusal> {
    let refused = || Refusal::signed_out("Sign in to Fusion first.");
    let mut headers = headers.get_all(AUTHORIZATION).iter();
    let (Some(value), None) = (headers.next(), headers.next()) else {
        return Err(refused());
    };
    let value = value.to_str().map_err(|_| refused())?.trim();
    let (scheme, token) = value
        .split_once(|character: char| character.is_ascii_whitespace())
        .ok_or_else(refused)?;
    let token = token.trim();
    if scheme.eq_ignore_ascii_case("bearer") && !token.is_empty() {
        Ok(token)
    } else {
        Err(refused())
    }
}

/// Whether `account` may be written as an author: 1 to 128 letters,
/// digits, dots, hyphens, underscores and at signs.
pub(crate) fn plain_account(account: &str) -> bool {
    (1..=128).contains(&account.len())
        && account
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'_' | b'@'))
}

impl Server {
    /// The source `member` may have a writer's token for: one an owner or
    /// admin approved for an owner's sign-in, not paused, and `member` an
    /// owner or admin now.
    pub(super) async fn source_writer(
        &self,
        member: &crate::Member,
        source: Option<&str>,
    ) -> Result<String, Refusal> {
        let Some(name) = source.filter(|name| crate::sources::plain_name(name)) else {
            return Err(Refusal::new(
                400,
                "bad_request",
                "Name the source the token writes.",
            ));
        };
        if !member.role.decides() {
            return Err(Refusal::forbidden(
                "Only an owner or admin signs in as a source's writer.",
            ));
        }
        let (_, grant) = self.approved(member.organization, name).await?;
        if grant.writer != crate::sources::Writer::Owner {
            return Err(Refusal::forbidden(
                "This source's writer signs in another way, not with a person's sign-in.",
            ));
        }
        if grant.paused {
            return Err(Refusal::forbidden("This source is paused."));
        }
        Ok(grant.name)
    }

    /// The account a request with `headers` counts against: the one a token
    /// the service signed names, in date. It says nothing of whether the
    /// person is still a member, which [`Server::caller`] asks.
    pub(crate) fn account_of(&self, headers: &HeaderMap) -> Option<String> {
        let token = bearer_in(headers).ok()?;
        Some(self.keys.check(token, Utc::now()).ok()?.account)
    }

    /// Who is asking at `organization`'s routes: a token the service signed,
    /// in date, for this organization and no other, of a kind the route
    /// takes, from a person the authorizer says is a member now.
    ///
    /// # Errors
    ///
    /// `401` for no token or one that does not hold, `403` for a token for
    /// another organization, of a kind the route does not take, or of a
    /// person no longer a member.
    pub(crate) async fn caller(
        &self,
        request: &Request<Bytes>,
        organization: Uuid,
        takes: &[Kind],
    ) -> Result<Caller, Refusal> {
        let claims = self.keys.check(bearer(request)?, Utc::now())?;
        if claims.organization != organization {
            return Err(Refusal::forbidden("The token is for another organization."));
        }
        if !takes.contains(&claims.kind) {
            return Err(Refusal::new(
                403,
                "wrong_kind",
                format!("This route does not take a {:?} token.", claims.kind).to_lowercase(),
            ));
        }
        // A workflow's or a function's token names no person; its source's
        // approval, checked on each write, is what holds it.
        let run = claims.account.starts_with("github:") || claims.account.starts_with("vercel:");
        let role = if claims.kind == Kind::Source && run {
            crate::Role::Member
        } else {
            self.authorizer.still(&claims.account, organization).await?
        };
        Ok(Caller {
            kind: claims.kind,
            organization,
            account: claims.account,
            role,
            signed_in_at: claims.signed_in_at,
            issued_at: claims.issued_at,
            expires_at: claims.expires_at,
            source: claims.source,
        })
    }
}
