//! Hartley's backlog, read and never written: the items and the notes on
//! them, which are the loop's record of each piece of work.
//!
//! **The file is opened read-only.** Hartley's backlog is the authority for
//! items, leases, runs, and the handover notes on each item. `cortex context`
//! reads it to assemble what a session starts from, and nothing here writes
//! to it or creates it.

use std::path::{Path, PathBuf};

use chrono::{DateTime, Utc};
use fusion_cortex_engram::Scope;
use fusion_rules::error::{Failure, Outcome};
use serde::Serialize;
use sqlx::{
    sqlite::{SqliteConnectOptions, SqlitePoolOptions, SqliteRow},
    Row, SqlitePool,
};

/// Where Hartley keeps the default profile's backlog: `backlog.db` in
/// `$XDG_DATA_HOME/hartley`, or in `~/.local/share/hartley`.
#[must_use]
pub fn default_path() -> PathBuf {
    std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".local/share")))
        .unwrap_or_else(|| PathBuf::from("."))
        .join("hartley")
        .join("backlog.db")
}

/// An item of the backlog, as `cortex context` shows it.
#[derive(Clone, Debug, Serialize)]
pub struct Item {
    pub id: String,
    pub title: String,
    pub status: String,
    /// The scope Cortex reads it in.
    pub scope: Scope,
    /// Where it came from, such as `tracker:queue`.
    pub source: String,
    /// Its id in that tracker, such as a queue row's number.
    pub source_id: Option<String>,
    pub pull_request: Option<String>,
    /// The workspace folder it runs in.
    pub target: String,
}

/// A note on an item: a handover or a plain note.
#[derive(Clone, Debug, Serialize)]
pub struct Note {
    /// Where it is: `hartley:<file>#notes/<item>/<seq>`.
    pub address: String,
    pub item: String,
    pub seq: i64,
    pub at: DateTime<Utc>,
    /// `handover` or `note`.
    pub kind: String,
    /// Who wrote it, as the writer gave it.
    pub author: String,
    pub body: String,
}

/// The scope Cortex reads an item in. A `personal` item is personal. A
/// `project` item is `project:<repository>`, where the repository is the
/// folder before `.claude/worktrees` in its target, or the target's last
/// folder: a worktree reads as the repository it belongs to.
#[must_use]
pub fn scope(kind: &str, target: &str) -> Scope {
    if kind != "project" {
        return Scope::Personal;
    }
    let path = Path::new(target);
    let parts: Vec<&str> = path
        .components()
        .filter_map(|part| part.as_os_str().to_str())
        .collect();
    let name = parts
        .windows(3)
        .find(|window| window[1] == ".claude" && window[2] == "worktrees")
        .map(|window| window[0])
        .or_else(|| parts.last().copied())
        .unwrap_or("unnamed");
    Scope::Project(name.to_owned())
}

/// The backlog at a path, open for reading.
pub struct Backlog {
    pool: SqlitePool,
    path: String,
    /// Whether the file has a `notes` table, which a Hartley from before
    /// December 2026 does not make.
    has_notes: bool,
}

fn failed(what: &str, error: &impl std::fmt::Display) -> Failure {
    Failure::input(what.to_owned(), error.to_string())
}

fn item(row: &SqliteRow) -> Outcome<Item> {
    let read = |column: &str| -> Outcome<String> {
        row.try_get(column)
            .map_err(|error| failed("cannot read the backlog", &error))
    };
    let optional = |column: &str| -> Outcome<Option<String>> {
        row.try_get(column)
            .map_err(|error| failed("cannot read the backlog", &error))
    };
    let target = read("target")?;
    Ok(Item {
        scope: scope(&read("scope")?, &target),
        id: read("id")?,
        title: read("title")?,
        status: read("status")?,
        source: read("source")?,
        source_id: optional("source_id")?,
        pull_request: optional("pull_request")?,
        target,
    })
}

impl Backlog {
    /// Opens the backlog at `path` read-only.
    ///
    /// # Errors
    ///
    /// [`Failure`] if no file is there, or it is not a Hartley backlog.
    pub async fn open(path: &Path) -> Outcome<Self> {
        if !path.is_file() {
            return Err(Failure::input(
                format!("no Hartley backlog at {}", path.display()),
                "name one with --hartley or CORTEX_HARTLEY",
            ));
        }
        // A read-only connection to a file in write-ahead mode needs its
        // `-shm` file, and makes it where it is missing. Where the folder
        // cannot be written either, the file is read as immutable, which is
        // safe only because no `-wal` file is left to miss.
        let (pool, tables) = match Self::connect(path, false).await {
            Ok(opened) => opened,
            Err(error) if !path.with_extension("db-wal").exists() => Self::connect(path, true)
                .await
                .map_err(|_| failed("cannot read the Hartley backlog", &error))?,
            Err(error) => return Err(failed("cannot read the Hartley backlog", &error)),
        };
        if !tables.iter().any(|table| table == "items") {
            return Err(Failure::input(
                format!("{} is not a Hartley backlog", path.display()),
                "it has no items table",
            ));
        }
        Ok(Self {
            pool,
            path: path.display().to_string(),
            has_notes: tables.iter().any(|table| table == "notes"),
        })
    }

