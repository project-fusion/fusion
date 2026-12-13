//! Writing to an organization's shared memory from the terminal.
//!
//! A command here only asks: `share` and `ingest --shared` send a request
//! that waits for the person's yes on the approval page, in their own
//! browser session, so a model driving this terminal can propose but never
//! write. `requests` lists what waits, and `withdraw` takes a request back.

use std::fmt::Write as _;

use fusion_cortex_core::Error;
use fusion_cortex_engram::{
    shared::{Purpose, Shared, Waiting},
    Fact, Scope,
};
use fusion_cortex_recall::Found;
use fusion_rules::error::{Failure, Outcome};
use serde::Serialize;
use uuid::Uuid;

use crate::login::Place;

/// The most characters one item may hold, as the service takes it.
pub const TEXT: usize = 500;

/// The most items one request may hold, as the service takes it.
pub const ITEMS: usize = 20;

/// The most requests a person may have waiting, as the service takes it.
pub const OPEN: usize = 20;

/// What `share` and `ingest --shared` report.
#[derive(Debug, Serialize)]
pub struct Requested {
    pub requests: Vec<Request>,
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
    pub scope: String,
    /// The instruction-like words the approval page marks.
    pub marks: Vec<String>,
}

/// What `withdraw` reports.
#[derive(Debug, Serialize)]
pub struct Withdrawn {
    pub id: Uuid,
}

/// The shared scope `scope` writes to: a project as it is, the organization
/// for the organization and for the default personal scope, which never
/// leaves this computer. A team scope is refused: it is not shared memory's.
///
/// # Errors
///
/// [`Failure`] for a team scope.
pub fn scope(scope: &Scope) -> Outcome<Scope> {
    match scope {
        Scope::Project(_) | Scope::Organization => Ok(scope.clone()),
        Scope::Personal => Ok(Scope::Organization),
        Scope::Team(_) => Err(Failure::input(
            "a team scope is not shared",
            "shared memory holds the organization's scope and its projects",
        )
        .hint("--scope organization, or --scope project:<name>")),
    }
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

/// The facts the organization's shared memory finds nearest `question`, at
/// most `most`, in its scope and the projects `read` names, for Recall.
///
/// # Errors
///
/// [`Failure`] where the service refuses, as where the organization pinned
/// no embedding model.
pub async fn nearest(
    shared: &Shared,
    question: &str,
    read: &[Scope],
    most: usize,
) -> Outcome<Vec<Found>> {
    let mut scopes = vec![Scope::Organization];
    scopes.extend(
        read.iter()
            .filter(|scope| matches!(scope, Scope::Project(_)))
            .cloned(),
    );
    let found = shared
        .nearest(question, &scopes, most)
        .await
        .map_err(|error| refused("cannot read shared memory", &error))?;
    Ok(found
        .into_iter()
        .map(|(fact, similarity)| {
            let mut placed = Fact::new(fact.content, vec![], fact.confidence)
                .within(fact.scope)
                .trusted(fact.trust);
            placed.id = fact.id;
            placed.contests = fact.contests;
            Found {
                fact: placed,
                held: fact.held,
                similarity,
            }
        })
        .collect())
}

fn refused(what: &str, error: &Error) -> Failure {
    match error {
        Error::Status { status: 401, .. } => {
            Failure::input(what, "the service refused the sign-in").hint("cortex login")
        }
        other => Failure::input(what, other.to_string()),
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
    let items: Vec<String> = texts.iter().flat_map(|text| pieces(text, TEXT)).collect();
    if items.is_empty() {
        return Err(Failure::input("nothing to share", "the text is empty"));
    }
    let waiting = shared
        .waiting()
        .await
        .map_err(|error| refused("cannot read your requests", &error))?
        .len();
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
        let id = shared
            .ask(purpose, &pairs, Some(via), None)
            .await
            .map_err(|error| {
                let failure = refused("cannot ask to share", &error);
                if requests.is_empty() {
                    failure
                } else {
                    failure.hint(format!(
                        "{} requests went before it; cortex requests lists them",
                        requests.len()
                    ))
                }
            })?;
        requests.push(Request {
            id,
            items: chunk.len(),
            approve: approve_at(place, id),
        });
    }
    Ok(Requested { requests })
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
        "Asked to share {items} {noun}. Nothing is shared until you approve it in your browser:\n"
    );
    for request in &report.requests {
        let _ = write!(out, "\n  {}", request.approve);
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
            let _ = writeln!(out, "  - [{}] {}", item.scope, one_line(&item.text));
            if !item.marks.is_empty() {
                let _ = writeln!(
                    out,
                    "    reads like an instruction: {}",
                    item.marks.join(", ")
                );
            }
        }
        out.push('\n');
    }
    out.trim_end().to_owned()
}

/// `text` on one line, of printable characters, at most 100 of them: it
/// came from the service, and reaches the terminal.
fn one_line(text: &str) -> String {
    let flat: String = text
        .chars()
        .map(|character| {
            if character.is_control() {
                ' '
            } else {
                character
            }
        })
        .collect();
    let mut out: String = flat.chars().take(100).collect();
    if flat.chars().count() > 100 {
        out.push('…');
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn personal_goes_to_the_organization_and_a_team_never_leaves() {
        assert_eq!(scope(&Scope::Personal).unwrap(), Scope::Organization);
        let project = Scope::Project("site".into());
        assert_eq!(scope(&project).unwrap(), project);
        assert!(scope(&Scope::Team("core".into())).is_err());
    }

    #[test]
    fn what_the_service_said_reaches_the_terminal_on_one_line() {
        assert_eq!(one_line("a\nb\u{1b}[31mc"), "a b [31mc");
    }
}
