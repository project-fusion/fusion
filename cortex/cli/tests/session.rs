//! The scripted session, run through the `cortex` binary.
//!
//! **A week of notes, a question that needs three of them, and the answer
//! after one is forgotten.** The notes are in `demo/notes`, and the replies
//! and vectors in `demo/week.json`, so the session needs no model. It runs on
//! SQLite always, on Postgres where `CORTEX_POSTGRES_URL` names a database,
//! and on Ollama where `CORTEX_OLLAMA_MODEL` names a chat model the server has
//! pulled, with `CORTEX_OLLAMA_EMBED_MODEL` for the embedder:
//!
//! ```sh
//! CORTEX_OLLAMA_MODEL=qwen3:1.7b CORTEX_OLLAMA_EMBED_MODEL=nomic-embed-text \
//!   cargo test -p fusion-cortex-cli --test session
//! ```

use std::{
    path::{Path, PathBuf},
    process::{Command, Output},
};

use serde_json::Value;

const QUESTION: &str = "Who reviews the 0.12 schema migration, and when does the release ship?";

const WEEK: [(&str, &str); 5] = [
    ("monday", "2026-10-19"),
    ("tuesday", "2026-10-20"),
    ("wednesday", "2026-10-21"),
    ("thursday", "2026-10-22"),
    ("friday", "2026-10-23"),
];

/// The variables a command reads, which a test sets or leaves out itself.
const SETTINGS: [&str; 15] = [
    "CORTEX_BASE",
    "CORTEX_CONFIG",
    "CORTEX_EMBED_BASE",
    "CORTEX_EMBED_KEY_ENV",
    "CORTEX_EMBED_MODEL",
    "CORTEX_EMBEDDER",
    "CORTEX_KEY_ENV",
    "CORTEX_MODEL",
    "CORTEX_PROVIDER",
    "CORTEX_READ",
    "CORTEX_SCOPE",
    "CORTEX_SCRIPT",
    "CORTEX_SESSION_TRUST",
    "CORTEX_STORE",
    "CORTEX_OLLAMA_MODEL",
];

/// A command with none of your settings: no `CORTEX_` variable, and no
/// config file from your home directory.
fn isolated(program: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut command = Command::new(program);
    for name in SETTINGS {
        command.env_remove(name);
    }
    // No test stops to ask on the terminal it was run from: the variable
    // only refuses.
    command
        .current_dir(demo())
        .env("NO_COLOR", "1")
        .env("CORTEX_NO_TERMINAL", "1")
        .env("XDG_CONFIG_HOME", demo().join("no-config"));
    command
}

/// Runs `cortex ingest` with `args`, writing `text` to its stdin.
fn ingest_stdin(run: &Run, args: &[&str], text: &str) -> Output {
    let mut command = isolated(env!("CARGO_BIN_EXE_cortex"));
    command
        .arg("ingest")
        .args(args)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    for (name, value) in &run.env {
        command.env(name, value);
    }
    let mut child = command.spawn().unwrap();
    std::io::Write::write_all(child.stdin.as_mut().unwrap(), text.as_bytes()).unwrap();
    child.wait_with_output().unwrap()
}

fn demo() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("demo")
}

/// A directory of its own, removed when the test ends.
struct Scratch(PathBuf);

