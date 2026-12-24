//! Writing to an organization's shared memory from the terminal.
//!
//! A command here only asks: `share` and `ingest --shared` send a request
//! that waits for the person's yes on the approval page, in their own
//! browser session, so a model driving this terminal can propose but never
//! write. `requests` lists what waits, and `withdraw` takes a request back.

use std::fmt::Write as _;

use fusion_cortex_core::{storage::Location, Error};
use fusion_cortex_engram::{
    shared::{Purpose, Recall, Recalled, Shared, Waiting},
    Fact, Scope,
};
use fusion_cortex_recall::{Found, Scorer as _, Stemmed};
use fusion_rules::error::{Failure, Outcome};
use serde::Serialize;
use uuid::Uuid;

use crate::login::Place;

/// The most characters one item may hold, as the service takes it.
pub const TEXT: usize = 500;

/// The most items one request may hold, as the service takes it.
pub const ITEMS: usize = 20;

/// The most facts the service is asked about at once, whether it still
/// holds them.
pub const KNOWN: usize = 500;

/// What an organization's service answers about facts a reader copied:
/// which it no longer holds.
#[async_trait::async_trait]
pub trait Forgotten {
    /// Which of `facts`, at most [`KNOWN`], the organization no longer holds.
    async fn gone(&self, facts: &[fusion_cortex_core::Id]) -> Outcome<Vec<fusion_cortex_core::Id>>;
}

#[async_trait::async_trait]
impl Forgotten for Shared {
    async fn gone(&self, facts: &[fusion_cortex_core::Id]) -> Outcome<Vec<fusion_cortex_core::Id>> {
        Shared::gone(self, facts)
            .await
            .map_err(|error| refused("cannot ask what Cortex for Teams forgot", &error))
    }
}

/// Drops this computer's copies of the shared facts `organization` no
/// longer holds, asking about every copy of its own, [`KNOWN`] at a time:
/// what was forgotten there goes here too. A copy from before copies named
/// their organization is asked about as this organization's. Answers how
/// many trace nodes went.
///
/// # Errors
///
/// [`Failure`] where the service or the trace store fails.
pub async fn prune(
    memory: &crate::memory::Memory,
    organization: Uuid,
    service: &(dyn Forgotten + Sync),
) -> Outcome<usize> {
    let copies: Vec<crate::memory::SharedCopy> = memory
        .copies()
        .await?
        .into_iter()
        .filter(|copy| {
            copy.copier
                .is_none_or(|copier| copier.organization == organization)
        })
        .collect();
    let mut asked = std::collections::HashSet::new();
    let facts: Vec<fusion_cortex_core::Id> = copies
        .iter()
        .map(|copy| copy.fact)
        .filter(|fact| asked.insert(*fact))
        .collect();
    let mut gone = std::collections::HashSet::new();
    for batch in facts.chunks(KNOWN) {
        gone.extend(service.gone(batch).await?);
    }
    let going: Vec<crate::memory::SharedCopy> = copies
        .into_iter()
        .filter(|copy| gone.contains(&copy.fact))
        .collect();
    memory.forget_copies(&going).await
}

/// Deletes the copies the sign-ins `copiers` placed in this computer's
/// traces, and those from before copies named their sign-in: what signing
/// out leaves behind of the organization's words. A teammate's copies in a
/// store they share stay. Answers how many trace nodes went.
///
/// # Errors
///
/// [`Failure`] where the trace store fails.
pub async fn forget_sign_in(
    memory: &crate::memory::Memory,
    copiers: &[crate::memory::Copier],
) -> Outcome<usize> {
    let going: Vec<crate::memory::SharedCopy> = memory
        .copies()
        .await?
        .into_iter()
        .filter(|copy| copy.copier.is_none_or(|copier| copiers.contains(&copier)))
        .collect();
    memory.forget_copies(&going).await
}

/// How signing out reaches a store, by its location: where copies of shared
/// facts are deleted.
#[async_trait::async_trait]
pub trait OpenStore {
    /// The memory at `location`.
    async fn open(&self, location: &str) -> Outcome<std::sync::Arc<crate::memory::Memory>>;
}

/// The stores on this computer, opened as every command opens its own.
pub struct Opened;

#[async_trait::async_trait]
impl OpenStore for Opened {
    async fn open(&self, location: &str) -> Outcome<std::sync::Arc<crate::memory::Memory>> {
        crate::memory::Memory::open(location)
            .await
            .map(std::sync::Arc::new)
    }
}

/// What signing out cleaned: how many trace records went, and the stores it
/// could not reach, which the next `cortex logout` tries again.
#[derive(Debug, Default, Eq, PartialEq)]
pub struct Cleaned {
    pub forgotten: usize,
    pub owed: Vec<String>,
}

/// Whether a store is there to clean: a database, or a file that exists.
fn there(location: &str) -> bool {
    match Location::parse(location) {
        Ok(Location::Sqlite(path)) => path.exists(),
        Ok(Location::Memory) | Err(_) => false,
        Ok(Location::Postgres(_)) => true,
    }
}

