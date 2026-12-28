//! Signing in: a platform's or a run's token exchanged for one of the service's.

use chrono::Utc;
use hyper::{body::Bytes, Request, Response, StatusCode};
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;

use super::{
    answer,
    caller::{bearer, plain_account},
    Body, Boxed, Server,
};
use crate::{
    tokens::{Claims, Kind, LIFETIME, SKEW},
    Refusal,
};

/// The most of the [`WORKING`] places held by requests with another service's
/// sign-in: one exchanged for a token, or an ask for a source. Nobody is
/// known yet, so they count against no organization, and a flood of them
/// leaves the rest of the places to people signed in. More than
/// [`crate::REQUESTS_EACH`], so one address that waits for its answers never
/// holds them all.
pub(super) const SIGNING_IN: usize = 128;

/// What `POST /v1/token`, `POST /v1/view-token` and `POST /v1/source-token`
/// read: the organization the token is for, and for a source token, the
/// source it writes.
#[derive(Deserialize)]
struct Exchange {
    organization: Uuid,
    #[serde(default)]
    source: Option<String>,
    /// `github` for a GitHub Actions run's OIDC token, or `vercel` for a
    /// Vercel function's, in place of a person's sign-in.
    #[serde(default)]
    via: Option<String>,
    /// From a GitHub run: its workflow file's own git blob hash, which the
    /// run reports itself. Recorded and flagged when it changes; never
    /// trusted.
    #[serde(default)]
    workflow_hash: Option<String>,
}

impl Server {
    /// `GET /v1/sign-in`: how the Cortex client signs in to this service,
    /// and where a person approves. It names nothing secret and nothing of
    /// any organization, so it takes no token.
    pub(super) fn sign_in(&self) -> Result<Response<Body>, Refusal> {
        let door = self
            .door
            .as_ref()
            .ok_or_else(|| Refusal::not_found("This service does not say how to sign in to it."))?;
        Ok(answer(
            StatusCode::OK,
            json!({
                "approvals": door.approvals,
                "client": self.client,
                "issuer": door.issuer,
            }),
        ))
    }

    /// `GET /v1/organizations`: the organizations with hosted memory the
    /// person belongs to, for a platform sign-in of the Cortex client or one
    /// the host named beside it, which has no service token until one is
    /// chosen. Any other client's sign-in is refused, as [`Server::exchange`] refuses it, so no other application
    /// a person signed in to learns where they belong.
    pub(super) async fn organizations(
        &self,
        request: &Request<Bytes>,
    ) -> Result<Response<Body>, Refusal> {
        let held = self.authorizer.memberships(bearer(request)?).await?;
        if !self.takes(held.client.as_deref()) {
            return Err(Refusal::signed_out(
                "Only the Cortex client's sign-in lists your organizations.",
            ));
        }
        let organizations: Vec<Value> = held
            .organizations
            .iter()
            .map(|one| {
                json!({
                    "id": one.id,
                    "name": one.name,
                    "role": match one.role {
                        crate::Role::Owner => "owner",
                        crate::Role::Admin => "admin",
                        crate::Role::Member => "member",
                    },
                })
            })
            .collect();
        Ok(answer(
            StatusCode::OK,
            json!({ "organizations": organizations }),
        ))
    }

