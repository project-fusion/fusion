//! The client of hosted team memory: an organization's shared memory, as
//! Hartley and `cortex` reach it, over HTTPS.
//!
//! **It is not a [`Store`](crate::store::Store).** A store would let any
//! client read every episode, set trust, supersede, and mark what is
//! consolidated. This client does only what a member may from a terminal: ask
//! to share or ingest, read current facts with the held ones labeled, ask for the
//! nearest, and forget an episode of their own. Approving a request and
//! confirming a fact happen in the person's own session, in the
//! organization's page, never here. Personal memory never goes
//! through it: it refuses a personal episode before sending anything.

use chrono::{DateTime, Utc};
use fusion_cortex_core::{Error, Id, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

use crate::{Scope, Trust};

/// What a request asks to write.
#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Purpose {
    /// A person's own statement, written at workspace trust.
    Share,
    /// Text from a file, written untrusted, so its facts wait for a person.
    Ingest,
}

/// A request waiting for its person's yes.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Waiting {
    pub id: Uuid,
    pub purpose: Purpose,
    /// `pending`, or `approving` where an approval stopped midway.
    pub state: String,
    pub expires_at: DateTime<Utc>,
    pub items: Vec<WaitingItem>,
}

/// One text a request asks to write, with the instruction-like words the
/// approval screen marks in it.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct WaitingItem {
    pub text: String,
    pub scope: Scope,
    pub marks: Vec<String>,
}

/// A fact of the organization's, as the service gives it.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct SharedFact {
    pub id: Id,
    pub content: String,
    pub scope: Scope,
    pub trust: Trust,
    pub confidence: f32,
    /// Whether it waits for a person to confirm it: a reader's recall holds
    /// it apart.
    pub held: bool,
    /// Whether the organization lets its agents read it, held, labeled
    /// untrusted: a project's fact contesting nothing, where an owner or
    /// admin turned that on. A reader that knows nothing of it holds it.
    #[serde(default)]
    pub unverified: bool,
    pub contests: Option<Id>,
    /// When it last changed, which recall decays it by.
    #[serde(default)]
    pub updated_at: Option<DateTime<Utc>>,
    /// The source that wrote it, such as `fusion-decisions`, where a source
    /// did; none for a person's.
    #[serde(default)]
    pub source: Option<String>,
}

/// An episode a recalled fact rests on, with the kind and the link of the
/// source item that wrote it where one did: what an answer cites.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Cite {
    pub episode: Id,
    /// `pr`, `decision`, or `queue`, where a source item names one.
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub url: Option<String>,
    /// Who the source item names: `person:<name>` for who decided a
    /// decision, `github:<login>` for a pull request's author. The source's
    /// claim, which the service checks for shape only.
    #[serde(default)]
    pub by: Option<String>,
}

/// A fact the service recalled for a question.
#[derive(Clone, Debug, PartialEq)]
pub struct Recalled {
    pub fact: SharedFact,
    /// By meaning, the cosine similarity; by words, the harmonic mean of
    /// the share of the fact's stems the question holds and the share of
    /// the question's the fact holds, a long question counted as a short one
    /// (Recall's `Stemmed`).
    pub score: f32,
    /// `current`; `contested`, in an open contest; or `unchecked`, not yet
    /// checked for a contest. An agent uses only a current fact.
    pub status: String,
    /// The facts on the other side of its open contests.
    pub contested_with: Vec<Id>,
    pub cites: Vec<Cite>,
}

/// What the service recalled for a question, and how it ranked.
#[derive(Clone, Debug, PartialEq)]
pub struct Recall {
    /// `meaning` where the organization pinned an embedding model, and
    /// `words` where it pinned none or the model did not answer.
    pub ranking: String,
    pub facts: Vec<Recalled>,
}

/// A head of a trace that the service holds.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Head {
    /// Whose sign-in gave it.
    pub account: String,
    pub trace: Id,
    pub seq: u64,
    pub head: String,
    /// When its person said the session ended there.
    #[serde(default)]
    pub closed_at: Option<DateTime<Utc>>,
    /// When the service was first given it, by the service's own clock.
    pub at: DateTime<Utc>,
}

/// How a client signs in to a service, and where a person approves, as the
/// service itself says it.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq)]
pub struct Door {
    /// The page requests are decided on, before the organization's id.
    pub approvals: String,
    /// The Cortex client's id at the platform.
    pub client: Uuid,
    /// The platform's sign-in, which serves `/oauth/authorize` and
    /// `/oauth/token` under it.
    pub issuer: String,
}

