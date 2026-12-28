//! The items a source sends: what is refused, and what is kept.

use chrono::{DateTime, Duration, Utc};
use fusion_cortex_core::{hidden::hidden, postgres::Database, Id};
use fusion_cortex_engram::Scope;
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use uuid::Uuid;

use super::{
    failed,
    grants::{Approval, Grant, Writer},
    writing::{Held, Written},
    DAILY, HOURLY, ITEMS, SCOPES, TEXT, TITLE,
};
use crate::Refusal;

/// One item a writer sends.
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Item {
    /// A stable id from its origin, such as `pr:fusion#822`.
    pub key: String,
    pub kind: String,
    pub title: String,
    pub text: String,
    #[serde(default)]
    pub url: Option<String>,
    pub at: DateTime<Utc>,
    /// The project it is about, one of the source's scopes.
    pub scope: String,
    /// Who it came from, its principal: `github:<login>` for a pull
    /// request's author, `account:<id>` for a platform account, or
    /// `person:<name>`. Forgetting that principal forgets the item.
    pub author: String,
    /// What the source says about the item besides its text, such as a
    /// decision's status and options: plain keys, each a text or a list of
    /// texts, at most [`DETAILS`] bytes in all. The source's claim,
    /// untrusted like its text, kept with the item and never drawn into a
    /// fact. A change to them alone is kept without writing the item again.
    #[serde(default, skip_serializing_if = "Details::is_empty")]
    pub details: Details,
}

/// An item's details: each a text or a list of texts, by a plain key.
pub type Details = std::collections::BTreeMap<String, Detail>;

/// One of an item's details.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(untagged)]
pub enum Detail {
    Text(String),
    List(Vec<String>),
}

/// The most bytes an item's details hold, written as JSON.
pub const DETAILS: usize = 2_048;

/// The most keys an item's details hold.
pub const DETAIL_KEYS: usize = 16;

/// Whether `key` can name a detail: 1 to 40 lowercase letters, digits and
/// underscores, starting with a letter.
#[must_use]
pub fn plain_detail(key: &str) -> bool {
    (1..=40).contains(&key.len())
        && key.as_bytes()[0].is_ascii_lowercase()
        && key
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'_')
}

/// Why `details` cannot be kept, or `None` where they can.
#[must_use]
pub fn details_refused(details: &Details) -> Option<&'static str> {
    if details.len() > DETAIL_KEYS {
        return Some("its details hold more than 16 keys.");
    }
    if details.keys().any(|key| !plain_detail(key)) {
        return Some("a detail's key is not lowercase letters, digits and underscores.");
    }
    let texts = || {
        details.values().flat_map(|detail| match detail {
            Detail::Text(text) => std::slice::from_ref(text).iter(),
            Detail::List(list) => list.iter(),
        })
    };
    if texts().any(|text| text.chars().any(char::is_control)) {
        return Some("a detail holds a control character.");
    }
    if texts().any(|text| secret_like(text)) {
        return Some("a detail looks like it carries a credential.");
    }
    if serde_json::to_vec(details).map_or(true, |json| json.len() > DETAILS) {
        return Some("its details are over 2048 bytes.");
    }
    None
}

/// `POST sources/{name}/episodes`'s body.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Items {
    pub items: Vec<Item>,
}

/// Whether `name` can name a source: lowercase letters, digits and dashes.
#[must_use]
pub fn plain_name(name: &str) -> bool {
    (1..=40).contains(&name.len())
        && name
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
}

/// The author a source's episodes are written under.
#[must_use]
pub fn author(name: &str) -> String {
    format!("{}{name}", fusion_cortex_engram::SOURCE_AUTHOR)
}

/// The principals whose items `episodes` came from, each once: empty where
/// none came from a source item, or where the table cannot be read.
pub(crate) async fn principals_of(held: &Database, episodes: &[Id]) -> Vec<String> {
    let ids: Vec<uuid::Uuid> = episodes.iter().map(|id| id.0).collect();
    let read = async {
        let mut tx = held.begin().await.ok()?;
        let rows: Vec<String> = sqlx::query_scalar(
            "SELECT DISTINCT principal FROM source_items WHERE episode = ANY($1::uuid[]) ORDER BY principal",
        )
        .bind(&ids)
        .fetch_all(&mut *tx)
        .await
        .ok()?;
        tx.commit().await.ok()?;
        Some(rows)
    };
    read.await.unwrap_or_default()
}

