//! Hartley's backlog, read and never written: the items and the notes on
//! them, which are the loop's record of each piece of work.
//!
//! **The file is opened read-only.** Hartley's backlog is the authority for
//! items, leases, runs, and the handover notes on each item. `cortex context`
//! reads it to assemble what a session starts from, and nothing here writes
//! to it or creates it.
//!
//! **What is read is a contract, by number.** Hartley is released apart from
//! Cortex and writes the number of the contract its file keeps as the file's
//! `user_version`. A file with a number past [`READS`] is refused by name, so
//! a change to Hartley's tables never reads as an empty or a wrong backlog.

use std::path::{Path, PathBuf};

use chrono::{DateTime, Utc};
use fusion_cortex_engram::Scope;
use fusion_rules::error::{Failure, Outcome};
use serde::Serialize;
use sqlx::{
    sqlite::{SqliteConnectOptions, SqlitePoolOptions, SqliteRow},
    Row, SqlitePool,
};

/// The latest reading contract this command knows. Contract 1 is `items`
/// with `id`, `title`, `status`, `scope`, `target`, `source`, `source_id`,
/// and `pull_request`, and `notes` with `item`, `seq`, `at`, `kind`,
/// `author`, and `body`. A file numbered 0 is from a Hartley before the
/// number, and keeps the same.
const READS: i64 = 1;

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
/// `project` item is `project:<repository>`, named for the repository its
/// target belongs to: the last part of the `origin` remote's URL, so a clone
/// in `fusion-next` of `project-fusion/fusion` reads as `project:fusion`, and
/// so does each of its worktrees. Where the target is in no repository with
/// an `origin`, the name is the folder before `.claude/worktrees` in the
/// target, or the target's last folder.
#[must_use]
pub fn scope(kind: &str, target: &str) -> Scope {
    if kind != "project" {
        return Scope::Personal;
    }
    let name = repository(Path::new(target)).unwrap_or_else(|| folder(target));
    Scope::Project(name)
}

/// The folder a target is named for where no remote names it.
fn folder(target: &str) -> String {
    let parts: Vec<&str> = Path::new(target)
        .components()
        .filter_map(|part| part.as_os_str().to_str())
        .collect();
    parts
        .windows(3)
        .find(|window| window[1] == ".claude" && window[2] == "worktrees")
        .map(|window| window[0])
        .or_else(|| parts.last().copied())
        .unwrap_or("unnamed")
        .to_owned()
}

/// The repository `target` is in, named by its `origin` remote, read from the
/// repository's config file. Nothing is run: a worktree's `.git` file names
/// its folder in the main repository, whose `commondir` names the folder that
/// holds the config.
fn repository(target: &Path) -> Option<String> {
    let dot_git = target
        .ancestors()
        .map(|folder| folder.join(".git"))
        .find(|candidate| candidate.exists())?;
    let common = if dot_git.is_dir() {
        dot_git
    } else {
        let pointer = std::fs::read_to_string(&dot_git).ok()?;
        let gitdir = pointer.trim().strip_prefix("gitdir:")?.trim();
        let gitdir = dot_git.parent()?.join(gitdir);
        match std::fs::read_to_string(gitdir.join("commondir")) {
            Ok(common) => gitdir.join(common.trim()),
            Err(_) => gitdir,
        }
    };
    let config = std::fs::read_to_string(common.join("config")).ok()?;
    origin_name(&config)
}