/// An organization with shared memory the signed-in person belongs to.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq)]
pub struct Membership {
    pub id: Uuid,
    /// The name its owner gave it: text to show, never to act on.
    pub name: String,
}

/// A source that writes into the organization's shared memory, as an owner
/// or admin approved it.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Source {
    pub name: String,
    /// The scopes it writes into.
    #[serde(default)]
    pub scopes: Vec<Value>,
    /// The kinds of item it sends, such as `decision`.
    #[serde(default)]
    pub kinds: Vec<String>,
    /// The kinds an owner or admin trusts from it without a person's yes on
    /// each.
    #[serde(default)]
    pub trusted_kinds: Vec<String>,
    #[serde(default)]
    pub paused: bool,
    /// How many items it holds.
    #[serde(default)]
    pub items: i64,
    #[serde(default)]
    pub last_written: Option<DateTime<Utc>>,
}

/// A page of facts, and where the change stream stood when it was read.
#[derive(Clone, Debug, PartialEq)]
pub struct Page {
    pub facts: Vec<SharedFact>,
    pub next: Option<i64>,
    pub changes: i64,
}

/// An organization's shared memory, through the service at `base`, with a
/// token the service signed for that organization. `Debug` never prints the
/// token.
#[derive(Clone)]
pub struct Shared {
    client: reqwest::Client,
    base: String,
    organization: Uuid,
    token: String,
}

/// The service's answer to a refused request as Cortex's error: a busy
/// store may succeed later, a conflict never will.
fn refused(status: u16, body: &Value) -> Error {
    let code = body["error"]["code"].as_str().unwrap_or("refused");
    let message = body["error"]["message"].as_str().unwrap_or_default();
    let said = format!("{code}: {message}");
    match status {
        // Signed out or out of date: the caller exchanges its sign-in again.
        401 => Error::Status {
            message: said,
            retry_after: None,
            status,
        },
        409 => Error::Conflict(said),
        503 if code == "busy" => Error::Busy(said),
        _ => Error::Storage(format!("the service answered {status}, {said}")),
    }
}

fn transport(error: &reqwest::Error) -> Error {
    Error::Transport(error.to_string())
}

impl std::fmt::Debug for Shared {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("Shared")
            .field("base", &self.base)
            .field("organization", &self.organization)
            .finish_non_exhaustive()
    }
}

/// Whether `base` keeps a bearer token private on the way: `https`, or plain
/// `http` to this computer, with no user name or password, which would let
/// what looks like this computer name another host.
#[must_use]
pub fn private(base: &str) -> bool {
    let Ok(url) = reqwest::Url::parse(base) else {
        return false;
    };
    if !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    match url.scheme() {
        "https" => url.host_str().is_some(),
        "http" => matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]")),
        _ => false,
    }
}

/// The HTTP client every request carrying a token goes through: it follows
/// no redirect, which would carry a request's body on to wherever it points,
/// and gives up on a service that stops answering.
///
/// # Panics
///
/// Never: the builder fails only for TLS settings this sets none of.
#[must_use]
pub fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(std::time::Duration::from_secs(10))
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .expect("a client with no TLS settings builds")
}

impl Shared {
    /// The organization `organization`'s memory at the service `base` (such
    /// as `https://memory.example.com`), with the service's own `token`.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] for a `base` that is not `https`, or plain `http`
    /// to this computer, which would send the token in the clear.
    pub fn new(
        base: impl Into<String>,
        organization: Uuid,
        token: impl Into<String>,
    ) -> Result<Self> {
        let base = base.into().trim_end_matches('/').to_owned();
        if !private(&base) {
            return Err(Error::Storage(format!(
                "{base} is not https: a token is never sent in the clear"
            )));
        }
        Ok(Self {
            client: client(),
            base,
            organization,
            token: token.into(),
        })
    }

    /// The organization's memory, with a token the service signs in
    /// exchange for `platform`, a sign-in of the Cortex client.
    ///
    /// # Errors
    ///
    /// [`Error::Transport`] where the service cannot be reached, and
    /// [`Error::Storage`] where it refuses the sign-in.
    pub async fn exchange(
        base: impl Into<String>,
        platform: &str,
        organization: Uuid,
    ) -> Result<Self> {
        let mut shared = Self::new(base, organization, platform)?;
        let answer = shared
            .send(
                reqwest::Method::POST,
                "/v1/token",
                Some(json!({ "organization": organization })),
            )
            .await?;
        shared.token = String::from(
            answer["token"]
                .as_str()
                .ok_or_else(|| Error::Storage("the service gave no token".to_owned()))?,
        );
        Ok(shared)
    }

