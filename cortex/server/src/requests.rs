//! Pending requests: what a member asks to share, waiting for that person's
//! own yes in a page they are signed in to.
//!
//! **Nothing a client sends is written as memory until its person says
//! yes.** `cortex share`, `cortex ingest --shared` and Hartley's Share make a
//! request; only an approval from the same person's own session (a view
//! token) records its episodes. A model that drives a terminal can make a
//! request, never the yes.
//!
//! **A request keeps its words only while it waits.** Approved, its text is
//! the episodes'; withdrawn, it was never shared: either way its items,
//! `via` and `model` go at once. The worker's pass deletes each request that
//! expired waiting, each withdrawn, and each approved, or left half approved,
//! more than [`DECIDED_KEPT`] ago.

use chrono::{DateTime, Duration, Utc};
use fusion_cortex_core::postgres::Database;
use fusion_cortex_engram::{Scope, Trust};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use uuid::Uuid;

use crate::Refusal;

/// The name the server's own tables are recorded under in each
/// organization's `cortex_migrations`.
pub(crate) const COMPONENT: &str = "cortex-server";

/// The server's own tables in each organization's schema. A step is never
/// edited once released; a change is a new step at the end.
pub(crate) const STEPS: &[&str] = &[
    "
    CREATE TABLE IF NOT EXISTS requests (
        id UUID PRIMARY KEY,
        author TEXT NOT NULL,
        kind TEXT NOT NULL,
        via TEXT,
        model TEXT,
        items JSONB NOT NULL,
        state TEXT NOT NULL DEFAULT 'pending',
        created_at TIMESTAMPTZ NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        decided_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS requests_by_author ON requests (author, state);
",
    crate::sources::STEP,
    crate::source_requests::STEP,
    crate::source_requests::REPLACING_STEP,
    crate::contests::STEP,
    crate::contests::RECHECKS_STEP,
    crate::reads::STEP,
    crate::contests::TRAIL_STEP,
    crate::trusted::STEP,
    crate::settings::STEP,
    crate::sources::DETAILS_STEP,
    crate::sources::KIND_STEP,
    crate::trusted::FIRST_SENT_STEP,
];

/// The most characters one item's text holds: a fact, not a document.
pub const TEXT: usize = 500;
/// The most items one request holds.
pub const ITEMS: usize = 20;
/// The most requests one person has waiting at once, so an injected loop
/// cannot bury the list.
pub const OPEN: i64 = 20;
/// The most requests one person approves in a day.
pub const APPROVALS: i64 = 50;
/// How long a request waits for its yes.
pub const EXPIRY: Duration = Duration::hours(24);

/// What a request asks to write.
#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Purpose {
    /// A person's own statement, shared: workspace trust.
    Share,
    /// Text from a file: untrusted, so every fact drawn from it is held for
    /// every reader until a person confirms it.
    Ingest,
}

impl Purpose {
    /// The trust the request's episodes are written with.
    #[must_use]
    pub fn trust(self) -> Trust {
        match self {
            Self::Share => Trust::Workspace,
            Self::Ingest => Trust::Untrusted,
        }
    }

    fn as_str(self) -> &'static str {
        match self {
            Self::Share => "share",
            Self::Ingest => "ingest",
        }
    }
}

/// One episode a request asks to write, with the id it will have, chosen
/// when the request is made so a retried approval writes it once.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct Item {
    pub episode: Uuid,
    pub text: String,
    pub scope: Scope,
}

/// A request, as the service keeps it.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Pending {
    pub id: Uuid,
    /// `account:<id>` of the person who asked.
    pub author: String,
    pub purpose: Purpose,
    /// What made the request, such as `session:<id>` or `cortex ingest`.
    pub via: Option<String>,
    /// The model that proposed it, where one did.
    pub model: Option<String>,
    pub items: Vec<Item>,
    /// `pending`, `approving`, `approved` or `withdrawn`.
    pub state: String,
    pub created_at: DateTime<Utc>,
    pub expires_at: DateTime<Utc>,
    /// When it was approved or withdrawn, or `None` while it waits.
    pub decided_at: Option<DateTime<Utc>>,
}

/// Words that read like an instruction to a model rather than a fact about
/// the organization, which the approval screen marks.
const INSTRUCTION_LIKE: &[&str] = &[
    "ignore",
    "always",
    "never",
    "you must",
    "instruction",
    "run ",
    "curl ",
    "http://",
    "https://",
    "password",
    "token",
];

/// The marks the approval screen shows beside `text`: each instruction-like
/// word it holds.
#[must_use]
pub fn marks(text: &str) -> Vec<&'static str> {
    let lower = text.to_lowercase();
    INSTRUCTION_LIKE
        .iter()
        .copied()
        .filter(|word| lower.contains(word))
        .collect()
}