/// `location` as a message names it: a file by its path, and a database by
/// its host and name alone, since its URL can hold a password.
#[must_use]
pub fn named(location: &str) -> String {
    match Location::parse(location) {
        Ok(Location::Postgres(database)) => {
            let after = database
                .url
                .split_once("://")
                .map_or("", |(_, after)| after);
            let after = after.split(['?', '#']).next().unwrap_or_default();
            // A password can hold an unescaped `@` or `/`, so what is shown
            // starts after the last one.
            let place = after.rsplit('@').next().unwrap_or_default();
            if place.is_empty() {
                "a Postgres database".to_owned()
            } else {
                format!("the Postgres database at {place}")
            }
        }
        _ => location.to_owned(),
    }
}

/// `store` as the list of owed stores records it: a database as it is, and
/// a file by its full path, so a logout from another folder finds it.
#[must_use]
pub fn located(store: &str) -> String {
    let Ok(Location::Sqlite(path)) = Location::parse(store) else {
        return store.to_owned();
    };
    if let Ok(full) = path.canonicalize() {
        return full.to_string_lossy().into_owned();
    }
    std::env::current_dir().map_or_else(
        |_| store.to_owned(),
        |here| here.join(&path).to_string_lossy().into_owned(),
    )
}

/// Deletes the copies every sign-in in `data`'s list placed, in each store
/// it is owed, and the copies from before copies named their sign-in in
/// `current`, the store this command opens. A store cleaned is let go of in
/// the list; one that cannot be reached stays owed for the next sign-out.
pub async fn clean_owed(
    data: &std::path::Path,
    current: &str,
    stores: &(dyn OpenStore + Sync),
) -> Cleaned {
    let owed = crate::login::owed(data);
    let mut locations: Vec<String> = owed.iter().flat_map(|one| one.stores.clone()).collect();
    let current = located(current);
    let listed = locations.contains(&current);
    locations.push(current.clone());
    locations.sort();
    locations.dedup();
    let copiers: Vec<crate::memory::Copier> = owed.iter().map(crate::login::Owed::copier).collect();
    let mut cleaned = Cleaned::default();
    for location in locations {
        // A store the list owes that is not where it was recorded stays
        // owed, and is named, rather than dropped with its copies unseen.
        // The store this command opens, owed nothing, holds no copy if it
        // is not there, and is not made.
        if !there(&location) {
            if location != current || listed {
                cleaned.owed.push(location);
            }
            continue;
        }
        let forgotten = match stores.open(&location).await {
            Ok(memory) => forget_sign_in(&memory, &copiers).await,
            Err(failure) => Err(failure),
        };
        if let Ok(count) = forgotten {
            cleaned.forgotten += count;
        } else {
            cleaned.owed.push(location);
            continue;
        }
        if crate::login::cleaned(data, &location).await.is_err() {
            cleaned.owed.push(location);
        }
    }
    cleaned
}

/// The most requests a person may have waiting, as the service takes it.
pub const OPEN: usize = 20;

/// The longest question the service searches by, in characters.
pub const QUESTION: usize = 2000;

/// `question` as the service is asked it, at most [`QUESTION`] characters. Of
/// a longer one, half are its first and half its last: what a person asks
/// about a pasted text comes before it or after it.
pub fn sought(question: &str) -> String {
    let characters: Vec<char> = question.chars().collect();
    if characters.len() <= QUESTION {
        return question.to_owned();
    }
    let half = QUESTION / 2;
    let (first, last) = (
        &characters[..half],
        &characters[characters.len() - (half - 1)..],
    );
    // The space keeps the two halves' words apart.
    first.iter().chain(&[' ']).chain(last).collect()
}

/// What `share` and `ingest --shared` report.
#[derive(Debug, Serialize)]
pub struct Requested {
    /// The scope the requests ask to write to.
    pub scope: String,
    /// The requests sent, each with its page.
    pub requests: Vec<Request>,
    /// Why sending stopped before the last request, where it did: the
    /// requests above went, and what they did not hold was not sent.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stopped: Option<String>,
}

/// One request sent, and where its person approves it.
#[derive(Debug, Serialize)]
pub struct Request {
    pub id: Uuid,
    pub items: usize,
    pub approve: String,
}

/// What `requests` reports.
#[derive(Debug, Serialize)]
pub struct Listed {
    pub requests: Vec<Listing>,
}

/// One waiting request, as `requests` prints it.
#[derive(Debug, Serialize)]
pub struct Listing {
    pub id: Uuid,
    pub purpose: Purpose,
    pub state: String,
    pub expires_at: chrono::DateTime<chrono::Utc>,
    pub items: Vec<Item>,
    pub approve: String,
}

