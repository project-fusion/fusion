//! Signing in to the organization's shared memory: `cortex login`, `cortex
//! logout`, and the service token every shared command starts from.
//!
//! The sign-in is the platform's OAuth flow for a public client, with PKCE:
//! the browser comes back to one of a few fixed ports on this computer, since
//! the platform matches a redirect's port exactly. The platform's tokens are
//! kept in a file only you can read, and each command trades them for the
//! service's own short-lived token. The platform turns a refresh token over on
//! every use, so a refresh takes a file lock and reads the file again inside
//! it: two commands at once refresh once.

mod browser;
mod ended;
mod kept;
mod place;
mod tokens;

use std::{path::Path, time::Duration};

use fusion_cortex_core::Error;
use fusion_cortex_engram::shared::{private, Membership, Shared};
use fusion_cortex_recall::label::printable;
use fusion_rules::error::{Failure, Outcome};
use serde_json::Value;
use uuid::Uuid;

use crate::memory::Copier;

use browser::browse;
pub use browser::open_browser;
use ended::end;
pub use ended::forget;
pub use kept::{cleaned, owed, touched, Owed, Signed};
use kept::{credentials, keep, read, read_loose};
use place::plain;
pub use place::{agreed, known, written, Place};
use tokens::fresh;

/// The loopback ports `cortex` is registered with at the platform, tried in
/// order. A busy port is never traded for another, which the platform would
/// refuse.
pub const PORTS: [u16; 3] = [47_310, 47_311, 47_312];

/// How long `login` waits for the browser.
const WAIT: Duration = Duration::from_secs(300);

/// The service `cortex login` signs in to where the config file names none:
/// Fusion's own.
pub const SERVICE: &str = "https://memory.fusion.dev";

/// Fusion's own sign-in. One made there opens Fusion's team memory whichever
/// service it is handed to, so [`Place::checked`] refuses its host for any but
/// [`SERVICE`], and [`landing`] keeps a code made there from any other
/// platform.
const SIGN_IN: &str = "https://qgpzruhhtbxkoowtonzd.supabase.co/auth/v1";

/// Where a person decides what goes into Fusion's team memory. Its host is
/// held to and its path is not, so the page can move.
const APPROVALS: &str = "https://app.fusion.dev/memory";

/// How long `login` waits for the organization's name, which it can do without.
const NAMED: Duration = Duration::from_secs(5);

/// How close to its end an access token is refreshed.
const MARGIN: chrono::TimeDelta = chrono::TimeDelta::seconds(60);

/// Whether `data` keeps a sign-in for `place`, which its person made.
#[must_use]
pub fn is_kept(place: &Place, data: &Path) -> bool {
    read_loose(data).is_some_and(|kept| place.holds(&kept))
}

fn ports() -> Vec<u16> {
    PORTS.to_vec()
}

/// Signs in at `place`: listens on the first free port, shows the address the
/// browser opens through `show`, waits for the platform to send it back, and
/// keeps the tokens in `data` once the service accepts them.
///
/// # Errors
///
/// [`Failure`] where every port is taken, the sign-in is refused or not made
/// in time, or the service refuses the tokens.
pub async fn login(place: &Place, data: &Path, show: impl FnOnce(&str)) -> Outcome<Signed> {
    let tokens = browse(place, show).await?;
    let access = tokens.access.clone();
    keep(place, tokens, data).await?;
    Ok(Signed {
        organization: place.organization,
        name: name_of(place, &access).await,
        service: place.service.clone(),
        config: None,
    })
}

/// The name of the organization `place` names, as the service lists it for the
/// person `access` signed in, or `None` where it does not say in time: they
/// are signed in all the same.
async fn name_of(place: &Place, access: &str) -> Option<String> {
    let listed = Shared::memberships(place.service.as_str(), access);
    tokio::time::timeout(NAMED, listed)
        .await
        .ok()?
        .ok()?
        .iter()
        .find(|one| one.id == place.organization)
        .map(|one| printable(&one.name))
        .filter(|name| !name.trim().is_empty())
}