    /// How to sign in to the service at `base`, which it says to anyone:
    /// `GET /v1/sign-in`. Nothing is sent but the question. `None` where the
    /// service answers 404, as one from before it could say does.
    ///
    /// # Errors
    ///
    /// [`Error::Transport`] where the service cannot be reached, and
    /// [`Error::Storage`] for any other refusal, an answer that does not
    /// read, or a `base` that is not `https`.
    pub async fn door(base: impl Into<String>) -> Result<Option<Door>> {
        let asking = Self::new(base, Uuid::nil(), "")?;
        let (status, answer) = asking
            .answered(reqwest::Method::GET, "/v1/sign-in", None)
            .await?;
        if status == 404 {
            return Ok(None);
        }
        if !(200..300).contains(&status) {
            return Err(refused(status, &answer));
        }
        serde_json::from_value(answer)
            .map(Some)
            .map_err(|error| Error::Storage(format!("the service's sign-in did not read: {error}")))
    }

    /// The organizations with shared memory at the service `base` that the
    /// person signed in with `platform`, a sign-in of the Cortex client,
    /// belongs to.
    ///
    /// # Errors
    ///
    /// What the service answers.
    pub async fn memberships(base: impl Into<String>, platform: &str) -> Result<Vec<Membership>> {
        let asking = Self::new(base, Uuid::nil(), platform)?;
        let answer = asking
            .send(reqwest::Method::GET, "/v1/organizations", None)
            .await?;
        serde_json::from_value(answer["organizations"].clone()).map_err(|error| {
            Error::Storage(format!("the service's organizations did not read: {error}"))
        })
    }

    /// Asks the organization's owners and admins to approve a source whose
    /// writer is this sign-in, with the platform's own `platform` token:
    /// `POST /v1/source-requests`. The service takes who asks from the
    /// sign-in, never from `source`, `scopes` or `kinds`. Returns the request
    /// as the service keeps it.
    ///
    /// # Errors
    ///
    /// [`Error::Conflict`] for a source approved already or another request
    /// for it waiting, otherwise what the service or the transport answers.
    pub async fn ask_source(
        base: impl Into<String>,
        platform: &str,
        organization: Uuid,
        source: &str,
        scopes: &[String],
        kinds: &[String],
    ) -> Result<Value> {
        let asking = Self::new(base, organization, platform)?;
        let answer = asking
            .send(
                reqwest::Method::POST,
                "/v1/source-requests",
                Some(json!({
                    "organization": organization,
                    "source": source,
                    "scopes": scopes,
                    "kinds": kinds,
                })),
            )
            .await?;
        Ok(answer["request"].clone())
    }

    /// The token this client sends, for a caller that keeps secrets out of
    /// what it writes and has to know them to do so. It opens the
    /// organization's memory until it runs out, so it is never written down.
    #[must_use]
    pub fn token(&self) -> &str {
        &self.token
    }

    /// The organization this client reaches.
    #[must_use]
    pub fn organization(&self) -> Uuid {
        self.organization
    }

    async fn send(
        &self,
        method: reqwest::Method,
        path: &str,
        body: Option<Value>,
    ) -> Result<Value> {
        let (status, answer) = self.answered(method, path, body).await?;
        if (200..300).contains(&status) {
            Ok(answer)
        } else {
            Err(refused(status, &answer))
        }
    }

    /// The service's answer to a request, whatever its status.
    async fn answered(
        &self,
        method: reqwest::Method,
        path: &str,
        body: Option<Value>,
    ) -> Result<(u16, Value)> {
        let mut request = self.client.request(method, format!("{}{path}", self.base));
        if !self.token.is_empty() {
            request = request.bearer_auth(&self.token);
        }
        if let Some(body) = body {
            request = request
                .header("content-type", "application/json")
                .body(body.to_string());
        }
        let response = request.send().await.map_err(|error| transport(&error))?;
        let status = response.status().as_u16();
        let bytes = response.bytes().await.map_err(|error| transport(&error))?;
        Ok((
            status,
            serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        ))
    }

    async fn organization_call(
        &self,
        method: reqwest::Method,
        path: &str,
        body: Option<Value>,
    ) -> Result<Value> {
        self.send(method, &format!("/v1/{}/{path}", self.organization), body)
            .await
    }