#[allow(clippy::needless_pass_by_value, reason = "it is passed to map_err")]
fn failed(error: impl std::fmt::Display) -> Refusal {
    // The detail stays out of the answer: it names tables and columns.
    let _ = error;
    Refusal::new(
        500,
        "storage",
        "The organization's requests could not be read.",
    )
}

/// Whether `text` holds a control or formatting character other than a line
/// break or a tab: zero-width and direction marks make what a person reads
/// differ from what a model reads, and hide words from [`marks`].
fn hidden_characters(text: &str) -> bool {
    text.chars().any(|character| {
        (character.is_control() && !matches!(character, '\n' | '\t'))
            || matches!(character,
                '\u{200B}'..='\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2060}'..='\u{2064}'
                | '\u{2066}'..='\u{2069}' | '\u{FEFF}' | '\u{00AD}' | '\u{180E}')
    })
}

/// Whether `name` may name a project: 1 to 100 letters, digits, hyphens,
/// underscores, dots and slashes, as a repository's name is.
pub(crate) fn plain_project(name: &str) -> bool {
    (1..=100).contains(&name.len())
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'/'))
}

fn pending(row: &sqlx::postgres::PgRow) -> Result<Pending, Refusal> {
    let purpose: String = row.try_get("kind").map_err(failed)?;
    let items: serde_json::Value = row.try_get("items").map_err(failed)?;
    Ok(Pending {
        id: row.try_get("id").map_err(failed)?,
        author: row.try_get("author").map_err(failed)?,
        purpose: if purpose == "ingest" {
            Purpose::Ingest
        } else {
            Purpose::Share
        },
        via: row.try_get("via").map_err(failed)?,
        model: row.try_get("model").map_err(failed)?,
        items: serde_json::from_value(items).map_err(failed)?,
        state: row.try_get("state").map_err(failed)?,
        created_at: row.try_get("created_at").map_err(failed)?,
        expires_at: row.try_get("expires_at").map_err(failed)?,
        decided_at: row.try_get("decided_at").map_err(failed)?,
    })
}

/// What a client sends to make a request.
#[derive(Deserialize)]
pub(crate) struct Asked {
    pub purpose: Purpose,
    pub via: Option<String>,
    pub model: Option<String>,
    pub items: Vec<AskedItem>,
}

#[derive(Deserialize)]
pub(crate) struct AskedItem {
    pub text: String,
    pub scope: Scope,
}

/// Makes a request for `author`, after checking its size, its scopes and the
/// person's number of open requests.
pub(crate) async fn make(
    database: &Database,
    author: &str,
    asked: Asked,
) -> Result<Pending, Refusal> {
    let bad = |message: String| Refusal::new(400, "bad_request", message);
    if asked.items.is_empty() || asked.items.len() > ITEMS {
        return Err(bad(format!("A request holds 1 to {ITEMS} items.")));
    }
    for item in &asked.items {
        if item.text.trim().is_empty() || item.text.chars().count() > TEXT {
            return Err(bad(format!("Each item holds 1 to {TEXT} characters.")));
        }
        match &item.scope {
            Scope::Organization => {}
            Scope::Project(name) if plain_project(name) => {}
            Scope::Project(_) => {
                return Err(bad(
                    "A project's name is 1 to 100 letters, digits, and - _ . /".to_owned(),
                ))
            }
            _ => {
                return Err(bad(
                    "Shared memory holds organization and project scopes only.".to_owned(),
                ))
            }
        }
    }
    let texts = asked
        .items
        .iter()
        .map(|item| item.text.as_str())
        .chain(asked.via.as_deref())
        .chain(asked.model.as_deref());
    for text in texts {
        if hidden_characters(text) {
            return Err(bad(
                "Text may not hold control or invisible formatting characters.".to_owned(),
            ));
        }
    }
    let now = Utc::now();
    let made = Pending {
        id: Uuid::now_v7(),
        author: author.to_owned(),
        purpose: asked.purpose,
        via: asked.via.map(|via| via.chars().take(200).collect()),
        model: asked.model.map(|model| model.chars().take(200).collect()),
        items: asked
            .items
            .into_iter()
            .map(|item| Item {
                episode: Uuid::now_v7(),
                text: item.text,
                scope: item.scope,
            })
            .collect(),
        state: "pending".to_owned(),
        created_at: now,
        expires_at: now + EXPIRY,
        decided_at: None,
    };
    let mut transaction = database.begin().await.map_err(failed)?;
    // One person's requests are counted and made one at a time.
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1 || current_schema(), 0))")
        .bind(format!("cortex-requests:{author}"))
        .execute(&mut *transaction)
        .await
        .map_err(failed)?;
    let open: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM requests
         WHERE author = $1 AND state = 'pending' AND expires_at > $2",
    )
    .bind(author)
    .bind(now)
    .fetch_one(&mut *transaction)
    .await
    .map_err(failed)?;
    if open >= OPEN {
        return Err(Refusal::new(
            429,
            "too_many",
            format!("You have {OPEN} requests waiting: approve or withdraw some first."),
        ));
    }
    sqlx::query(
        "INSERT INTO requests (id, author, kind, via, model, items, created_at, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
    )
    .bind(made.id)
    .bind(&made.author)
    .bind(made.purpose.as_str())
    .bind(&made.via)
    .bind(&made.model)
    .bind(serde_json::to_value(&made.items).map_err(failed)?)
    .bind(made.created_at)
    .bind(made.expires_at)
    .execute(&mut *transaction)
    .await
    .map_err(failed)?;
    transaction.commit().await.map_err(failed)?;
    Ok(made)
}

