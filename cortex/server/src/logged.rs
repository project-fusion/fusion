//! What the service says on its own log when its database or its platform
//! fails: the organization, what was being done, and the error.
//!
//! **An answer never carries the error, and the log never carries memory.**
//! A caller reads a plain sentence; the operator reads this line. A database
//! error can quote the row it refused, and a connection error its address,
//! so what an error quotes is left out unless it is the name of a table, a
//! column or the like, and an address is left out always.

use std::{error::Error as StdError, future::Future};

use fusion_cortex_core::Error;
use uuid::Uuid;

use crate::Refusal;

/// The most characters of an error's own words one line holds.
const LONGEST: usize = 300;

/// What is being done, and for which organization.
#[derive(Clone)]
struct Doing {
    organization: Uuid,
    operation: String,
}

tokio::task_local! {
    static DOING: Doing;
}

/// Runs `work` as `operation` for `organization`: an error logged while it
/// runs names both.
pub(crate) async fn doing<Work: Future>(
    organization: Uuid,
    operation: impl Into<String>,
    work: Work,
) -> Work::Output {
    let doing = Doing {
        organization,
        operation: operation.into(),
    };
    DOING.scope(doing, work).await
}

/// Writes one line to the service's log: what was being done, for which
/// organization, and `error` as [`said`] says it.
pub(crate) fn error(error: &(dyn StdError + 'static)) {
    line(&said(error));
}

/// Writes one line to the service's log saying `what` went wrong, which
/// holds no text of anyone's and no secret.
pub(crate) fn line(what: &str) {
    let named = DOING.try_with(|doing| format!("{}: {}", doing.organization, doing.operation));
    match named {
        Ok(named) => eprintln!("cortex: {named}: {what}"),
        Err(_) => eprintln!("cortex: {what}"),
    }
}

/// What kind of failure a model call's `error` is, with the status where
/// there is one, for a line that must hold none of the error's own words: a
/// provider can quote what it was sent.
pub(crate) fn kind(error: &Error) -> String {
    match error {
        Error::Status { status, .. } => format!("status {status}"),
        Error::Interrupted(error) => format!("cut off, {}", kind(error)),
        Error::Transport(_) => "transport".to_owned(),
        Error::Provider(_) => "provider".to_owned(),
        Error::InvalidOutput(_) => "invalid output".to_owned(),
        Error::Exhausted(_) => "not covered".to_owned(),
        Error::Storage(_) | Error::NotFound(_) | Error::Busy(_) | Error::Conflict(_) => {
            "storage".to_owned()
        }
    }
}

/// A database's or a store's `error` as an answer: `message`, a sentence
/// that names no table, once the error itself is on the log. An organization
/// never provisioned is not found, and one whose memory is busy is worth
/// trying again; neither is a failure of the service's.
pub(crate) fn failed<E: StdError + 'static>(failure: &E, message: &str) -> Refusal {
    let any: &(dyn StdError + 'static) = failure;
    if any.downcast_ref::<Error>().is_some_and(missing) {
        return not_set_up();
    }
    error(any);
    if busy(any) {
        return Refusal::new(503, "busy", "The organization's memory is busy: try again.");
    }
    Refusal::new(500, "storage", message)
}

/// The answer for an organization never provisioned.
pub(crate) fn not_set_up() -> Refusal {
    Refusal::not_found("Hosted memory is not set up for this organization.")
}

/// Whether `error` says the organization was never provisioned: the
/// switch's own refusal, where its schema or its role is not there.
pub(crate) fn missing(error: &Error) -> bool {
    matches!(error, Error::Storage(why)
        if why.contains(" does not exist")
            && (why.starts_with("the schema ") || why.contains("role \"org_")))
}

/// Whether `error` is a wait for a lock that ran out, which passes.
fn busy(error: &(dyn StdError + 'static)) -> bool {
    if let Some(Error::Busy(_)) = error.downcast_ref::<Error>() {
        return true;
    }
    matches!(
        error.downcast_ref::<sqlx::Error>(),
        Some(sqlx::Error::Database(database)) if database.code().as_deref() == Some("55P03")
    )
}

/// `error` in words fit for a log. A database's refusal is its code and what
/// it names, a stored value that does not read is where it stops reading,
/// and any other error is its first line, as [`plain`] leaves it.
fn said(error: &(dyn StdError + 'static)) -> String {
    if let Some(sqlx::Error::Database(database)) = error.downcast_ref::<sqlx::Error>() {
        let mut said = format!(
            "the database refused it, code {}",
            database.code().as_deref().unwrap_or("unknown")
        );
        for (what, name) in [
            ("table", database.table()),
            ("constraint", database.constraint()),
        ] {
            if let Some(name) = name {
                said.extend([", ", what, " ", name]);
            }
        }
        said.push_str(": ");
        said.push_str(&plain(database.message()));
        return said;
    }
    if let Some(json) = error.downcast_ref::<serde_json::Error>() {
        return format!(
            "a stored value does not read: {:?} at line {} column {}",
            json.classify(),
            json.line(),
            json.column()
        );
    }
    plain(&error.to_string())
}

/// The first line of `text`, at most [`LONGEST`] characters of it, with
/// every address and everything quoted left out, but for a quoted name of
/// something in the database.
fn plain(text: &str) -> String {
    const NAMED: &[&str] = &[
        "column",
        "constraint",
        "database",
        "extension",
        "function",
        "index",
        "relation",
        "role",
        "schema",
        "sequence",
        "table",
        "type",
    ];
    let first = text.lines().next().unwrap_or_default();
    let mut out = String::new();
    let mut rest = first;
    while let Some(at) = rest.find(['"', '`']) {
        let (before, quoted) = rest.split_at(at);
        out.push_str(before);
        let mark = quoted.chars().next().unwrap_or('"');
        let inside = &quoted[mark.len_utf8()..];
        let Some(end) = inside.find(mark) else {
            out.push_str("[left out]");
            rest = "";
            break;
        };
        let quoted = &inside[..end];
        let names = before
            .split_whitespace()
            .next_back()
            .is_some_and(|word| NAMED.contains(&word));
        let plain_name = !quoted.is_empty()
            && quoted
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'.'));
        if names && plain_name {
            out.push(mark);
            out.push_str(quoted);
            out.push(mark);
        } else {
            out.push_str("[left out]");
        }
        rest = &inside[end + mark.len_utf8()..];
    }
    out.push_str(rest);
    let words: Vec<&str> = out
        .split_whitespace()
        .map(|word| {
            if word.contains("://") {
                "[an address]"
            } else {
                word
            }
        })
        .collect();
    words.join(" ").chars().take(LONGEST).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_model_calls_kind_names_the_status_and_none_of_its_words() {
        let refused = Error::Status {
            message: "no key for \"Deploys are on Fridays.\"".to_owned(),
            retry_after: None,
            status: 401,
        };
        assert_eq!(kind(&refused), "status 401");
        assert_eq!(kind(&Error::Transport("Fridays".to_owned())), "transport");
        assert_eq!(
            kind(&Error::Interrupted(Box::new(refused))),
            "cut off, status 401"
        );
    }

    #[test]
    fn a_line_names_what_the_database_refused_and_quotes_nothing_of_anyones() {
        for (error, says) in [
            (
                "storage: relation \"source_items\" does not exist",
                "storage: relation \"source_items\" does not exist",
            ),
            (
                "invalid input syntax for type uuid: \"Deploys are on Fridays.\"",
                "invalid input syntax for type uuid: [left out]",
            ),
            (
                "could not read \"Deploys are on",
                "could not read [left out]",
            ),
            (
                "could not reach postgres://cortex:hunter2@db.example.com/memory now",
                "could not reach [an address] now",
            ),
            (
                "`alice@example.com` is not one\nDeploys",
                "[left out] is not one",
            ),
        ] {
            assert_eq!(plain(error), says);
        }
        assert_eq!(plain(&"é".repeat(400)).chars().count(), LONGEST);
    }

    #[test]
    fn a_stored_value_that_does_not_read_is_said_without_its_words() {
        let error = serde_json::from_str::<Vec<u8>>("[\"Deploys are on Fridays.\"]").unwrap_err();
        let said = said(&error);
        assert!(said.contains("line 1"), "{said}");
        assert!(!said.contains("Fridays"), "{said}");
    }

    #[test]
    fn an_organization_never_provisioned_is_not_found_and_an_outage_is_not() {
        for never in [
            "the schema org_1 does not exist or the role org_1_rw may not use it",
            "role \"org_1_rw\" does not exist",
        ] {
            let refusal = failed(&Error::Storage(never.to_owned()), "unread");
            assert_eq!(refusal.status, 404, "{never}");
        }
        let outage = failed(&Error::Storage("connection refused".to_owned()), "unread");
        assert_eq!((outage.status, outage.message.as_str()), (500, "unread"));
        let busy = failed(&Error::Busy("a turn".to_owned()), "unread");
        assert_eq!((busy.status, busy.code), (503, "busy"));
    }

    #[tokio::test]
    async fn an_operation_is_known_while_it_runs_and_not_after() {
        let organization = Uuid::now_v7();
        let inside = doing(organization, "Ingest", async {
            DOING.with(|doing| (doing.organization, doing.operation.clone()))
        })
        .await;
        assert_eq!(inside, (organization, "Ingest".to_owned()));
        assert!(DOING.try_with(|_| ()).is_err());
    }
}