    async fn connect(
        path: &Path,
        immutable: bool,
    ) -> Result<(SqlitePool, Vec<String>), sqlx::Error> {
        let options = SqliteConnectOptions::new()
            .filename(path)
            .read_only(true)
            .immutable(immutable)
            .create_if_missing(false);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await?;
        let tables = sqlx::query_scalar("SELECT name FROM sqlite_master WHERE type = 'table'")
            .fetch_all(&pool)
            .await?;
        Ok((pool, tables))
    }

    /// Whether the backlog keeps notes.
    #[must_use]
    pub fn has_notes(&self) -> bool {
        self.has_notes
    }

    /// The item `wanted` names, as Hartley resolves it: `#557` is the item a
    /// tracker brought in as `557`, and anything else is an item's id or the
    /// start of exactly one.
    ///
    /// # Errors
    ///
    /// [`Failure`] if no item or more than one matches.
    pub async fn resolve(&self, wanted: &str) -> Outcome<Item> {
        let wanted = wanted.trim();
        let rows = if let Some(number) = wanted.strip_prefix('#') {
            sqlx::query(
                "SELECT * FROM items WHERE source LIKE 'tracker:%' AND source_id = ? LIMIT 5",
            )
            .bind(number)
            .fetch_all(&self.pool)
            .await
        } else {
            sqlx::query(
                "SELECT * FROM items WHERE id = ?1
                 UNION ALL
                 SELECT * FROM items WHERE id LIKE ?2 ESCAPE '\\' AND id <> ?1
                 LIMIT 5",
            )
            .bind(wanted)
            .bind(format!(
                "{}%",
                wanted
                    .replace('\\', "\\\\")
                    .replace('%', "\\%")
                    .replace('_', "\\_")
            ))
            .fetch_all(&self.pool)
            .await
        }
        .map_err(|error| failed("cannot read the Hartley backlog", &error))?;
        let items = rows.iter().map(item).collect::<Outcome<Vec<_>>>()?;
        if let Some(exact) = items.iter().find(|found| found.id == wanted) {
            return Ok(exact.clone());
        }
        match items.as_slice() {
            [one] => Ok(one.clone()),
            [] => Err(Failure::input(
                format!("no item `{wanted}` in the Hartley backlog"),
                "name a queue row as #557, or an item by its id or the start of it",
            )),
            many => Err(Failure::input(
                format!("`{wanted}` names more than one item"),
                "name the item by its id",
            )
            .choices(
                many.iter()
                    .map(|found| format!("{}  {}", found.id, found.title))
                    .collect(),
            )),
        }
    }

    /// The notes on the item `id`, newest first.
    ///
    /// # Errors
    ///
    /// [`Failure`] if the backlog cannot be read.
    pub async fn notes(&self, id: &str) -> Outcome<Vec<Note>> {
        if !self.has_notes {
            return Ok(Vec::new());
        }
        let rows = sqlx::query("SELECT * FROM notes WHERE item = ? ORDER BY seq DESC")
            .bind(id)
            .fetch_all(&self.pool)
            .await
            .map_err(|error| failed("cannot read the Hartley backlog", &error))?;
        rows.iter().map(|row| self.note(row)).collect()
    }

    /// Every item with a handover, each with its latest handover, newest
    /// handover first.
    ///
    /// # Errors
    ///
    /// [`Failure`] if the backlog cannot be read.
    pub async fn handed_over(&self) -> Outcome<Vec<(Item, Note)>> {
        if !self.has_notes {
            return Ok(Vec::new());
        }
        let rows = sqlx::query(
            "SELECT notes.item AS note_item, notes.seq, notes.at, notes.kind, notes.author,
                    notes.body, items.*
             FROM notes JOIN items ON items.id = notes.item
             WHERE notes.kind = 'handover'
               AND notes.seq = (SELECT MAX(seq) FROM notes AS later
                                WHERE later.item = notes.item AND later.kind = 'handover')
             ORDER BY notes.at DESC, notes.item",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(|error| failed("cannot read the Hartley backlog", &error))?;
        rows.iter()
            .map(|row| Ok((item(row)?, self.note(row)?)))
            .collect()
    }

    fn note(&self, row: &SqliteRow) -> Outcome<Note> {
        let read = |column: &str| -> Outcome<String> {
            row.try_get(column)
                .map_err(|error| failed("cannot read the Hartley backlog", &error))
        };
        let number = |column: &str| -> Outcome<i64> {
            row.try_get(column)
                .map_err(|error| failed("cannot read the Hartley backlog", &error))
        };
        let item = read("item").or_else(|_| read("note_item"))?;
        let seq = number("seq")?;
        let at = number("at")?;
        Ok(Note {
            address: format!("hartley:{}#notes/{item}/{seq}", self.path),
            at: DateTime::from_timestamp_millis(at).unwrap_or_default(),
            kind: read("kind")?,
            author: read("author")?,
            body: read("body")?,
            item,
            seq,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_worktree_reads_as_the_repository_it_belongs_to() {
        let project = |name: &str| Scope::Project(name.to_owned());
        assert_eq!(
            scope(
                "project",
                "/Users/a/Development/fusion-next/.claude/worktrees/m6-fusion"
            ),
            project("fusion-next")
        );
        assert_eq!(
            scope("project", "/Users/a/Development/products"),
            project("products")
        );
        assert_eq!(
            scope("project", "/Users/a/Development/console/"),
            project("console")
        );
        assert_eq!(scope("personal", "/anything"), Scope::Personal);
    }
}