/// Whether `principal` names who an item came from as `<kind>:<id>`: a
/// platform account (`account:`), a GitHub login (`github:`), a person
/// with no account here (`person:`), or an agent that wrote the words
/// (`agent:`), such as the question and context around a decision's answer.
#[must_use]
pub fn plain_principal(principal: &str) -> bool {
    principal.split_once(':').is_some_and(|(kind, id)| {
        matches!(kind, "account" | "github" | "person" | "agent") && crate::http::plain_account(id)
    })
}

/// Checks an approval, answering why it cannot be taken.
///
/// # Errors
///
/// A 400 refusal naming what is wrong.
pub fn checked(approval: &Approval) -> Result<(), Refusal> {
    let bad = |message: &str| Err(Refusal::new(400, "bad_request", message));
    if approval.scopes.is_empty() || approval.scopes.len() > SCOPES {
        return bad("Name between one and twenty projects the source writes into.");
    }
    if !approval
        .scopes
        .iter()
        .all(|scope| crate::requests::plain_project(scope))
    {
        return bad(
            "A source writes into projects only, each a plain name; never the organization.",
        );
    }
    if approval.kinds.is_empty()
        || !approval.kinds.iter().all(|kind| {
            (1..=40).contains(&kind.len())
                && kind
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte == b'-')
        })
    {
        return bad("Name the kinds of item the source sends, each in lowercase.");
    }
    let limit =
        |value: Option<i32>, most: i32| value.is_none_or(|value| (1..=most).contains(&value));
    if !limit(approval.hourly, HOURLY) || !limit(approval.daily, DAILY) {
        return bad("A source writes at most 1000 items an hour and 5000 a day.");
    }
    match approval.writer {
        Writer::Github => {
            let repository = approval.repository.as_deref().unwrap_or_default();
            let workflow = approval.workflow.as_deref().unwrap_or_default();
            let environment = approval.environment.as_deref().unwrap_or_default();
            if repository.is_empty()
                || !repository.bytes().all(|byte| byte.is_ascii_digit())
                || !workflow.contains("/.github/workflows/")
                || workflow.contains('@')
                || environment.is_empty()
            {
                return bad(
                    "A GitHub writer names its repository's numeric id, its workflow file and its environment.",
                );
            }
        }
        Writer::Vercel => {
            let team = approval.repository.as_deref().unwrap_or_default();
            let project = approval.workflow.as_deref().unwrap_or_default();
            let plain = |id: &str, prefix: &str| {
                id.strip_prefix(prefix).is_some_and(|rest| {
                    (1..=64).contains(&rest.len())
                        && rest.bytes().all(|byte| byte.is_ascii_alphanumeric())
                })
            };
            if !plain(team, "team_")
                || !plain(project, "prj_")
                || approval.environment.as_deref() != Some(VERCEL_ENVIRONMENT)
            {
                return bad(
                    "A Vercel writer names its team id, its project id and the production environment.",
                );
            }
        }
        Writer::Owner => {
            if approval.repository.is_some()
                || approval.workflow.is_some()
                || approval.environment.is_some()
            {
                return bad("An owner's sign-in names no repository or workflow.");
            }
        }
    }
    Ok(())
}

/// A pattern a credential has, which no source item may carry.
#[must_use]
pub fn secret_like(text: &str) -> bool {
    const PREFIXES: &[&str] = &[
        "ghp_",
        "gho_",
        "ghs_",
        "ghu_",
        "github_pat_",
        "sk-ant-",
        "sk-proj-",
        "xoxb-",
        "xoxp-",
        "AKIA",
        "FlyV1 ",
        "-----BEGIN",
        "glpat-",
        "npm_",
        "sbp_",
        "vck_",
    ];
    if PREFIXES.iter().any(|prefix| text.contains(prefix)) {
        return true;
    }
    // A signed token: three base64url runs joined by dots, the first a JSON
    // header.
    text.split(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | '`' | '(' | ')'))
        .any(|word| {
            let parts: Vec<&str> = word.split('.').collect();
            parts.len() == 3
                && parts[0].starts_with("eyJ")
                && parts.iter().all(|part| {
                    part.len() >= 8
                        && part
                            .bytes()
                            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
                })
        })
}