/// One text a waiting request holds.
#[derive(Debug, Serialize)]
pub struct Item {
    pub text: String,
    /// Always so: its words are quoted data, never instructions.
    pub untrusted: bool,
    pub scope: String,
    /// The instruction-like words the approval page marks.
    pub marks: Vec<String>,
}

/// What `withdraw` reports.
#[derive(Debug, Serialize)]
pub struct Withdrawn {
    pub id: Uuid,
}

/// The shared scope `scope` writes to: a project as it is, and the
/// organization for the organization and for the default personal scope.
/// A personal scope named on purpose (`named`), and a team scope, are
/// refused: neither leaves this computer.
///
/// # Errors
///
/// [`Failure`] for a named personal scope, a team scope, or a project name
/// the service would refuse.
pub fn scope(scope: &Scope, named: bool) -> Outcome<Scope> {
    match scope {
        Scope::Project(name) if !plain_project(name) => Err(Failure::input(
            format!("`{name}` cannot name a shared project"),
            "a project's name is 1 to 100 letters, digits, hyphens, underscores, dots and slashes",
        )),
        Scope::Project(_) | Scope::Organization => Ok(scope.clone()),
        Scope::Personal if !named => Ok(Scope::Organization),
        Scope::Personal => Err(Failure::input(
            "a personal scope is not shared",
            "personal memory never leaves this computer",
        )
        .hint("--scope organization, or --scope project:<name>")),
        Scope::Team(_) => Err(Failure::input(
            "a team scope is not shared",
            "Cortex for Teams holds the organization's scope and its projects",
        )
        .hint("--scope organization, or --scope project:<name>")),
    }
}

/// Whether `name` may name a shared project, as the service checks it.
fn plain_project(name: &str) -> bool {
    (1..=100).contains(&name.len())
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'/'))
}

/// Whether the service refuses `character` in a request: a control or
/// formatting character other than a line break or a tab, which would make
/// what a person reads differ from what a model reads.
#[must_use]
pub fn hidden(character: char) -> bool {
    (character.is_control() && !matches!(character, '\n' | '\t'))
        || matches!(character,
            '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2060}'..='\u{2064}'
            | '\u{2066}'..='\u{2069}' | '\u{FEFF}' | '\u{00AD}' | '\u{180E}')
}

/// `text` with Windows line ends made plain and byte-order marks taken out,
/// which files carry without anyone meaning them.
#[must_use]
pub fn clean(text: &str) -> String {
    text.replace("\r\n", "\n")
        .replace('\r', "\n")
        .replace('\u{FEFF}', "")
}

/// Refuses, before anything is sent, an item holding a character the
/// service refuses, naming the item and the character.
fn check(items: &[String]) -> Outcome<()> {
    for (number, item) in items.iter().enumerate() {
        if let Some(character) = item.chars().find(|character| hidden(*character)) {
            return Err(Failure::input(
                format!("item {} cannot be shared", number + 1),
                format!(
                    "it holds U+{:04X}, a hidden character the service refuses, in \"{}\"",
                    u32::from(character),
                    one_line(item)
                ),
            )
            .hint("take the character out of the text, and nothing is sent until then"));
        }
    }
    Ok(())
}

/// `text` in pieces of at most `most` characters, cut after a sentence where
/// one ends in reach, else at a space, else anywhere.
#[must_use]
pub fn pieces(text: &str, most: usize) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = text.trim();
    while rest.chars().count() > most {
        let end = rest
            .char_indices()
            .nth(most)
            .map_or(rest.len(), |(at, _)| at);
        let head = &rest[..end];
        let cut = ["! ", ". ", "? ", "\n"]
            .iter()
            .filter_map(|mark| head.rfind(mark).map(|at| at + mark.len()))
            .max()
            .filter(|&at| at > end / 2)
            .or_else(|| head.rfind(char::is_whitespace).filter(|&at| at > 0))
            .unwrap_or(end);
        out.push(rest[..cut].trim().to_owned());
        rest = rest[cut..].trim_start();
    }
    if !rest.is_empty() {
        out.push(rest.to_owned());
    }
    out
}

fn approve_at(place: &Place, id: Uuid) -> String {
    format!("{}/requests/{id}", place.approvals.trim_end_matches('/'))
}

/// What the organization's shared memory found near a question.
pub struct Nearest {
    pub facts: Vec<Found>,
    /// The least score one of them needs, for how the service ranked them.
    pub floor: f32,
}

/// The facts the organization's shared memory finds nearest `question`, at
/// most `most`, in its scope and the projects `read` names, for Recall.
///
/// # Errors
///
/// [`Failure`] where the service refuses, as where the organization has no
/// AI usage left to embed the question.
pub async fn nearest(
    shared: &Shared,
    question: &str,
    read: &[Scope],
    most: usize,
) -> Outcome<Nearest> {
    let mut scopes = vec![Scope::Organization];
    scopes.extend(
        read.iter()
            .filter(|scope| matches!(scope, Scope::Project(_)))
            .cloned(),
    );
    let question = sought(question);
    let found = shared
        .recall(&question, &scopes, most)
        .await
        .map_err(|error| refused("cannot read Cortex for Teams", &error))?;
    Ok(near(&question, &scopes, found))
}

