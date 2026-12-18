//! The service's own tokens: what a platform sign-in is exchanged for, bound
//! to one organization, and checked on every request.

use aws_lc_rs::{
    rand::SystemRandom,
    signature::{self, Ed25519KeyPair, KeyPair, UnparsedPublicKey},
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{Refusal, Role};

/// How long a token the service signs holds: long enough for a session's
/// burst of calls, short enough that a removed member's token dies soon even
/// if the membership check were missed.
pub const LIFETIME: Duration = Duration::minutes(15);

/// How far the service's clock and another's may differ: a sign-in time or
/// an issue time this far ahead of now still holds, and no further.
pub const SKEW: Duration = Duration::minutes(1);

/// What every token the service signs says it is for, inside the signed
/// text, so a signature this key makes for anything else never holds here.
const AUDIENCE: &str = "cortex-hosted.v1";

/// What a token lets its holder do.
#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    /// A member's, from a Cortex client's sign-in: asks to share, reads, asks
    /// for the nearest, and forgets or withdraws their own; never approves,
    /// confirms, or decides about anyone else's memory.
    Member,
    /// A person's own session's, for a page: reads, asks for the nearest
    /// (the workbench's Ask), follows the stream, and approves a pending
    /// request.
    View,
    /// A source's writer's: writes the items of the one source it names, and
    /// nothing else; it reads nothing and decides nothing.
    Source,
}

/// What a token the service signed says.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct Claims {
    pub kind: Kind,
    pub organization: Uuid,
    pub account: String,
    /// When the person last signed in for real, which a confirmation checks.
    pub signed_in_at: DateTime<Utc>,
    pub issued_at: DateTime<Utc>,
    pub expires_at: DateTime<Utc>,
    /// The source a [`Kind::Source`] token writes, and nothing for any other.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
}

/// The keys the service signs its tokens with and checks them against.
///
/// **One key signs; every key it lists checks.** To rotate, start the
/// service with the new key signing and the old one's public half still
/// listed for [`LIFETIME`] and [`SKEW`] together, then drop it.
///
/// **The private key is the caller's to keep.** [`Keys::generate`] hands back
/// its PKCS#8 document once, to store as a secret; nothing here writes it
/// anywhere, and `Debug` never prints it.
pub struct Keys {
    id: String,
    pair: Ed25519KeyPair,
    checks: Vec<(String, Vec<u8>)>,
}

impl std::fmt::Debug for Keys {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        // The private key is never printed.
        let ids: Vec<&str> = self.checks.iter().map(|(id, _)| id.as_str()).collect();
        formatter
            .debug_struct("Keys")
            .field("signing", &self.id)
            .field("checking", &ids)
            .finish_non_exhaustive()
    }
}

/// Whether `id` may name a key: letters, digits and hyphens, so a token's
/// first part never holds a separator.
fn plain(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
}

impl Keys {
    /// The key `id`, from its PKCS#8 document, signing and checking.
    ///
    /// # Errors
    ///
    /// A sentence saying what is wrong, for a malformed id or document.
    pub fn from_pkcs8(id: &str, pkcs8: &[u8]) -> Result<Self, String> {
        if !plain(id) {
            return Err(format!(
                "`{id}` is not a key id: letters, digits and hyphens"
            ));
        }
        let pair = Ed25519KeyPair::from_pkcs8(pkcs8)
            .map_err(|_| format!("the key {id} is not an Ed25519 PKCS#8 document"))?;
        let public = pair.public_key().as_ref().to_vec();
        Ok(Self {
            id: id.to_owned(),
            pair,
            checks: vec![(id.to_owned(), public)],
        })
    }

    /// A new key `id`, and its PKCS#8 document to keep.
    ///
    /// # Errors
    ///
    /// A sentence, where the system cannot make one.
    pub fn generate(id: &str) -> Result<(Self, Vec<u8>), String> {
        let document = Ed25519KeyPair::generate_pkcs8(&SystemRandom::new())
            .map_err(|_| "the system could not make a key".to_owned())?;
        let pkcs8 = document.as_ref().to_vec();
        Ok((Self::from_pkcs8(id, &pkcs8)?, pkcs8))
    }

