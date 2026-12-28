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
    /// When the person last signed in for real: for a client's sign-in, the
    /// time of the platform's `amr` entry the authorization code was
    /// exchanged with, which the platform's consent screen keeps within
    /// [`CONFIRM_WITHIN`] of a password or a provider's sign-in; for a
    /// person's own session, its `amr` time. Never a token's `iat`, which a
    /// refresh moves. A confirmation needs one within [`CONFIRM_WITHIN`].
    pub signed_in_at: DateTime<Utc>,
    /// The platform's id of the client the sign-in token was issued to
    /// (`client_id`), or `None` for a person's own session. The service
    /// itself checks it: only the sign-in of the Cortex client, or of one the
    /// host named with [`Server::also_from`](crate::Server::also_from),
    /// becomes a member token, and only a session with no client a view token.
    pub client: Option<String>,
}

/// How recent a real sign-in a confirmation needs: confirming raises a fact
/// for the whole organization.
pub const CONFIRM_WITHIN: chrono::Duration = chrono::Duration::minutes(10);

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

/// An organization with hosted memory a person belongs to, as a sign-in
/// that has not chosen one yet is told of it.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Membership {
    pub id: Uuid,
    /// The organization's name, which its owner wrote.
    pub name: String,
    pub role: Role,
}

/// Every organization a platform sign-in may choose, and the client the
/// sign-in was issued to, which the service itself checks as it checks
/// [`Member::client`].
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Memberships {
    pub client: Option<String>,
    pub organizations: Vec<Membership>,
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

/// A GitHub Actions run, as its verified OIDC token names it.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Workflow {
    /// `repository_id`: the repository's number, which a rename keeps.
    pub repository: String,
    /// `job_workflow_ref`: the workflow file and the ref it ran from, such
    /// as `owner/repo/.github/workflows/feed.yml@refs/heads/main`.
    pub workflow_ref: String,
    /// `event_name`: what started the run, such as `schedule`.
    pub event: String,
    /// `environment`: the GitHub environment the job ran in, if any.
    pub environment: Option<String>,
    /// `ref`: the ref the run itself ran on, such as `refs/heads/main`.
    pub git_ref: String,
    /// `workflow_ref`: the workflow the run started from, which is
    /// `workflow_ref` itself unless another workflow called this one.
    pub caller_ref: String,
    /// `job_workflow_sha`: the commit the workflow file was read at.
    pub commit: String,
}

/// A Vercel deployment's function, as its verified OIDC token names it.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VercelRun {
    /// `owner_id`: the team's id, such as `team_…`, which a rename keeps.
    pub team: String,
    /// `project_id`: the project's id, such as `prj_…`.
    pub project: String,
    /// `environment`: `production`, `preview` or `development`. Only
    /// `production` runs code from the main branch alone.
    pub environment: String,
    /// `owner`: the team's slug, which a person reads; a rename changes it,
    /// so nothing is pinned to it.
    pub team_name: Option<String>,
    /// `project`: the project's name, read as `team_name` is.
    pub project_name: Option<String>,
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

    /// The organizations with hosted memory the person a platform sign-in
    /// token proves is a member of now, and no other: what `cortex login`
    /// offers to choose from. A host that cannot list them refuses, and a
    /// person then names their organization themselves.
    ///
    /// # Errors
    ///
    /// A [`Refusal`]: `signed_out` for a token that does not hold.
    async fn memberships(&self, token: &str) -> Result<Memberships, Refusal> {
        let _ = token;
        Err(Refusal::not_found(
            "This service does not list your organizations.",
        ))
    }

    /// Whether `account` is still a member of `organization`, and in which
    /// role: asked again on every request the service's own token carries.
    ///
    /// # Errors
    ///
    /// A [`Refusal`]: `forbidden` for one who is not a member.
    async fn still(&self, account: &str, organization: Uuid) -> Result<Role, Refusal>;

    /// The GitHub Actions run an OIDC token proves, with its signature,
    /// issuer, audience and dates checked by the host, which fetches
    /// GitHub's keys. The service itself checks the run against what a
    /// source's approval pins. A host that verifies no such token refuses.
    ///
    /// # Errors
    ///
    /// A [`Refusal`]: `signed_out` for a token that does not hold.
    async fn workflow(&self, token: &str) -> Result<Workflow, Refusal> {
        let _ = token;
        Err(Refusal::signed_out(
            "This service verifies no GitHub Actions sign-in.",
        ))
    }

    /// The Vercel function an OIDC token proves, with its signature,
    /// issuer, audience and dates checked by the host, which fetches the
    /// team's keys. The service itself checks the function against what a
    /// source's approval pins. A host that verifies no such token refuses.
    ///
    /// # Errors
    ///
    /// A [`Refusal`]: `signed_out` for a token that does not hold.
    async fn vercel(&self, token: &str) -> Result<VercelRun, Refusal> {
        let _ = token;
        Err(Refusal::signed_out(
            "This service verifies no Vercel sign-in.",
        ))
    }

    /// The organization's settings.
    ///
    /// # Errors
    ///
    /// A [`Refusal`]: `not_found` for an organization without hosted memory.
    async fn organization(&self, organization: Uuid) -> Result<Organization, Refusal>;
}