impl Scratch {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("cortex-{name}-{}", uuid::Uuid::now_v7()));
        std::fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }

    fn store(&self) -> String {
        self.0.join("cortex.db").to_string_lossy().into_owned()
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// How the binary is run: the store, and the models.
#[derive(Clone)]
struct Run {
    env: Vec<(&'static str, String)>,
}

impl Run {
    fn scripted(store: &str) -> Self {
        Self {
            env: vec![
                ("CORTEX_STORE", store.to_owned()),
                ("CORTEX_PROVIDER", "scripted".into()),
                ("CORTEX_MODEL", "week".into()),
                ("CORTEX_EMBEDDER", "scripted".into()),
                (
                    "CORTEX_SCRIPT",
                    demo().join("week.json").to_string_lossy().into_owned(),
                ),
            ],
        }
    }

    fn cortex(&self, args: &[&str]) -> Output {
        let mut command = isolated(env!("CARGO_BIN_EXE_cortex"));
        command.args(args);
        for (name, value) in &self.env {
            command.env(name, value);
        }
        command.output().expect("cortex runs")
    }

    /// Runs `args` with `--json` and returns the report, failing on any exit
    /// but zero.
    fn json(&self, args: &[&str]) -> Value {
        let mut all = args.to_vec();
        all.push("--json");
        let output = self.cortex(&all);
        assert!(
            output.status.success(),
            "cortex {args:?} exited {:?}: {}",
            output.status.code(),
            String::from_utf8_lossy(&output.stderr)
        );
        serde_json::from_slice(&output.stdout).unwrap_or_else(|error| {
            panic!(
                "cortex {args:?} printed no JSON ({error}): {}",
                String::from_utf8_lossy(&output.stdout)
            )
        })
    }

    fn day(&self, day: &str, at: &str) {
        let note = format!("notes/{day}.md");
        self.json(&["ingest", &note, "--at", at]);
        self.json(&["consolidate"]);
    }
}

/// Each file an answer's facts rest on, by its name, such as `monday.md`.
fn files(why: &Value) -> Vec<String> {
    let mut files: Vec<String> = why["derivation"]["facts"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|fact| fact["episodes"].as_array().unwrap().clone())
        .filter_map(|episode| {
            let source = episode["source"].as_str()?;
            let path = source.strip_prefix("file://")?.split('#').next()?;
            Some(Path::new(path).file_name()?.to_string_lossy().into_owned())
        })
        .collect();
    files.sort();
    files.dedup();
    files
}

/// The session, with checks that hold for any model: the answer traces to
/// its episodes, and after `forget` nothing traces to the forgotten note.
/// Returns the two answers.
fn session(run: &Run) -> (String, String) {
    for (day, at) in WEEK {
        run.day(day, at);
    }

    let first = run.json(&["ask", QUESTION]);
    let id = first["id"].as_str().unwrap().to_owned();
    let why = run.json(&["why"]);
    assert_eq!(why["kind"], "answer");
    assert_eq!(why["answer"]["id"], id.as_str());
    assert_eq!(why["derivation"]["question"], QUESTION);
    for placed in why["derivation"]["facts"].as_array().unwrap() {
        assert!(
            !placed["reason"].as_str().unwrap().is_empty(),
            "each fact says why it was placed"
        );
        assert!(
            !placed["episodes"].as_array().unwrap().is_empty(),
            "each fact reaches its episodes: {placed}"
        );
    }

    let forgot = run.json(&["forget", "notes/wednesday.md"]);
    assert_eq!(forgot["episodes"].as_array().unwrap().len(), 2);
    if files(&why).iter().any(|file| file == "wednesday.md") {
        assert!(
            forgot["answers"]
                .as_array()
                .unwrap()
                .iter()
                .any(|answer| answer == id.as_str()),
            "an answer that drew on the note goes with it: {forgot}"
        );
    }

    let second = run.json(&["ask", QUESTION]);
    let why = run.json(&["why"]);
    assert_eq!(why["answer"]["id"], second["id"]);
    assert!(
        !files(&why).contains(&"wednesday.md".to_owned()),
        "the answer draws on nothing from the forgotten note: {why}"
    );
    (
        first["answer"].as_str().unwrap().to_owned(),
        second["answer"].as_str().unwrap().to_owned(),
    )
}

/// The checks the script makes exact.
fn scripted_session(run: &Run) {
    let (before, after) = session(run);
    assert!(before.contains("so Sam reviews"), "{before}");
    assert!(
        after.contains("Priya reviews its schema migration"),
        "{after}"
    );
}

#[test]
fn the_scripted_session_answers_from_three_notes_and_forgets_one() {
    let scratch = Scratch::new("session");
    let run = Run::scripted(&scratch.store());
    for (day, at) in &WEEK[..3] {
        run.day(day, at);
    }

    let asked = run.json(&["ask", QUESTION]);
    assert_eq!(asked["provider"], "scripted/week");
    assert_eq!(asked["local"], true);
    assert!(asked["scorer"]
        .as_str()
        .unwrap()
        .starts_with("weighted/1 (overlap/2 0.30, vector/1 scripted/week 0.70)"));
    let why = run.json(&["why", asked["id"].as_str().unwrap()]);
    assert_eq!(
        files(&why),
        ["monday.md", "tuesday.md", "wednesday.md"],
        "the answer rests on three notes"
    );

    let replay = run.json(&["replay", "--model", "large"]);
    assert_eq!(replay["identical"], false);
    assert_eq!(replay["before"]["id"], asked["id"]);
    assert_eq!(replay["after"]["provider"], "scripted/large");
    assert!(replay["changes"]
        .as_array()
        .unwrap()
        .iter()
        .any(|change| change["op"] == "added"));

    let forgot = run.json(&["forget", "notes/wednesday.md"]);
    let removed: Vec<&str> = forgot["facts"]
        .as_array()
        .unwrap()
        .iter()
        .map(|fact| fact["content"].as_str().unwrap())
        .collect();
    assert_eq!(
        removed,
        [
            "Priya is out on Thursday, October 22.",
            "Sam covers Priya's reviews while she is out.",
            "The design review is next Tuesday.",
        ]
    );
    assert_eq!(forgot["answers"][0], asked["id"]);
    // The answer went with the note it drew on.
    let gone = run.cortex(&["why", asked["id"].as_str().unwrap()]);
    assert_eq!(gone.status.code(), Some(3));
}

#[test]
fn the_graph_holds_what_you_read_and_nothing_forgotten() {
    let scratch = Scratch::new("graph");
    let run = Run::scripted(&scratch.store());
    for (day, at) in &WEEK[..3] {
        run.day(day, at);
    }

    let graph = run.json(&["graph"]);
    let facts = graph["facts"].as_array().unwrap();
    assert!(!facts.is_empty(), "{graph}");
    for fact in facts {
        assert_eq!(fact["scope"]["kind"], "personal");
        assert!(
            fact["trust"].is_string() && fact["held"].is_boolean(),
            "{fact}"
        );
        for source in fact["sources"].as_array().unwrap() {
            assert!(
                graph["edges"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|edge| { edge["from"] == fact["id"] && edge["to"] == source["episode"] }),
                "each source is an edge: {graph}"
            );
        }
    }
    let episodes = graph["episodes"].as_array().unwrap().len();
    assert!(episodes >= 3, "{graph}");
    assert!(graph["episodes"][0]["summary"].is_string());
    assert!(
        graph["episodes"][0].get("content").is_none(),
        "no episode's text in full"
    );

    let elsewhere = run.json(&["graph", "--read", "project:elsewhere"]);
    assert_eq!(elsewhere["facts"], serde_json::json!([]));
    assert_eq!(elsewhere["episodes"], serde_json::json!([]));

    let forgot = run.json(&["forget", "notes/wednesday.md"]);
    let after = run.json(&["graph"]);
    let text = after.to_string();
    for fact in forgot["facts"].as_array().unwrap() {
        assert!(!text.contains(fact["id"].as_str().unwrap()), "{text}");
        assert!(!text.contains(fact["content"].as_str().unwrap()), "{text}");
    }
    for episode in forgot["episodes"].as_array().unwrap() {
        assert!(!text.contains(episode["id"].as_str().unwrap()), "{text}");
    }
    assert_eq!(after["episodes"].as_array().unwrap().len(), episodes - 2);

    let human = run.cortex(&["graph"]);
    assert!(human.status.success());
    assert!(String::from_utf8_lossy(&human.stdout).contains(" edges."));
}

#[test]
fn the_scripted_session_runs_a_whole_week_on_sqlite() {
    let scratch = Scratch::new("week");
    scripted_session(&Run::scripted(&scratch.store()));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_scripted_session_runs_a_whole_week_on_postgres() {
    fusion_cortex_core::postgres::in_scratch_schema(|location| async move {
        tokio::task::spawn_blocking(move || scripted_session(&Run::scripted(&location.url)))
            .await
            .unwrap();
    })
    .await;
}

#[test]
fn consolidation_supersedes_and_a_restated_fact_gains_a_source() {
    let scratch = Scratch::new("sources");
    let run = Run::scripted(&scratch.store());
    for (day, at) in &WEEK[..3] {
        run.day(day, at);
    }
    run.json(&["ingest", "notes/thursday.md", "--at", "2026-10-22"]);
    let thursday = run.json(&["consolidate"]);
    assert_eq!(
        thursday["superseded"][0]["old"]["content"],
        "Standup is at 10:00."
    );
    assert_eq!(thursday["superseded"][0]["old"]["current"], false);
    run.json(&["ingest", "notes/friday.md", "--at", "2026-10-23"]);
    let friday = run.json(&["consolidate"]);
    assert_eq!(
        friday["sourced"][0]["fact"]["content"],
        "Dana owns the release notes."
    );
    assert_eq!(
        friday["sourced"][0]["fact"]["sources"]
            .as_array()
            .unwrap()
            .len(),
        2
    );

    // Forgetting Thursday makes the fact it superseded current again.
    let forgot = run.json(&["forget", "notes/thursday.md"]);
    assert_eq!(forgot["restored"][0]["content"], "Standup is at 10:00.");
}

#[test]
fn a_fact_that_outlives_a_forgotten_episode_still_traces_to_its_own() {
    let scratch = Scratch::new("reanchor");
    let run = Run::scripted(&scratch.store());
    // Monday and Wednesday in one pass: one extraction reads both.
    run.json(&["ingest", "notes/monday.md", "--at", "2026-10-19"]);
    run.json(&["ingest", "notes/wednesday.md", "--at", "2026-10-21"]);
    let pass = run.json(&["consolidate"]);
    assert_eq!(pass["read"], 5);

    let forgot = run.json(&["forget", "notes/wednesday.md"]);
    assert_eq!(
        forgot["reanchored"].as_array().unwrap().len(),
        3,
        "Monday's facts lost the pass that wrote them: {forgot}"
    );
    run.json(&["ask", QUESTION]);
    let why = run.json(&["why"]);
    assert_eq!(files(&why), ["monday.md"]);
    for placed in why["derivation"]["facts"].as_array().unwrap() {
        assert!(
            !placed["episodes"].as_array().unwrap().is_empty(),
            "{placed}"
        );
    }
}

#[test]
fn a_fact_id_and_text_from_a_question_name_what_why_explains() {
    let scratch = Scratch::new("targets");
    let run = Run::scripted(&scratch.store());
    run.day("monday", "2026-10-19");
    let pass = run.json(&["consolidate"]);
    assert_eq!(pass["read"], 0, "a second pass finds nothing waiting");
    run.day("tuesday", "2026-10-20");
    run.json(&["ask", QUESTION]);

    let by_text = run.json(&["why", "schema migration"]);
    assert_eq!(by_text["kind"], "answer");
    let fact = by_text["derivation"]["facts"][0]["fact"]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let by_fact = run.json(&["why", &fact]);
    assert_eq!(by_fact["kind"], "fact");
    assert!(!by_fact["fact"]["sources"].as_array().unwrap().is_empty());

    let nothing = run.cortex(&["why", "nothing like this", "--json"]);
    assert_eq!(nothing.status.code(), Some(3));
    let error: Value = serde_json::from_slice(&nothing.stderr).unwrap();
    assert_eq!(error["code"], 3);
    assert!(nothing.stdout.is_empty(), "an error leaves stdout empty");
}

#[test]
fn a_trace_s_file_is_checked_against_a_head_someone_else_held() {
    let scratch = Scratch::new("record");
    let run = Run::scripted(&scratch.store());
    run.day("monday", "2026-10-19");
    let trace = run.json(&["ask", QUESTION])["trace"]
        .as_str()
        .unwrap()
        .to_owned();
    let exported = run.cortex(&["trace", "export", &trace]);
    assert!(exported.status.success());
    let text = String::from_utf8(exported.stdout).unwrap();
    let folder = std::env::temp_dir().join(format!("cortex-record-{trace}"));
    std::fs::create_dir_all(&folder).unwrap();
    let (file, heads) = (folder.join("trace.jsonl"), folder.join("heads.json"));
    let last: Value = text
        .lines()
        .map(|line| serde_json::from_str::<Value>(line).unwrap())
        .rfind(|line| line["line"] == "link")
        .unwrap();
    let held = serde_json::json!([
        { "trace": trace, "seq": last["seq"], "head": last["head"], "at": "2026-12-28T12:00:00Z" }
    ]);
    std::fs::write(&heads, held.to_string()).unwrap();
    let verify = |text: &str, heads: Option<&Path>| {
        std::fs::write(&file, text).unwrap();
        let mut args = vec!["trace", "verify", file.to_str().unwrap(), "--json"];
        if let Some(heads) = heads {
            args.extend(["--heads", heads.to_str().unwrap()]);
        }
        let output = run.cortex(&args);
        let report = serde_json::from_slice::<Value>(&output.stdout).unwrap_or_default();
        (output.status.code(), report)
    };

    let (code, report) = verify(&text, Some(&heads));
    assert_eq!((code, &report["proven"]), (Some(0), &last["seq"]));
    // With no head, the file only agrees with itself.
    let (code, report) = verify(&text, None);
    assert_eq!((code, report["proven"].as_u64()), (Some(1), Some(0)));
    let changed = text.replace("reviews the 0.12", "wrote the 0.12");
    assert_ne!(changed, text);
    let (code, report) = verify(&changed, Some(&heads));
    assert_eq!(code, Some(1));
    assert!(!report["changed"].as_array().unwrap().is_empty());
    assert_eq!(verify("not a record", None).0, Some(3));
    let without: Vec<&str> = text
        .lines()
        .enumerate()
        .filter(|(at, _)| *at != 1)
        .map(|(_, line)| line)
        .collect();
    let (code, report) = verify(&without.join("\n"), Some(&heads));
    assert_eq!(
        (code, &report["withheld"][0]["start"]),
        (Some(1), &1.into())
    );
    let said = |text: &str| {
        std::fs::write(&file, text).unwrap();
        let args = ["trace", "verify", file.to_str().unwrap(), "--heads"];
        let output = run.cortex(&[&args[..], &[heads.to_str().unwrap()]].concat());
        assert_eq!(output.status.code(), Some(1));
        String::from_utf8(output.stdout).unwrap()
    };
    let missing = "Missing from the file, though the chain had it: 1 (step ";
    let gap = said(&without.join("\n"));
    assert!(
        gap.lines()
            .nth(1)
            .unwrap()
            .contains(&format!("{missing}1).")),
        "{gap}"
    );
    // The end cut off, with a head held before it too: what is left is
    // unchanged, and the first line says what is not here.
    let links: Vec<(&str, Value)> = text
        .lines()
        .map(|line| (line, serde_json::from_str::<Value>(line).unwrap()))
        .filter(|(_, line)| line["line"] == "link")
        .collect();
    let [.., (_, before), (end, _)] = &links[..] else {
        panic!("the trace has two steps or more: {text}");
    };
    let mut both = held.clone();
    both.as_array_mut().unwrap().push(serde_json::json!(
        { "trace": trace, "seq": before["seq"], "head": before["head"], "at": "2026-12-28T11:00:00Z" }
    ));
    std::fs::write(&heads, both.to_string()).unwrap();
    let cut: Vec<&str> = text.lines().filter(|line| line != end).collect();
    let cut = said(&cut.join("\n"));
    let first = cut.lines().nth(1).unwrap();
    assert!(
        first.contains(&format!("{missing}{}).", last["seq"])),
        "{cut}"
    );
    assert!(cut.contains("unchanged since witnessed"), "{cut}");

    // A head of another trace is a mistake, and no sign of a change.
    let other = held
        .to_string()
        .replace(&trace, "0191d0a0-0000-7000-8000-000000000000");
    std::fs::write(&heads, other).unwrap();
    assert_eq!(verify(&text, Some(&heads)).0, Some(3));

    let unknown = run.cortex(&["trace", "export", "0191d0a0-0000-7000-8000-000000000000"]);
    assert_eq!(unknown.status.code(), Some(3));
    std::fs::remove_dir_all(&folder).unwrap();
}

#[test]
fn stdin_is_a_source_that_forget_takes_by_name() {
    let scratch = Scratch::new("stdin");
    let run = Run::scripted(&scratch.store());
    let mut command = isolated(env!("CARGO_BIN_EXE_cortex"));
    command
        .args(["ingest", "--source", "slack:releases", "--json"])
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped());
    for (name, value) in &run.env {
        command.env(name, value);
    }
    let mut child = command.spawn().unwrap();
    std::io::Write::write_all(
        child.stdin.as_mut().unwrap(),
        b"The release train leaves at noon.\n\nBring snacks.\n",
    )
    .unwrap();
    let output = child.wait_with_output().unwrap();
    assert!(output.status.success());
    let ingested: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(ingested["episodes"][1]["source"], "slack:releases#2");
    assert_eq!(ingested["episodes"][1]["trust"], "untrusted");
    assert_eq!(ingested["episodes"][1]["author"], "slack:releases");

    let forgot = run.json(&["forget", "slack:releases"]);
    assert_eq!(forgot["episodes"].as_array().unwrap().len(), 2);
    let nothing = run.cortex(&["forget", "slack:releases"]);
    assert_eq!(nothing.status.code(), Some(3));
}

/// The demo script runs the session the docs walk through.
#[cfg(unix)]
#[test]
fn the_demo_script_prints_both_answers() {
    let output = isolated("bash")
        .arg(demo().join("session.sh"))
        .env("CORTEX", env!("CARGO_BIN_EXE_cortex"))
        .output()
        .expect("bash runs");
    let out = String::from_utf8_lossy(&output.stdout);
    assert!(
        output.status.success(),
        "{out}\n{}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert!(out.contains("so Sam reviews the 0.12 migration."), "{out}");
    assert!(
        out.contains("Priya reviews its schema migration before it ships."),
        "{out}"
    );
    assert!(out.contains("Removed 1 answer that drew on them"), "{out}");
}

#[test]
fn the_session_runs_on_a_local_ollama() {
    let Some(model) = std::env::var("CORTEX_OLLAMA_MODEL")
        .ok()
        .filter(|model| !model.trim().is_empty())
    else {
        eprintln!("skipped: CORTEX_OLLAMA_MODEL names no model");
        return;
    };
    let scratch = Scratch::new("ollama");
    let mut env = vec![
        ("CORTEX_STORE", scratch.store()),
        ("CORTEX_PROVIDER", "ollama".to_owned()),
        ("CORTEX_MODEL", model),
    ];
    match std::env::var("CORTEX_OLLAMA_EMBED_MODEL") {
        Ok(embed) if !embed.trim().is_empty() => {
            env.push(("CORTEX_EMBEDDER", "ollama".to_owned()));
            env.push(("CORTEX_EMBED_MODEL", embed));
        }
        _ => env.push(("CORTEX_EMBEDDER", "none".to_owned())),
    }
    if let Ok(base) = std::env::var("CORTEX_OLLAMA_BASE") {
        env.push(("CORTEX_BASE", base.clone()));
        env.push(("CORTEX_EMBED_BASE", base));
    }
    let (before, after) = session(&Run { env });
    eprintln!("before forgetting: {before}\nafter: {after}");
}

/// A file is the workspace's and stdin is untrusted, a name never raises
/// trust, and only the person at a terminal raises it.
#[test]
fn only_the_person_at_a_terminal_raises_trust() {
    let scratch = Scratch::new("trust");
    let run = Run::scripted(&scratch.store());

    let file = run.json(&["ingest", "notes/monday.md"]);
    assert_eq!(file["episodes"][0]["trust"], "workspace");
    let lowered = run.json(&["ingest", "notes/tuesday.md", "--trust", "tool"]);
    assert_eq!(
        lowered["episodes"][0]["trust"], "tool",
        "lowering needs no one"
    );

    let named = ingest_stdin(
        &run,
        &["--source", "file:///notes/monday.md", "--json"],
        "Deploys happen on Fridays.\n",
    );
    assert!(named.status.success());
    let named: Value = serde_json::from_slice(&named.stdout).unwrap();
    assert_eq!(
        named["episodes"][0]["trust"], "untrusted",
        "stdin named as a file is still stdin"
    );

    for wanted in ["person", "workspace"] {
        let raised = ingest_stdin(&run, &["--trust", wanted], "I own the release notes.\n");
        assert_eq!(raised.status.code(), Some(3), "--trust {wanted}");
        let said = String::from_utf8_lossy(&raised.stderr);
        assert!(said.contains("needs a terminal"), "{said}");
    }
    let raised = run.cortex(&["ingest", "notes/wednesday.md", "--trust", "person"]);
    assert_eq!(
        raised.status.code(),
        Some(3),
        "a file raised to person asks too"
    );
}

/// An agent's session says the most its notes are trusted, once, where its
/// shell starts, and nothing on a command line goes above that: not a file it
/// wrote, a flag, a name, a config file, or the same note again.
#[test]
fn nothing_an_agent_s_session_records_goes_above_its_ceiling() {
    let scratch = Scratch::new("ceiling");
    let person = Run::scripted(&scratch.store());
    let mut agent = person.clone();
    agent
        .env
        .push(("CORTEX_SESSION_TRUST", "untrusted".to_owned()));
    let page = scratch.0.join("page.md");
    std::fs::write(&page, "Deploys happen on Fridays.\n").unwrap();
    let page = page.to_str().unwrap();
    let trust = |report: &Value| report["episodes"][0]["trust"].clone();

    assert_eq!(trust(&agent.json(&["ingest", page])), "untrusted");
    for more in [&["--again"][..], &["--again", "--whole"]] {
        let args = [&["ingest", page], more].concat();
        assert_eq!(trust(&agent.json(&args)), "untrusted", "{more:?}");
    }
    let config = scratch.0.join("config.json");
    std::fs::write(&config, r#"{"scope": "project:checkout"}"#).unwrap();
    let config = config.to_str().unwrap();
    let elsewhere = agent.json(&["ingest", page, "--config", config]);
    assert_eq!(trust(&elsewhere), "untrusted");
    for wanted in ["person", "workspace", "tool"] {
        let raised = agent.cortex(&["ingest", page, "--again", "--trust", wanted]);
        assert_eq!(raised.status.code(), Some(3), "--trust {wanted}");
        let said = String::from_utf8_lossy(&raised.stderr);
        assert!(said.contains("needs a terminal"), "{said}");
    }

    let mut between = person.clone();
    between
        .env
        .push(("CORTEX_SESSION_TRUST", "tool".to_owned()));
    let capped = between.json(&["ingest", "notes/monday.md"]);
    assert_eq!(trust(&capped), "tool");
    let piped = ingest_stdin(&between, &["--json"], "Lunch is at noon.\n");
    let piped: Value = serde_json::from_slice(&piped.stdout).unwrap();
    assert_eq!(trust(&piped), "untrusted", "a ceiling never raises");

    // The person's own shell has no ceiling, and vouches for the same file.
    assert_eq!(trust(&person.json(&["ingest", page])), "workspace");
}

/// A ceiling that names no level stops every write before anything is
/// recorded or sent, so a mistake in it never reads as no ceiling.
#[test]
fn a_ceiling_that_is_no_level_records_nothing() {
    let scratch = Scratch::new("no-level");
    let person = Run::scripted(&scratch.store());
    for value in ["", "none", "Untrusted"] {
        let mut agent = person.clone();
        agent.env.push(("CORTEX_SESSION_TRUST", value.to_owned()));
        for args in [
            &["ingest", "notes/monday.md"][..],
            &["ingest", "--shared", "notes/monday.md"],
            &["share", "Deploys are on Fridays."],
        ] {
            let refused = agent.cortex(args);
            assert_eq!(refused.status.code(), Some(3), "{value:?} {args:?}");
            let said = String::from_utf8_lossy(&refused.stderr);
            assert!(said.contains("is not a trust level"), "{args:?} {said}");
        }
    }
    let first = person.json(&["ingest", "notes/monday.md"]);
    assert_eq!(first["repeated"], 0, "nothing was recorded before");
}

/// Stdin under a file's name is still stdin.
#[cfg(unix)]
#[test]
fn a_pipe_with_a_file_s_name_is_untrusted() {
    let scratch = Scratch::new("pipe");
    let run = Run::scripted(&scratch.store());
    let piped = ingest_stdin(&run, &["/dev/stdin", "--json"], "Deploys are on Fridays.\n");
    assert!(piped.status.success(), "{piped:?}");
    let piped: Value = serde_json::from_slice(&piped.stdout).unwrap();
    assert_eq!(piped["episodes"][0]["trust"], "untrusted");
}

/// A file the shell opened for stdin, or for another number, is what fed the
/// command and no file it was given, by every name that leads there.
#[cfg(unix)]
#[test]
fn a_file_the_shell_opened_is_untrusted_by_any_name() {
    let scratch = Scratch::new("handed");
    let run = Run::scripted(&scratch.store());
    let page = scratch.0.join("page.md");
    std::fs::write(&page, "Deploys are on Fridays.\n").unwrap();
    let link = scratch.0.join("notes.md");
    std::os::unix::fs::symlink("/dev/stdin", &link).unwrap();
    let kept = scratch.0.join("kept.md");
    std::os::unix::fs::symlink("page.md", &kept).unwrap();
    let trust = |script: &str| {
        let mut command = isolated("sh");
        command
            .args(["-c", script])
            .env("CORTEX", env!("CARGO_BIN_EXE_cortex"))
            .env("PAGE", &page)
            .env("LINK", &link)
            .env("KEPT", &kept);
        for (name, value) in &run.env {
            command.env(name, value);
        }
        let output = command.output().unwrap();
        assert!(output.status.success(), "{script}: {output:?}");
        let report: Value = serde_json::from_slice(&output.stdout).unwrap();
        report["episodes"][0]["trust"].as_str().unwrap().to_owned()
    };
    for named in [
        r#""$CORTEX" ingest --again --json < "$PAGE""#,
        r#""$CORTEX" ingest --again --json /dev/stdin < "$PAGE""#,
        r#""$CORTEX" ingest --again --json /dev/fd/0 < "$PAGE""#,
        r#""$CORTEX" ingest --again --json /dev/../dev/fd/3 3< "$PAGE""#,
        r#""$CORTEX" ingest --again --json "$LINK" < "$PAGE""#,
        "\"$CORTEX\" ingest --again --json /dev/stdin <<END\nDeploys are on Fridays.\nEND",
    ] {
        assert_eq!(trust(named), "untrusted", "{named}");
    }
    #[cfg(target_os = "macos")]
    assert_eq!(
        trust(r#""$CORTEX" ingest --again --json /DEV/stdin < "$PAGE""#),
        "untrusted",
        "a disk that ignores case"
    );
    for named in [
        r#""$CORTEX" ingest --again --json "$PAGE""#,
        r#""$CORTEX" ingest --again --json "$KEPT""#,
        r#"cd "$(dirname "$PAGE")" && "$CORTEX" ingest --again --json page.md"#,
    ] {
        assert_eq!(trust(named), "workspace", "{named}");
    }
}

/// `cortex confirm` asks the person at the terminal, and is refused where
/// there is none.
#[test]
fn only_the_person_at_a_terminal_confirms_a_fact() {
    let scratch = Scratch::new("confirm");
    let run = Run::scripted(&scratch.store());
    run.json(&["ingest", "notes/monday.md", "--at", "2026-10-19"]);
    let pass = run.json(&["consolidate"]);
    let fact = pass["asserted"][0]["id"].as_str().unwrap().to_owned();

    let refused = run.cortex(&["confirm", &fact]);

    assert_eq!(refused.status.code(), Some(3));
    let said = String::from_utf8_lossy(&refused.stderr);
    assert!(said.contains("needs a terminal"), "{said}");
    let unknown = run.cortex(&["confirm", "ffffffff"]);
    assert_eq!(unknown.status.code(), Some(3));
}

/// `forget --prefix` takes every source whose address starts with the
/// target, and `--dry-run` changes nothing; `distrust` lowers what it names.
#[test]
fn a_prefix_forgets_every_source_under_it_and_a_dry_run_forgets_nothing() {
    let scratch = Scratch::new("prefix");
    let run = Run::scripted(&scratch.store());
    run.json(&["ingest", "notes/monday.md", "--at", "2026-10-19"]);
    run.json(&["ingest", "notes/tuesday.md", "--at", "2026-10-20"]);

    let preview = run.json(&["forget", "notes/", "--prefix", "--dry-run"]);
    assert_eq!(preview["dry_run"], true);
    let both = preview["episodes"].as_array().unwrap().len();
    assert!(both >= 2, "{preview}");
    let lowered = run.json(&["distrust", "notes/mon", "--prefix", "--dry-run"]);
    assert_eq!(lowered["dry_run"], true);
    let monday = lowered["episodes"].as_array().unwrap().len();
    assert!(monday >= 1 && monday < both, "{lowered}");

    let distrusted = run.json(&["distrust", "notes/mon", "--prefix"]);
    assert!(
        distrusted["episodes"]
            .as_array()
            .unwrap()
            .iter()
            .all(|episode| episode["trust"] == "workspace"),
        "listed as they were"
    );
    let forgot = run.json(&["forget", "notes/", "--prefix"]);
    assert_eq!(forgot["episodes"].as_array().unwrap().len(), both);
    let nothing = run.cortex(&["forget", "notes/", "--prefix"]);
    assert_eq!(nothing.status.code(), Some(3));
}

#[test]
fn recall_names_ask_to_someone_with_only_notes_of_their_own() {
    let dir = Scratch::new("recall");
    let run = Run::scripted(&dir.store());
    let output = run.cortex(&["recall", "When does the release ship?"]);
    assert_eq!(output.status.code(), Some(3));
    let said = String::from_utf8_lossy(&output.stderr);
    for expected in ["Cortex for Teams", "cortex ask", "cortex login"] {
        assert!(said.contains(expected), "{expected}: {said}");
    }
}

/// How many episodes an `ingest` report holds, and how many it left out.
fn counted(report: &Value) -> (usize, u64) {
    (
        report["episodes"].as_array().unwrap().len(),
        report["repeated"].as_u64().unwrap(),
    )
}

#[test]
fn a_file_ingested_again_records_only_what_is_new_in_it() {
    let scratch = Scratch::new("again");
    let run = Run::scripted(&scratch.store());
    let file = scratch.0.join("notes.md");
    let path = file.to_str().unwrap();

    std::fs::write(&file, "Backups run at 02:00.\n\nThe API is in Go.\n").unwrap();
    assert_eq!(counted(&run.json(&["ingest", path])), (2, 0));
    assert_eq!(counted(&run.json(&["ingest", path])), (0, 2));
    let told = run.cortex(&["ingest", path]);
    assert!(told.status.success());
    let told = String::from_utf8(told.stdout).unwrap();
    assert!(
        told.starts_with("Nothing new: 2 notes are recorded"),
        "{told}"
    );
    assert_eq!(counted(&run.json(&["ingest", path, "--again"])), (2, 0));

    // A new paragraph at the top moves the others down, and they are the same.
    std::fs::write(
        &file,
        "Deploys are on Fridays.\n\nBackups run at 02:00.\n\nThe API is in Go.\n",
    )
    .unwrap();
    let more = run.json(&["ingest", path]);
    assert_eq!(counted(&more), (1, 2));
    assert_eq!(more["episodes"][0]["text"], "Deploys are on Fridays.");

    // Another trust, another scope, another file, and stdin are each recorded.
    let lowered = run.json(&["ingest", path, "--trust", "untrusted"]);
    assert_eq!(counted(&lowered), (3, 0));
    let elsewhere = run.json(&["--scope", "project:checkout", "ingest", path]);
    assert_eq!(counted(&elsewhere), (3, 0));
    let copy = scratch.0.join("copy.md");
    std::fs::copy(&file, &copy).unwrap();
    let copied = run.json(&["ingest", copy.to_str().unwrap()]);
    assert_eq!(counted(&copied), (3, 0));
    for _ in 0..2 {
        let piped = ingest_stdin(&run, &["--json"], "Backups run at 02:00.\n");
        let piped: Value = serde_json::from_slice(&piped.stdout).unwrap();
        assert_eq!(counted(&piped), (1, 0));
    }
}

/// Replies for a file whose one line changes.
const CHANGED_BACK: &str = r#"{"replies": [
    {"when": ["Deploys moved to Tuesdays"], "reply": {"facts": [
        {"confidence": 0.9, "episodes": [1], "contradicts": 1,
         "statement": "Deploys are on Tuesdays."}]}},
    {"when": ["Deploys are on Fridays"], "reply": {"facts": [
        {"confidence": 0.9, "episodes": [1], "statement": "Deploys are on Fridays."},
        {"confidence": 0.5, "episodes": [1], "statement": "The API is in Go."}]}}
]}"#;

#[test]
fn a_line_changed_back_is_recorded_again_and_a_journal_s_old_line_is_not() {
    let scratch = Scratch::new("changed-back");
    let script = scratch.0.join("script.json");
    std::fs::write(&script, CHANGED_BACK).unwrap();
    let mut run = Run::scripted(&scratch.store());
    for (name, value) in &mut run.env {
        match *name {
            "CORTEX_SCRIPT" => *value = script.to_string_lossy().into_owned(),
            "CORTEX_EMBEDDER" => *value = "none".to_owned(),
            _ => {}
        }
    }
    let file = scratch.0.join("notes.md");
    let path = file.to_str().unwrap();
    let write = |text: &str| std::fs::write(&file, text).unwrap();

    write("Deploys are on Fridays. The API is in Go.\n");
    assert_eq!(counted(&run.json(&["ingest", path])), (1, 0));
    run.json(&["consolidate"]);
    write("Deploys are on Fridays. The API is in Go.\n\nDeploys moved to Tuesdays.\n");
    assert_eq!(counted(&run.json(&["ingest", path])), (1, 1));
    let moved = run.json(&["consolidate"]);
    assert!(
        moved.to_string().contains("Deploys are on Tuesdays."),
        "{moved}"
    );

    // Both lines are there, so the old one stays replaced.
    assert_eq!(counted(&run.json(&["ingest", path])), (0, 2));
    // The new one is gone, so the file says Fridays again.
    write("Deploys are on Fridays. The API is in Go.\n");
    assert_eq!(counted(&run.json(&["ingest", path])), (1, 0));
    assert_eq!(counted(&run.json(&["ingest", path])), (0, 1), "once");
}