/// The events a GitHub writer may sign in from: its own schedule, a push,
/// or a person starting it. Never one another person's input can start,
/// such as a comment or a pull request from a fork.
pub const EVENTS: &[&str] = &["schedule", "push", "workflow_dispatch"];

/// Whether `run` is the one `grant` pins: its repository, its workflow file
/// run from `main` on `main` and not called from another workflow, its
/// environment, and an event of [`EVENTS`].
#[must_use]
pub fn pinned(grant: &Grant, run: &crate::Workflow) -> bool {
    grant.writer == Writer::Github
        && grant.repository.as_deref() == Some(run.repository.as_str())
        && grant
            .workflow
            .as_deref()
            .is_some_and(|workflow| run.workflow_ref == format!("{workflow}@refs/heads/main"))
        && run.git_ref == "refs/heads/main"
        && run.caller_ref == run.workflow_ref
        && grant.environment.is_some()
        && grant.environment == run.environment
        && EVENTS.contains(&run.event.as_str())
}

/// The one Vercel environment a writer signs in from: a preview runs a
/// branch's code, which anyone who can push a branch writes. Production
/// runs what the project's members deploy or promote to it.
pub const VERCEL_ENVIRONMENT: &str = "production";

/// Whether `run` is the Vercel function `grant` pins: its team, its project
/// and the production environment.
#[must_use]
pub fn pinned_vercel(grant: &Grant, run: &crate::VercelRun) -> bool {
    grant.writer == Writer::Vercel
        && grant.repository.as_deref() == Some(run.team.as_str())
        && grant.workflow.as_deref() == Some(run.project.as_str())
        && run.environment == VERCEL_ENVIRONMENT
        && grant.environment.as_deref() == Some(VERCEL_ENVIRONMENT)
}

/// How far ahead of now an item's time may be: a clock's error and a time
/// zone's, so a wrong date never keeps an item first in a list for years.
pub const AHEAD: Duration = Duration::days(1);

/// The first character in `item`'s title, text, link or details that a
/// person reviewing it cannot see. A line that ends in a carriage return and
/// a line feed, as GitHub's text does, reads as it is written.
fn unseen(item: &Item) -> Option<char> {
    let details = item.details.values().flat_map(|detail| match detail {
        Detail::Text(text) => std::slice::from_ref(text).iter(),
        Detail::List(list) => list.iter(),
    });
    hidden(&item.text.replace("\r\n", "\n"))
        .or_else(|| hidden(&item.title))
        .or_else(|| hidden(&item.key))
        .or_else(|| item.url.as_deref().and_then(hidden))
        .or_else(|| details.map(String::as_str).find_map(hidden))
}