/// The repository name in a git config's `origin` URL: its last path part,
/// without `.git`.
fn origin_name(config: &str) -> Option<String> {
    let mut in_origin = false;
    for line in config.lines() {
        let line = line.trim();
        if line.starts_with('[') {
            in_origin = line.replace(' ', "") == "[remote\"origin\"]";
            continue;
        }
        if !in_origin {
            continue;
        }
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        if key.trim().eq_ignore_ascii_case("url") {
            let url = value.trim().trim_end_matches('/');
            let last = url.rsplit(['/', ':']).next()?;
            let name = last.strip_suffix(".git").unwrap_or(last);
            return (!name.is_empty()).then(|| name.to_owned());
        }
    }
    None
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
    /// [`Failure`] if no file is there, it is not a Hartley backlog, or a
    /// newer Hartley changed what this command reads.
    pub async fn open(path: &Path) -> Outcome<Self> {
        if !path.is_file() {
            return Err(Failure::input(
                format!("no Hartley backlog at {}", path.display()),
                "name one with --hartley or CORTEX_HARTLEY",
            ));
        }
        // A read-only connection to a file in write-ahead mode makes the
        // `-shm` file where it is missing, which Hartley's own folder allows.
        // The file is never opened as immutable: Hartley may be writing.
        let (pool, contract, tables) = Self::connect(path)
            .await
            .map_err(|error| failed("cannot read the Hartley backlog", &error))?;
        if contract > READS {
            return Err(Failure::input(
                format!("{} is from a newer Hartley", path.display()),
                format!("it keeps contract {contract}, and this cortex reads up to {READS}"),
            )
            .hint("update cortex"));
        }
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

    async fn connect(path: &Path) -> Result<(SqlitePool, i64, Vec<String>), sqlx::Error> {
        let options = SqliteConnectOptions::new()
            .filename(path)
            .read_only(true)
            .create_if_missing(false);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await?;
        let contract = sqlx::query_scalar("PRAGMA user_version")
            .fetch_one(&pool)
            .await?;
        let tables = sqlx::query_scalar("SELECT name FROM sqlite_master WHERE type = 'table'")
            .fetch_all(&pool)
            .await?;
        Ok((pool, contract, tables))
    }

    /// Whether the backlog keeps notes.
    #[must_use]
    pub fn has_notes(&self) -> bool {
        self.has_notes
    }

    /// The item `wanted` names, as Hartley resolves it: `#557` is the item a
    /// tracker brought in as `557`, and anything else is an item's id or the
    /// start of exactly one. `fusion#557` is read as `#557`, since the queue
    /// a tracker reads is Fusion's.
    ///
    /// # Errors
    ///
    /// [`Failure`] if no item or more than one matches.
    pub async fn resolve(&self, wanted: &str) -> Outcome<Item> {
        let wanted = wanted.trim();
        let wanted = wanted
            .strip_prefix("fusion")
            .filter(|rest| rest.starts_with('#'))
            .unwrap_or(wanted);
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
            .choices(many.iter().map(|found| found.id.clone()).collect())),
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

    /// Every note whose body `keep` accepts, with its item, newest first, on
    /// the item `only` where one is named. Each body is read and tested
    /// before its item is built, so a note that does not match costs no
    /// look at its item's repository.
    ///
    /// # Errors
    ///
    /// [`Failure`] if the backlog cannot be read.
    pub async fn notes_where(
        &self,
        only: Option<&str>,
        keep: impl Fn(&str) -> bool,
    ) -> Outcome<Vec<(Item, Note)>> {
        if !self.has_notes {
            return Ok(Vec::new());
        }
        let rows = sqlx::query(
            "SELECT notes.item AS note_item, notes.seq, notes.at, notes.kind, notes.author,
                    notes.body, items.*
             FROM notes JOIN items ON items.id = notes.item
             WHERE ?1 IS NULL OR notes.item = ?1
             ORDER BY notes.at DESC, notes.item, notes.seq DESC",
        )
        .bind(only)
        .fetch_all(&self.pool)
        .await
        .map_err(|error| failed("cannot read the Hartley backlog", &error))?;
        let mut found = Vec::new();
        for row in &rows {
            let body: String = row
                .try_get("body")
                .map_err(|error| failed("cannot read the Hartley backlog", &error))?;
            if keep(&body) {
                found.push((item(row)?, self.note(row)?));
            }
        }
        Ok(found)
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
    fn a_target_outside_a_repository_reads_as_its_folder() {
        let project = |name: &str| Scope::Project(name.to_owned());
        assert_eq!(
            scope(
                "project",
                "/nowhere/Development/fusion-next/.claude/worktrees/m6-fusion"
            ),
            project("fusion-next")
        );
        assert_eq!(
            scope("project", "/nowhere/Development/products"),
            project("products")
        );
        assert_eq!(scope("personal", "/anything"), Scope::Personal);
    }

    #[test]
    fn the_origin_url_names_the_repository() {
        let config = |url: &str| {
            format!(
                "[core]\n\tbare = false\n[remote \"upstream\"]\n\turl = https://x/other.git\n\
                 [remote \"origin\"]\n\turl = {url}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n"
            )
        };
        for url in [
            "https://github.com/project-fusion/fusion.git",
            "https://github.com/project-fusion/fusion",
            "git@github.com:project-fusion/fusion.git",
            "ssh://git@github.com/project-fusion/fusion.git/",
        ] {
            assert_eq!(
                origin_name(&config(url)).as_deref(),
                Some("fusion"),
                "{url}"
            );
        }
        assert_eq!(
            origin_name("[remote \"upstream\"]\n\turl = https://x/y.git\n"),
            None
        );
    }

    #[test]
    fn a_worktree_reads_as_the_repository_its_origin_names() {
        let root = std::env::temp_dir().join(format!("cortex-scope-{}", uuid::Uuid::now_v7()));
        let clone = root.join("fusion-next");
        let git = clone.join(".git");
        std::fs::create_dir_all(git.join("worktrees").join("loop")).unwrap();
        std::fs::write(
            git.join("config"),
            "[remote \"origin\"]\n\turl = https://github.com/project-fusion/fusion.git\n",
        )
        .unwrap();
        std::fs::write(
            git.join("worktrees").join("loop").join("commondir"),
            "../..\n",
        )
        .unwrap();
        let worktree = clone.join(".claude").join("worktrees").join("loop");
        std::fs::create_dir_all(worktree.join("cortex")).unwrap();
        std::fs::write(
            worktree.join(".git"),
            format!("gitdir: {}\n", git.join("worktrees").join("loop").display()),
        )
        .unwrap();
        let project = Scope::Project("fusion".to_owned());
        assert_eq!(scope("project", clone.to_str().unwrap()), project);
        assert_eq!(scope("project", worktree.to_str().unwrap()), project);
        assert_eq!(
            scope("project", worktree.join("cortex").to_str().unwrap()),
            project,
            "a folder inside the worktree"
        );
        std::fs::remove_dir_all(root).unwrap();
    }
}