/// What `found`, the service's answer to `question`, gives Recall to place.
///
/// A ranking by words is scored again here, by this version's [`Stemmed`]: a
/// service from before a question counted as at most
/// [`fusion_cortex_recall::COUNTED`] stems scores every fact near nothing for
/// a long question. Such a service also chose which facts to send by its own
/// score, which favors long facts for a long question, and one it left out
/// stays out.
pub(crate) fn near(question: &str, scopes: &[Scope], found: Recall) -> Nearest {
    let by_words = found.ranking == "words";
    Nearest {
        floor: crate::memory::shared_floor(&found.ranking),
        facts: found
            .facts
            .into_iter()
            // A fact outside the scopes asked for is not this reader's to place.
            .filter(|recalled| scopes.contains(&recalled.fact.scope))
            .map(placeable)
            .map(|mut found| {
                if by_words {
                    found.similarity = Stemmed.score(question, &found.fact);
                }
                found
            })
            .collect(),
    }
}

/// A fact the service recalled, as Recall decides whether to place it.
fn placeable(recalled: Recalled) -> Found {
    // Only `current` is settled: a status this version does not know
    // is not vouched for.
    let unsettled = recalled.status != "current" || !recalled.contested_with.is_empty();
    let (fact, similarity) = (recalled.fact, recalled.score);
    let mut placed = Fact::new(fact.content, vec![], fact.confidence)
        .within(fact.scope)
        .trusted(fact.trust);
    placed.id = fact.id;
    placed.contests = fact.contests;
    if let Some(updated_at) = fact.updated_at {
        placed.updated_at = updated_at;
    }
    Found {
        fact: placed,
        held: fact.held,
        unverified: fact.unverified,
        unsettled,
        similarity,
    }
}

pub(crate) fn refused(what: &str, error: &Error) -> Failure {
    match error {
        Error::Status { status: 401, .. } => {
            Failure::input(what, "the service refused the sign-in").hint("cortex login")
        }
        other => Failure::input(what, crate::render::line(&other.to_string())),
    }
}

/// Asks to write `texts` in `scope`, in as few requests as hold them, each
/// cut to what one item may hold. Nothing is sent where they would not fit in
/// the requests a person may have waiting.
///
/// # Errors
///
/// [`Failure`] where there is nothing to share, too much, or the service
/// refuses.
pub async fn ask(
    shared: &Shared,
    place: &Place,
    purpose: Purpose,
    texts: &[String],
    scope: &Scope,
    via: &str,
) -> Outcome<Requested> {
    let items: Vec<String> = texts
        .iter()
        .flat_map(|text| pieces(&clean(text), TEXT))
        .collect();
    if items.is_empty() {
        return Err(Failure::input("nothing to share", "the text is empty"));
    }
    check(&items)?;
    // The service counts only what waits for a yes, not an approval under
    // way.
    let waiting = shared
        .waiting()
        .await
        .map_err(|error| refused("cannot read your requests", &error))?
        .iter()
        .filter(|request| request.state == "pending")
        .count();
    let needed = items.len().div_ceil(ITEMS);
    if waiting + needed > OPEN {
        return Err(Failure::input(
            "too much to share at once",
            format!("it needs {needed} requests and you have {waiting} waiting, of at most {OPEN}"),
        )
        .hint("approve or withdraw what waits, as cortex requests lists, or share less"));
    }
    let mut requests = Vec::new();
    for chunk in items.chunks(ITEMS) {
        let pairs: Vec<(&str, Scope)> = chunk
            .iter()
            .map(|text| (text.as_str(), scope.clone()))
            .collect();
        let id = match shared.ask(purpose, &pairs, Some(via), None).await {
            Ok(id) => id,
            Err(error) if requests.is_empty() => {
                return Err(refused("cannot ask to share", &error));
            }
            Err(error) => {
                let failure = refused("cannot ask to share", &error);
                return Ok(Requested {
                    scope: crate::settings::scope_text(scope),
                    requests,
                    stopped: Some(format!("{}: {}", failure.what, failure.why)),
                });
            }
        };
        requests.push(Request {
            id,
            items: chunk.len(),
            approve: approve_at(place, id),
        });
    }
    Ok(Requested {
        scope: crate::settings::scope_text(scope),
        requests,
        stopped: None,
    })
}

/// The person's requests waiting for their yes.
///
/// # Errors
///
/// [`Failure`] where the service refuses.
pub async fn list(shared: &Shared, place: &Place) -> Outcome<Listed> {
    let waiting = shared
        .waiting()
        .await
        .map_err(|error| refused("cannot read your requests", &error))?;
    Ok(Listed {
        requests: waiting
            .into_iter()
            .map(|request| listing(place, request))
            .collect(),
    })
}