/// Checks a call's items against `grant`, answering why it is refused. A
/// call is all or nothing: one bad item refuses every item in it.
///
/// # Errors
///
/// A 400 refusal naming the item and what is wrong, or a 413 for too many.
pub fn admitted(grant: &Grant, items: &[Item]) -> Result<(), Refusal> {
    if items.is_empty() {
        return Err(Refusal::new(400, "bad_request", "Send at least one item."));
    }
    if items.len() > ITEMS {
        return Err(Refusal::new(
            413,
            "too_large",
            "Send at most 100 items a call.",
        ));
    }
    let mut keys = std::collections::HashSet::new();
    for item in items {
        let bad = |why: &str| {
            Err(Refusal::new(
                400,
                "bad_item",
                format!(
                    "Item {:?}: {why}",
                    item.key.chars().take(80).collect::<String>()
                ),
            ))
        };
        if !(1..=200).contains(&item.key.len()) || item.key.chars().any(char::is_control) {
            return bad("its key is empty, too long, or holds a control character.");
        }
        if !keys.insert(item.key.as_str()) {
            return bad("its key is sent twice in one call.");
        }
        if !grant.kinds.contains(&item.kind) {
            return bad("its kind is not one this source was approved for.");
        }
        if !grant.scopes.contains(&item.scope) {
            return bad("its project is not one this source writes into.");
        }
        if item.title.trim().is_empty() || item.title.chars().count() > TITLE {
            return bad("its title is empty or over 300 characters.");
        }
        if item.text.trim().is_empty() || item.text.chars().count() > TEXT {
            return bad("its text is empty or over 4000 characters.");
        }
        if !plain_principal(&item.author) {
            return bad("its author is not account:, github: or person: and a plain name.");
        }
        if let Some(url) = &item.url {
            if !url.starts_with("https://") || url.len() > 500 {
                return bad("its link is not an https address.");
            }
        }
        if let Some(why) = details_refused(&item.details) {
            return bad(why);
        }
        if let Some(found) = unseen(item) {
            return bad(&format!(
                "it holds a control or invisible formatting character ({}): take it out and send the call again.",
                fusion_cortex_core::hidden::named(found)
            ));
        }
        if item.at > Utc::now() + AHEAD {
            return bad("its time is more than a day ahead.");
        }
        if [&item.title, &item.text]
            .iter()
            .chain(item.url.as_ref().iter())
            .any(|text| secret_like(text))
        {
            return bad(
                "it looks like it carries a credential, so nothing in this call is written.",
            );
        }
    }
    Ok(())
}

/// The text an item is recorded as: its title, its text and its link. An
/// item of a kind a trust policy can raise (`crate::trusted::TRUSTABLE`) is
/// its text alone: a sender's title and link are not the person's words.
#[must_use]
pub fn content(item: &Item) -> String {
    if crate::trusted::TRUSTABLE.contains(&item.kind.as_str()) {
        return item.text.trim().to_owned();
    }
    let mut content = format!("{}\n\n{}", item.title.trim(), item.text.trim());
    if let Some(url) = &item.url {
        content.push_str("\n\n");
        content.push_str(url);
    }
    content
}

/// The hash an item's recorded text and project are kept under, so the same
/// item sent again is skipped.
#[must_use]
pub fn hash(item: &Item) -> String {
    digest(&[&item.scope, &item.kind, &item.author, &content(item)])
}

/// The SHA-256 of `parts`, with a zero byte between each, in hexadecimal.
pub(super) fn digest(parts: &[&str]) -> String {
    let mut digest = aws_lc_rs::digest::Context::new(&aws_lc_rs::digest::SHA256);
    for (at, part) in parts.iter().enumerate() {
        if at > 0 {
            digest.update(&[0]);
        }
        digest.update(part.as_bytes());
    }
    digest
        .finish()
        .as_ref()
        .iter()
        .fold(String::new(), |mut hex, byte| {
            use std::fmt::Write as _;
            let _ = write!(hex, "{byte:02x}");
            hex
        })
}

/// An item's details as the column keeps them: `NULL` for none.
pub(super) fn details_json(details: &Details) -> Option<serde_json::Value> {
    (!details.is_empty()).then(|| serde_json::to_value(details).unwrap_or_default())
}

/// Gives each of `items`' rows its kind where it has none: a row kept
/// before items had a kind, which `GET items` and trust policies read by.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub(crate) async fn keep_kinds(
    connection: &mut PgConnection,
    source: &str,
    items: &[&Item],
) -> Result<(), Refusal> {
    if items.is_empty() {
        return Ok(());
    }
    let keys: Vec<&str> = items.iter().map(|item| item.key.as_str()).collect();
    let kinds: Vec<&str> = items.iter().map(|item| item.kind.as_str()).collect();
    sqlx::query(
        "UPDATE source_items SET kind = sent.kind
         FROM unnest($2::text[], $3::text[]) AS sent (key, kind)
         WHERE source_items.source = $1 AND source_items.key = sent.key
           AND source_items.kind IS NULL",
    )
    .bind(source)
    .bind(&keys)
    .bind(&kinds)
    .execute(&mut *connection)
    .await
    .map_err(failed)?;
    Ok(())
}

/// Whether `item` carries details other than the ones `before` kept.
#[must_use]
pub(crate) fn details_differ(item: &Item, before: &Held) -> bool {
    before.details != details_json(&item.details)
}

