//! The service a sign-in is for, and who vouches for it.

use std::path::Path;

use fusion_cortex_engram::shared::{private, Shared};
use fusion_cortex_recall::label::printable;
use fusion_rules::error::{Failure, Outcome};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{is_kept, kept::Credentials, ports, APPROVALS, SERVICE, SIGN_IN};

/// Where an organization's shared memory is, from the config file's `shared`
/// object.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Place {
    /// The page a person decides requests on, in their own session.
    pub approvals: String,
    /// The `cortex` client's id at the platform.
    pub client: Uuid,
    /// The platform's sign-in, which serves `/oauth/authorize`,
    /// `/oauth/token` and `/logout` under it.
    pub issuer: String,
    /// The organization whose memory it is.
    pub organization: Uuid,
    /// The loopback ports `cortex` is registered with.
    #[serde(default = "ports")]
    pub ports: Vec<u16>,
    /// The memory service.
    pub service: String,
}

impl Place {
    /// The place, where both addresses keep a token private on the way.
    ///
    /// # Errors
    ///
    /// [`Failure`] for an address that is not `https` or this computer.
    pub(super) fn checked(&self) -> Outcome<&Self> {
        for (name, address) in [
            ("approvals", &self.approvals),
            ("issuer", &self.issuer),
            ("service", &self.service),
        ] {
            if !private(address) {
                return Err(Failure::input(
                    format!(
                        "the shared {name} {} is not https",
                        crate::render::line(address)
                    ),
                    "a token is never sent in the clear",
                ));
            }
            if !plain(address) {
                return Err(Failure::input(
                    format!(
                        "the shared {name} {} is not an address to build on",
                        crate::render::line(address)
                    ),
                    "it has a space, a `?` or a `#`, or a character no host has",
                ));
            }
        }
        if host(&self.issuer) == host(SIGN_IN) && !is_fusion(&self.service) {
            return Err(Failure::input(
                format!("{} asks for a sign-in to Fusion", printable(&self.service)),
                "a sign-in to Fusion goes to Fusion's own service alone, since it opens Cortex for Teams there",
            )
            .hint(format!("cortex login --service {SERVICE}")));
        }
        if is_fusion(&self.service) && !is_fusions(self) {
            return Err(Failure::input(
                format!(
                    "{} is not where Fusion signs people in",
                    written(&self.issuer)
                ),
                "the config file names Fusion's service beside someone else's sign-in",
            )
            .hint(format!("cortex login --service {SERVICE}")));
        }
        if is_fusions(self) && !same_origin(&self.approvals, APPROVALS) {
            return Err(Failure::input(
                format!(
                    "{} is not where Fusion approves requests to share",
                    written(&self.approvals)
                ),
                "the config file names Fusion's service beside someone else's approval page",
            )
            .hint(format!("cortex login --service {SERVICE}")));
        }
        if self.ports.is_empty() {
            return Err(Failure::input(
                "no port to sign in on",
                "the shared ports list is empty",
            ));
        }
        Ok(self)
    }

    pub(super) fn at(&self, path: &str) -> String {
        format!("{}{path}", written(&self.issuer))
    }

    pub(super) fn holds(&self, kept: &Credentials) -> bool {
        kept.issuer == self.issuer
            && kept.client == self.client
            && kept.organization == self.organization
            && kept.service == self.service
    }
}

/// The host `address` names, as a connection to it would.
pub(super) fn host(address: &str) -> Option<String> {
    let url = reqwest::Url::parse(address).ok()?;
    Some(url.host_str()?.trim_end_matches('.').to_owned())
}

/// Whether two addresses are at one host and port, over one scheme.
fn same_origin(one: &str, other: &str) -> bool {
    let origin = |address| {
        let url = reqwest::Url::parse(address).ok()?;
        Some((
            url.scheme().to_owned(),
            host(address)?,
            url.port_or_known_default(),
        ))
    };
    origin(one).is_some() && origin(one) == origin(other)
}

/// Whether a path can be put after `address` and be under it: it has no
/// query, no fragment and no space, any of which would make the address
/// checked and the one asked two addresses. Nor has its host a character
/// [`landing`] writes in place of another, or a dot at its end, which a
/// server may take for a host it does not know.
pub(super) fn plain(address: &str) -> bool {
    !address.contains(|character: char| character.is_whitespace() || character.is_control())
        && reqwest::Url::parse(address).is_ok_and(|url| {
            url.query().is_none()
                && url.fragment().is_none()
                && !url
                    .host_str()
                    .is_some_and(|host| host.ends_with('.') || host.contains(['~', '(', ')']))
        })
}

/// Whether `service` is Fusion's own, [`SERVICE`].
#[must_use]
pub fn is_fusion(service: &str) -> bool {
    same_origin(service, SERVICE)
}