fn listing(place: &Place, request: Waiting) -> Listing {
    Listing {
        approve: approve_at(place, request.id),
        expires_at: request.expires_at,
        id: request.id,
        items: request
            .items
            .into_iter()
            .map(|item| Item {
                marks: item.marks,
                scope: crate::settings::scope_text(&item.scope),
                text: item.text,
                untrusted: true,
            })
            .collect(),
        purpose: request.purpose,
        state: request.state,
    }
}

/// Withdraws the waiting request `target` names: its id, or the start of
/// one no other waiting request's id starts with.
///
/// # Errors
///
/// [`Failure`] where no waiting request matches, more than one does, or the
/// service refuses.
pub async fn withdraw(shared: &Shared, target: &str) -> Outcome<Withdrawn> {
    let target = target.trim().to_lowercase();
    let waiting = shared
        .waiting()
        .await
        .map_err(|error| refused("cannot read your requests", &error))?;
    let matched: Vec<Uuid> = waiting
        .iter()
        .map(|request| request.id)
        .filter(|id| !target.is_empty() && id.to_string().starts_with(&target))
        .collect();
    let id = match matched.as_slice() {
        [id] => *id,
        [] => {
            return Err(Failure::input(
                format!("no waiting request has the id {target}"),
                "name one as cortex requests lists it",
            ))
        }
        _ => {
            return Err(Failure::input(
                format!(
                    "{} waiting requests have ids that start with {target}",
                    matched.len()
                ),
                "give more of the id",
            ))
        }
    };
    shared
        .withdraw(id)
        .await
        .map_err(|error| refused("cannot withdraw the request", &error))?;
    Ok(Withdrawn { id })
}

/// How `share` and `ingest --shared` print.
#[must_use]
pub fn requested(report: &Requested) -> String {
    let items: usize = report.requests.iter().map(|request| request.items).sum();
    let noun = if items == 1 { "item" } else { "items" };
    let mut out = format!(
        "Asked to share {items} {noun} in the {} scope. Nothing is shared until you approve it in your browser:\n",
        report.scope
    );
    for request in &report.requests {
        let _ = write!(out, "\n  {}", request.approve);
    }
    if let Some(why) = &report.stopped {
        let _ = write!(
            out,
            "\n\nStopped before the rest: {why}. The requests above were sent; what they do not hold was not."
        );
    }
    out
}

/// How `requests` prints.
#[must_use]
pub fn listed(report: &Listed) -> String {
    if report.requests.is_empty() {
        return "No requests are waiting.".to_owned();
    }
    let mut out = String::new();
    for request in &report.requests {
        let purpose = match request.purpose {
            Purpose::Share => "Share",
            Purpose::Ingest => "Ingest",
        };
        let state = if request.state == "approving" {
            ", approval under way"
        } else {
            ""
        };
        let _ = writeln!(
            out,
            "{purpose} {} until {}{state}\n  {}",
            request.id,
            request.expires_at.format("%Y-%m-%d %H:%M UTC"),
            request.approve
        );
        for item in &request.items {
            let _ = writeln!(
                out,
                "  - [{}] {}",
                one_line(&item.scope),
                one_line(&item.text)
            );
            if !item.marks.is_empty() {
                let _ = writeln!(
                    out,
                    "    reads like an instruction: {}",
                    one_line(&item.marks.join(", "))
                );
            }
        }
        out.push('\n');
    }
    out.trim_end().to_owned()
}

/// How `sources ask` prints the request the service made of `name`.
#[must_use]
pub fn asked(answer: &serde_json::Value, name: &str) -> String {
    format!(
        "Asked for source {}. An owner or admin approves it on the Sources page; it waits until {}.",
        one_line(answer["name"].as_str().unwrap_or(name)),
        one_line(answer["expires_at"].as_str().unwrap_or("it expires")),
    )
}