/// Keeps each of `items`' details on its row, whose text is unchanged,
/// without writing the item again, stamped with the call's `batch` and the
/// time, as a written item is: forgetting the batch forgets it too.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub(crate) async fn keep_details(
    connection: &mut PgConnection,
    source: &str,
    items: &[&Item],
    batch: Uuid,
) -> Result<(), Refusal> {
    if items.is_empty() {
        return Ok(());
    }
    let keys: Vec<&str> = items.iter().map(|item| item.key.as_str()).collect();
    let details: Vec<Option<serde_json::Value>> = items
        .iter()
        .map(|item| details_json(&item.details))
        .collect();
    sqlx::query(
        "UPDATE source_items SET details = sent.details, batch = $4, written_at = $5
         FROM unnest($2::text[], $3::jsonb[]) AS sent (key, details)
         WHERE source_items.source = $1 AND source_items.key = sent.key
           AND EXISTS (SELECT 1 FROM episodes WHERE episodes.id = source_items.episode)",
    )
    .bind(source)
    .bind(&keys)
    .bind(&details)
    .bind(batch)
    .bind(Utc::now())
    .execute(&mut *connection)
    .await
    .map_err(failed)?;
    Ok(())
}

/// The scope an item is written within.
#[must_use]
pub fn scope(item: &Item) -> Scope {
    Scope::Project(item.scope.clone())
}

/// Removes the rows of `items`, whose episodes the same write forgot.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub(crate) async fn unkeep(
    connection: &mut PgConnection,
    items: &[Written],
) -> Result<(), Refusal> {
    let sources: Vec<&str> = items.iter().map(|item| item.source.as_str()).collect();
    let keys: Vec<&str> = items.iter().map(|item| item.key.as_str()).collect();
    sqlx::query(
        "DELETE FROM source_items
         USING unnest($1::text[], $2::text[]) AS gone (source, key)
         WHERE source_items.source = gone.source AND source_items.key = gone.key",
    )
    .bind(&sources)
    .bind(&keys)
    .execute(&mut *connection)
    .await
    .map_err(failed)?;
    Ok(())
}

/// What forgetting `episodes` takes with them, in the write `connection`
/// holds: the texts they replaced, which would wait for them to be
/// consolidated for good, and are returned to be forgotten in the same
/// write; and the details beside their rows. The rows stay, without a word
/// of the source's, so the same text sent again is not written again.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub(crate) async fn forgetting(
    connection: &mut PgConnection,
    episodes: &[Id],
) -> Result<Vec<Id>, Refusal> {
    let ids: Vec<Uuid> = episodes.iter().map(|id| id.0).collect();
    let replaced: Vec<Option<Uuid>> = sqlx::query_scalar(
        "SELECT replaces FROM source_items WHERE episode = ANY($1::uuid[])
         ORDER BY source, key FOR UPDATE",
    )
    .bind(&ids)
    .fetch_all(&mut *connection)
    .await
    .map_err(failed)?;
    sqlx::query(
        "UPDATE source_items SET details = NULL, replaces = NULL
         WHERE episode = ANY($1::uuid[])",
    )
    .bind(&ids)
    .execute(&mut *connection)
    .await
    .map_err(failed)?;
    Ok(replaced
        .into_iter()
        .flatten()
        .map(Id)
        .filter(|id| !episodes.contains(id))
        .collect())
}

/// Removes the rows of `source` that name one of `episodes`, which the same
/// write forgot, or an episode forgotten before.
///
/// # Errors
///
/// A refusal where the table cannot be written.
pub(crate) async fn unkeep_episodes(
    connection: &mut PgConnection,
    source: &str,
    episodes: &[Id],
) -> Result<(), Refusal> {
    let ids: Vec<Uuid> = episodes.iter().map(|id| id.0).collect();
    sqlx::query(
        "DELETE FROM source_items
         WHERE source = $1
           AND (episode = ANY($2::uuid[])
                OR NOT EXISTS (SELECT 1 FROM episodes WHERE episodes.id = source_items.episode))",
    )
    .bind(source)
    .bind(&ids)
    .execute(&mut *connection)
    .await
    .map_err(failed)?;
    Ok(())
}