/// Signs in to the service at `service` with nothing configured: asks the
/// service how, signs in, and takes the organization `wanted` names by its id
/// or its name, the only one there is, or the one `choose` picks. Returns the
/// place to keep in the config file.
///
/// **The service named is the one that gets the sign-in.** It says which
/// platform to sign in at, so the caller names it to the person first.
///
/// # Errors
///
/// [`Failure`] as [`login`], and where the service does not say how to sign
/// in, or no organization is chosen. A sign-in that ends without one is ended
/// at the platform too.
pub async fn set_up(
    service: &str,
    wanted: Option<&str>,
    data: &Path,
    show: impl FnOnce(&str),
    choose: impl FnOnce(&[Membership]) -> Outcome<usize>,
) -> Outcome<(Place, Signed)> {
    let service = service.trim().trim_end_matches('/');
    if !private(service) {
        return Err(Failure::input(
            format!("the service {} is not https", crate::render::line(service)),
            "a token is never sent in the clear",
        ));
    }
    if !plain(service) {
        return Err(Failure::input(
            format!(
                "{} is not an address to build on",
                crate::render::line(service)
            ),
            "it has a space, a `?` or a `#`, or a character no host has",
        ));
    }
    let shown = written(service);
    let silent = |why: String| {
        Failure::input(format!("{shown} does not say how to sign in"), why)
            .hint("name the service with --service, or write a shared object in the config file")
    };
    let door = Shared::door(service)
        .await
        .map_err(|error| match error {
            Error::Transport(why) => {
                Failure::input(format!("cannot reach {shown}"), crate::render::line(&why))
            }
            other => silent(crate::render::line(&other.to_string())),
        })?
        .ok_or_else(|| {
            silent("it answered 404, as a service from before it could does".to_owned())
        })?;
    let mut place = Place {
        approvals: written(&door.approvals),
        client: door.client,
        issuer: written(&door.issuer),
        organization: Uuid::nil(),
        ports: ports(),
        service: service.to_owned(),
    };
    let tokens = browse(&place, show).await?;
    let chosen = match Shared::memberships(service, &tokens.access).await {
        Ok(listed) => pick(&listed, wanted, choose).map(|at| listed[at].clone()),
        Err(error) => Err(refused_by_service(&error)),
    };
    let chosen = match chosen {
        Ok(chosen) => chosen,
        Err(failure) => {
            end(&credentials(&place, tokens)).await;
            return Err(failure);
        }
    };
    place.organization = chosen.id;
    place.approvals = format!("{}/{}", place.approvals.trim_end_matches('/'), chosen.id);
    keep(&place, tokens, data).await?;
    let signed = Signed {
        organization: chosen.id,
        name: Some(printable(&chosen.name)),
        service: place.service.clone(),
        config: None,
    };
    Ok((place, signed))
}

/// Which of `listed` to sign in to: the one `wanted` names, the only one, or
/// the one `choose` picks.
fn pick(
    listed: &[Membership],
    wanted: Option<&str>,
    choose: impl FnOnce(&[Membership]) -> Outcome<usize>,
) -> Outcome<usize> {
    if listed.is_empty() {
        return Err(Failure::input(
            "no organization to sign in to",
            "your account belongs to no organization with Cortex for Teams",
        )
        .hint("ask an owner or admin of an organization that has it to add you"));
    }
    let Some(wanted) = wanted.map(str::trim) else {
        return if listed.len() == 1 {
            Ok(0)
        } else {
            choose(listed)
        };
    };
    // An id names one organization. A name is its owner's to choose, so two
    // can share one, and then only the id tells them apart.
    if let Some(at) = listed
        .iter()
        .position(|one| one.id.to_string().eq_ignore_ascii_case(wanted))
    {
        return Ok(at);
    }
    let named: Vec<usize> = (0..listed.len())
        .filter(|&at| listed[at].name.trim().to_lowercase() == wanted.to_lowercase())
        .collect();
    match named.as_slice() {
        [at] => Ok(*at),
        [] => Err(Failure::input(
            format!("no organization of yours is named {}", printable(wanted)),
            "it does not have Cortex for Teams, or you are not a member of it",
        )
        .choices(listed.iter().map(described).collect())),
        _ => Err(Failure::input(
            format!(
                "{} of your organizations are named {}",
                named.len(),
                printable(wanted)
            ),
            "name one by its id",
        )
        .choices(named.iter().map(|&at| described(&listed[at])).collect())),
    }
}