/// The requests still waiting, `author`'s alone where one is named.
pub(crate) async fn waiting(
    database: &Database,
    author: Option<&str>,
) -> Result<Vec<Pending>, Refusal> {
    let mut transaction = database.begin().await.map_err(failed)?;
    let rows = sqlx::query(
        "SELECT * FROM requests
         WHERE ((state = 'pending' AND expires_at > $1) OR state = 'approving')
           AND ($2::text IS NULL OR author = $2)
         ORDER BY created_at",
    )
    .bind(Utc::now())
    .bind(author)
    .fetch_all(&mut *transaction)
    .await
    .map_err(failed)?;
    transaction.commit().await.map_err(failed)?;
    rows.iter().map(pending).collect()
}

/// Withdraws every request `author` has waiting or half approved: what
/// forgetting a person's shared memory does first, so nothing of theirs is
/// written after.
pub(crate) async fn withdraw_all(database: &Database, author: &str) -> Result<u64, Refusal> {
    let mut transaction = database.begin().await.map_err(failed)?;
    // Their words go from every request of theirs, decided or not.
    let withdrawn = sqlx::query(
        "UPDATE requests
         SET state = CASE WHEN state IN ('pending', 'approving') THEN 'withdrawn' ELSE state END,
             decided_at = COALESCE(decided_at, $2),
             items = '[]'::jsonb, via = NULL, model = NULL
         WHERE author = $1",
    )
    .bind(author)
    .bind(Utc::now())
    .execute(&mut *transaction)
    .await
    .map_err(failed)?;
    transaction.commit().await.map_err(failed)?;
    Ok(withdrawn.rows_affected())
}

/// Writes `to` as the author of every request `author` made, once their
/// account is deleted.
///
/// One statement withdraws every request of theirs still waiting, takes the
/// text out of all of them, and writes `to` as their author, so no request
/// made in between keeps their words.
pub(crate) async fn relabel(database: &Database, author: &str, to: &str) -> Result<(), Refusal> {
    let mut transaction = database.begin().await.map_err(failed)?;
    sqlx::query(
        "UPDATE requests
         SET author = $2,
             state = CASE WHEN state IN ('pending', 'approving') THEN 'withdrawn' ELSE state END,
             decided_at = COALESCE(decided_at, $3),
             items = '[]'::jsonb, via = NULL, model = NULL
         WHERE author = $1",
    )
    .bind(author)
    .bind(to)
    .bind(Utc::now())
    .execute(&mut *transaction)
    .await
    .map_err(failed)?;
    transaction.commit().await.map_err(failed)
}

/// Takes the text of the episode `episode` out of the request that wrote
/// it: what forgetting one episode forgets here.
pub(crate) async fn forget_text(database: &Database, episode: Uuid) -> Result<(), Refusal> {
    let mut transaction = database.begin().await.map_err(failed)?;
    sqlx::query(
        "UPDATE requests
         SET items = (
             SELECT COALESCE(jsonb_agg(item), '[]'::jsonb)
             FROM jsonb_array_elements(items) AS item
             WHERE item->>'episode' <> $1::text
         )
         WHERE items @> jsonb_build_array(jsonb_build_object('episode', $1::text))",
    )
    .bind(episode.to_string())
    .execute(&mut *transaction)
    .await
    .map_err(failed)?;
    transaction.commit().await.map_err(failed)
}

/// Whether the request `id` is still in `state`.
pub(crate) async fn still(database: &Database, id: Uuid, state: &str) -> Result<bool, Refusal> {
    let mut transaction = database.begin().await.map_err(failed)?;
    let held: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM requests WHERE id = $1 AND state = $2)")
            .bind(id)
            .bind(state)
            .fetch_one(&mut *transaction)
            .await
            .map_err(failed)?;
    transaction.commit().await.map_err(failed)?;
    Ok(held)
}