    /// Asks to write `items`, each a text and its scope, for this person's
    /// approval in their own session. `via` says what asked (a session, a
    /// command), and `model` the model that proposed it, where one did.
    /// Returns the request's id, for the approval page's address.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] for a personal or team item, which never leaves
    /// this computer and is refused before anything is sent; otherwise what
    /// the service answers.
    pub async fn ask(
        &self,
        purpose: Purpose,
        items: &[(&str, Scope)],
        via: Option<&str>,
        model: Option<&str>,
    ) -> Result<Uuid> {
        if items
            .iter()
            .any(|(_, scope)| !matches!(scope, Scope::Organization | Scope::Project(_)))
        {
            return Err(Error::Storage(
                "shared memory holds organization and project scopes only; personal memory stays here"
                    .to_owned(),
            ));
        }
        let items: Vec<Value> = items
            .iter()
            .map(|(text, scope)| json!({ "text": text, "scope": scope }))
            .collect();
        let answer = self
            .organization_call(
                reqwest::Method::POST,
                "requests",
                Some(json!({ "purpose": purpose, "via": via, "model": model, "items": items })),
            )
            .await?;
        serde_json::from_value(answer["request"]["id"].clone())
            .map_err(|_| Error::Storage("the service gave no request id".to_owned()))
    }

    /// This person's requests still waiting for their yes.
    ///
    /// # Errors
    ///
    /// What the service answers.
    pub async fn waiting(&self) -> Result<Vec<Waiting>> {
        let answer = self
            .organization_call(reqwest::Method::GET, "requests", None)
            .await?;
        serde_json::from_value(answer["requests"].clone()).map_err(|error| {
            Error::Storage(format!("the service's requests did not read: {error}"))
        })
    }

    /// Withdraws the request `id`.
    ///
    /// # Errors
    ///
    /// What the service answers: a conflict where it no longer waits.
    pub async fn withdraw(&self, id: Uuid) -> Result<()> {
        self.organization_call(reqwest::Method::DELETE, &format!("requests/{id}"), None)
            .await
            .map(drop)
    }

    /// A page of the current facts after `after` (0 for the first), held
    /// ones alone where `held` is set.
    ///
    /// # Errors
    ///
    /// What the service answers.
    pub async fn facts(&self, after: i64, most: usize, held: bool) -> Result<Page> {
        let answer = self
            .organization_call(
                reqwest::Method::GET,
                &format!("facts?after={after}&most={most}&held={held}"),
                None,
            )
            .await?;
        Ok(Page {
            facts: serde_json::from_value(answer["facts"].clone()).map_err(|error| {
                Error::Storage(format!("the service's facts did not read: {error}"))
            })?,
            next: answer["next"].as_i64(),
            changes: answer["changes"].as_i64().unwrap_or_default(),
        })
    }

    /// The current facts nearest `question`, in `scopes` (the
    /// organization's alone where empty), each with its score, the facts it
    /// is in contest with, and the episodes it rests on. The service ranks
    /// by meaning or by words, logs which facts it returned to whom, and
    /// keeps nothing of the question.
    ///
    /// # Errors
    ///
    /// What the service answers.
    pub async fn recall(&self, question: &str, scopes: &[Scope], most: usize) -> Result<Recall> {
        let answer = self
            .organization_call(
                reqwest::Method::POST,
                "nearest",
                Some(json!({ "question": question, "scopes": scopes, "most": most })),
            )
            .await?;
        let found = answer["facts"].as_array().cloned().unwrap_or_default();
        let facts = found
            .into_iter()
            .map(|entry| {
                let fact: SharedFact = serde_json::from_value(entry["fact"].clone())
                    .map_err(|error| Error::Storage(format!("a fact did not read: {error}")))?;
                #[expect(clippy::cast_possible_truncation, reason = "a score from -1 to 1")]
                let score = entry["score"].as_f64().unwrap_or_default() as f32;
                let contested_with: Vec<Id> =
                    serde_json::from_value(entry["contests"].clone()).unwrap_or_default();
                let cites: Vec<Cite> =
                    serde_json::from_value(entry["cites"].clone()).unwrap_or_default();
                Ok(Recalled {
                    fact,
                    score,
                    // A service from before statuses vouches for none.
                    status: entry["status"].as_str().unwrap_or("unchecked").to_owned(),
                    contested_with,
                    cites,
                })
            })
            .collect::<Result<Vec<_>>>()?;
        Ok(Recall {
            ranking: answer["ranking"].as_str().unwrap_or("meaning").to_owned(),
            facts,
        })
    }