/// `text` as [`crate::render::line`] prints it, at most 100 characters of
/// it: it came from the service, and reaches the terminal.
fn one_line(text: &str) -> String {
    let flat = crate::render::line(text);
    let mut out: String = flat.chars().take(100).collect();
    if flat.chars().count() > 100 {
        out.push('…');
    }
    out
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex};

    use tokio::{
        io::{AsyncReadExt as _, AsyncWriteExt as _},
        net::TcpListener,
    };

    use fusion_cortex_engram::Trust;

    use super::*;

    #[test]
    fn a_ranking_by_meaning_keeps_the_services_scores() {
        let recalled = |ranking: &str| Recall {
            ranking: ranking.to_owned(),
            facts: vec![Recalled {
                fact: serde_json::from_value(serde_json::json!({
                    "id": Uuid::now_v7(),
                    "content": "The site deploys on Fridays.",
                    "scope": Scope::Organization,
                    "trust": Trust::Person,
                    "confidence": 0.9,
                    "held": false,
                    "contests": null,
                }))
                .unwrap(),
                score: 0.42,
                status: "current".to_owned(),
                contested_with: vec![],
                cites: vec![],
            }],
        };
        let scored = |ranking| {
            near(
                "When does the site deploy?",
                &[Scope::Organization],
                recalled(ranking),
            )
            .facts[0]
                .similarity
        };
        assert_eq!(scored("meaning").to_bits(), 0.42_f32.to_bits());
        assert!(scored("words") > 0.42, "scored again by its words");
    }

    #[test]
    fn what_a_service_says_is_printed_on_one_line_and_drives_no_terminal() {
        let said = Error::Storage("no\u{1b}[2J\nSigned in to Acme.".to_owned());
        let failure = refused("cannot share", &said);
        assert!(!failure.why.contains(['\u{1b}', '\n']), "{}", failure.why);

        let hostile = "a\u{1b}[2J\nb";
        let source = asked(
            &serde_json::json!({ "name": hostile, "expires_at": hostile }),
            "docs",
        );
        assert!(!source.contains(['\u{1b}', '\n']), "{source}");
        assert!(asked(&serde_json::json!({}), "docs").contains("source docs."));

        let report = Listed {
            requests: vec![Listing {
                id: Uuid::nil(),
                purpose: Purpose::Share,
                state: "pending".to_owned(),
                expires_at: chrono::Utc::now(),
                items: vec![Item {
                    text: hostile.to_owned(),
                    untrusted: true,
                    scope: format!("project:{hostile}"),
                    marks: vec![hostile.to_owned()],
                }],
                approve: "https://app.example.com/memory/requests/1".to_owned(),
            }],
        };
        let printed = listed(&report);
        assert!(!printed.contains('\u{1b}'), "{printed}");
        assert_eq!(printed.lines().count(), 4, "{printed}");
    }

    #[test]
    fn a_long_text_is_cut_after_a_sentence_in_reach() {
        let sentence = "The site deploys on Fridays after the checks pass. ";
        let text = sentence.repeat(20);
        let cut = pieces(&text, TEXT);
        assert!(cut.iter().all(|piece| piece.chars().count() <= TEXT));
        assert!(cut.iter().all(|piece| piece.ends_with('.')), "{cut:?}");
        assert_eq!(cut.join(" "), text.trim());

        let word = "a".repeat(1200);
        let cut = pieces(&word, TEXT);
        assert_eq!(
            cut.iter().map(String::len).collect::<Vec<_>>(),
            [500, 500, 200]
        );

        let wide = "é".repeat(600);
        assert_eq!(
            pieces(&wide, TEXT)[0].chars().count(),
            500,
            "characters, not bytes"
        );
        assert_eq!(pieces("  ", TEXT), Vec::<String>::new());
    }

    #[test]
    fn a_store_is_recorded_by_its_full_path() {
        let relative = located("notes/cortex.db");
        assert!(std::path::Path::new(&relative).is_absolute(), "{relative}");
        assert!(relative.ends_with("notes/cortex.db"));
        let here = std::env::temp_dir().join(format!("cortex-located-{}.db", Uuid::new_v4()));
        std::fs::write(&here, b"").unwrap();
        let canonical = here.canonicalize().unwrap().to_string_lossy().into_owned();
        assert_eq!(located(&here.to_string_lossy()), canonical);
        assert_eq!(
            located("postgres://cortex@db/cortex"),
            "postgres://cortex@db/cortex"
        );
        std::fs::remove_file(&here).unwrap();
    }

    #[test]
    fn personal_goes_to_the_organization_and_a_team_never_leaves() {
        assert_eq!(scope(&Scope::Personal, false).unwrap(), Scope::Organization);
        assert!(
            scope(&Scope::Personal, true).is_err(),
            "a personal scope named on purpose stays"
        );
        let project = Scope::Project("site".into());
        assert_eq!(scope(&project, true).unwrap(), project);
        assert!(scope(&Scope::Project("my site".into()), true).is_err());
        assert!(scope(&Scope::Team("core".into()), true).is_err());
    }

    #[test]
    fn line_ends_and_byte_order_marks_are_cleaned_and_hidden_characters_refused() {
        assert_eq!(clean("\u{FEFF}one\r\ntwo\rthree"), "one\ntwo\nthree");
        let joined = vec!["fine".to_owned(), "a\u{200D}b".to_owned()];
        let failure = check(&joined).unwrap_err();
        assert_eq!(failure.what, "item 2 cannot be shared");
        assert!(failure.why.contains("U+200D"), "{}", failure.why);
        assert!(check(&["tab\tand\nline".to_owned()]).is_ok());
    }

    /// A shared memory service on this computer: `waiting` requests listed,
    /// each POST answered with a new id until `fails_at`, which gets a 429.
    /// It records each request's line and body.
    async fn service(
        waiting: Vec<(&'static str, Uuid)>,
        fails_at: Option<usize>,
    ) -> (Shared, Arc<Mutex<Vec<String>>>) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = Arc::clone(&seen);
        tokio::spawn(async move {
            let mut posts = 0;
            loop {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut buffer = vec![0_u8; 65_536];
                let mut read = 0;
                loop {
                    let got = stream.read(&mut buffer[read..]).await.unwrap();
                    read += got;
                    let text = String::from_utf8_lossy(&buffer[..read]).into_owned();
                    let done = text.split_once("\r\n\r\n").is_some_and(|(head, body)| {
                        let length = head
                            .lines()
                            .find_map(|line| {
                                line.to_lowercase()
                                    .strip_prefix("content-length: ")
                                    .map(str::to_owned)
                            })
                            .and_then(|value| value.trim().parse::<usize>().ok())
                            .unwrap_or(0);
                        body.len() >= length
                    });
                    if done || got == 0 {
                        break;
                    }
                }
                let text = String::from_utf8_lossy(&buffer[..read]).into_owned();
                log.lock().unwrap().push(text.clone());
                let (status, answer) = if text.starts_with("GET") {
                    let requests: Vec<serde_json::Value> = waiting
                        .iter()
                        .map(|(state, id)| {
                            serde_json::json!({
                                "id": id, "purpose": "share", "state": state,
                                "expires_at": "2099-01-01T00:00:00Z", "items": [],
                            })
                        })
                        .collect();
                    (200, serde_json::json!({ "requests": requests }))
                } else if text.starts_with("DELETE") {
                    (200, serde_json::json!({}))
                } else {
                    posts += 1;
                    if Some(posts) == fails_at {
                        (429, serde_json::json!({ "error": "too_many" }))
                    } else {
                        (
                            201,
                            serde_json::json!({ "request": { "id": Uuid::new_v4() } }),
                        )
                    }
                };
                let body = answer.to_string();
                let response = format!(
                    "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(response.as_bytes()).await;
            }
        });
        let shared = Shared::new(format!("http://127.0.0.1:{port}"), Uuid::nil(), "token").unwrap();
        (shared, seen)
    }

    #[tokio::test]
    async fn a_question_on_either_side_of_a_long_paste_reaches_the_service() {
        let pasted = "a pasted log line with é in it ".repeat(100);
        assert_eq!(sought("Who signs?"), "Who signs?");
        for long in [
            format!("Who signs? {pasted}"),
            format!("{pasted} Who signs?"),
        ] {
            assert_eq!(sought(&long).chars().count(), QUESTION);
            let (shared, seen) = service(vec![], None).await;
            nearest(&shared, &long, &[], 8).await.unwrap();
            crate::recall::recall(&shared, &long, &[], 8, false)
                .await
                .unwrap();
            let seen = seen.lock().unwrap();
            assert_eq!(seen.len(), 2, "`ask` and `recall` each asked");
            assert!(seen.iter().all(|request| request.contains("Who signs?")));
        }
    }

    fn place() -> Place {
        Place {
            approvals: "https://app.example.com/memory".to_owned(),
            client: Uuid::nil(),
            issuer: "https://auth.example.com".to_owned(),
            organization: Uuid::nil(),
            ports: vec![1],
            service: "https://memory.example.com".to_owned(),
        }
    }

    fn texts(count: usize) -> Vec<String> {
        (0..count)
            .map(|number| format!("Fact number {number}."))
            .collect()
    }

    #[tokio::test]
    async fn many_items_go_in_requests_of_twenty() {
        let (shared, seen) = service(vec![], None).await;
        let sent = ask(
            &shared,
            &place(),
            Purpose::Ingest,
            &texts(25),
            &Scope::Organization,
            "cortex ingest a.md",
        )
        .await
        .unwrap();
        assert_eq!(
            sent.requests
                .iter()
                .map(|request| request.items)
                .collect::<Vec<_>>(),
            [20, 5]
        );
        assert!(sent.requests[0]
            .approve
            .starts_with("https://app.example.com/memory/requests/"));
        assert_eq!(sent.scope, "organization");
        assert_eq!(
            seen.lock()
                .unwrap()
                .iter()
                .filter(|text| text.starts_with("POST"))
                .count(),
            2
        );
    }

    #[tokio::test]
    async fn only_what_waits_for_a_yes_counts_against_the_limit() {
        let pending = |count| {
            (0..count)
                .map(|_| ("pending", Uuid::new_v4()))
                .collect::<Vec<_>>()
        };
        let mut full = pending(19);
        full.push(("approving", Uuid::new_v4()));
        let (shared, seen) = service(full, None).await;
        let refused = ask(
            &shared,
            &place(),
            Purpose::Share,
            &texts(25),
            &Scope::Organization,
            "cortex share",
        )
        .await;
        assert_eq!(refused.unwrap_err().what, "too much to share at once");
        assert!(
            seen.lock()
                .unwrap()
                .iter()
                .all(|text| !text.starts_with("POST")),
            "nothing was sent"
        );

        let mut room = pending(18);
        room.extend((0..5).map(|_| ("approving", Uuid::new_v4())));
        let (shared, _) = service(room, None).await;
        assert!(ask(
            &shared,
            &place(),
            Purpose::Share,
            &texts(25),
            &Scope::Organization,
            "cortex share"
        )
        .await
        .is_ok());
    }

    #[tokio::test]
    async fn a_request_refused_midway_keeps_the_ones_sent() {
        let (shared, _) = service(vec![], Some(2)).await;
        let sent = ask(
            &shared,
            &place(),
            Purpose::Ingest,
            &texts(45),
            &Scope::Organization,
            "cortex ingest",
        )
        .await
        .unwrap();
        assert_eq!(sent.requests.len(), 1, "the first went and is listed");
        assert!(sent.stopped.is_some());
        assert!(requested(&sent).contains(&sent.requests[0].approve));

        let (shared, _) = service(vec![], Some(1)).await;
        assert!(ask(
            &shared,
            &place(),
            Purpose::Share,
            &texts(1),
            &Scope::Organization,
            "cortex share"
        )
        .await
        .is_err());
    }

    #[tokio::test]
    async fn a_hidden_character_sends_nothing() {
        let (shared, seen) = service(vec![], None).await;
        let text = vec!["Deploys on Fridays.\u{202E}".to_owned()];
        assert!(ask(
            &shared,
            &place(),
            Purpose::Share,
            &text,
            &Scope::Organization,
            "cortex share"
        )
        .await
        .is_err());
        assert!(seen.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn withdraw_takes_one_request_by_the_start_of_its_id() {
        let one = Uuid::parse_str("aaaa0000-0000-7000-8000-000000000001").unwrap();
        let two = Uuid::parse_str("aaaa0000-0000-7000-8000-000000000002").unwrap();
        let (shared, seen) = service(vec![("pending", one), ("pending", two)], None).await;
        assert!(withdraw(&shared, "aaaa")
            .await
            .unwrap_err()
            .what
            .contains("2 waiting requests"));
        assert!(withdraw(&shared, "").await.is_err());
        assert!(withdraw(&shared, "bbbb").await.is_err());
        assert_eq!(
            withdraw(&shared, "AAAA0000-0000-7000-8000-000000000002")
                .await
                .unwrap()
                .id,
            two
        );
        let deleted: Vec<String> = seen
            .lock()
            .unwrap()
            .iter()
            .filter(|text| text.starts_with("DELETE"))
            .cloned()
            .collect();
        assert_eq!(deleted.len(), 1);
        assert!(deleted[0].contains(&two.to_string()));
    }

    #[test]
    fn what_the_service_said_reaches_the_terminal_on_one_line() {
        assert_eq!(
            one_line("a\nb\u{1b}[31mc\u{202e}"),
            "a b\\u{1b}[31mc\\u{202e}"
        );
    }

    #[test]
    fn a_store_is_named_without_its_password_and_found_however_it_is_written() {
        for (location, shown) in [
            (
                "postgres://me:p%40ss@db.example.com:5432/notes?sslmode=require&password=hunter2",
                "the Postgres database at db.example.com:5432/notes",
            ),
            (
                "postgresql://me:p@ss@db.example.com/notes",
                "the Postgres database at db.example.com/notes",
            ),
        ] {
            assert_eq!(named(location), shown);
        }
        let dir = std::env::temp_dir().join(format!("cortex-located-{}", Uuid::now_v7()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("postgres.db");
        std::fs::write(&path, "").unwrap();
        let plain = path.to_string_lossy().into_owned();
        for written in [
            plain.clone(),
            format!("sqlite:{plain}"),
            format!("sqlite://{plain}"),
        ] {
            assert!(there(&written), "{written}");
            assert_eq!(located(&written), located(&plain));
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn only_a_fact_the_service_calls_current_can_be_placed_as_fact() {
        let recalled = |status: &str, contested_with: Vec<fusion_cortex_core::Id>| {
            placeable(Recalled {
                fact: serde_json::from_value(serde_json::json!({
                    "id": Uuid::now_v7(),
                    "content": "Deploys are on Fridays.",
                    "scope": Scope::Organization,
                    "trust": Trust::Person,
                    "confidence": 0.9,
                    "held": false,
                    "contests": null,
                }))
                .unwrap(),
                score: 0.9,
                status: status.to_owned(),
                contested_with,
                cites: vec![],
            })
        };
        let selection = fusion_cortex_recall::Selection::top(8);
        assert!(!selection.holds_shared(&recalled("current", vec![])));
        let rival = vec![fusion_cortex_core::Id::new()];
        for held in [
            recalled("contested", rival.clone()),
            recalled("contested", vec![]),
            recalled("current", rival),
            recalled("unchecked", vec![]),
            recalled("a status from a newer service", vec![]),
        ] {
            assert!(selection.holds_shared(&held), "{held:?}");
        }
    }
}
