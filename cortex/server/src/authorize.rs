//! Who is asking, as the host's [`Authorizer`] says.

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use uuid::Uuid;

/// A member's role in their organization, as the platform keeps it.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Role {
    Owner,
    Admin,
    Member,
}

impl Role {
    /// Whether the role decides for the organization: resolves a contest,
    /// forgets by author, reads usage.
    #[must_use]
    pub fn decides(self) -> bool {
        matches!(self, Self::Owner | Self::Admin)
    }
}

/// A person signed in to the platform, as a member of one organization.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Member {
    /// The platform's id for the account, which the service writes as an
    /// episode's author (`account:<id>`).
    pub account: String,
    pub organization: Uuid,
    pub role: Role,
    /// When the person last signed in for real, not when a token was
    /// refreshed: a confirmation needs a recent one.
    pub signed_in_at: DateTime<Utc>,
}

/// What the service needs to know of an organization.
#[derive(Clone, Debug, PartialEq)]
pub struct Organization {
    pub id: Uuid,
    /// The one embedding model the organization's facts are embedded with,
    /// pinned in the platform's installation settings. `None` until an owner
    /// picks one, and then facts are kept without vectors.
    pub embedding_model: Option<String>,
    /// The most current facts the organization may keep.
    pub facts: usize,
}

/// Why a request is refused, as an HTTP status, a stable code a client may
/// match, and a sentence a person may read.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Refusal {
    pub status: u16,
    pub code: &'static str,
    pub message: String,
}

impl Refusal {
    #[must_use]
    pub fn new(status: u16, code: &'static str, message: impl Into<String>) -> Self {
        Self {
            status,
            code,
            message: message.into(),
        }
    }

    /// `401 signed_out`: no proof of who is asking, or one that does not hold.
    #[must_use]
    pub fn signed_out(message: impl Into<String>) -> Self {
        Self::new(401, "signed_out", message)
    }

    /// `403 forbidden`: the caller may not do this here.
    #[must_use]
    pub fn forbidden(message: impl Into<String>) -> Self {
        Self::new(403, "forbidden", message)
    }

    /// `404 not_found`.
    #[must_use]
    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new(404, "not_found", message)
    }

    /// `503 unavailable`: the authorizer or the database cannot answer now.
    #[must_use]
    pub fn unavailable(message: impl Into<String>) -> Self {
        Self::new(503, "unavailable", message)
    }
}

/// The host's word on who is asking and what their organization holds.
///
/// **Every answer is fresh or refused.** An authorizer that caches membership
/// keeps an answer at most a minute, and when it cannot ask its source it
/// refuses ([`Refusal::unavailable`]) rather than guess.
#[async_trait]
pub trait Authorizer: Send + Sync {
    /// The member a platform sign-in token proves, in `organization`: a token
    /// the platform issued to a Cortex client, such as `cortex login`.
    ///
    /// # Errors
    ///
    /// A [`Refusal`]: `signed_out` for a token that does not hold, `forbidden`
    /// for a person who is not a member of `organization`.
    async fn member(&self, token: &str, organization: Uuid) -> Result<Member, Refusal>;

    /// The member a person's own session token proves, in `organization`:
    /// the token a page's server holds for the person, never one issued to
    /// another client. A view token, which reads and approves, is minted
    /// only from this.
    ///
    /// # Errors
    ///
    /// A [`Refusal`]: `signed_out` for a token that does not hold or that was
    /// issued to a client, `forbidden` for one who is not a member.
    async fn viewer(&self, token: &str, organization: Uuid) -> Result<Member, Refusal>;

    /// Whether `account` is still a member of `organization`, and in which
    /// role: asked again on every request the service's own token carries.
    ///
    /// # Errors
    ///
    /// A [`Refusal`]: `forbidden` for one who is not a member.
    async fn still(&self, account: &str, organization: Uuid) -> Result<Role, Refusal>;

    /// The organization's settings.
    ///
    /// # Errors
    ///
    /// A [`Refusal`]: `not_found` for an organization without hosted memory.
    async fn organization(&self, organization: Uuid) -> Result<Organization, Refusal>;
}