    /// The same keys, also checking tokens the key `id` signed, by its public
    /// half: a key being rotated out.
    ///
    /// # Errors
    ///
    /// A sentence, for a malformed id or a public key of the wrong length.
    pub fn also_checking(mut self, id: &str, public: &[u8]) -> Result<Self, String> {
        if !plain(id) || public.len() != 32 {
            return Err(format!(
                "`{id}` with a {}-byte key is no Ed25519 key",
                public.len()
            ));
        }
        if self.checks.iter().any(|(listed, _)| listed == id) {
            return Err(format!("the key id {id} is already listed"));
        }
        self.checks.push((id.to_owned(), public.to_vec()));
        Ok(self)
    }

    /// The signing key's id and public half, for another service to list.
    #[must_use]
    pub fn public(&self) -> (&str, &[u8]) {
        (&self.id, self.pair.public_key().as_ref())
    }

    /// `claims` as a token: `<key id>.<claims>.<signature>`, each part
    /// base64url, the signature over the first two.
    #[must_use]
    pub fn sign(&self, claims: &Claims) -> String {
        // Claims of plain fields always serialize.
        let body = serde_json::to_vec(claims).unwrap_or_default();
        let signed = format!("{}.{}", self.id, URL_SAFE_NO_PAD.encode(body));
        let signature = self.pair.sign(format!("{AUDIENCE}.{signed}").as_bytes());
        format!("{signed}.{}", URL_SAFE_NO_PAD.encode(signature.as_ref()))
    }

    /// What `token` says, where a listed key signed it and it holds at `now`.
    ///
    /// # Errors
    ///
    /// `401 signed_out` for a token that is malformed, signed by no listed
    /// key, or out of date.
    pub fn check(&self, token: &str, now: DateTime<Utc>) -> Result<Claims, Refusal> {
        let refused = || Refusal::signed_out("The token does not hold: sign in again.");
        let mut parts = token.split('.');
        let (Some(id), Some(body), Some(signature), None) =
            (parts.next(), parts.next(), parts.next(), parts.next())
        else {
            return Err(refused());
        };
        let (_, public) = self
            .checks
            .iter()
            .find(|(known, _)| known == id)
            .ok_or_else(refused)?;
        let signature = URL_SAFE_NO_PAD.decode(signature).map_err(|_| refused())?;
        UnparsedPublicKey::new(&signature::ED25519, public)
            .verify(format!("{AUDIENCE}.{id}.{body}").as_bytes(), &signature)
            .map_err(|_| refused())?;
        let body = URL_SAFE_NO_PAD.decode(body).map_err(|_| refused())?;
        let claims: Claims = serde_json::from_slice(&body).map_err(|_| refused())?;
        // A token signed with a longer life than this service gives, or
        // issued in the future, was not made by `sign` as it is.
        if claims.issued_at > now + SKEW || claims.expires_at - claims.issued_at > LIFETIME {
            return Err(refused());
        }
        if claims.expires_at <= now {
            return Err(Refusal::new(
                401,
                "expired",
                "The token is out of date: ask for a new one.",
            ));
        }
        Ok(claims)
    }
}

/// Who is asking, once the service's token held and the authorizer said they
/// are still a member.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Caller {
    pub kind: Kind,
    pub organization: Uuid,
    pub account: String,
    /// The role the authorizer gives now, not the one when the token was
    /// signed.
    pub role: Role,
    pub signed_in_at: DateTime<Utc>,
    /// When the service signed the token: a source's writer token signed
    /// before the source was last approved writes nothing.
    pub issued_at: DateTime<Utc>,
    /// When the token runs out: a stream it opened closes then, and the
    /// client opens another with a new token.
    pub expires_at: DateTime<Utc>,
    /// The source a [`Kind::Source`] token writes.
    pub source: Option<String>,
}

impl Caller {
    /// Whether the caller is an owner or admin asking from their own session:
    /// what a decision about someone else's memory takes.
    #[must_use]
    pub fn decides_from_a_session(&self) -> bool {
        self.role.decides() && self.kind == Kind::View
    }

    /// The author the service writes for the caller: `account:<id>`, or a
    /// source's writer's `source:<name>`.
    #[must_use]
    pub fn author(&self) -> String {
        match (&self.kind, &self.source) {
            (Kind::Source, Some(source)) => crate::sources::author(source),
            _ => format!("account:{}", self.account),
        }
    }
}
