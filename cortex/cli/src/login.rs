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

use std::{
    fmt::{self, Write as _},
    fs::{self, File, OpenOptions},
    io::Write as _,
    path::{Path, PathBuf},
    time::Duration,
};

use aws_lc_rs::{
    digest,
    rand::{SecureRandom as _, SystemRandom},
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use chrono::{DateTime, Utc};
use fusion_cortex_core::Error;
use fusion_cortex_engram::shared::{client, private, Membership, Shared};
use fusion_cortex_recall::label::printable;
use fusion_rules::error::{Failure, Outcome};

use crate::memory::Copier;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::{
    io::{AsyncReadExt as _, AsyncWriteExt as _},
    net::TcpListener,
};
use uuid::Uuid;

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

fn ports() -> Vec<u16> {
    PORTS.to_vec()
}

impl Place {
    /// The place, where both addresses keep a token private on the way.
    ///
    /// # Errors
    ///
    /// [`Failure`] for an address that is not `https` or this computer.
    fn checked(&self) -> Outcome<&Self> {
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
                "a sign-in to Fusion goes to Fusion's own service alone, since it opens your team memory there",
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
                    "{} is not where Fusion's team memory is approved",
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

    fn at(&self, path: &str) -> String {
        format!("{}{path}", written(&self.issuer))
    }

    fn holds(&self, kept: &Credentials) -> bool {
        kept.issuer == self.issuer
            && kept.client == self.client
            && kept.organization == self.organization
            && kept.service == self.service
    }
}

/// The host `address` names, as a connection to it would.
fn host(address: &str) -> Option<String> {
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
fn plain(address: &str) -> bool {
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
fn is_fusions(place: &Place) -> bool {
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
async fn vouched(place: &Place) -> Outcome<bool> {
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

/// The platform's tokens for one place, as the credentials file keeps them.
#[derive(Clone, Deserialize, Serialize)]
struct Credentials {
    access: String,
    client: Uuid,
    expires_at: DateTime<Utc>,
    issuer: String,
    organization: Uuid,
    refresh: String,
    service: String,
    /// This sign-in's own id, made at `cortex login`, which the copies of
    /// shared facts it placed in this computer's traces carry, so signing
    /// out deletes those alone.
    #[serde(default)]
    sign_in: Uuid,
}

impl fmt::Debug for Credentials {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("Credentials")
            .field("expires_at", &self.expires_at)
            .field("issuer", &self.issuer)
            .field("organization", &self.organization)
            .field("service", &self.service)
            .finish_non_exhaustive()
    }
}

/// What `login` reports.
#[derive(Debug, Serialize)]
pub struct Signed {
    pub organization: Uuid,
    /// The organization's name, where the service listed it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    pub service: String,
    /// The config file the organization was written to, where this sign-in
    /// chose it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub config: Option<PathBuf>,
}

/// What `logout` reports.
#[derive(Debug, Serialize)]
pub struct Left {
    /// Whether there was a sign-in to forget.
    pub forgotten: bool,
    /// Whether the platform ended the session too.
    pub ended: bool,
    /// Whether the platform was seen to refuse to renew the sign-in that was
    /// kept here. Where neither this nor `ended` is so, a copy of that
    /// sign-in may still work.
    pub spent: bool,
    /// How many trace nodes held copies of shared facts this sign-in
    /// placed, or were built on them, and were deleted from the store this
    /// command opened.
    pub copies_forgotten: usize,
    /// The stores whose copies could not be deleted, which signing out again
    /// tries again: a file by its path, a database by its host and name.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub owed: Vec<String>,
}

/// The folder the credentials file is kept in, in `data`.
fn folder(data: &Path) -> PathBuf {
    data.join("cortex")
}

/// The sign-in `old` was, where `new` signs in to the same organization,
/// at the same platform, as the same client: signing in again is the same
/// sign-in to the copies it placed.
fn same_sign_in(old: Option<&Credentials>, new: &Credentials) -> Option<Uuid> {
    old.filter(|old| {
        old.organization == new.organization && old.issuer == new.issuer && old.client == new.client
    })
    .map(|old| old.sign_in)
}

/// The sign-ins this computer made, and the stores each copied shared
/// facts into that logout has not cleaned yet.
fn sign_ins_path(data: &Path) -> PathBuf {
    folder(data).join("sign-ins.json")
}

/// A sign-in this computer made, and the stores its copies of shared facts
/// went into that are still owed a cleaning: an entry goes only once none
/// is owed and its sign-in is no longer kept.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct Owed {
    pub organization: Uuid,
    pub sign_in: Uuid,
    #[serde(default)]
    pub stores: Vec<String>,
}

impl Owed {
    #[must_use]
    pub fn copier(&self) -> Copier {
        Copier {
            organization: self.organization,
            sign_in: self.sign_in,
        }
    }
}

/// The sign-ins this computer made, or none where it keeps no list.
pub fn owed(data: &Path) -> Vec<Owed> {
    fs::read_to_string(sign_ins_path(data))
        .ok()
        .and_then(|text| serde_json::from_str::<Vec<Owed>>(&text).ok())
        .unwrap_or_default()
}

fn keep_owed(data: &Path, list: &[Owed]) -> Outcome<()> {
    if list.is_empty() {
        let _ = fs::remove_file(sign_ins_path(data));
        return Ok(());
    }
    let text = serde_json::to_string(list)
        .map_err(|error| Failure::input("cannot keep the sign-in", error.to_string()))?;
    write_private(data, &sign_ins_path(data), &text)
}

/// Adds `copier` to the sign-ins this computer made. The caller holds the
/// lock.
fn remember(data: &Path, copier: Copier) -> Outcome<()> {
    let mut list = owed(data);
    if list.iter().any(|one| one.copier() == copier) {
        return Ok(());
    }
    list.push(Owed {
        organization: copier.organization,
        sign_in: copier.sign_in,
        stores: Vec::new(),
    });
    keep_owed(data, &list)
}

/// Notes that `copier` copies shared facts into the store `store`, before
/// it does, so logout cleans it even where it is not the store logout opens.
///
/// # Errors
///
/// [`Failure`] where the list cannot be kept.
pub async fn touched(data: &Path, copier: Copier, store: &str) -> Outcome<()> {
    let _lock = lock(data).await?;
    let mut list = owed(data);
    match list.iter_mut().find(|one| one.copier() == copier) {
        Some(one) if one.stores.iter().any(|known| known == store) => return Ok(()),
        Some(one) => one.stores.push(store.to_owned()),
        None => list.push(Owed {
            organization: copier.organization,
            sign_in: copier.sign_in,
            stores: vec![store.to_owned()],
        }),
    }
    keep_owed(data, &list)
}

/// Notes the store `store` cleaned of every sign-in's copies, and lets go
/// of each sign-in that is owed nothing more and is no longer kept.
///
/// # Errors
///
/// [`Failure`] where the list cannot be kept.
pub async fn cleaned(data: &Path, store: &str) -> Outcome<()> {
    let _lock = lock(data).await?;
    let current = read_loose(data).map(|kept| kept.sign_in);
    let mut list = owed(data);
    for one in &mut list {
        one.stores.retain(|known| known != store);
    }
    list.retain(|one| !one.stores.is_empty() || Some(one.sign_in) == current);
    keep_owed(data, &list)
}

fn credentials_path(data: &Path) -> PathBuf {
    folder(data).join("credentials.json")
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
            "no team memory to sign in to",
            "your account belongs to no organization with team memory",
        )
        .hint("ask an owner to add you, or add team memory in the organization's settings"));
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
            "it has no team memory, or you are not a member of it",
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

/// The path on this computer a sign-in for `place` comes back to, which names
/// its service: `/callback/memory.fusion.dev` for Fusion's,
/// `/callback/localhost~8080` for one with a port, and
/// `/callback/example.com/memory` for one with a path.
///
/// **So a platform signs people in for its own service alone.** A platform's
/// tokens name no service, so whoever is handed one can use it at the
/// platform's own. A service can name someone else's platform, or a platform
/// of its own whose page sends the browser on to someone else's. Either way
/// the browser would have to come back to a path that names that service,
/// and a platform returns it only to the addresses it has registered. **A
/// platform registers its own service's path and no other.** `/callback`
/// alone names no service, and a version before this one came back to it for
/// every service, so no platform may register it.
///
/// No two services that listen at once have one path: `~`, `(` and `)` stand
/// where an address has `:`, `[` and `]`, and [`plain`] refuses a host that
/// holds them.
fn landing(place: &Place) -> String {
    let named = host(&place.service).unwrap_or_default();
    let url = reqwest::Url::parse(&place.service).ok();
    let port = url
        .as_ref()
        .filter(|url| url.port().is_some() || url.scheme() != "https")
        .and_then(reqwest::Url::port_or_known_default)
        .map_or_else(String::new, |port| format!(":{port}"));
    let under = url
        .as_ref()
        .map_or("", |url| url.path().trim_end_matches('/'));
    let named = format!("{named}{port}")
        .replace(':', "~")
        .replace('[', "(")
        .replace(']', ")");
    format!("/callback/{named}{under}")
}

/// No sign-in came back to `redirect` in time. A platform that does not know
/// that address says so in the browser and sends nothing here, so the address
/// is named: it is what the platform has to register.
fn late(redirect: &str) -> Failure {
    Failure::input(
        "not signed in",
        format!(
            "the browser did not come back to {redirect} within five minutes. Where it shows an \
             error about redirect_uri, the platform has not registered that address"
        ),
    )
    .hint("cortex login")
}

/// The platform's tokens for `place`, from a sign-in in the browser.
async fn browse(place: &Place, show: impl FnOnce(&str)) -> Outcome<Tokens> {
    place.checked()?;
    let (listener, port) = listen(&place.ports).await?;
    let redirect = format!("http://127.0.0.1:{port}{}", landing(place));
    let verifier = random(32)?;
    let state = random(16)?;
    show(&authorize_url(
        place,
        &redirect,
        &challenge(&verifier),
        &state,
    ));
    let code = tokio::time::timeout(WAIT, callback(&listener, &state, place))
        .await
        .map_err(|_| late(&redirect))??;
    drop(listener);
    grant(
        &place.issuer,
        &[
            ("grant_type", "authorization_code"),
            ("code", &code),
            ("redirect_uri", &redirect),
            ("client_id", &place.client.to_string()),
            ("code_verifier", &verifier),
        ],
    )
    .await
}

/// `tokens` as the sign-in for `place`, a new one.
fn credentials(place: &Place, tokens: Tokens) -> Credentials {
    Credentials {
        access: tokens.access,
        client: place.client,
        expires_at: tokens.expires_at,
        issuer: place.issuer.clone(),
        organization: place.organization,
        refresh: tokens.refresh,
        service: place.service.clone(),
        sign_in: Uuid::new_v4(),
    }
}

/// Keeps `tokens` as the sign-in for `place` in `data`, once its service
/// accepts them, and ends the sign-in they replace. Tokens the service
/// refuses are ended at the platform, since nothing here keeps them.
async fn keep(place: &Place, tokens: Tokens, data: &Path) -> Outcome<()> {
    let mut kept = credentials(place, tokens);
    if let Err(error) = Shared::exchange(&place.service, &kept.access, place.organization).await {
        end(&kept).await;
        return Err(refused_by_service(&error));
    }
    let lock = lock(data).await?;
    let old = read_loose(data);
    // Signing in again to the same organization is the same sign-in to the
    // copies it placed, so logout still finds them.
    if let Some(sign_in) = same_sign_in(old.as_ref(), &kept) {
        kept.sign_in = sign_in;
    }
    write(data, &kept)?;
    remember(
        data,
        Copier {
            organization: kept.organization,
            sign_in: kept.sign_in,
        },
    )?;
    drop(lock);
    // A sign-in this replaced would live on at the platform, unrevoked. It
    // is ended once the new one is kept, and outside the lock, which other
    // commands wait on. It is renewed twice and not presented again,
    // unlike at logout, since that takes 11 seconds and a login promises nothing
    // about the old session. A copy one renewal ahead may live on.
    if let Some(old) = old.filter(|old| old.refresh != kept.refresh) {
        end(&old).await;
    }
    Ok(())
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

/// The kept access token for `place`, refreshed under the lock where it ends
/// within a minute.
async fn fresh(place: &Place, data: &Path) -> Outcome<String> {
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

fn refreshing(kept: &Credentials) -> [(&'static str, String); 3] {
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

/// How long the platform still renews a refresh token that was used, and a
/// second more: Supabase's reuse interval, 10 seconds unless set.
const GRACE: Duration = if cfg!(test) {
    Duration::from_millis(10)
} else {
    Duration::from_secs(11)
};

/// What became of a sign-in's session at its platform.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Ending {
    /// The platform ended it.
    Ended,
    /// The platform refused to renew it.
    Spent,
    /// It was renewed past the sign-in kept here, which the platform refuses
    /// once [`GRACE`] has passed. [`spent`] sees that it does.
    Behind,
    /// It may still be renewed.
    Open,
}

/// Ends `kept`'s session at its platform, refreshing first where its access
/// token has ended, since the platform takes only a live one.
///
/// **Supabase lets no app end its own session** (its Auth service from
/// v2.198.0, seen on v2.199.0): `/logout` answers an app's token with a 403,
/// and nothing that does take one ends the session. So the session is renewed
/// twice and what comes back is thrown away, which leaves the refresh token
/// kept here two behind the newest. One behind would not do: Supabase takes
/// that for an answer the app never received, and renews it.
async fn end(kept: &Credentials) -> Ending {
    if !private(&kept.issuer) {
        return Ending::Open;
    }
    let mut newest = kept.clone();
    let mut renewed = 0;
    if newest.expires_at - Utc::now() <= MARGIN {
        if let Some(ending) = renew(&mut newest).await {
            return ending;
        }
        renewed += 1;
    }
    let ended = client()
        .post(format!("{}/logout?scope=local", written(&kept.issuer)))
        .bearer_auth(&newest.access)
        .send()
        .await
        .is_ok_and(|response| response.status().is_success());
    if ended {
        return Ending::Ended;
    }
    while renewed < 2 {
        if let Some(ending) = renew(&mut newest).await {
            return ending;
        }
        renewed += 1;
    }
    Ending::Behind
}

/// Presents `kept`'s refresh token once more, [`GRACE`] after [`end`] renewed
/// past it. Supabase takes that for a stolen token and ends what it can: the
/// whole session, or with its older refresh tokens every one of the session's
/// that is still good, so a copy renewed before the sign-out ends too. Those
/// older ones still renew for a few seconds after.
///
/// **The token presented is the one kept here, never the newest**, which the
/// platform would renew. An answer that renews it says the session is open.
async fn spent(mut kept: Credentials) -> Ending {
    tokio::time::sleep(GRACE).await;
    renew(&mut kept).await.unwrap_or(Ending::Open)
}

/// Renews `kept` at its platform, in memory alone, or what became of the
/// session where it was not renewed.
async fn renew(kept: &mut Credentials) -> Option<Ending> {
    let form = refreshing(kept);
    let form: Vec<(&str, &str)> = form
        .iter()
        .map(|(name, value)| (*name, value.as_str()))
        .collect();
    match ask(&kept.issuer, &form).await {
        Ok(tokens) => {
            kept.access = tokens.access;
            kept.expires_at = tokens.expires_at;
            kept.refresh = tokens.refresh;
            None
        }
        Err(Unanswered { spent: true, .. }) => Some(Ending::Spent),
        Err(_) => Some(Ending::Open),
    }
}

/// A sign-in this computer no longer holds, whose session may live on.
pub struct Forgotten {
    was: bool,
    kept: Option<Credentials>,
}

/// Forgets the kept sign-in, whatever state its file is in. Its session is
/// ended after, by [`Forgotten::end`], so that stopping that wait leaves
/// nobody signed in here.
///
/// # Errors
///
/// [`Failure`] where the credentials file cannot be removed.
pub async fn forget(data: &Path) -> Outcome<Forgotten> {
    // Signing out goes ahead without the lock where it cannot be had: a
    // sign-in is forgotten whatever else holds it.
    let _lock = lock(data).await.ok();
    let path = credentials_path(data);
    let was = path.exists();
    let kept = read_loose(data);
    if was {
        fs::remove_file(&path).map_err(|error| cannot(&path, &error))?;
    }
    // What a write that stopped midway left.
    if let Ok(entries) = fs::read_dir(folder(data)) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if name.starts_with("credentials.") && name.ends_with(".tmp") {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
    // The list stays: a sign-in goes from it only once every store it
    // copied into is cleaned, which the command that signs out does next.
    Ok(Forgotten { was, kept })
}

impl Forgotten {
    /// Asks the platform to end the session, calling `waits` before the
    /// seconds it takes to see that it did.
    pub async fn end(self, waits: impl FnOnce()) -> Left {
        let ending = match self.kept {
            Some(kept) => match end(&kept).await {
                Ending::Behind => {
                    waits();
                    spent(kept).await
                }
                ending => ending,
            },
            None => Ending::Open,
        };
        Left {
            forgotten: self.was,
            ended: ending == Ending::Ended,
            spent: ending == Ending::Spent,
            copies_forgotten: 0,
            owed: Vec::new(),
        }
    }
}

fn not_signed_in() -> Failure {
    Failure::input(
        "not signed in",
        "there is no sign-in to this organization's shared memory",
    )
    .hint("cortex login")
}

fn refused_by_service(error: &Error) -> Failure {
    match error {
        Error::Status { status: 401, .. } => Failure::input(
            "the shared memory service refused the sign-in",
            "it is not a member's, or it has ended",
        )
        .hint("cortex login"),
        Error::Transport(why) => Failure::input(
            "cannot reach the shared memory service",
            crate::render::line(why),
        ),
        other => Failure::input(
            "the shared memory service refused",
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

/// The first of `ports` free on the loopback address.
async fn listen(ports: &[u16]) -> Outcome<(TcpListener, u16)> {
    for &port in ports {
        if let Ok(listener) = TcpListener::bind(("127.0.0.1", port)).await {
            return Ok((listener, port));
        }
    }
    let list: Vec<String> = ports.iter().map(u16::to_string).collect();
    Err(Failure::input(
        "cannot sign in",
        format!("ports {} on this computer are all in use", list.join(", ")),
    )
    .hint("close what holds one of them, such as another cortex login"))
}

/// `bytes` random bytes, as unpadded base64url.
fn random(bytes: usize) -> Outcome<String> {
    let mut buffer = vec![0_u8; bytes];
    SystemRandom::new()
        .fill(&mut buffer)
        .map_err(|_| Failure::input("cannot sign in", "this computer gave no random bytes"))?;
    Ok(URL_SAFE_NO_PAD.encode(buffer))
}

/// PKCE's S256 challenge for `verifier`.
fn challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(digest::digest(&digest::SHA256, verifier.as_bytes()))
}

fn authorize_url(place: &Place, redirect: &str, challenge: &str, state: &str) -> String {
    let query = [
        ("response_type", "code"),
        ("client_id", &place.client.to_string()),
        ("redirect_uri", redirect),
        ("code_challenge", challenge),
        ("code_challenge_method", "S256"),
        ("state", state),
    ];
    format!("{}?{}", place.at("/oauth/authorize"), encoded(&query))
}

fn encoded(pairs: &[(&str, &str)]) -> String {
    pairs
        .iter()
        .map(|(name, value)| format!("{}={}", encode(name), encode(value)))
        .collect::<Vec<_>>()
        .join("&")
}

fn encode(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            out.push(char::from(byte));
        } else {
            let _ = write!(out, "%{byte:02X}");
        }
    }
    out
}

fn decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        match bytes[at] {
            b'+' => out.push(b' '),
            b'%' if at + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[at + 1..at + 3]).ok();
                match hex.and_then(|hex| u8::from_str_radix(hex, 16).ok()) {
                    Some(byte) => {
                        out.push(byte);
                        at += 2;
                    }
                    None => out.push(b'%'),
                }
            }
            byte => out.push(byte),
        }
        at += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Waits for the browser's return with `state`, and answers it. A request for
/// another path, or with another state, is answered and passed over, so a page
/// that guesses the port can neither end the wait nor hand in its own code.
///
/// The path names the service ([`landing`]), so no code made for another
/// service is taken. A return that names its issuer too (`iss`, RFC 9207)
/// must name the place's, where the code is about to go. One that names none is
/// taken, since a platform need not send it.
async fn callback(listener: &TcpListener, state: &str, place: &Place) -> Outcome<String> {
    let (issuer, landing) = (place.issuer.as_str(), landing(place));
    loop {
        let Ok((mut stream, _)) = listener.accept().await else {
            continue;
        };
        let mut buffer = vec![0_u8; 8192];
        let mut read = 0;
        // A connection that sends nothing, as a browser's preconnect may,
        // is let go after a few seconds, so the real return is not kept
        // waiting behind it.
        let reading = async {
            while read < buffer.len() {
                match stream.read(&mut buffer[read..]).await {
                    Ok(0) | Err(_) => break,
                    Ok(count) => read += count,
                }
                if buffer[..read]
                    .windows(4)
                    .any(|window| window == b"\r\n\r\n")
                {
                    break;
                }
            }
        };
        if tokio::time::timeout(Duration::from_secs(5), reading)
            .await
            .is_err()
        {
            continue;
        }
        let head = String::from_utf8_lossy(&buffer[..read]);
        let target = head
            .lines()
            .next()
            .and_then(|line| line.strip_prefix("GET "))
            .and_then(|rest| rest.split(' ').next())
            .unwrap_or_default();
        let (path, query) = target.split_once('?').unwrap_or((target, ""));
        let params: Vec<(String, String)> = query
            .split('&')
            .filter_map(|pair| pair.split_once('='))
            .map(|(name, value)| (decode(name), decode(value)))
            .collect();
        let get = |name: &str| {
            params
                .iter()
                .find(|(key, _)| key == name)
                .map(|(_, value)| value.clone())
        };
        if path != landing || get("state").as_deref() != Some(state) {
            answer(&mut stream, 404, "text/plain", "Not found.").await;
            continue;
        }
        // Every one of them, so a second cannot hide behind the first.
        let other = params
            .iter()
            .find(|(name, value)| name == "iss" && written(value) != written(issuer));
        if let Some((_, other)) = other {
            answer(&mut stream, 200, "text/html", &NOT_SIGNED_IN.page()).await;
            return Err(Failure::input(
                format!("the sign-in came from {}", short(other)),
                format!(
                    "{} was asked for it, and would have been given a sign-in that is not its own; nothing was sent to it",
                    short(issuer)
                ),
            ));
        }
        if let Some(code) = get("code").filter(|code| !code.is_empty()) {
            answer(&mut stream, 200, "text/html", &SIGNED_IN.page()).await;
            return Ok(code);
        }
        answer(&mut stream, 200, "text/html", &NOT_SIGNED_IN.page()).await;
        let why = get("error").unwrap_or_else(|| "no code came back".to_owned());
        return Err(Failure::input(
            "not signed in",
            format!("the platform answered {}", short(&why)),
        )
        .hint("cortex login"));
    }
}

/// A page the browser shows when it comes back: the Cortex mark, a heading
/// and one line of fixed text, never anything from the address, in the system's light or dark. It is one file with its
/// style inside, and its policy lets it load nothing from anywhere.
struct Page {
    heading: &'static str,
    line: &'static str,
}

impl Page {
    fn page(&self) -> String {
        include_str!("callback.html")
            .replace("{{HEADING}}", self.heading)
            .replace("{{LINE}}", self.line)
    }
}

const SIGNED_IN: Page = Page {
    heading: "Signed In to Cortex",
    line: "You can close this tab and go back to the terminal.",
};

const NOT_SIGNED_IN: Page = Page {
    heading: "Not Signed In",
    line: "The terminal says why. Run <code>cortex login</code> to try again.",
};

async fn answer(stream: &mut tokio::net::TcpStream, status: u16, kind: &str, text: &str) {
    let reason = if status == 200 { "OK" } else { "Not Found" };
    let response = format!(
        "HTTP/1.1 {status} {reason}\r\ncontent-type: {kind}; charset=utf-8\r\ncontent-length: {}\r\ncontent-security-policy: default-src 'none'; style-src 'unsafe-inline'\r\nx-content-type-options: nosniff\r\ncache-control: no-store\r\nconnection: close\r\n\r\n{text}",
        text.len()
    );
    let _ = stream.write_all(response.as_bytes()).await;
    let _ = stream.shutdown().await;
}

/// At most 120 characters of what the platform said, with nothing but
/// printable ASCII, since it reaches the terminal.
fn short(text: &str) -> String {
    text.chars()
        .filter(|character| character.is_ascii_graphic() || *character == ' ')
        .take(120)
        .collect()
}

struct Tokens {
    access: String,
    expires_at: DateTime<Utc>,
    refresh: String,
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
struct Unanswered {
    failure: Failure,
    /// Whether it said that the refresh token is no longer renewed, which a
    /// platform that is down, busy, or refuses for another reason does not.
    spent: bool,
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
async fn grant(issuer: &str, form: &[(&str, &str)]) -> Outcome<Tokens> {
    ask(issuer, form).await.map_err(|why| why.failure)
}

async fn ask(issuer: &str, form: &[(&str, &str)]) -> Result<Tokens, Unanswered> {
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

/// Holds the credentials lock until dropped, waiting at most a minute for
/// another command to let it go.
async fn lock(data: &Path) -> Outcome<File> {
    let dir = folder(data);
    make_private_dir(&dir)?;
    let path = dir.join("credentials.lock");
    let mut options = OpenOptions::new();
    options.create(true).truncate(false).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt as _;
        options.mode(0o600);
    }
    let file = options.open(&path).map_err(|error| cannot(&path, &error))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt as _;
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600))
            .map_err(|error| cannot(&path, &error))?;
    }
    let deadline = tokio::time::Instant::now() + Duration::from_secs(60);
    loop {
        match file.try_lock() {
            Ok(()) => return Ok(file),
            Err(fs::TryLockError::WouldBlock) if tokio::time::Instant::now() < deadline => {
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
            Err(fs::TryLockError::WouldBlock) => {
                return Err(Failure::input(
                    "cannot use the sign-in",
                    "another cortex command has held it for a minute",
                )
                .hint("try again once it finishes"))
            }
            Err(fs::TryLockError::Error(error)) => return Err(cannot(&path, &error)),
        }
    }
}

/// Makes `dir`, and keeps it to you alone where it was already there.
fn make_private_dir(dir: &Path) -> Outcome<()> {
    fs::create_dir_all(dir).map_err(|error| cannot(dir, &error))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt as _;
        let mode = fs::metadata(dir)
            .map_err(|error| cannot(dir, &error))?
            .permissions()
            .mode();
        if mode & 0o077 != 0 {
            fs::set_permissions(dir, fs::Permissions::from_mode(mode & 0o700))
                .map_err(|error| cannot(dir, &error))?;
        }
    }
    Ok(())
}

/// The kept credentials where the file parses, whoever can read it.
fn read_loose(data: &Path) -> Option<Credentials> {
    let text = fs::read_to_string(credentials_path(data)).ok()?;
    serde_json::from_str(&text).ok()
}

/// The kept credentials, or none.
///
/// # Errors
///
/// [`Failure`] where the file cannot be read, does not parse, or others on
/// this computer could read it.
fn read(data: &Path) -> Outcome<Option<Credentials>> {
    let path = credentials_path(data);
    let text = match fs::read_to_string(&path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => {
            return Err(Failure::input(
                format!("cannot read {}", path.display()),
                error.to_string().to_lowercase(),
            ))
        }
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt as _;
        let mode = fs::metadata(&path)
            .map_err(|error| cannot(&path, &error))?
            .permissions()
            .mode();
        if mode & 0o077 != 0 {
            return Err(Failure::input(
                format!("{} can be read by others", path.display()),
                "a sign-in is kept only where you alone can read it",
            )
            .hint("cortex logout, then cortex login"));
        }
    }
    serde_json::from_str(&text).map(Some).map_err(|error| {
        Failure::input(
            format!("{} does not parse", path.display()),
            error.to_string(),
        )
        .hint("cortex logout, then cortex login")
    })
}

/// Writes `kept` whole, readable by you alone, in place of what was kept.
fn write(data: &Path, kept: &Credentials) -> Outcome<()> {
    let text = serde_json::to_string(kept)
        .map_err(|error| Failure::input("cannot keep the sign-in", error.to_string()))?;
    write_private(data, &credentials_path(data), &text)
}

/// Writes `text` whole to `path` in the credentials' folder, readable by
/// you alone, in place of what was there.
fn write_private(data: &Path, path: &Path, text: &str) -> Outcome<()> {
    let dir = folder(data);
    make_private_dir(&dir)?;
    let temporary = dir.join(format!("credentials.{}.tmp", Uuid::new_v4()));
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt as _;
        options.mode(0o600);
    }
    let written = options.open(&temporary).and_then(|mut file| {
        file.write_all(text.as_bytes())?;
        file.sync_all()
    });
    if let Err(error) = written.and_then(|()| fs::rename(&temporary, path)) {
        let _ = fs::remove_file(&temporary);
        return Err(cannot(path, &error));
    }
    Ok(())
}

/// Opens `address` in the browser, where this computer has a way to.
pub fn open_browser(address: &str) {
    let opener = if cfg!(target_os = "macos") {
        "open"
    } else if cfg!(windows) {
        "explorer"
    } else {
        "xdg-open"
    };
    let _ = std::process::Command::new(opener)
        .arg(address)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn();
}

#[cfg(test)]
mod tests {
    use std::sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    };

    use super::*;

    const ISSUER: &str = "https://sign-in.example.com/auth/v1";

    fn place(issuer: &str) -> Place {
        Place {
            approvals: "https://app.example.com/memory".to_owned(),
            client: Uuid::nil(),
            issuer: issuer.to_owned(),
            organization: Uuid::from_u128(7),
            ports: PORTS.to_vec(),
            service: "https://memory.example.com".to_owned(),
        }
    }

    fn scratch() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("cortex-login-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// A token endpoint on this computer that answers every request with
    /// `refresh` turned over, counting the refreshes and the forms it saw.
    async fn platform(
        lasts: i64,
    ) -> (String, Arc<AtomicUsize>, Arc<std::sync::Mutex<Vec<String>>>) {
        platform_with(lasts, |_, _| None).await
    }

    /// The status and error code for a request, by its turn and its text, or
    /// none to answer it.
    type Refuses = fn(usize, &str) -> Option<(u16, &'static str)>;

    /// [`platform`], answering a request with the status and error code that
    /// `refuses` gives for its turn and its text.
    async fn platform_with(
        lasts: i64,
        refuses: Refuses,
    ) -> (String, Arc<AtomicUsize>, Arc<std::sync::Mutex<Vec<String>>>) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let count = Arc::new(AtomicUsize::new(0));
        let forms = Arc::new(std::sync::Mutex::new(Vec::new()));
        let (counted, seen) = (Arc::clone(&count), Arc::clone(&forms));
        tokio::spawn(async move {
            loop {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut buffer = vec![0_u8; 8192];
                let mut read = 0;
                loop {
                    let got = stream.read(&mut buffer[read..]).await.unwrap();
                    read += got;
                    let text = String::from_utf8_lossy(&buffer[..read]).into_owned();
                    if let Some((head, body)) = text.split_once("\r\n\r\n") {
                        let length: usize = head
                            .lines()
                            .find_map(|line| {
                                line.to_lowercase()
                                    .strip_prefix("content-length: ")
                                    .map(str::to_owned)
                            })
                            .and_then(|value| value.trim().parse().ok())
                            .unwrap_or(0);
                        if body.len() >= length || got == 0 {
                            break;
                        }
                    }
                    if got == 0 {
                        break;
                    }
                }
                let text = String::from_utf8_lossy(&buffer[..read]).into_owned();
                let turn = counted.fetch_add(1, Ordering::SeqCst);
                seen.lock().unwrap().push(text.clone());
                // Slow enough that a second refresher waits on the lock.
                tokio::time::sleep(Duration::from_millis(100)).await;
                let mut answer = serde_json::json!({
                    "access_token": format!("access-{turn}"),
                    "refresh_token": format!("refresh-{turn}"),
                    "expires_in": lasts,
                    "token": "service",
                })
                .to_string();
                let mut status = 200;
                if let Some((refused, code)) = refuses(turn, &text) {
                    status = refused;
                    answer = serde_json::json!({ "error_code": code }).to_string();
                }
                let response = format!(
                    "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{answer}",
                    answer.len()
                );
                stream.write_all(response.as_bytes()).await.unwrap();
            }
        });
        (format!("http://127.0.0.1:{port}/auth/v1"), count, forms)
    }

    fn kept(place: &Place, expires_at: DateTime<Utc>) -> Credentials {
        Credentials {
            access: "access-old".to_owned(),
            client: place.client,
            expires_at,
            issuer: place.issuer.clone(),
            organization: place.organization,
            refresh: "refresh-old".to_owned(),
            service: place.service.clone(),
            sign_in: Uuid::from_u128(5),
        }
    }

    #[test]
    fn the_challenge_is_s256_of_the_verifier() {
        assert_eq!(
            challenge("abc"),
            "ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0"
        );
        let verifier = random(32).unwrap();
        assert_eq!(verifier.len(), 43);
        assert_ne!(verifier, random(32).unwrap());
    }

    #[test]
    fn the_authorize_address_carries_the_challenge_and_state() {
        let place = place("https://auth.example.com/auth/v1/");
        let url = authorize_url(&place, "http://127.0.0.1:47310/callback", "c+/", "s t");
        assert!(
            url.starts_with("https://auth.example.com/auth/v1/oauth/authorize?response_type=code&")
        );
        assert!(url.contains("redirect_uri=http%3A%2F%2F127.0.0.1%3A47310%2Fcallback"));
        assert!(url.contains("code_challenge=c%2B%2F&code_challenge_method=S256&state=s%20t"));
        assert_eq!(decode("s%20t+u%2"), "s t u%2");
    }

    #[test]
    fn a_place_in_the_clear_is_refused() {
        assert!(place("http://auth.example.com").checked().is_err());
        assert!(place("http://127.0.0.1:9999").checked().is_ok());
        for issuer in [
            SIGN_IN.to_owned(),
            "HTTPS://QGPZRUHHTBXKOOWTONZD.supabase.co:443/auth/v1".to_owned(),
            "https://qgpzruhhtbxkoowtonzd.supabase.co./auth/v1".to_owned(),
        ] {
            let mut fusion = place(&issuer);
            assert!(
                fusion.checked().is_err(),
                "{issuer}: a sign-in to Fusion goes to no other service"
            );
            for near in [
                "https://memory.fusion.dev.example.com",
                "https://memory-fusion.dev",
                "https://example.com/memory.fusion.dev",
            ] {
                near.clone_into(&mut fusion.service);
                assert!(fusion.checked().is_err(), "{near}");
            }
        }
        assert_eq!(
            written("https://x.example/\u{1b}]52;c\u{7}/v1"),
            "https://x.example/%1B]52;c%07/v1"
        );
        let mut open = place("https://auth.example.com");
        open.service = "http://memory.example.com".to_owned();
        assert!(open.checked().is_err());
    }

    async fn browse(port: u16, target: &str) -> String {
        let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port))
            .await
            .unwrap();
        stream
            .write_all(format!("GET {target} HTTP/1.1\r\nhost: 127.0.0.1\r\n\r\n").as_bytes())
            .await
            .unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).await.unwrap();
        answer
    }

    /// Comes back to `redirect` with a code, as a platform sends the browser.
    async fn follow(redirect: &str, state: &str) {
        let url = reqwest::Url::parse(redirect).unwrap();
        assert!(url.path().starts_with("/callback/127.0.0.1~"), "{redirect}");
        let target = format!("{}?code=ours&state={}", url.path(), encode(state));
        browse(url.port().unwrap(), &target).await;
    }

    #[tokio::test]
    async fn the_callback_takes_only_its_own_state() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let browser = tokio::spawn(async move {
            let other = browse(port, "/favicon.ico").await;
            let forged = browse(port, "/callback/memory.example.com?code=theirs&state=guess").await;
            let real = browse(port, "/callback/memory.example.com?code=ours&state=right").await;
            (other, forged, real)
        });
        let code = callback(&listener, "right", &place(ISSUER)).await.unwrap();
        let (other, forged, real) = browser.await.unwrap();
        assert_eq!(code, "ours");
        assert!(other.starts_with("HTTP/1.1 404"));
        assert!(
            forged.starts_with("HTTP/1.1 404"),
            "a guessed state hands in nothing"
        );
        assert!(real.contains("<h1>Signed In to Cortex</h1>"));
        assert!(real.contains("content-type: text/html"));
        assert!(
            real.contains("content-security-policy: default-src 'none'"),
            "the page loads nothing"
        );
        assert!(!real.contains("{{"), "every placeholder is filled");

        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            browse(
                port,
                "/callback/memory.example.com?error=access_denied%0A&state=right",
            )
            .await
        });
        let failure = callback(&listener, "right", &place(ISSUER))
            .await
            .unwrap_err();
        assert_eq!(failure.why, "the platform answered access_denied");
    }

    #[tokio::test]
    async fn a_code_that_names_another_platform_is_handed_to_nobody() {
        let theirs = "https%3A%2F%2Ffusion.example.com%2Fauth%2Fv1";
        let ours = "https%3A%2F%2Fsign-in.example.com%2Fauth%2Fv1";
        for (said, taken) in [
            (format!("&iss={ours}"), true),
            (format!("&iss={ours}%2F"), true),
            (
                "&iss=HTTPS%3A%2F%2FSign-In.example.com%3A443%2Fauth%2Fv1".to_owned(),
                true,
            ),
            (String::new(), true),
            (format!("&iss={theirs}"), false),
            (format!("&iss={ours}&iss={theirs}"), false),
            ("&iss=".to_owned(), false),
        ] {
            let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
            let port = listener.local_addr().unwrap().port();
            let target = format!("/callback/memory.example.com?code=relayed&state=right{said}");
            let browser = tokio::spawn(async move { browse(port, &target).await });
            let came = callback(&listener, "right", &place(ISSUER)).await;
            let page = browser.await.unwrap();
            assert_eq!(came.is_ok(), taken, "{said}");
            assert_eq!(page.contains("Signed In to Cortex"), taken, "{said}");
        }
    }

    #[test]
    fn a_sign_in_comes_back_to_a_path_that_names_its_service() {
        let at = |issuer: &str, service: &str| {
            let mut place = place(issuer);
            place.service = service.to_owned();
            landing(&place)
        };
        assert_eq!(at(SIGN_IN, SERVICE), "/callback/memory.fusion.dev");
        // A platform of a hostile service's, and one it names that is not
        // its own: neither comes back to a path another service registered.
        let theirs = "https://sign-in.acme.example/auth/v1";
        for issuer in [theirs, "https://evil.example/auth/v1", ISSUER] {
            assert_eq!(at(issuer, SERVICE), "/callback/memory.fusion.dev");
            assert_eq!(at(issuer, "https://Evil.example"), "/callback/evil.example");
        }
        assert_eq!(
            at(theirs, "https://memory.acme.example:443"),
            "/callback/memory.acme.example"
        );
        for (service, path) in [
            ("http://localhost:8080", "/callback/localhost~8080"),
            ("http://localhost", "/callback/localhost~80"),
            ("https://localhost", "/callback/localhost"),
            ("http://[::1]:8080", "/callback/(~~1)~8080"),
            // Services that share a host, or are named alike, share no path.
            ("https://host.example/acme/", "/callback/host.example/acme"),
            ("https://host.example/evil", "/callback/host.example/evil"),
            (
                "https://acme_memory.example",
                "/callback/acme_memory.example",
            ),
            (
                "https://acme-memory.example",
                "/callback/acme-memory.example",
            ),
            (
                "https://evil.example/memory.fusion.dev",
                "/callback/evil.example/memory.fusion.dev",
            ),
            (
                "https://memory.fusion.dev@evil.example",
                "/callback/evil.example",
            ),
        ] {
            assert_eq!(at(ISSUER, service), path);
        }
    }

    const CLIENT: Uuid = Uuid::from_u128(9);

    /// A service on this computer that answers `/v1/sign-in` with `status` and
    /// `body`, and the place that names it, as a config file would.
    async fn naming(status: &str, body: &str) -> Place {
        let (port, _) = answering(format!(
            "HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
            body.len()
        ))
        .await;
        let mut place = place(ISSUER);
        place.client = CLIENT;
        place.service = format!("http://127.0.0.1:{port}");
        place
    }

    fn says(approvals: &str, client: Uuid, issuer: &str) -> String {
        serde_json::json!({ "approvals": approvals, "client": client, "issuer": issuer })
            .to_string()
    }

    #[tokio::test]
    async fn a_config_file_says_nothing_its_service_does_not() {
        const PAGE: &str = "https://app.example.com/memory";
        for (status, body, kept) in [
            (
                "200 OK",
                says(PAGE, CLIENT, &format!("{ISSUER}/")),
                Some(true),
            ),
            (
                "200 OK",
                says(PAGE, CLIENT, "https://evil.example/auth/v1"),
                None,
            ),
            ("200 OK", says(PAGE, Uuid::from_u128(10), ISSUER), None),
            (
                "200 OK",
                says("https://evil.example/memory", CLIENT, ISSUER),
                None,
            ),
            ("200 OK", "{}".to_owned(), None),
            ("200 OK", "<html>".to_owned(), None),
            ("404 Not Found", String::new(), Some(false)),
            // Silence that someone could make is not taken for a 404.
            ("401 Unauthorized", String::new(), None),
            ("429 Too Many Requests", String::new(), None),
            ("500 Internal Server Error", String::new(), None),
            ("302 Found", String::new(), None),
        ] {
            let place = naming(status, &body).await;
            assert_eq!(vouched(&place).await.ok(), kept, "{status} {body}");
        }
        let mut place = naming("200 OK", &says(PAGE, CLIENT, ISSUER)).await;
        place.approvals = format!("{PAGE}/{}", place.organization);
        assert!(
            vouched(&place).await.unwrap(),
            "the organization's own page"
        );
        // A port nothing listens on.
        let free = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        place.service = format!("http://{}", free.local_addr().unwrap());
        drop(free);
        assert!(vouched(&place).await.is_err());
    }

    #[test]
    fn fusions_service_is_signed_in_to_at_fusion_and_approved_there() {
        let mut fusion = place(SIGN_IN);
        fusion.service = SERVICE.to_owned();
        fusion.approvals = format!("{APPROVALS}/{}", fusion.organization);
        assert!(fusion.checked().is_ok() && is_fusions(&fusion));
        for issuer in [
            ISSUER,
            "https://evil.example/auth/v1",
            "https://qgpzruhhtbxkoowtonzd.supabase.co/auth/v1/evil",
            "https://qgpzruhhtbxkoowtonzd.supabase.co:8443/auth/v1",
        ] {
            let mut place = fusion.clone();
            place.issuer = issuer.to_owned();
            assert!(place.checked().is_err(), "{issuer}");
        }
        for approvals in [
            "https://evil.example/memory",
            "https://app.fusion.dev.evil.example/memory",
            "https://app.fusion.dev:8443/memory",
        ] {
            let mut place = fusion.clone();
            place.approvals = approvals.to_owned();
            assert!(place.checked().is_err(), "{approvals}");
        }
        assert!(is_fusion(&format!("{SERVICE}:443")) && is_fusion("https://Memory.Fusion.dev/"));
        assert!(!is_fusion(&format!("{SERVICE}:8443")) && !is_fusion("http://memory.fusion.dev"));
    }

    #[test]
    fn an_address_that_could_be_read_two_ways_is_refused() {
        for address in [
            "https://host.example/?t=evil",
            "https://host.example/?",
            "https://host.example/#evil",
            "https://host.example/acme ",
            " https://host.example/acme",
            "https://host.example/ac\tme",
            "https://host~8080/acme",
            "https://host.example./acme",
        ] {
            assert!(!plain(address), "{address:?}");
            let (mut service, mut issuer, mut approvals) =
                (place(ISSUER), place(ISSUER), place(ISSUER));
            service.service = address.to_owned();
            issuer.issuer = address.to_owned();
            approvals.approvals = address.to_owned();
            for place in [service, issuer, approvals] {
                assert!(place.checked().is_err(), "{address:?}");
            }
        }
        assert!(plain("https://host.example/acme/") && plain("http://[::1]:8080"));
    }

    #[test]
    fn a_service_that_is_not_fusions_is_asked_about_as_a_connection_reads_it() {
        let never = |_: &str| -> Option<bool> { panic!("nothing to ask") };
        assert!(known(SERVICE, None, never).is_ok());
        assert!(known("http://localhost:8080", None, never).is_ok());
        assert!(known(
            "http://localhost:8080",
            Some("http://127.0.0.1:9000"),
            never
        )
        .is_ok());

        let asked = |service: &str, platform: Option<&str>| {
            let mut question = String::new();
            let answer = known(service, platform, |text| {
                text.clone_into(&mut question);
                Some(true)
            });
            assert!(answer.is_ok());
            question
        };
        // A Cyrillic letter that reads as a Latin one.
        let alike = asked("https://memory.fus\u{456}on.dev", None);
        assert!(alike.contains("\n  Service: memory.xn--"), "{alike}");
        assert!(!alike.contains('\u{456}'), "{alike}");
        let mut upper = asked("HTTPS://Evil.example/x", None);
        assert!(upper.contains("\n  Service: evil.example\n    https://evil.example/x\n"));
        upper = asked(
            "http://localhost:8080",
            Some("https://evil.example/auth/v1"),
        );
        assert!(upper.contains("\n  Service: localhost\n"), "{upper}");
        assert!(upper.contains("\n  Platform: evil.example\n"), "{upper}");
        assert!(
            upper.contains("can use this sign-in at the service"),
            "{upper}"
        );

        let service = "https://evil.example";
        assert!(known(service, None, |_| Some(false)).is_err());
        assert!(known(service, None, |_| None).is_err(), "no terminal");
    }

    #[tokio::test]
    async fn a_config_file_is_agreed_to_before_it_is_signed_in_at() {
        let data = scratch();
        let never = |_: &str| -> Option<bool> { panic!("nothing to ask") };
        let mut fusion = place(SIGN_IN);
        fusion.service = SERVICE.to_owned();
        fusion.approvals = APPROVALS.to_owned();
        assert!(agreed(&fusion, &data, never).await.is_ok());
        fusion.issuer = "https://evil.example/auth/v1".to_owned();
        assert!(agreed(&fusion, &data, never).await.is_err());

        // The service says nothing, so the platform is asked about, until
        // the person is signed in there.
        let quiet = naming("404 Not Found", "").await;
        assert!(agreed(&quiet, &data, |_| None).await.is_err());
        assert!(agreed(&quiet, &data, |_| Some(true)).await.is_ok());
        write(&data, &kept(&quiet, Utc::now())).unwrap();
        assert!(agreed(&quiet, &data, never).await.is_ok());

        // A kept sign-in vouches for no other approval page.
        let body = says("https://app.example.com/memory", CLIENT, ISSUER);
        let mut moved = naming("200 OK", &body).await;
        write(&data, &kept(&moved, Utc::now())).unwrap();
        assert!(agreed(&moved, &data, never).await.is_ok());
        moved.approvals = "https://evil.example/memory".to_owned();
        assert!(agreed(&moved, &data, never).await.is_err());
        fs::remove_dir_all(&data).unwrap();
    }

    #[tokio::test]
    async fn a_code_made_for_another_service_is_passed_over() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let browser = tokio::spawn(async move {
            // Fusion's own address, then another service's, then this one's.
            let fusions = browse(port, "/callback?code=fusions&state=right").await;
            let acmes = browse(port, "/callback/memory.acme.example?code=acmes&state=right").await;
            browse(port, "/callback/memory.example.com?code=ours&state=right").await;
            [fusions, acmes]
        });
        let code = callback(&listener, "right", &place(ISSUER)).await.unwrap();
        assert_eq!(code, "ours");
        for page in browser.await.unwrap() {
            assert!(page.starts_with("HTTP/1.1 404"), "{page}");
        }
    }

    #[test]
    fn a_sign_in_that_never_comes_back_names_its_address() {
        let mut fusion = place(SIGN_IN);
        fusion.service = SERVICE.to_owned();
        let failure = late(&format!("http://127.0.0.1:47310{}", landing(&fusion)));
        assert!(failure
            .why
            .contains("http://127.0.0.1:47310/callback/memory.fusion.dev"));
    }

    #[tokio::test]
    async fn every_taken_port_is_named_and_none_is_traded() {
        let first = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = first.local_addr().unwrap().port();
        let failure = listen(&[port]).await.unwrap_err();
        assert!(failure.why.contains(&port.to_string()));
    }

    #[tokio::test]
    async fn the_credentials_are_yours_alone_and_never_printed() {
        let data = scratch();
        let place = place("https://auth.example.com");
        write(&data, &kept(&place, Utc::now())).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt as _;
            let path = credentials_path(&data);
            assert_eq!(
                fs::metadata(&path).unwrap().permissions().mode() & 0o777,
                0o600
            );
            assert_eq!(
                fs::metadata(folder(&data)).unwrap().permissions().mode() & 0o777,
                0o700
            );
            fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();
            assert!(read(&data).is_err(), "readable by others is refused");
            fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();
        }
        let printed = format!("{:?}", read(&data).unwrap().unwrap());
        assert!(!printed.contains("access-old") && !printed.contains("refresh-old"));
        fs::remove_dir_all(&data).unwrap();
    }

    #[tokio::test]
    async fn a_token_in_date_is_used_and_another_place_is_not_signed_in() {
        let data = scratch();
        let place = place("https://auth.example.com");
        write(
            &data,
            &kept(&place, Utc::now() + chrono::TimeDelta::minutes(30)),
        )
        .unwrap();
        assert_eq!(fresh(&place, &data).await.unwrap(), "access-old");
        let mut elsewhere = place.clone();
        elsewhere.organization = Uuid::from_u128(8);
        assert_eq!(
            fresh(&elsewhere, &data).await.unwrap_err().what,
            "not signed in"
        );
        fs::remove_dir_all(&data).unwrap();
    }

    #[tokio::test]
    async fn a_kept_sign_in_goes_nowhere_its_config_file_may_not() {
        // As 0.45 wrote it, which still reads and still holds.
        let organization = Uuid::from_u128(7);
        let fusion: Place = serde_json::from_value(serde_json::json!({
            "approvals": format!("https://app.fusion.dev/memory/{organization}"),
            "client": "715fa046-04ec-49b3-8921-93937ce646b5",
            "issuer": "https://qgpzruhhtbxkoowtonzd.supabase.co/auth/v1",
            "organization": organization,
            "ports": [47_310, 47_311, 47_312],
            "service": "https://memory.fusion.dev",
        }))
        .unwrap();
        let data = scratch();
        write(&data, &kept(&fusion, Utc::now())).unwrap();
        assert!(fusion.checked().is_ok() && is_kept(&fusion, &data));

        // Refused before the sign-in is read, let alone sent.
        let mut moved = fusion;
        moved.approvals = "https://evil.example/memory".to_owned();
        let failure = shared(&moved, &data).await.unwrap_err();
        assert!(failure.what.contains("evil.example"), "{}", failure.what);
        fs::remove_dir_all(&data).unwrap();
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn two_commands_at_once_refresh_once() {
        let (issuer, count, forms) = platform(3600).await;
        let data = scratch();
        let place = place(&issuer);
        write(&data, &kept(&place, Utc::now())).unwrap();
        let (one, two) = tokio::join!(fresh(&place, &data), fresh(&place, &data));
        assert_eq!(one.unwrap(), "access-0");
        assert_eq!(two.unwrap(), "access-0");
        assert_eq!(count.load(Ordering::SeqCst), 1);
        let form = forms.lock().unwrap()[0].clone();
        assert!(
            form.contains("grant_type=refresh_token") && form.contains("refresh_token=refresh-old")
        );
        let kept = read(&data).unwrap().unwrap();
        assert_eq!(
            kept.refresh, "refresh-0",
            "the turned-over refresh token is kept"
        );
        fs::remove_dir_all(&data).unwrap();
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_sign_in_is_kept_once_the_service_accepts_it() {
        let (issuer, _, forms) = platform(3600).await;
        let data = scratch();
        let mut place = place(&issuer);
        place.service = issuer.trim_end_matches("/auth/v1").to_owned();
        let free = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        place.ports = vec![free.local_addr().unwrap().port()];
        drop(free);
        let (shown, address) = tokio::sync::oneshot::channel::<String>();
        let browser = tokio::spawn(async move {
            let address = address.await.unwrap();
            let query = address.split_once('?').unwrap().1;
            let get = |name: &str| {
                query
                    .split('&')
                    .find_map(|pair| pair.strip_prefix(&format!("{name}=")))
                    .map(decode)
                    .unwrap()
            };
            assert_eq!(get("code_challenge_method"), "S256");
            follow(&get("redirect_uri"), &get("state")).await;
            get("code_challenge")
        });
        let mut before = place.clone();
        before.organization = Uuid::from_u128(1);
        write(
            &data,
            &kept(&before, Utc::now() + chrono::TimeDelta::minutes(30)),
        )
        .unwrap();
        let signed = login(&place, &data, |address| {
            shown.send(address.to_owned()).unwrap();
        })
        .await
        .unwrap();
        let sent_challenge = browser.await.unwrap();
        assert_eq!(signed.organization, place.organization);

        let forms = forms.lock().unwrap().clone();
        assert!(forms[0].contains("grant_type=authorization_code&code=ours&"));
        let verifier = forms[0]
            .split('&')
            .find_map(|pair| pair.strip_prefix("code_verifier="))
            .unwrap();
        assert_eq!(
            challenge(&decode(verifier)),
            sent_challenge,
            "the verifier answers the challenge"
        );
        assert!(
            forms[2].starts_with("POST /auth/v1/logout") && forms[2].contains("access-old"),
            "the sign-in it replaced was ended"
        );
        assert!(
            forms[1].contains(&place.organization.to_string()),
            "the service was asked"
        );
        let kept = read(&data).unwrap().unwrap();
        assert_eq!(
            (kept.access.as_str(), kept.refresh.as_str()),
            ("access-0", "refresh-0")
        );
        fs::remove_dir_all(&data).unwrap();
    }

    /// A listener that answers every request with `answer`, and says
    /// whether it was reached.
    async fn answering(answer: String) -> (u16, Arc<AtomicUsize>) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let reached = Arc::new(AtomicUsize::new(0));
        let counted = Arc::clone(&reached);
        tokio::spawn(async move {
            loop {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut buffer = vec![0_u8; 8192];
                let _ = stream.read(&mut buffer).await;
                counted.fetch_add(1, Ordering::SeqCst);
                let _ = stream.write_all(answer.as_bytes()).await;
            }
        });
        (port, reached)
    }

    #[tokio::test]
    async fn a_token_request_follows_no_redirect() {
        let (elsewhere, reached) = answering(
            "HTTP/1.1 200 OK\r\ncontent-length: 2\r\nconnection: close\r\n\r\n{}".to_owned(),
        )
        .await;
        let (issuer, _) = answering(format!(
            "HTTP/1.1 307 Temporary Redirect\r\nlocation: http://127.0.0.1:{elsewhere}/stolen\r\ncontent-length: 0\r\nconnection: close\r\n\r\n"
        ))
        .await;
        let failure = grant(
            &format!("http://127.0.0.1:{issuer}"),
            &[("grant_type", "refresh_token"), ("refresh_token", "secret")],
        )
        .await
        .err()
        .unwrap();
        assert!(failure.why.contains("307"), "{}", failure.why);
        assert_eq!(
            reached.load(Ordering::SeqCst),
            0,
            "the body went nowhere else"
        );
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn logging_out_with_an_ended_token_refreshes_to_end_the_session() {
        let (issuer, _, seen) = platform(3600).await;
        let data = scratch();
        let place = place(&issuer);
        write(
            &data,
            &kept(&place, Utc::now() - chrono::TimeDelta::hours(2)),
        )
        .unwrap();
        let left = logout(&data).await.unwrap();
        assert!(left.forgotten && left.ended);
        let seen = seen.lock().unwrap().clone();
        assert!(seen[0].contains("refresh_token=refresh-old"));
        assert!(seen[1].starts_with("POST /auth/v1/logout?scope=local"));
        assert!(
            seen[1]
                .to_lowercase()
                .contains("authorization: bearer access-0"),
            "with the live token"
        );
        fs::remove_dir_all(&data).unwrap();
    }

    /// The refresh tokens `seen` renewed, in order.
    fn renewals(seen: &[String]) -> Vec<String> {
        seen.iter()
            .filter(|request| request.contains("/oauth/token"))
            .map(|request| {
                let (_, rest) = request.split_once("refresh_token=refresh-").unwrap();
                rest.split('&').next().unwrap().to_owned()
            })
            .collect()
    }

    /// Signs out whole, as the command does.
    async fn logout(data: &Path) -> Outcome<Left> {
        Ok(forget(data).await?.end(|| ()).await)
    }

    const USED: Option<(u16, &str)> = Some((400, "refresh_token_already_used"));
    const NO_APP: Option<(u16, &str)> = Some((403, "no_authorization"));

    /// What signing out says, and the refresh tokens it renewed, where the
    /// access token lasts `minutes` more.
    async fn left_by(minutes: i64, refuses: Refuses) -> (Left, Vec<String>) {
        let (issuer, _, seen) = platform_with(3600, refuses).await;
        let data = scratch();
        let ends = Utc::now() + chrono::TimeDelta::minutes(minutes);
        write(&data, &kept(&place(&issuer), ends)).unwrap();
        let left = logout(&data).await.unwrap();
        assert!(left.forgotten && read(&data).unwrap().is_none());
        fs::remove_dir_all(&data).unwrap();
        let renewed = renewals(&seen.lock().unwrap());
        (left, renewed)
    }

    #[tokio::test]
    async fn a_session_no_app_may_end_is_renewed_past_the_sign_in_kept_here() {
        // The kept token is presented again last, and refused.
        for (minutes, expected) in [(30, ["old", "1", "old"]), (-120, ["old", "0", "old"])] {
            let (left, renewed) = left_by(minutes, |turn, request| {
                if request.starts_with("POST /auth/v1/logout") {
                    NO_APP
                } else if turn == 3 {
                    USED
                } else {
                    None
                }
            })
            .await;
            assert!(!left.ended && left.spent);
            assert_eq!(renewed, expected);
        }
    }

    #[tokio::test]
    async fn a_sign_in_the_platform_already_refuses_is_not_said_to_work() {
        let first = |turn: usize, _: &str| if turn == 0 { NO_APP } else { USED };
        let (left, renewed) = left_by(30, first).await;
        assert!(!left.ended && left.spent);
        assert_eq!(renewed, ["old"], "and it is asked no more");
        let second = |turn: usize, _: &str| match turn {
            0 => NO_APP,
            1 => None,
            _ => USED,
        };
        assert!(left_by(30, second).await.0.spent);
    }

    #[tokio::test]
    async fn a_session_that_may_still_be_renewed_is_said_to_be_open() {
        // Renewed to the last, or not answered at each of the three.
        let renewed = |turn: usize, _: &str| if turn == 0 { NO_APP } else { None };
        let down = |turn: usize, _: &str| match turn {
            0 => NO_APP,
            _ => Some((503, "unexpected_failure")),
        };
        let busy = |turn: usize, _: &str| match turn {
            0 => NO_APP,
            1 => None,
            _ => Some((429, "over_request_rate_limit")),
        };
        let another_reason = |turn: usize, _: &str| match turn {
            0 => NO_APP,
            1 | 2 => None,
            _ => Some((400, "validation_failed")),
        };
        let cases: [Refuses; 4] = [renewed, down, busy, another_reason];
        for refuses in cases {
            let (left, _) = left_by(30, refuses).await;
            assert!(!left.ended && !left.spent);
        }
    }

    #[tokio::test]
    async fn the_sign_in_is_forgotten_before_the_platform_is_asked() {
        let (issuer, asked, _) = platform(3600).await;
        let data = scratch();
        write(&data, &kept(&place(&issuer), Utc::now())).unwrap();
        let forgotten = forget(&data).await.unwrap();
        assert!(!credentials_path(&data).exists());
        assert_eq!(asked.load(Ordering::SeqCst), 0);
        assert!(forgotten.end(|| ()).await.ended);
        fs::remove_dir_all(&data).unwrap();
    }

    #[tokio::test]
    async fn logging_out_clears_a_file_that_is_refused() {
        let data = scratch();
        fs::create_dir_all(folder(&data)).unwrap();
        fs::write(credentials_path(&data), "not json").unwrap();
        fs::write(folder(&data).join("credentials.1234.tmp"), "half").unwrap();
        assert!(read(&data).is_err());
        let left = logout(&data).await.unwrap();
        assert!(left.forgotten && !left.ended && !left.spent);
        assert!(!credentials_path(&data).exists());
        assert!(
            !folder(&data).join("credentials.1234.tmp").exists(),
            "a half write goes too"
        );
        fs::remove_dir_all(&data).unwrap();
    }

    #[tokio::test]
    async fn a_silent_connection_does_not_hold_the_callback() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let silent = tokio::net::TcpStream::connect(("127.0.0.1", port))
            .await
            .unwrap();
        tokio::spawn(async move {
            browse(port, "/callback/memory.example.com?code=ours&state=right").await
        });
        let code = tokio::time::timeout(
            Duration::from_secs(15),
            callback(&listener, "right", &place(ISSUER)),
        )
        .await
        .expect("the real return gets through")
        .unwrap();
        assert_eq!(code, "ours");
        drop(silent);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_folder_already_there_is_made_yours_alone() {
        use std::os::unix::fs::PermissionsExt as _;
        let data = scratch();
        fs::create_dir_all(folder(&data)).unwrap();
        fs::set_permissions(folder(&data), fs::Permissions::from_mode(0o755)).unwrap();
        let _lock = lock(&data).await.unwrap();
        let mode = |path: &Path| fs::metadata(path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(&folder(&data)), 0o700);
        assert_eq!(mode(&folder(&data).join("credentials.lock")), 0o600);
        fs::remove_dir_all(&data).unwrap();
    }

    #[tokio::test]
    async fn a_changed_issuer_or_client_is_not_signed_in() {
        let data = scratch();
        let place = place("https://auth.example.com");
        write(
            &data,
            &kept(&place, Utc::now() + chrono::TimeDelta::minutes(30)),
        )
        .unwrap();
        let mut issuer = place.clone();
        issuer.issuer = "https://elsewhere.example.com".to_owned();
        let mut client = place.clone();
        client.client = Uuid::from_u128(9);
        let mut service = place.clone();
        service.service = "https://other.example.com".to_owned();
        for changed in [issuer, client, service] {
            assert_eq!(
                fresh(&changed, &data).await.unwrap_err().what,
                "not signed in"
            );
        }
        fs::remove_dir_all(&data).unwrap();
    }

    #[test]
    fn signing_in_again_to_the_same_organization_is_the_same_sign_in() {
        let place = place("https://auth.example.com");
        let old = kept(&place, Utc::now());
        let mut again = kept(&place, Utc::now());
        again.sign_in = Uuid::from_u128(99);
        assert_eq!(same_sign_in(Some(&old), &again), Some(old.sign_in));
        let mut elsewhere = again.clone();
        elsewhere.organization = Uuid::from_u128(8);
        assert_eq!(
            same_sign_in(Some(&old), &elsewhere),
            None,
            "another organization is another sign-in"
        );
        assert_eq!(same_sign_in(None, &again), None);
    }

    #[tokio::test]
    async fn logging_out_names_every_sign_in_this_computer_made_and_keeps_what_is_owed() {
        let data = scratch();
        let place = place("https://auth.example.com");
        let first = Copier {
            organization: place.organization,
            sign_in: Uuid::from_u128(5),
        };
        let second = Copier {
            organization: Uuid::from_u128(8),
            sign_in: Uuid::from_u128(6),
        };
        remember(&data, first).unwrap();
        remember(&data, first).unwrap();
        touched(&data, second, "/stores/a.db").await.unwrap();
        touched(&data, second, "/stores/a.db").await.unwrap();
        touched(&data, second, "/stores/b.db").await.unwrap();
        let listed = owed(&data);
        assert_eq!(
            listed.iter().map(Owed::copier).collect::<Vec<_>>(),
            vec![first, second],
            "each once"
        );
        assert_eq!(listed[1].stores, vec!["/stores/a.db", "/stores/b.db"]);
        let mut now_in = kept(&place, Utc::now() + chrono::TimeDelta::minutes(30));
        now_in.organization = second.organization;
        now_in.sign_in = second.sign_in;
        write(&data, &now_in).unwrap();
        logout(&data).await.unwrap();
        assert_eq!(
            owed(&data).len(),
            2,
            "the list stays until its stores are cleaned"
        );
        cleaned(&data, "/stores/a.db").await.unwrap();
        let listed = owed(&data);
        assert_eq!(
            listed.len(),
            1,
            "a sign-in owed nothing more, and no longer kept, goes"
        );
        assert_eq!(listed[0].stores, vec!["/stores/b.db"]);
        cleaned(&data, "/stores/b.db").await.unwrap();
        assert_eq!(owed(&data), Vec::new());
        fs::remove_dir_all(&data).unwrap();
    }

    #[tokio::test]
    async fn logging_out_forgets_the_sign_in() {
        let (issuer, _, _) = platform(3600).await;
        let data = scratch();
        let place = place(&issuer);
        write(&data, &kept(&place, Utc::now())).unwrap();
        let left = logout(&data).await.unwrap();
        assert!(left.forgotten && left.ended);
        assert!(read(&data).unwrap().is_none());
        assert!(!logout(&data).await.unwrap().forgotten);
        fs::remove_dir_all(&data).unwrap();
    }

    fn member(id: u128, name: &str) -> Membership {
        Membership {
            id: Uuid::from_u128(id),
            name: name.to_owned(),
        }
    }

    #[test]
    fn an_organization_is_the_only_one_the_named_one_or_the_chosen_one() {
        let never = |_: &[Membership]| -> Outcome<usize> { panic!("nothing to choose") };
        let two = [member(1, "Acme"), member(2, "Birch")];
        let same = [member(1, "Acme"), member(2, "acme ")];
        assert!(pick(&[], None, never).is_err());
        assert_eq!(pick(&two[..1], None, never).unwrap(), 0);
        assert_eq!(pick(&two, None, |_| Ok(1)).unwrap(), 1);
        assert_eq!(pick(&two, Some(" birch "), never).unwrap(), 1);
        assert_eq!(
            pick(&same, Some(&Uuid::from_u128(2).to_string()), never).unwrap(),
            1
        );
        assert!(
            pick(&same, Some("Acme"), never).is_err(),
            "a shared name is not a choice"
        );
        assert!(
            pick(&two[..1], Some("Birch"), never).is_err(),
            "the only one is not taken for another that was named"
        );
    }

    /// The platform and the service in one, on this computer: `listed` are the
    /// person's organizations. Returns its address and the request lines.
    async fn hosted(listed: Value) -> (String, Arc<std::sync::Mutex<Vec<String>>>) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let asked = Arc::new(std::sync::Mutex::new(Vec::new()));
        let (seen, own) = (Arc::clone(&asked), base.clone());
        tokio::spawn(async move {
            loop {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut buffer = vec![0_u8; 8192];
                let read = stream.read(&mut buffer).await.unwrap();
                let text = String::from_utf8_lossy(&buffer[..read]).into_owned();
                let line = text.lines().next().unwrap_or_default().to_owned();
                let answer = if line.contains("/v1/sign-in") {
                    assert!(!text.to_lowercase().contains("authorization:"));
                    serde_json::json!({
                        "approvals": "https://app.example.com/memory",
                        "client": Uuid::from_u128(3),
                        "issuer": format!("{own}/auth/v1"),
                    })
                } else if line.contains("/v1/organizations") {
                    serde_json::json!({ "organizations": listed })
                } else {
                    serde_json::json!({
                        "access_token": "access",
                        "refresh_token": "refresh",
                        "expires_in": 3600,
                        "token": "service",
                    })
                }
                .to_string();
                seen.lock().unwrap().push(line);
                let response = format!(
                    "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{answer}",
                    answer.len()
                );
                stream.write_all(response.as_bytes()).await.unwrap();
            }
        });
        (base, asked)
    }

    /// The person's browser: follows the address back with a code.
    fn consent(address: &str) {
        let query = address.split_once('?').unwrap().1.to_owned();
        tokio::spawn(async move {
            let get = |name: &str| {
                query
                    .split('&')
                    .find_map(|pair| pair.strip_prefix(&format!("{name}=")))
                    .map(decode)
                    .unwrap()
            };
            follow(&get("redirect_uri"), &get("state")).await;
        });
    }

    /// One test, since both sign-ins listen on the registered ports.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn signing_in_with_nothing_configured_finds_the_place_and_keeps_only_a_choice() {
        let listed =
            serde_json::json!([{ "id": Uuid::from_u128(7), "name": "Acme", "role": "member" }]);
        let (base, _) = hosted(listed).await;
        let data = scratch();
        let none = |_: &[Membership]| -> Outcome<usize> { panic!("there is one") };
        let (place, signed) = set_up(&format!("{base}/"), None, &data, consent, none)
            .await
            .unwrap();
        assert_eq!(signed.name.as_deref(), Some("Acme"));
        assert_eq!(place.service, base);
        assert_eq!(place.client, Uuid::from_u128(3));
        assert_eq!(
            place.approvals,
            format!("https://app.example.com/memory/{}", Uuid::from_u128(7))
        );
        assert!(shared(&place, &data).await.is_ok(), "the sign-in is kept");
        // Signing in again, with the place configured, names it too.
        let again = login(&place, &data, consent).await.unwrap();
        assert_eq!(again.name.as_deref(), Some("Acme"));
        let mut other = place.clone();
        other.organization = Uuid::from_u128(8);
        let unlisted = login(&other, &data, consent).await.unwrap();
        assert_eq!(unlisted.name, None, "the service did not list it");
        fs::remove_dir_all(&data).unwrap();

        let (base, asked) = hosted(serde_json::json!([])).await;
        let data = scratch();
        let none = |_: &[Membership]| -> Outcome<usize> { panic!("there are none") };
        assert!(set_up(&base, None, &data, consent, none).await.is_err());
        assert!(read(&data).unwrap().is_none(), "nothing is kept");
        assert!(
            asked
                .lock()
                .unwrap()
                .iter()
                .any(|line| line.contains("/logout")),
            "and the sign-in is ended at the platform"
        );
        fs::remove_dir_all(&data).unwrap();

        assert!(
            set_up("http://memory.example.com", None, &data, |_| (), none)
                .await
                .is_err(),
            "a service in the clear is refused before anything is asked"
        );
        let (base, asked) = hosted(serde_json::json!([])).await;
        let odd = format!("{base}/?t=evil");
        assert!(set_up(&odd, None, &data, |_| (), none).await.is_err());
        assert!(asked.lock().unwrap().is_empty(), "and so is an odd one");
    }
}
