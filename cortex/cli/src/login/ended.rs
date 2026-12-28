//! Signing out: the file first, then the platform.

use std::{
    fs::{self},
    path::Path,
    time::Duration,
};

use chrono::Utc;
use fusion_cortex_engram::shared::{client, private};
use fusion_rules::error::Outcome;

use super::{
    cannot,
    kept::{credentials_path, folder, lock, read_loose, Credentials, Left},
    place::written,
    tokens::{ask, refreshing, Unanswered},
    MARGIN,
};

/// How long the platform still renews a refresh token that was used, and a
/// second more: Supabase's reuse interval, 10 seconds unless set.
const GRACE: Duration = if cfg!(test) {
    Duration::from_millis(10)
} else {
    Duration::from_secs(11)
};

/// What became of a sign-in's session at its platform.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(super) enum Ending {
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
pub(super) async fn end(kept: &Credentials) -> Ending {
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
pub(super) async fn spent(mut kept: Credentials) -> Ending {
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