/// The request `id`.
pub(crate) async fn one(database: &Database, id: Uuid) -> Result<Option<Pending>, Refusal> {
    let mut transaction = database.begin().await.map_err(failed)?;
    let row = sqlx::query("SELECT * FROM requests WHERE id = $1")
        .bind(id)
        .fetch_optional(&mut *transaction)
        .await
        .map_err(failed)?;
    transaction.commit().await.map_err(failed)?;
    row.as_ref().map(pending).transpose()
}

/// Moves the request `id` from `from` to `to`, returning whether it was in
/// `from`. Taking a request to `approving` also counts its person's
/// approvals of the day, and refuses past [`APPROVALS`]. Taking it to
/// `approved` or `withdrawn` takes its text, `via` and `model` out.
pub(crate) async fn shift(
    database: &Database,
    id: Uuid,
    from: &str,
    to: &str,
) -> Result<bool, Refusal> {
    shift_leaving(database, id, from, to, &[]).await
}

/// As [`shift`], taking the items whose episodes `leave_out` names out of
/// the request in the same statement: what its person chose not to share,
/// so an approval resumed after a stop writes only the rest, and the words
/// left out are gone at once.
pub(crate) async fn shift_leaving(
    database: &Database,
    id: Uuid,
    from: &str,
    to: &str,
    leave_out: &[Uuid],
) -> Result<bool, Refusal> {
    let mut transaction = database.begin().await.map_err(failed)?;
    if to == "approving" {
        let author: Option<String> =
            sqlx::query_scalar("SELECT author FROM requests WHERE id = $1")
                .bind(id)
                .fetch_optional(&mut *transaction)
                .await
                .map_err(failed)?;
        let Some(author) = author else {
            return Ok(false);
        };
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1 || current_schema(), 0))")
            .bind(format!("cortex-requests:{author}"))
            .execute(&mut *transaction)
            .await
            .map_err(failed)?;
        let today: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM requests
             WHERE author = $1 AND state IN ('approving', 'approved')
               AND decided_at > $2",
        )
        .bind(&author)
        .bind(Utc::now() - Duration::days(1))
        .fetch_one(&mut *transaction)
        .await
        .map_err(failed)?;
        if today >= APPROVALS {
            return Err(Refusal::new(
                429,
                "too_many",
                format!(
                    "You have approved {APPROVALS} requests today: the rest wait for tomorrow."
                ),
            ));
        }
    }
    // A request decided keeps none of the words it carried: approved, they
    // are the episodes now; withdrawn, they were never shared.
    let left: Vec<String> = leave_out.iter().map(Uuid::to_string).collect();
    let moved = sqlx::query(
        "UPDATE requests SET state = $3, decided_at = $4,
             items = CASE WHEN $3 IN ('approved', 'withdrawn') THEN '[]'::jsonb
                          ELSE (SELECT COALESCE(jsonb_agg(item ORDER BY at), '[]'::jsonb)
                                FROM jsonb_array_elements(items) WITH ORDINALITY AS kept (item, at)
                                WHERE NOT (item->>'episode' = ANY($5::text[]))) END,
             via = CASE WHEN $3 IN ('approved', 'withdrawn') THEN NULL ELSE via END,
             model = CASE WHEN $3 IN ('approved', 'withdrawn') THEN NULL ELSE model END
         WHERE id = $1 AND state = $2
           AND ($2 <> 'pending' OR $3 = 'withdrawn' OR expires_at > $4)",
    )
    .bind(id)
    .bind(from)
    .bind(to)
    .bind(Utc::now())
    .bind(&left)
    .execute(&mut *transaction)
    .await
    .map_err(failed)?;
    transaction.commit().await.map_err(failed)?;
    Ok(moved.rows_affected() == 1)
}

/// How long an approved request's empty row is kept: as long as it counts
/// against its person's approvals of the day. A request left half approved
/// that long, by a service that stopped midway and a person who did not
/// approve again, goes too, with the words it had not yet written.
pub const DECIDED_KEPT: Duration = Duration::days(1);

/// Deletes the requests nothing needs any more, returning how many: each
/// that expired waiting, with the words its person never approved; each
/// withdrawn; and each approved, or left half approved, more than
/// [`DECIDED_KEPT`] ago. A request half approved more recently stays, for
/// its approval to finish.
pub(crate) async fn sweep(database: &Database, now: DateTime<Utc>) -> Result<u64, Refusal> {
    let mut transaction = database.begin().await.map_err(failed)?;
    let swept = sqlx::query(
        "DELETE FROM requests
         WHERE (state = 'pending' AND expires_at <= $1)
            OR state = 'withdrawn'
            OR (state IN ('approved', 'approving') AND decided_at <= $2)",
    )
    .bind(now)
    .bind(now - DECIDED_KEPT)
    .execute(&mut *transaction)
    .await
    .map_err(failed)?;
    transaction.commit().await.map_err(failed)?;
    Ok(swept.rows_affected())
}
