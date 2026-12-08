//! `cortex journal`, run through the `cortex` binary: two sessions hand an
//! item on, a person records a decision, and a third session reads what it
//! needs before it starts.

use std::{path::PathBuf, process::Command};

use serde_json::Value;

/// The variables a journal command reads, which each test sets itself.
const SETTINGS: [&str; 8] = [
    "CORTEX_AUTHOR",
    "CORTEX_AUTHOR_MODEL",
    "CORTEX_CONFIG",
    "CORTEX_READ",
    "CORTEX_SCOPE",
    "CORTEX_SESSION",
    "CORTEX_STORE",
    "CORTEX_PROVIDER",
];

/// A store of its own, removed when the test ends.
struct Scratch(PathBuf);

impl Scratch {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("cortex-journal-{}", uuid::Uuid::now_v7()));
        std::fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }

    /// `cortex` with this store, no config file, and none of your settings.
    fn cortex(&self, args: &[&str]) -> Command {
        let mut command = Command::new(env!("CARGO_BIN_EXE_cortex"));
        for name in SETTINGS {
            command.env_remove(name);
        }
        command
            .env("NO_COLOR", "1")
            .env("XDG_CONFIG_HOME", self.0.join("no-config"))
            .arg("--store")
            .arg(self.0.join("cortex.db"))
            .args(args);
        command
    }

    /// Runs `cortex` and returns its JSON, failing the test where it fails.
    fn json(&self, args: &[&str]) -> Value {
        let output = self.cortex(args).arg("--json").output().unwrap();
        assert!(
            output.status.success(),
            "cortex {args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        serde_json::from_slice(&output.stdout).unwrap()
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

const PROJECT: [&str; 2] = ["--scope", "project:fusion"];
const READ: [&str; 2] = ["--read", "project:fusion"];

fn write(scratch: &Scratch, extra: &[&str]) -> Value {
    let mut args = vec!["journal", "write", "fusion#524"];
    args.extend(PROJECT);
    args.extend(extra);
    scratch.json(&args)
}

#[test]
fn a_session_reads_the_last_handover_and_every_current_decision() {
    let scratch = Scratch::new();
    let first = write(
        &scratch,
        &[
            "--kind",
            "handover",
            "--title",
            "Test set drafted",
            "--by",
            "cortex-1",
            "--author-model",
            "claude-opus-5-5",
            "--session",
            "local_1",
            "--body",
            "Twenty cases written.\n\nNext: the runner.",
        ],
    );
    let first_id = first["entry"]["id"].as_str().unwrap().to_owned();
    assert!(first["superseded"].is_null());

    let decision = write(
        &scratch,
        &[
            "--kind",
            "decision",
            "--title",
            "Twenty cases per class",
            "--by",
            "Ross",
            "--person",
            "--ref",
            "https://github.com/project-fusion/fusion/pull/1",
        ],
    );
    assert_eq!(decision["entry"]["author"]["origin"], "person");

    let second = write(
        &scratch,
        &[
            "--kind",
            "handover",
            "--title",
            "Runner merged",
            "--by",
            "cortex-2",
        ],
    );
    assert_eq!(second["superseded"], first_id.as_str());
    assert_eq!(second["entry"]["supersedes"], first_id.as_str());

    let mut args = vec!["journal", "read", "fusion#524"];
    args.extend(READ);
    let context = scratch.json(&args);
    assert_eq!(context["handover"]["title"], "Runner merged");
    assert_eq!(context["decisions"][0]["title"], "Twenty cases per class");
    assert_eq!(
        context["decisions"][0]["refs"][0],
        "https://github.com/project-fusion/fusion/pull/1"
    );
    assert!(context["note"].as_str().unwrap().contains("record"));
    assert_eq!(context["scopes"][0], "project:fusion");

    let text = scratch.cortex(&args).output().unwrap();
    let text = String::from_utf8(text.stdout).unwrap();
    assert!(
        text.starts_with("2 current entries about fusion#524 in project:fusion."),
        "{text}"
    );
    assert!(text.contains("handover Runner merged"), "{text}");
    assert!(text.contains("person Ross"), "{text}");
    assert!(
        !text.contains("Test set drafted"),
        "a replaced handover is not read: {text}"
    );

    let mut args = vec!["journal", "list", "fusion#524", "--all"];
    args.extend(READ);
    let listed = scratch.json(&args);
    assert_eq!(listed["entries"].as_array().unwrap().len(), 3);
    assert_eq!(listed["entries"][2]["current"], false);

    let shown = scratch.json(&["journal", "show", &first_id, "--read", "project:fusion"]);
    assert_eq!(shown["author"]["model"], "claude-opus-5-5");
    assert_eq!(shown["author"]["session"], "local_1");
    assert_eq!(shown["body"], "Twenty cases written.\n\nNext: the runner.");
}

#[test]
fn a_reader_sees_only_the_scopes_it_reads() {
    let scratch = Scratch::new();
    write(
        &scratch,
        &[
            "--kind",
            "finding",
            "--title",
            "Postgres suites never run in CI",
            "--by",
            "cortex",
        ],
    );
    let personal = scratch.json(&["journal", "read", "fusion#524"]);
    assert_eq!(personal["findings"], Value::Array(Vec::new()));
    let id = scratch.json(&["journal", "list", "--read", "project:fusion"])["entries"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let hidden = scratch.cortex(&["journal", "show", &id]).output().unwrap();
    assert_eq!(
        hidden.status.code(),
        Some(3),
        "an entry outside your scopes is not shown"
    );
}

#[test]
fn forgetting_the_last_handover_brings_back_the_one_before() {
    let scratch = Scratch::new();
    write(
        &scratch,
        &["--kind", "handover", "--title", "one", "--by", "a"],
    );
    let two = write(
        &scratch,
        &["--kind", "handover", "--title", "two", "--by", "b"],
    );
    let id = two["entry"]["id"].as_str().unwrap();
    let forgot = scratch.json(&["journal", "forget", id]);
    assert_eq!(forgot["forgotten"], true);
    let again = scratch.cortex(&["journal", "forget", id]).output().unwrap();
    assert_eq!(again.status.code(), Some(1), "nothing was held");
    let mut args = vec!["journal", "read", "fusion#524"];
    args.extend(READ);
    assert_eq!(scratch.json(&args)["handover"]["title"], "one");
}

#[test]
fn an_entry_with_no_writer_or_an_escape_sequence_is_refused() {
    let scratch = Scratch::new();
    let unnamed = scratch
        .cortex(&["journal", "write", "x#1", "--kind", "note", "--title", "t"])
        .output()
        .unwrap();
    assert_eq!(unnamed.status.code(), Some(3));
    assert!(String::from_utf8_lossy(&unnamed.stderr).contains("--by"));

    let escape = scratch
        .cortex(&[
            "journal",
            "write",
            "x#1",
            "--kind",
            "note",
            "--title",
            "t",
            "--by",
            "a",
            "--body",
            "\u{1b}]52;c;aGk=\u{7}",
        ])
        .output()
        .unwrap();
    assert_eq!(escape.status.code(), Some(3));
    assert!(String::from_utf8_lossy(&escape.stderr).contains("control character"));

    let unknown = scratch
        .cortex(&[
            "journal", "write", "x#1", "--kind", "rule", "--title", "t", "--by", "a",
        ])
        .output()
        .unwrap();
    assert_eq!(unknown.status.code(), Some(3), "the journal holds no rules");
    assert_eq!(
        scratch.json(&["journal", "list"])["entries"],
        Value::Array(Vec::new())
    );
}

#[test]
fn a_body_reads_from_stdin() {
    use std::io::Write as _;
    let scratch = Scratch::new();
    let mut child = scratch
        .cortex(&[
            "journal", "write", "x#2", "--kind", "handover", "--title", "piped", "--by", "a",
            "--body", "-", "--json",
        ])
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(b"Done: the store.\nOpen: the docs page.\n")
        .unwrap();
    let output = child.wait_with_output().unwrap();
    assert!(output.status.success());
    let written: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(
        written["entry"]["body"],
        "Done: the store.\nOpen: the docs page.\n"
    );
}
