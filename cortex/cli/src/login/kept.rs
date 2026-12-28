//! The sign-in this computer keeps, and what it still has to clean up.

use std::{
    fmt::{self},
    fs::{self, File, OpenOptions},
    io::Write as _,
    path::{Path, PathBuf},
    time::Duration,
};

use chrono::{DateTime, Utc};
use fusion_cortex_engram::shared::Shared;
use fusion_rules::error::{Failure, Outcome};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{cannot, ended::end, place::Place, refused_by_service, tokens::Tokens};
use crate::memory::Copier;

/// The platform's tokens for one place, as the credentials file keeps them.
#[derive(Clone, Deserialize, Serialize)]
pub(super) struct Credentials {
    pub(super) access: String,
    pub(super) client: Uuid,
    pub(super) expires_at: DateTime<Utc>,
    pub(super) issuer: String,
    pub(super) organization: Uuid,
    pub(super) refresh: String,
    pub(super) service: String,
    /// This sign-in's own id, made at `cortex login`, which the copies of
    /// shared facts it placed in this computer's traces carry, so signing
    /// out deletes those alone.
    #[serde(default)]
    pub(super) sign_in: Uuid,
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
pub(super) fn folder(data: &Path) -> PathBuf {
    data.join("cortex")
}

/// The sign-in `old` was, where `new` signs in to the same organization,
/// at the same platform, as the same client: signing in again is the same
/// sign-in to the copies it placed.
pub(super) fn same_sign_in(old: Option<&Credentials>, new: &Credentials) -> Option<Uuid> {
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
pub(super) fn remember(data: &Path, copier: Copier) -> Outcome<()> {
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

pub(super) fn credentials_path(data: &Path) -> PathBuf {
    folder(data).join("credentials.json")
}

/// `tokens` as the sign-in for `place`, a new one.
pub(super) fn credentials(place: &Place, tokens: Tokens) -> Credentials {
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
pub(super) async fn keep(place: &Place, tokens: Tokens, data: &Path) -> Outcome<()> {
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

/// Holds the credentials lock until dropped, waiting at most a minute for
/// another command to let it go.
pub(super) async fn lock(data: &Path) -> Outcome<File> {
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
pub(super) fn read_loose(data: &Path) -> Option<Credentials> {
    let text = fs::read_to_string(credentials_path(data)).ok()?;
    serde_json::from_str(&text).ok()
}

/// The kept credentials, or none.
///
/// # Errors
///
/// [`Failure`] where the file cannot be read, does not parse, or others on
/// this computer could read it.
pub(super) fn read(data: &Path) -> Outcome<Option<Credentials>> {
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
pub(super) fn write(data: &Path, kept: &Credentials) -> Outcome<()> {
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