    /// [`Server::exchange`], laid out by itself, as [`Server::boxed`] is, in
    /// one of the [`SIGNING_IN`] places: refused at once where none is free,
    /// as one that waited would hold a place everyone shares.
    pub(super) fn exchanged<'a>(
        &'a self,
        request: &'a Request<Bytes>,
        kind: Kind,
    ) -> Boxed<'a, Result<Response<Body>, Refusal>> {
        Box::pin(async move {
            let Ok(_place) = self.signing_in.try_acquire() else {
                return Err(Refusal::unavailable(
                    "Too many people are signing in at once. Try again in a moment.",
                ));
            };
            self.exchange(request, kind).await
        })
    }

    /// `POST /v1/token` and `POST /v1/view-token`: a platform sign-in, in
    /// the `Authorization` header, exchanged for the service's own token for
    /// one organization.
    ///
    /// The service checks the platform token's client itself, whatever the
    /// authorizer answers: a member token comes only from the sign-in of the
    /// Cortex client or one the host named with [`Server::also_from`], a
    /// source token only from the Cortex client's, and a view token only from a person's own session, which
    /// names no client.
    async fn exchange(
        &self,
        request: &Request<Bytes>,
        kind: Kind,
    ) -> Result<Response<Body>, Refusal> {
        let token = bearer(request)?;
        let wanted: Exchange = serde_json::from_slice(request.body()).map_err(|_| {
            Refusal::new(
                400,
                "bad_request",
                "Name the organization the token is for.",
            )
        })?;
        if kind == Kind::Source && wanted.via.as_deref() == Some("github") {
            return self.workflow_exchange(token, &wanted).await;
        }
        if kind == Kind::Source && wanted.via.as_deref() == Some("vercel") {
            return self.vercel_exchange(token, &wanted).await;
        }
        // One answer for an organization that does not exist and one the
        // person is not in, so a signed-in person cannot probe for ids.
        let hidden = |refusal: Refusal| match refusal.code {
            "not_found" | "forbidden" => {
                Refusal::forbidden("No such organization, or you are not a member of it.")
            }
            _ => refusal,
        };
        let member = match kind {
            Kind::Member | Kind::Source => self.authorizer.member(token, wanted.organization).await,
            Kind::View => self.authorizer.viewer(token, wanted.organization).await,
        }
        .map_err(hidden)?;
        let client_holds = match kind {
            Kind::Member => self.takes(member.client.as_deref()),
            Kind::Source => member.client.as_deref() == Some(self.client.as_str()),
            Kind::View => member.client.is_none(),
        };
        if !client_holds {
            return Err(Refusal::signed_out(match kind {
                Kind::Member => "Only the Cortex client's sign-in makes a member token.",
                Kind::Source => "Only the Cortex client's sign-in makes a source token.",
                Kind::View => "Only a person's own session makes a view token.",
            }));
        }
        let source = match kind {
            Kind::Source => Some(
                self.source_writer(&member, wanted.source.as_deref())
                    .await?,
            ),
            Kind::Member | Kind::View => None,
        };
        if member.organization != wanted.organization {
            return Err(Refusal::forbidden(
                "The sign-in is for another organization.",
            ));
        }
        if !plain_account(&member.account) {
            return Err(Refusal::new(
                502,
                "bad_platform",
                "The platform named an account Cortex cannot write.",
            ));
        }
        let now = Utc::now();
        if member.signed_in_at > now + SKEW {
            return Err(Refusal::signed_out(
                "The sign-in time is in the future: sign in again.",
            ));
        }
        let claims = Claims {
            kind,
            organization: member.organization,
            account: member.account,
            signed_in_at: member.signed_in_at,
            issued_at: now,
            expires_at: now + LIFETIME,
            source,
        };
        Ok(answer(
            StatusCode::OK,
            json!({
                "token": self.keys.sign(&claims),
                "kind": claims.kind,
                "organization": claims.organization,
                "account": claims.account,
                "expires_at": claims.expires_at,
            }),
        ))
    }

    /// `POST /v1/source-token` from a GitHub Actions run: its OIDC token,
    /// verified by the host, for a source whose approval pins this run.
    async fn workflow_exchange(
        &self,
        token: &str,
        wanted: &Exchange,
    ) -> Result<Response<Body>, Refusal> {
        let run = self.authorizer.workflow(token).await?;
        let Some(name) = wanted
            .source
            .as_deref()
            .filter(|name| crate::sources::plain_name(name))
        else {
            return Err(Refusal::new(
                400,
                "bad_request",
                "Name the source the token writes.",
            ));
        };
        // One answer for every way it fails, so a run cannot probe sources.
        let refused = || Refusal::forbidden("No source here is approved for this run.");
        let (held, grant) = self
            .approved(wanted.organization, name)
            .await
            .map_err(|refusal| unless_unavailable(&refusal, refused))?;
        if grant.paused || !crate::sources::pinned(&grant, &run) {
            return Err(refused());
        }
        let hash = wanted.workflow_hash.as_deref().filter(|hash| {
            (7..=64).contains(&hash.len()) && hash.bytes().all(|byte| byte.is_ascii_hexdigit())
        });
        let saw = crate::sources::saw_run(&held, &grant.name, &run.commit, hash);
        crate::logged::doing(wanted.organization, "SourceToken", saw)
            .await
            .map_err(|refusal| unless_unavailable(&refusal, refused))?;
        let now = Utc::now();
        let claims = Claims {
            kind: Kind::Source,
            organization: wanted.organization,
            account: format!("github:{}", run.repository),
            signed_in_at: now,
            issued_at: now,
            expires_at: now + LIFETIME,
            source: Some(grant.name),
        };
        Ok(answer(
            StatusCode::OK,
            json!({
                "token": self.keys.sign(&claims),
                "kind": claims.kind,
                "organization": claims.organization,
                "expires_at": claims.expires_at,
            }),
        ))
    }

    /// `POST /v1/source-token` from a Vercel function: its OIDC token,
    /// verified by the host, for a source whose approval pins this team,
    /// project and the production environment.
    async fn vercel_exchange(
        &self,
        token: &str,
        wanted: &Exchange,
    ) -> Result<Response<Body>, Refusal> {
        let run = self.authorizer.vercel(token).await?;
        let Some(name) = wanted
            .source
            .as_deref()
            .filter(|name| crate::sources::plain_name(name))
        else {
            return Err(Refusal::new(
                400,
                "bad_request",
                "Name the source the token writes.",
            ));
        };
        // One answer for every way it fails, so a function cannot probe sources.
        let refused = || Refusal::forbidden("No source here is approved for this function.");
        let (_, grant) = self
            .approved(wanted.organization, name)
            .await
            .map_err(|refusal| unless_unavailable(&refusal, refused))?;
        if grant.paused || !crate::sources::pinned_vercel(&grant, &run) {
            return Err(refused());
        }
        let now = Utc::now();
        let claims = Claims {
            kind: Kind::Source,
            organization: wanted.organization,
            account: format!("vercel:{}", run.project),
            signed_in_at: now,
            issued_at: now,
            expires_at: now + LIFETIME,
            source: Some(grant.name),
        };
        Ok(answer(
            StatusCode::OK,
            json!({
                "token": self.keys.sign(&claims),
                "kind": claims.kind,
                "organization": claims.organization,
                "expires_at": claims.expires_at,
            }),
        ))
    }

    /// What a run asking for a source would pin, from its own verified
    /// token, never the body: a GitHub run's repository, workflow file and
    /// environment, or a Vercel function's team, project and production
    /// environment. Returns who asks.
    async fn run_asking(
        &self,
        via: &str,
        token: &str,
        approval: &mut crate::sources::Approval,
    ) -> Result<(String, String), Refusal> {
        use crate::sources::{self, Writer};
        if via == "github" {
            let run = self.authorizer.workflow(token).await?;
            // The run a grant would pin, so approving the request lets
            // the same run sign in: its file run from main on main, not
            // called from another workflow, in an environment, started
            // by an event no one else's input starts.
            let workflow = run
                .workflow_ref
                .strip_suffix("@refs/heads/main")
                .filter(|_| {
                    run.git_ref == "refs/heads/main"
                        && run.caller_ref == run.workflow_ref
                        && sources::EVENTS.contains(&run.event.as_str())
                });
            let (Some(workflow), Some(environment)) = (workflow, run.environment.clone()) else {
                return Err(Refusal::forbidden(
                        "A request comes only from a workflow run on main, in an environment, started by a schedule, a push or a person.",
                    ));
            };
            approval.writer = Writer::Github;
            approval.repository = Some(run.repository.clone());
            approval.workflow = Some(workflow.to_owned());
            // The owner and repository, in words, from the file's path.
            let from = workflow
                .splitn(3, '/')
                .take(2)
                .collect::<Vec<_>>()
                .join("/");
            approval.environment = Some(environment);
            Ok((format!("github:{}", run.repository), from))
        } else {
            let run = self.authorizer.vercel(token).await?;
            if run.environment != sources::VERCEL_ENVIRONMENT {
                return Err(Refusal::forbidden(
                    "A request comes only from a production deployment.",
                ));
            }
            approval.writer = Writer::Vercel;
            approval.repository = Some(run.team.clone());
            approval.workflow = Some(run.project.clone());
            approval.environment = Some(run.environment.clone());
            let from = format!(
                "{}/{}",
                run.team_name.as_deref().unwrap_or(&run.team),
                run.project_name.as_deref().unwrap_or(&run.project)
            );
            Ok((format!("vercel:{}", run.project), from))
        }
    }

    /// `POST /v1/source-requests`: a source's writer asks an owner or admin
    /// to approve it, signed by itself. A GitHub run's OIDC token (`via:
    /// "github"`) gives the repository, the workflow file and the environment
    /// the approval would pin, and a Vercel function's (`via: "vercel"`) its
    /// team, project and production environment, read from the token's
    /// claims and never from the body; an owner's or admin's Cortex sign-in asks for a source its
    /// writer signs in to with that sign-in, and pins nothing. A person is
    /// answered `201` for a new request, `200` for the same request asked
    /// again, or the refusal; a run or function is answered `202` whatever
    /// became of it.
    pub(super) async fn ask_source(
        &self,
        request: &Request<Bytes>,
    ) -> Result<Response<Body>, Refusal> {
        use crate::source_requests::{self, Asked};
        use crate::sources::{self, Approval, Writer};
        let Ok(_place) = self.signing_in.try_acquire() else {
            return Err(Refusal::unavailable(
                "Too many people are asking at once. Try again in a moment.",
            ));
        };
        let token = bearer(request)?;
        let asked: Asked = serde_json::from_slice(request.body()).map_err(|_| {
            Refusal::new(
                400,
                "bad_request",
                "Name the organization, the source, its projects and its kinds, and nothing that says who asks: that comes from the sign-in.",
            )
        })?;
        if !sources::plain_name(&asked.source) {
            return Err(Refusal::new(
                400,
                "bad_request",
                "A source's name is lowercase letters, digits and dashes.",
            ));
        }
        let mut approval = Approval {
            scopes: asked.scopes,
            kinds: asked.kinds,
            writer: Writer::Owner,
            repository: None,
            workflow: None,
            environment: None,
            hourly: asked.hourly,
            daily: asked.daily,
            paused: false,
            acknowledge: false,
        };
        let (asked_by, asked_from) = match asked.via.as_deref() {
            Some(via @ ("github" | "vercel")) => {
                let (by, from) = self.run_asking(via, token, &mut approval).await?;
                (by, Some(from))
            }
            None => (self.owner_asking(token, asked.organization).await?, None),
            Some(_) => {
                return Err(Refusal::new(
                    400,
                    "bad_request",
                    "A request comes from a person's sign-in or, with via github or vercel, a GitHub run or a Vercel function.",
                ))
            }
        };
        sources::checked(&approval)?;
        let organization = asked.organization;
        let asking = async {
            let held = self.held_open(organization).await?;
            source_requests::ask(
                &held,
                &asked.source,
                &approval,
                &asked_by,
                asked_from.as_deref(),
            )
            .await
        };
        // An organization with no hosted memory is not found. Memory that
        // cannot answer now is said to be, so whoever asks asks again.
        let asked = crate::logged::doing(organization, "AskSource", asking)
            .await
            .map_err(|refusal| match refusal.status {
                404 => Refusal::not_found("No hosted memory takes source requests here."),
                500.. => unavailable(),
                _ => refusal,
            });
        // A run is answered the same whatever became of its request, so a
        // run anywhere learns nothing of an organization: whether it exists,
        // which sources it approved, or what waits. The person who asks with
        // their own sign-in is a member, and is told.
        if matches!(approval.writer, Writer::Github | Writer::Vercel) {
            return match asked {
                Ok(_) => Ok(answer(StatusCode::ACCEPTED, json!({ "asked": true }))),
                Err(refusal) if refusal.status < 500 => {
                    Ok(answer(StatusCode::ACCEPTED, json!({ "asked": true })))
                }
                Err(refusal) => Err(refusal),
            };
        }
        let (made, new) = asked?;
        Ok(answer(
            if new {
                StatusCode::CREATED
            } else {
                StatusCode::OK
            },
            json!({ "request": made }),
        ))
    }

    /// Who asks for a source a person's sign-in writes: an owner or admin
    /// of `organization`, through the Cortex client, as `account:<id>`.
    async fn owner_asking(&self, token: &str, organization: Uuid) -> Result<String, Refusal> {
        let member = self
            .authorizer
            .member(token, organization)
            .await
            .map_err(|refusal| match refusal.code {
                "not_found" | "forbidden" => {
                    Refusal::forbidden("No such organization, or you are not a member of it.")
                }
                _ => refusal,
            })?;
        if member.client.as_deref() != Some(self.client.as_str()) {
            return Err(Refusal::signed_out(
                "Only the Cortex client's sign-in asks for a source.",
            ));
        }
        if member.organization != organization {
            return Err(Refusal::forbidden(
                "The sign-in is for another organization.",
            ));
        }
        if !member.role.decides() {
            return Err(Refusal::forbidden(
                "Only an owner or admin asks for a source their sign-in writes.",
            ));
        }
        if !plain_account(&member.account) {
            return Err(Refusal::new(
                502,
                "bad_platform",
                "The platform named an account Cortex cannot write.",
            ));
        }
        Ok(format!("account:{}", member.account))
    }

    /// `organization`'s store, opened, and a handle on the server's own
    /// tables there.
    ///
    /// # Errors
    ///
    /// `404 not_found` for an organization never provisioned, or `503
    /// unavailable` where its store cannot be opened now, once the log says
    /// why.
    async fn held_open(
        &self,
        organization: Uuid,
    ) -> Result<fusion_cortex_core::postgres::Database, Refusal> {
        let failed = |error: fusion_cortex_core::Error| {
            let refusal =
                crate::logged::failed(&error, "The organization's memory could not be read.");
            if refusal.status == 404 {
                refusal
            } else {
                unavailable()
            }
        };
        if let Err(error) = self.stores.store(organization).await {
            // Opened afresh next time.
            self.stores.forget(organization).await;
            return Err(failed(error));
        }
        self.stores.held(organization).map_err(failed)
    }

    /// The approval of `organization`'s source `name`, with a handle on the
    /// tables that hold it.
    ///
    /// # Errors
    ///
    /// `404 not_found` where the organization has no hosted memory or no
    /// such source, or `503 unavailable` where neither can be read now.
    pub(super) async fn approved(
        &self,
        organization: Uuid,
        name: &str,
    ) -> Result<
        (
            fusion_cortex_core::postgres::Database,
            crate::sources::Grant,
        ),
        Refusal,
    > {
        let reading = async {
            let held = self.held_open(organization).await?;
            let grant = crate::sources::grant(&held, name)
                .await
                .map_err(|refusal| {
                    if refusal.status >= 500 {
                        unavailable()
                    } else {
                        refusal
                    }
                })?
                .ok_or_else(|| Refusal::not_found("No such source."))?;
            Ok((held, grant))
        };
        crate::logged::doing(organization, "SourceToken", reading).await
    }
}

/// The answer where a database could not be read: worth asking again, and
/// never one about whether what was asked for is there.
pub(super) fn unavailable() -> Refusal {
    Refusal::unavailable("Team memory cannot answer now: try again in a moment.")
}

/// `refusal` where it says the service could not answer now, else the one
/// answer `otherwise` gives for everything else.
fn unless_unavailable(refusal: &Refusal, otherwise: impl FnOnce() -> Refusal) -> Refusal {
    if refusal.status >= 500 {
        unavailable()
    } else {
        otherwise()
    }
}