/// Whether `place` is Fusion's own service at Fusion's own sign-in.
pub(super) fn is_fusions(place: &Place) -> bool {
    is_fusion(&place.service) && written(&place.issuer) == SIGN_IN
}

/// Whether the person may sign in at `place`, which a config file names. The
/// file can come from someone else, and name any service, platform, and
/// approval page, so the service is asked for its own, and `confirm` asks the
/// person about what is not Fusion's, unless they are signed in to it already.
///
/// # Errors
///
/// [`Failure`] where the file is refused, the service says otherwise or does
/// not answer, or the person does not agree.
pub async fn agreed(
    place: &Place,
    data: &Path,
    confirm: impl FnOnce(&str) -> Option<bool>,
) -> Outcome<()> {
    place.checked()?;
    if is_fusions(place) {
        return Ok(());
    }
    let vouched = vouched(place).await?;
    if is_kept(place, data) {
        return Ok(());
    }
    known(
        &place.service,
        (!vouched).then_some(place.issuer.as_str()),
        confirm,
    )
}

/// Whether the service `place` names says itself that people sign in to it at
/// the platform `place` names, and approve at its page. Whoever writes a
/// config file could name a service its reader trusts beside a platform of
/// their own, which would be given the code of a sign-in to that service.
/// `false` where the service answers that it has nothing to say, as one from
/// before it could does. Any other silence is refused: it may be made.
pub(super) async fn vouched(place: &Place) -> Outcome<bool> {
    let service = written(&place.service);
    let door = Shared::door(&service).await.map_err(|error| {
        Failure::input(
            format!("{service} did not say how to sign in to it"),
            crate::render::line(&error.to_string()),
        )
        .hint("run cortex login again in a minute")
    })?;
    let Some(door) = door else {
        return Ok(false);
    };
    let page = written(&door.approvals);
    let approvals = written(&place.approvals);
    let what = if written(&door.issuer) != written(&place.issuer) {
        format!("sign people in at {}", written(&place.issuer))
    } else if door.client != place.client {
        format!("sign people in as the client {}", place.client)
    } else if approvals != page && approvals != format!("{page}/{}", place.organization) {
        format!("take approvals at {approvals}")
    } else {
        return Ok(true);
    };
    Err(Failure::input(
        format!("{service} does not {what}"),
        "the config file says it does, so the file may be someone else's",
    )
    .hint(format!(
        "cortex login --service {service}, which asks the service"
    )))
}

/// Asks through `confirm` before a sign-in at a service that is not Fusion's.
/// Whoever runs it chooses the page the browser opens, and is given the
/// sign-in made there and what the person shares. `platform` is where a
/// config file says to sign in, where the service did not say so itself: it
/// is named too, since it is given the sign-in first.
///
/// # Errors
///
/// [`Failure`] where the person says no, or there is no terminal to ask on.
pub fn known(
    service: &str,
    platform: Option<&str>,
    confirm: impl FnOnce(&str) -> Option<bool>,
) -> Outcome<()> {
    if platform.is_none_or(is_here) && (is_fusion(service) || is_here(service)) {
        return Ok(());
    }
    // Each address as a connection reads it, with its host on a line of its
    // own, so one that only looks like another is seen for what it is.
    let shown = |what: &str, address: &str| {
        format!(
            "\n  {what}: {}\n    {}",
            host(address).unwrap_or_default(),
            written(address)
        )
    };
    let question = match platform {
        Some(platform) => format!(
            "Your config file names a service, and the platform where you sign in to it. The service does \
             not say whether they belong together.{}{}\nWhoever runs the platform can use this \
             sign-in at the service. Do you know who runs both, and trust them?",
            shown("Service", service),
            shown("Platform", platform)
        ),
        None => format!(
            "This service is not Fusion's.{}\nWhoever runs it is given this sign-in and what you \
             share. Do you know who runs it, and trust them?",
            shown("Service", service)
        ),
    };
    let refused = |why: &str| {
        Failure::input("not signed in", why.to_owned())
            .hint(format!("cortex login --service {SERVICE}"))
    };
    match confirm(&question) {
        Some(true) => Ok(()),
        Some(false) => Err(refused("you did not say you trust the service")),
        None => Err(refused(
            "the service is not Fusion's, and there is no terminal to ask you about it on",
        )),
    }
}

/// Whether `service` is on this computer, as one in development is.
#[must_use]
pub fn is_here(service: &str) -> bool {
    matches!(
        host(service).as_deref(),
        Some("localhost" | "127.0.0.1" | "[::1]")
    )
}

/// `address` as a URL is written, so what a service sent holds nothing that
/// would drive a terminal. What does not parse is left for
/// [`Place::checked`] to refuse.
#[must_use]
pub fn written(address: &str) -> String {
    reqwest::Url::parse(address).map_or_else(
        |_| crate::render::line(address),
        |url| url.as_str().trim_end_matches('/').to_owned(),
    )
}