/// An organization as a person chooses it: its name, then its id, which no
/// name can imitate.
#[must_use]
pub fn described(one: &Membership) -> String {
    let name: String = printable(&one.name)
        .chars()
        .map(|character| {
            if character.is_whitespace() {
                ' '
            } else {
                character
            }
        })
        .take(80)
        .collect();
    format!("{name} ({})", one.id)
}

/// The organization's memory at `place`, with a fresh service token from the
/// kept sign-in, refreshed first where it is about to end.
///
/// # Errors
///
/// [`Failure`] where there is no sign-in for `place`, the platform refuses
/// the refresh, or the service refuses the sign-in.
pub async fn shared(place: &Place, data: &Path) -> Outcome<Shared> {
    place.checked()?;
    let access = fresh(place, data).await?;
    Shared::exchange(&place.service, &access, place.organization)
        .await
        .map_err(|error| refused_by_service(&error))
}

/// Asks `place`'s owners and admins to approve the source `source`, written
/// with this sign-in, into `scopes` with `kinds`. Returns the request.
///
/// # Errors
///
/// [`Failure`] where there is no sign-in for `place`, or the service refuses
/// the request: a source approved already, another request waiting, or a
/// person who is not an owner or admin.
pub async fn ask_source(
    place: &Place,
    data: &Path,
    source: &str,
    scopes: &[String],
    kinds: &[String],
) -> Outcome<Value> {
    place.checked()?;
    let access = fresh(place, data).await?;
    Shared::ask_source(
        &place.service,
        &access,
        place.organization,
        source,
        scopes,
        kinds,
    )
    .await
    .map_err(|error| match error {
        Error::Conflict(said) => Failure::input(
            "the service did not take the request",
            crate::render::line(&said),
        ),
        other => refused_by_service(&other),
    })
}

/// Who copies shared facts into this computer's traces for `place`: its
/// organization, and the kept sign-in.
///
/// # Errors
///
/// [`Failure`] where there is no sign-in for `place`.
pub fn copier(place: &Place, data: &Path) -> Outcome<Copier> {
    let kept = read(data)?
        .filter(|kept| place.holds(kept))
        .ok_or_else(not_signed_in)?;
    Ok(Copier {
        organization: kept.organization,
        sign_in: kept.sign_in,
    })
}

fn not_signed_in() -> Failure {
    Failure::input(
        "not signed in",
        "there is no sign-in to your organization in Cortex for Teams",
    )
    .hint("cortex login")
}

fn refused_by_service(error: &Error) -> Failure {
    match error {
        Error::Status { status: 401, .. } => Failure::input(
            "Cortex for Teams refused the sign-in",
            "it is not a member's, or it has ended",
        )
        .hint("cortex login"),
        Error::Transport(why) => {
            Failure::input("cannot reach Cortex for Teams", crate::render::line(why))
        }
        other => Failure::input(
            "Cortex for Teams refused",
            crate::render::line(&other.to_string()),
        ),
    }
}

fn cannot(path: &Path, error: &std::io::Error) -> Failure {
    Failure::input(
        format!("cannot write {}", path.display()),
        error.to_string().to_lowercase(),
    )
}

#[cfg(test)]
mod tests;