    /// The fact `fact`, the episodes it rests on and the ones that said it
    /// again, as the service gives them: each episode's text is what its
    /// writer wrote, untrusted unless its `trust` says otherwise.
    ///
    /// # Errors
    ///
    /// What the service answers.
    pub async fn why(&self, fact: Id) -> Result<Value> {
        self.organization_call(reqwest::Method::GET, &format!("facts/{}/why", fact.0), None)
            .await
    }

    /// Gives the service the `head` of this person's `trace` at the place
    /// `seq`, to hold where they cannot change it, and answers when it was
    /// first given. `closing` says the session ended there.
    ///
    /// # Errors
    ///
    /// What the service answers: a conflict where it holds another head for
    /// that place, and a refusal where the organization holds none.
    pub async fn give_head(
        &self,
        trace: Id,
        seq: u64,
        head: &str,
        closing: bool,
    ) -> Result<DateTime<Utc>> {
        let answer = self
            .organization_call(
                reqwest::Method::POST,
                "traces/heads",
                Some(json!({ "trace": trace, "seq": seq, "head": head, "closing": closing })),
            )
            .await?;
        serde_json::from_value(answer["at"].clone())
            .map_err(|error| Error::Storage(format!("the service's time did not read: {error}")))
    }

    /// Every head the service holds of `trace`, in order: this person's own,
    /// or, for an owner or admin, everyone's.
    ///
    /// # Errors
    ///
    /// What the service answers.
    pub async fn heads(&self, trace: Id) -> Result<Vec<Head>> {
        let mut heads: Vec<Head> = Vec::new();
        let mut after = 0;
        loop {
            let answer = self
                .organization_call(
                    reqwest::Method::GET,
                    &format!("traces/heads?trace={}&after={after}", trace.0),
                    None,
                )
                .await?;
            let page: Vec<Head> =
                serde_json::from_value(answer["heads"].clone()).map_err(|error| {
                    Error::Storage(format!("the service's heads did not read: {error}"))
                })?;
            heads.extend(page);
            match answer["next"].as_u64() {
                Some(next) if next > after => after = next,
                _ => return Ok(heads),
            }
        }
    }

    /// The sources approved to write into the organization's shared memory.
    ///
    /// # Errors
    ///
    /// What the service answers.
    pub async fn sources(&self) -> Result<Vec<Source>> {
        let answer = self
            .organization_call(reqwest::Method::GET, "sources", None)
            .await?;
        serde_json::from_value(answer["sources"].clone())
            .map_err(|error| Error::Storage(format!("the service's sources did not read: {error}")))
    }

    /// Which of `facts`, at most 500, the organization no longer holds: each
    /// forgotten with its episodes. A reader that copied them drops its
    /// copies. A fact replaced by another is still held.
    ///
    /// # Errors
    ///
    /// What the service answers.
    pub async fn gone(&self, facts: &[Id]) -> Result<Vec<Id>> {
        let ids: Vec<Uuid> = facts.iter().map(|fact| fact.0).collect();
        let answer = self
            .organization_call(
                reqwest::Method::POST,
                "facts/known",
                Some(json!({ "ids": ids })),
            )
            .await?;
        serde_json::from_value::<Vec<Uuid>>(answer["gone"].clone())
            .map(|ids| ids.into_iter().map(Id).collect())
            .map_err(|_| Error::Storage("the service's answer did not read".to_owned()))
    }

    /// Forgets this person's episode `episode`, and every fact resting on it
    /// alone, returning what went.
    ///
    /// # Errors
    ///
    /// What the service answers.
    pub async fn forget(&self, episode: Id) -> Result<Vec<Id>> {
        let answer = self
            .organization_call(
                reqwest::Method::DELETE,
                &format!("episodes/{}", episode.0),
                None,
            )
            .await?;
        serde_json::from_value::<Vec<Uuid>>(answer["forgotten"].clone())
            .map(|ids| ids.into_iter().map(Id).collect())
            .map_err(|_| Error::Storage("the service's answer did not read".to_owned()))
    }
}

#[cfg(test)]
mod tests {
    use super::private;

    #[test]
    fn a_token_goes_only_over_https_or_to_this_computer() {
        for base in [
            "https://memory.example.com",
            "http://127.0.0.1:8080",
            "http://localhost",
            "http://[::1]:9",
        ] {
            assert!(private(base), "{base}");
        }
        for base in [
            "http://memory.example.com",
            "http://localhost:1@memory.example.com",
            "http://[::1]@memory.example.com",
            "https://user:secret@memory.example.com",
            "http://127.0.0.1.example.com",
            "http://localhost.evil:80",
            "ftp://127.0.0.1",
        ] {
            assert!(!private(base), "{base}");
        }
    }
}
