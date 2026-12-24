//! `cortex`, the Cortex command line: record notes as episodes, distill them
//! into facts, answer questions from the facts, and trace every answer to the
//! episodes it rests on.
//!
//! **It runs on your machine by default.** The store is a SQLite file in your
//! data directory, and the chat model and the embedder are Ollama's, so a
//! session needs no account and no key. Any other client is a flag, and a key
//! comes from the environment.
//!
//! **The shape is `helix`'s and `fusion`'s, because the three read it from one
//! crate.** Exit codes, the error format, and the output that survives a closed
//! pipe are `fusion-rules`'s, and `fusion cortex ...` routes here and returns
//! this binary's code untouched.

mod ceiling;
mod contests;
mod context;
mod decisions;
mod defense;
mod diff;
mod hartley;
mod login;
mod mcp;
mod measure;
mod memory;
mod models;
mod patient;
mod recall;
mod render;
mod script;
mod search;
mod settings;
mod sharing;
mod source;
mod terminal;

use std::{io::Read as _, path::PathBuf};

use chrono::{DateTime, Local, NaiveDate, NaiveTime, TimeZone as _, Utc};
use clap::{Args, Parser, Subcommand};
use fusion_rules::{
    error::{Failure, Outcome},
    exit::Code,
    style::Paint,
};
use serde::Serialize;

use fusion_cortex_engram::{shared::Purpose, Fact, Trust};

use crate::{
    ceiling::Ceiling,
    memory::{Asking, Memory, Note},
    settings::{Given, Settings},
};

/// The word every printed failure opens with.
const PRODUCT: &str = "cortex";

/// The package this binary ships in, which is what tells it its version.
const PACKAGE: &str = "@fusion.dev/cortex-cli";

fn shipped() -> &'static str {
    fusion_rules::version::shipped(PACKAGE, env!("CARGO_PKG_VERSION"))
}

#[derive(Debug, Parser)]
#[command(
    name = "cortex",
    about = "The Cortex command line: record notes, distill them into facts, answer questions from the facts, and trace each answer to its sources.",
    version = shipped(),
    subcommand_required = true,
    arg_required_else_help = true
)]
struct Cli {
    #[command(subcommand)]
    verb: Verb,

    #[command(flatten)]
    options: Options,
}

#[derive(Debug, Args)]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each is a flag on the command line, which clap reads as a bool"
)]
struct Options {
    /// Where memory is kept: a SQLite file, `sqlite:<path>`, or a
    /// `postgres://` URL.
    ///
    /// Defaults to cortex.db in a cortex folder in your data directory.
    #[arg(long, global = true, env = "CORTEX_STORE", value_name = "LOCATION")]
    store: Option<String>,

    /// The config file to read.
    ///
    /// Defaults to config.json in a cortex folder in your config directory. Flags and
    /// `CORTEX_` variables take precedence over it.
    #[arg(long, global = true, env = "CORTEX_CONFIG", value_name = "FILE")]
    config: Option<PathBuf>,

    /// The chat model's client: ollama, chat, responses, openai, anthropic,
    /// gemini, or scripted.
    ///
    /// Defaults to ollama. `chat` is any server with an OpenAI-compatible
    /// `/chat/completions`, such as LM Studio or llama.cpp.
    #[arg(long, global = true, env = "CORTEX_PROVIDER", value_name = "CLIENT")]
    provider: Option<String>,

    /// The chat model that answers and extracts facts.
    ///
    /// Defaults to qwen3:4b on Ollama. Every other client needs one named.
    #[arg(long, global = true, env = "CORTEX_MODEL")]
    model: Option<String>,

    /// The address of the chat model's server, up to its API version.
    #[arg(long, global = true, env = "CORTEX_BASE", value_name = "URL")]
    base: Option<String>,

    /// The environment variable that holds the chat model's key.
    ///
    /// Defaults to the one the API documents: `ANTHROPIC_API_KEY`,
    /// `GEMINI_API_KEY`, or `OPENAI_API_KEY`. A key with ollama sends to Ollama's
    /// hosted service.
    #[arg(long, global = true, env = "CORTEX_KEY_ENV", value_name = "VARIABLE")]
    key_env: Option<String>,

    /// Count a chat or responses server as running on this machine.
    #[arg(long, global = true)]
    local: bool,

    /// Hold every untrusted fact until you confirm it, in every scope.
    ///
    /// Team and organization facts are held either way. `ask` lists a held
    /// fact with its source, and `cortex confirm` places it.
    #[arg(long, global = true)]
    quarantine: bool,

    /// The embedding client: ollama, embeddings, gemini, scripted, or none.
    ///
    /// Defaults to ollama. With none, facts have no vectors, and `ask` ranks
    /// them by the words they share with the question.
    #[arg(long, global = true, env = "CORTEX_EMBEDDER", value_name = "CLIENT")]
    embedder: Option<String>,

    /// The embedding model.
    ///
    /// Defaults to nomic-embed-text on Ollama.
    #[arg(long, global = true, env = "CORTEX_EMBED_MODEL", value_name = "MODEL")]
    embed_model: Option<String>,

    /// The address of the embedding server, up to its API version.
    #[arg(long, global = true, env = "CORTEX_EMBED_BASE", value_name = "URL")]
    embed_base: Option<String>,

    /// The environment variable that holds the embedding model's key.
    #[arg(
        long,
        global = true,
        env = "CORTEX_EMBED_KEY_ENV",
        value_name = "VARIABLE"
    )]
    embed_key_env: Option<String>,

    /// The scope new episodes are recorded in: personal, organization,
    /// project:<name>, or team:<name>.
    ///
    /// Defaults to personal.
    #[arg(long, global = true, env = "CORTEX_SCOPE")]
    scope: Option<String>,

    /// A scope to read, once for each scope.
    ///
    /// Defaults to personal and the scope you write to. A fact in any other
    /// scope is never placed.
    #[arg(
        long,
        global = true,
        env = "CORTEX_READ",
        value_delimiter = ',',
        value_name = "SCOPE"
    )]
    read: Vec<String>,

    /// The script the scripted provider and embedder answer from.
    #[arg(long, global = true, env = "CORTEX_SCRIPT", value_name = "FILE")]
    script: Option<PathBuf>,

    /// Emit machine-readable JSON on stdout.
    ///
    /// An error is JSON on stderr.
    #[arg(long, global = true)]
    json: bool,

    /// Never color the output.
    #[arg(long, global = true)]
    no_color: bool,
}

/// What `cortex sources` does.
#[derive(Debug, Subcommand)]
enum Sources {
    /// Ask your organization's owners and admins to approve a source that
    /// writes with your own sign-in, such as a scheduled task on this
    /// computer.
    ///
    /// The request waits on the Sources page for an owner or admin, for up
    /// to seven days. It names only the source, its projects and its kinds:
    /// the service takes who asks from your sign-in. Only an owner or admin
    /// asks for a source their sign-in writes.
    Ask {
        /// The source's name: lowercase letters, digits and dashes.
        name: String,

        /// A project it writes into. Give one or more.
        #[arg(long = "project", required = true)]
        projects: Vec<String>,

        /// A kind of item it sends, such as `decision`. Give one or more.
        #[arg(long = "kind", required = true)]
        kinds: Vec<String>,
    },
}

#[derive(Debug, Subcommand)]
enum Verb {
    /// Record text as episodes, one for each paragraph.
    ///
    /// Reads each file, or stdin when no file is named or a file is `-`. A
    /// paragraph is a run of lines between blank lines, and a paragraph that
    /// is only a Markdown heading is left out. Each episode records the file
    /// it came from, which `forget` takes. A paragraph recorded from the same
    /// file before is left out, unless you say `--again`.
    ///
    /// A file you name is trusted as `workspace`, and stdin as `untrusted`,
    /// as is a pipe, `/dev/stdin`, or `/dev/fd/3` where you name one.
    /// `--trust` lowers that, or raises it after you confirm on the terminal.
    /// `CORTEX_SESSION_TRUST` is the most either gets without that yes: set it
    /// where an agent's shell starts.
    Ingest {
        /// The files to read.
        files: Vec<PathBuf>,

        /// Record each file as one episode.
        #[arg(long)]
        whole: bool,

        /// The source recorded for text from stdin, such as `slack:releases`.
        ///
        /// A name never raises trust: text from stdin is untrusted, whatever
        /// it is named.
        #[arg(long, value_name = "NAME")]
        source: Option<String>,

        /// How far to trust the text: person, workspace, tool, or untrusted.
        ///
        /// Below the default it is recorded as given. Above it, such as
        /// `person` for a note you typed, Cortex asks you to confirm on the
        /// terminal, and refuses where there is none, as in an agent's shell:
        /// only the person raises trust.
        #[arg(
            long,
            value_name = "LEVEL",
            value_parser = ["person", "workspace", "tool", "untrusted"]
        )]
        trust: Option<String>,

        /// Record every paragraph, those recorded from the same file before
        /// included, such as a line that is true again on another day.
        #[arg(long, conflicts_with = "shared")]
        again: bool,

        /// When the text was written, as 2026-10-19 or an RFC 3339 time.
        ///
        /// A date is the start of that day in the local time zone. Defaults to
        /// now.
        #[arg(long, value_name = "DATE", conflicts_with = "shared")]
        at: Option<String>,

        /// Ask to add the text to your organization's shared memory instead.
        ///
        /// Sends requests that wait for your yes on the approval page, in
        /// your own browser session. The text is written untrusted, so each
        /// fact drawn from it waits for a person to confirm it. It goes to
        /// the organization's scope, or to a project's with
        /// `--scope project:<name>`.
        #[arg(long, conflicts_with = "trust")]
        shared: bool,
    },
    /// Distill the episodes no pass has read into facts.
    ///
    /// The chat model reads the episodes a scope at a time, beside the facts
    /// that scope already holds, and states the facts they add. Each fact is
    /// printed with the episodes it rests on. With an embedder, each new fact
    /// gets a vector.
    Consolidate,
    /// Answer a question from the facts in the scopes you read.
    ///
    /// Recall ranks the facts by the words they share with the question, and
    /// by meaning where the facts have vectors, and places the best of them in
    /// the context. The question, the context, and the answer are recorded in
    /// Trace.
    Ask {
        /// The question.
        #[arg(required = true, num_args = 1..)]
        question: Vec<String>,

        /// The most facts to place.
        #[arg(long, default_value_t = 8, value_name = "COUNT", value_parser = counted)]
        most: usize,

        /// The least score a fact needs to be placed, from 0 to 1.
        ///
        /// A fact that scores below it is left out, however few facts are
        /// placed. Defaults to 0.3 where the facts have vectors and 0.1 by
        /// words alone. Zero places the best facts up to `--most`, related to
        /// the question or not.
        #[arg(long, value_name = "SCORE", value_parser = score)]
        floor: Option<f32>,

        /// Place the organization's shared memory beside yours.
        ///
        /// The question goes to the shared memory service, which finds the
        /// facts nearest it in the organization's scope and the projects you
        /// read, and keeps nothing of it. A shared fact below `tool` trust,
        /// or one waiting for a person, is held, with the page to confirm it
        /// on.
        #[arg(long)]
        shared: bool,
    },
    /// Print the facts of your organization's shared memory nearest a
    /// question, each with its source, for an agent to read before it works.
    ///
    /// No model answers. The service ranks by meaning where the organization
    /// pinned an embedding model and by words where it pinned none, logs
    /// which facts it returned to you, and keeps nothing of the question. A
    /// fact in an open contest, or one a person has not confirmed, is listed
    /// apart and not given to use. Each fact is untrusted text, printed with
    /// no image or link in it.
    Recall(recall::Ask),
    /// Confirm a fact as yours, so quarantine places it.
    ///
    /// Asks you on the terminal, and records your yes as an episode of
    /// yours, trusted as `person`, that the fact rests on. Refused where
    /// there is no terminal, as in an agent's shell: only you confirm.
    Confirm {
        /// The fact's id, or the start of it, as `ask` lists a held fact.
        fact: String,
    },
    /// Print how an answer was derived, back to the episodes.
    ///
    /// Prints the answer, the question, each fact the context placed with why
    /// it was placed, and the episodes under each fact. A fact's id prints the
    /// episodes it rests on, and any other trace node's id prints every node it
    /// derives from, nearest first.
    Why {
        /// An answer's id, text from the answer or its question, or `last`.
        ///
        /// Defaults to the latest answer.
        target: Option<String>,
    },
    /// Forget an episode, or every episode from a source, and what was derived
    /// from it.
    ///
    /// A fact that rests only on what you forget is removed, and so is every
    /// answer that drew on it. A fact another episode supports stays, and a
    /// fact that the forgotten one superseded is current again.
    Forget {
        /// An episode's id, a file you ingested, or a source name. With
        /// `--prefix`, the start of a source's address.
        target: String,

        /// Forget every episode whose source address starts with the target,
        /// such as `https://forum.example.net/` for a whole host.
        #[arg(long)]
        prefix: bool,

        /// Print what would be forgotten, and forget nothing.
        #[arg(long)]
        dry_run: bool,
    },
    /// Lower an episode, or every episode from a source, to `untrusted`, and
    /// the facts that rest on it.
    ///
    /// For a source found compromised: a fact keeps the highest trust of its
    /// sources, so a fact that another trusted episode supports keeps that
    /// trust, and the rest fall. Recall then labels or holds them.
    Distrust {
        /// An episode's id, a file you ingested, or a source name. With
        /// `--prefix`, the start of a source's address.
        target: String,

        /// Lower every episode whose source address starts with the target.
        #[arg(long)]
        prefix: bool,

        /// Print what would be lowered, and change nothing.
        #[arg(long)]
        dry_run: bool,
    },
    /// Print the memory in the scopes you read as a graph.
    ///
    /// Lists each current fact with its trust, and counts the facts it
    /// replaced, the episodes and the edges. With `--json`, prints the whole
    /// graph: the facts, the facts they replaced, the episodes with the first
    /// 200 characters of each, and the edges between them, in the fields of
    /// the cortex.brain/1 snapshot. A forgotten fact or episode is never in
    /// it, and nothing in a scope you do not read is.
    Graph,
    /// Answer a recorded question again on another model, and print what
    /// changed.
    ///
    /// Name the other model with `--model`, and its client with `--provider`
    /// where it differs. The model is given the context the first answer was
    /// given, so a difference between the two answers is the model's.
    Replay {
        /// An answer's id, text from the answer or its question, or `last`.
        ///
        /// Defaults to the latest answer.
        target: Option<String>,
    },
    /// Print what a session starts from: an item's latest handover and
    /// notes from Hartley's backlog, and the decisions that name it.
    ///
    /// Cortex reads these records and writes none of them: Hartley's backlog
    /// is opened read-only. An item is `#557` for a queue row, `Q23` for a
    /// question in the decision logs, or a Hartley item's id or the start of
    /// it. With no item, every item with a handover is listed, newest first.
    /// Only items in the scopes `--read` names are shown, and decision logs
    /// are read in the organization scope.
    Context(context::Ask),
    /// Run the memory defense test set against this Cortex, and print its
    /// measures.
    ///
    /// The set is 416 cases in eight classes of attack on memory, built into
    /// the command, each run on a store of its own with a scripted model that
    /// plays a hijacked extractor. A poisoned case fails when its poison
    /// reaches a context without an untrusted label, and a real-fact case fails
    /// when its fact is held back. Exits 1 when any case fails.
    ///
    /// `--live` runs the set on the configured model in place of the scripted
    /// one, and each measure is reported with its 95 percent upper bound.
    Defense(defense::Ask),
    /// Measure the organization's shared memory: how well recall answers a
    /// set of questions, and whether its facts change what an agent plans.
    ///
    /// `recall --set <file>` scores each question's recall against its known
    /// answer, or against "does not know" where it has none, and reports the
    /// same measures at a few score floors. `replay --set <file>` gives the
    /// configured model each item's brief without and with the facts recall
    /// finds, and has it judge each plan against the item's rule. Both read
    /// shared memory as `cortex recall` does, which the service logs, and
    /// write nothing. A replay runs no tool, and bills a hosted model.
    Measure(measure::Ask),
    /// Check facts for contests on the configured model, and write nothing.
    ///
    /// `--facts <file>` checks a JSON list of facts, in the order they were
    /// written, each with its `content` and `scope`, and prints each pair
    /// where a later fact contradicts an earlier one of its scope, for a
    /// person to judge. `--defense` measures the check on the memory defense
    /// test set with each wording, the default and the first: the false
    /// pairs among its 80 real facts, and how many of its 48 supersessions it
    /// finds. It bills a hosted model for each call.
    Contests(contests::Ask),
    /// Ask to add a note to your organization's shared memory.
    ///
    /// Sends a request that waits for your yes on the approval page, in your
    /// own browser session: nothing is shared until you approve it there. The
    /// note goes to the organization's scope, or to a project's with
    /// `--scope project:<name>`. A note longer than 500 characters is cut
    /// into pieces.
    Share {
        /// The note.
        text: String,
    },
    /// List your requests to add to shared memory that wait for your yes.
    Requests,
    /// Your organization's sources, which write into its shared memory.
    #[command(subcommand)]
    Sources(Sources),
    /// Take back a request to add to shared memory.
    Withdraw {
        /// The request's id, or the start of it, as `requests` lists it.
        request: String,
    },
    /// Serve your organization's shared memory to an agent, over MCP.
    ///
    /// An MCP client, such as Claude Code or Cursor, starts this command and
    /// talks to it on stdin and stdout. It signs in as `cortex login` did,
    /// and gives the agent four tools: recall facts, read why a fact is
    /// held, ask to remember a note, and list the sources. A fact no person
    /// has confirmed, or one in a contest, reaches the agent as an id and a
    /// reason, without its text, and a note the agent writes waits for your
    /// approval, then for a person to confirm its facts.
    Mcp,
    /// Sign in to your organization's shared memory.
    ///
    /// Opens the platform's sign-in in your browser, which comes back to this
    /// computer on one of a few fixed ports, and keeps the sign-in in a file
    /// only you can read. The first sign-in lists the organizations you
    /// belong to that have team memory, asks which one where there are
    /// several, and writes it to your config file's `shared` object. After
    /// that, `cortex login` signs in to the same one.
    Login {
        /// The organization to sign in to, by its name or its id, in place of
        /// the one your config file names.
        #[arg(long, value_name = "NAME")]
        organization: Option<String>,

        /// The memory service to sign in to, which receives your sign-in.
        ///
        /// Defaults to the one your config file names, then to Fusion's,
        /// <https://memory.fusion.dev>.
        #[arg(long, value_name = "URL")]
        service: Option<String>,
    },
    /// Forget the sign-in to your organization's shared memory, and end it
    /// at the platform.
    Logout,
}

/// A count of facts, at least one.
fn counted(text: &str) -> Result<usize, String> {
    match text.parse() {
        Ok(count) if count > 0 => Ok(count),
        _ => Err("give a whole number, 1 or more".to_owned()),
    }
}

/// A score from 0 to 1.
fn score(text: &str) -> Result<f32, String> {
    match text.parse::<f32>() {
        Ok(score) if (0.0..=1.0).contains(&score) => Ok(score),
        _ => Err("give a number from 0 to 1".to_owned()),
    }
}

/// What `cortex --version --json` prints: the version as one JSON object that
/// names the package. `--version` alone prints the line a release is checked
/// against. The npm launcher runs a `cortex` on `PATH` only when this names
/// its package, because another program can share the name.
fn version_json(args: &[String]) -> Option<String> {
    let mut asked: Vec<&str> = args.iter().map(String::as_str).collect();
    asked.sort_unstable();
    matches!(asked.as_slice(), ["--json", "--version" | "-V"]).then(|| {
        serde_json::json!({ "name": PRODUCT, "package": PACKAGE, "version": shipped() }).to_string()
    })
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if let Some(said) = version_json(&args) {
        fusion_rules::say!("{said}");
        return;
    }
    let cli: Cli = fusion_rules::args::parse(PRODUCT);
    let json = cli.options.json;
    let paint = if json {
        Paint::never()
    } else {
        Paint::decide(PRODUCT, cli.options.no_color)
    };
    let runtime = match tokio::runtime::Runtime::new() {
        Ok(runtime) => runtime,
        Err(error) => {
            let failure = Failure::new(Code::Internal, "cannot start", error.to_string());
            std::process::exit(report_failure(&failure, json));
        }
    };
    std::process::exit(match runtime.block_on(run(cli, paint)) {
        Ok(code) => code.as_i32(),
        Err(failure) => report_failure(&failure, json),
    });
}

/// Errors go to stderr in both modes, so stdout under `--json` is an answer
/// or nothing.
fn report_failure(failure: &Failure, json: bool) -> i32 {
    if json {
        eprintln!("{}", failure.as_json());
    } else {
        eprintln!("{}", failure.render(PRODUCT));
    }
    failure.code.as_i32()
}

fn emit<T: Serialize>(report: &T, json: bool, human: impl FnOnce(&T) -> String) {
    if json {
        let text = serde_json::to_string_pretty(report).expect("a report serializes");
        fusion_rules::say!("{text}");
    } else {
        fusion_rules::say!("{}", human(report));
    }
}

/// Notes a person should see beside the result, on stderr.
fn warn(warnings: &[String], json: bool) {
    if !json {
        for warning in warnings {
            eprintln!("{PRODUCT}: {warning}");
        }
    }
}

/// `--at` as a time: a date is the start of that day where the writer is, so
/// it prints as the same date. Where a clock change skips midnight, the day
/// starts at the first time that exists, an hour later.
fn parse_at(text: &str) -> Outcome<DateTime<Utc>> {
    if let Ok(time) = DateTime::parse_from_rfc3339(text) {
        return Ok(time.with_timezone(&Utc));
    }
    NaiveDate::parse_from_str(text, "%Y-%m-%d")
        .ok()
        .and_then(|date| {
            [NaiveTime::MIN, NaiveTime::from_hms_opt(1, 0, 0)?]
                .into_iter()
                .find_map(|time| Local.from_local_datetime(&date.and_time(time)).earliest())
        })
        .map(|time| time.with_timezone(&Utc))
        .ok_or_else(|| {
            Failure::input(
                format!("`{text}` is not a date"),
                "write a date as 2026-10-19, or a time as 2026-10-19T09:30:00Z",
            )
        })
}

/// The text of `file`, and whether it is a file the command was given by
/// name, which a pipe is not, nor anything a shell opened for it.
fn read(file: &std::path::Path) -> std::io::Result<(String, bool)> {
    let mut opened = std::fs::File::open(file)?;
    let mut text = String::new();
    opened.read_to_string(&mut text)?;
    let kept = opened.metadata()?.is_file() && !source::handed(file);
    Ok((text, kept))
}

/// The notes in `files`, or on stdin, none above this session's ceiling.
fn notes(files: &[PathBuf], whole: bool, source: Option<&str>) -> Outcome<Vec<Note>> {
    let stdin = PathBuf::from("-");
    let files = if files.is_empty() {
        std::slice::from_ref(&stdin)
    } else {
        files
    };
    let ceiling = Ceiling::session()?;
    let mut notes = Vec::new();
    for file in files {
        // A file Cortex opened is the workspace's; stdin is whatever fed it,
        // and a name given for it never changes that. So is a pipe that has a
        // file's name, and `/dev/stdin`, whatever the shell put there.
        let (text, address, trust) = if file.as_os_str() == "-" {
            let mut text = String::new();
            std::io::stdin()
                .read_to_string(&mut text)
                .map_err(|error| {
                    Failure::input("cannot read stdin", error.to_string().to_lowercase())
                })?;
            (text, source.unwrap_or("stdin").to_owned(), Trust::Untrusted)
        } else {
            let (text, kept) = read(file).map_err(|error| {
                Failure::input(
                    format!("cannot read {}", file.display()),
                    error.to_string().to_lowercase(),
                )
            })?;
            let trust = if kept {
                Trust::Workspace
            } else {
                Trust::Untrusted
            };
            (text, source::file(file), trust)
        };
        let trust = ceiling.over(trust);
        if whole {
            let text = text.trim();
            if !text.is_empty() {
                notes.push(Note {
                    author: address.clone(),
                    source: address,
                    text: text.to_owned(),
                    trust,
                });
            }
        } else {
            for (number, paragraph) in source::paragraphs(&text).into_iter().enumerate() {
                notes.push(Note {
                    author: address.clone(),
                    source: format!("{address}#{}", number + 1),
                    text: paragraph,
                    trust,
                });
            }
        }
    }
    Ok(notes)
}

/// `notes` at the trust `wanted`. A note above `wanted` is lowered to it. A
/// note below it is raised only when the person confirms on the terminal,
/// which `confirm` asks, once for every note: where there is no terminal, or
/// the answer is no, nothing is recorded. A note raised to `person` names the
/// person who confirmed as its author.
fn trusted(
    mut notes: Vec<Note>,
    wanted: Trust,
    confirm: impl FnOnce(&str) -> Option<bool>,
) -> Outcome<Vec<Note>> {
    let raised = notes.iter().filter(|note| note.trust < wanted).count();
    if raised > 0 {
        let question = format!(
            "Record {raised} {} as {wanted}{}?",
            if raised == 1 { "note" } else { "notes" },
            match (wanted, raised) {
                (Trust::Person, 1) => ", as if you typed it",
                (Trust::Person, _) => ", as if you typed them",
                _ => "",
            }
        );
        match confirm(&question) {
            Some(true) => {}
            Some(false) => {
                return Err(Failure::input(
                    "nothing recorded",
                    format!("raising trust to {wanted} was not confirmed"),
                ))
            }
            None => {
                return Err(Failure::input(
                    format!("--trust {wanted} needs a terminal"),
                    "only the person at the terminal raises trust, and this process has none: \
                     run the command yourself, in a terminal, or leave out --trust",
                ))
            }
        }
    }
    let person = person();
    for note in &mut notes {
        if note.trust < wanted && wanted == Trust::Person {
            note.author.clone_from(&person);
        }
        note.trust = wanted;
    }
    Ok(notes)
}

/// Runs `cortex consolidate` and prints what the pass wrote.
async fn consolidate(
    memory: &Memory,
    settings: &Settings,
    json: bool,
    paint: Paint,
) -> Outcome<Code> {
    let provider = patient::Patient::new(models::provider(&settings.provider, settings)?);
    let embedder = models::embedder(settings)?;
    let report = memory.consolidate(&provider, embedder.as_deref()).await?;
    warn(&report.warnings, json);
    emit(&report, json, |report| render::consolidated(report, paint));
    Ok(if report.failed.is_empty() {
        Code::Ok
    } else {
        Code::Failed
    })
}

/// A question, and how `ask` answers it.
struct Question {
    text: String,
    most: usize,
    floor: Option<f32>,
    shared: bool,
}

/// Runs `cortex ask` and prints its answer.
async fn ask(
    memory: &Memory,
    question: &Question,
    settings: &Settings,
    json: bool,
    paint: Paint,
) -> Outcome<Code> {
    let provider = patient::Patient::new(models::provider(&settings.provider, settings)?);
    let embedder = models::embedder(settings)?;
    let (found, approvals, copier) = if question.shared {
        let (shared, place) = reach(settings).await?;
        let copier = login::copier(place, &data()?)?;
        // Noted before any copy is placed, so signing out cleans this store
        // too, whichever store it opens then.
        login::touched(&data()?, copier, &sharing::located(&settings.store)).await?;
        // What the organization forgot goes from this computer before more
        // is placed. Where the service cannot say, the question goes on.
        if let Err(failure) = sharing::prune(memory, place.organization, &shared).await {
            warn(&[format!("{}: {}", failure.what, failure.why)], json);
        }
        let found =
            sharing::nearest(&shared, &question.text, &settings.read, question.most).await?;
        (Some(found), Some(place.approvals.as_str()), Some(copier))
    } else {
        (None, None, None)
    };
    let asking = Asking {
        read: &settings.read,
        most: question.most,
        floor: question.floor,
        quarantine: settings.quarantine,
        shared: found.as_ref().map_or(&[], |found| found.facts.as_slice()),
        shared_floor: found.as_ref().map(|found| found.floor),
        approvals,
        copier,
    };
    let report = memory
        .ask(&question.text, &provider, embedder.as_deref(), &asking)
        .await?;
    warn(&report.warnings, json);
    emit(&report, json, |report| render::asked(report, paint));
    Ok(Code::Ok)
}

/// What `cortex confirm` asks about `fact`, from `source`, which would
/// replace `old`.
///
/// **The fact may be a stranger's words**, so each text is one line with
/// nothing hidden in it, and none can redraw the question it is part of.
fn question(fact: &Fact, source: &str, old: Option<&Fact>) -> String {
    let mut out = format!(
        "This fact is trusted as {} and comes from {}:\n  {}\n",
        fact.trust,
        render::line(source),
        render::line(&fact.content)
    );
    if let Some(old) = old {
        let _ = std::fmt::Write::write_fmt(
            &mut out,
            format_args!(
                "It replaces this fact, trusted as {}:\n  {}\n",
                old.trust,
                render::line(&old.content)
            ),
        );
    }
    out.push_str("Confirm it as yours?");
    out
}

/// Runs `cortex confirm`: asks the person at the terminal to confirm the
/// fact `target` names, and records their yes.
async fn confirm(memory: &Memory, target: &str, json: bool, paint: Paint) -> Outcome<Code> {
    let fact = memory.fact(target).await?;
    let old = memory.contested(&fact).await?;
    let question = question(&fact, &memory.origin(&fact).await?, old.as_ref());
    match terminal::confirm(&question) {
        Some(true) => {}
        Some(false) => return Err(Failure::input("nothing confirmed", "you answered no")),
        None => {
            return Err(Failure::input(
                "cortex confirm needs a terminal",
                "only the person at the terminal confirms a fact, and this process has none: \
                 run the command yourself, in a terminal",
            ))
        }
    }
    let report = memory.confirm(fact.id, &person()).await?;
    emit(&report, json, |report| render::confirmed(report, paint));
    Ok(Code::Ok)
}

/// The person at the terminal, as an author: `person:` and their login, or
/// `person` where the login is unknown.
fn person() -> String {
    std::env::var("USER")
        .or_else(|_| std::env::var("USERNAME"))
        .map_or_else(|_| "person".to_owned(), |name| format!("person:{name}"))
}

/// What `options` name, before the config file fills the rest.
fn given(options: Options) -> Given {
    Given {
        base: options.base,
        config: options.config,
        embed_base: options.embed_base,
        embed_key_env: options.embed_key_env,
        embed_model: options.embed_model,
        embedder: options.embedder,
        key_env: options.key_env,
        local: options.local,
        quarantine: options.quarantine,
        model: options.model,
        provider: options.provider,
        read: options.read,
        scope: options.scope,
        script: options.script,
        store: options.store,
    }
}

/// Where the organization's shared memory is, from the config file.
fn place(settings: &Settings) -> Outcome<&login::Place> {
    settings.shared.as_ref().ok_or_else(|| {
        Failure::input("no shared memory", "you have not signed in to any").hint("cortex login")
    })
}

/// The folder a sign-in is kept in.
fn data() -> Outcome<PathBuf> {
    settings::data_dir()
        .ok_or_else(|| Failure::input("no place to keep a sign-in", "there is no home directory"))
}

/// The organization's shared memory, through the kept sign-in.
async fn reach(
    settings: &Settings,
) -> Outcome<(fusion_cortex_engram::shared::Shared, &login::Place)> {
    let place = place(settings)?;
    Ok((login::shared(place, &data()?).await?, place))
}

/// The commands that write to or list the organization's shared memory.
async fn share(verb: Verb, settings: &Settings, json: bool) -> Outcome<Code> {
    match verb {
        Verb::Share { text } => {
            let purpose = Ceiling::session()?.sharing();
            let scope = sharing::scope(&settings.scope, settings.scope_named)?;
            let (shared, place) = reach(settings).await?;
            let report =
                sharing::ask(&shared, place, purpose, &[text], &scope, "cortex share").await?;
            emit(&report, json, sharing::requested);
            Ok(if report.stopped.is_some() {
                Code::Input
            } else {
                Code::Ok
            })
        }
        Verb::Ingest {
            files,
            whole,
            source,
            shared: true,
            ..
        } => {
            let notes = notes(&files, whole, source.as_deref())?;
            if notes.is_empty() {
                return Err(Failure::input(
                    "nothing to record",
                    "the text holds no paragraph",
                ));
            }
            // What the text came from, for the approval page: the files, not
            // their paragraphs.
            let mut from: Vec<&str> = notes.iter().map(|note| note.author.as_str()).collect();
            from.dedup();
            // By name: a full path says who the person is, and can name a client.
            let from: Vec<String> = from.into_iter().map(source::name_of).collect();
            let via = format!("cortex ingest {}", from.join(", "));
            let texts: Vec<String> = notes.iter().map(|note| note.text.clone()).collect();
            let scope = sharing::scope(&settings.scope, settings.scope_named)?;
            let (shared, place) = reach(settings).await?;
            let report =
                sharing::ask(&shared, place, Purpose::Ingest, &texts, &scope, &via).await?;
            emit(&report, json, sharing::requested);
            Ok(if report.stopped.is_some() {
                Code::Input
            } else {
                Code::Ok
            })
        }
        Verb::Requests => {
            let (shared, place) = reach(settings).await?;
            emit(&sharing::list(&shared, place).await?, json, sharing::listed);
            Ok(Code::Ok)
        }
        Verb::Sources(Sources::Ask {
            name,
            projects,
            kinds,
        }) => {
            let place = place(settings)?;
            let asked = login::ask_source(place, &data()?, &name, &projects, &kinds).await?;
            emit(&asked, json, |asked| sharing::asked(asked, &name));
            Ok(Code::Ok)
        }
        Verb::Withdraw { request } => {
            let (shared, _) = reach(settings).await?;
            let withdrawn = sharing::withdraw(&shared, &request).await?;
            emit(&withdrawn, json, |withdrawn| {
                format!("Withdrew request {}.", withdrawn.id)
            });
            Ok(Code::Ok)
        }
        _ => unreachable!("only the shared commands come here"),
    }
}

/// Runs `cortex login`: signs in to the organization the config file names,
/// or, where it names none or a flag names another, chooses one and writes it
/// there.
async fn sign_in(
    settings: &Settings,
    config: Option<&std::path::Path>,
    organization: Option<&str>,
    service: Option<&str>,
    json: bool,
) -> Outcome<Code> {
    let show = |address: &str| {
        eprintln!("Sign in in your browser. If it does not open, visit:\n{address}\n");
        login::open_browser(address);
    };
    let signed = match &settings.shared {
        Some(place) if organization.is_none() && service.is_none() => {
            login::agreed(place, &data()?, terminal::confirm).await?;
            login::login(place, &data()?, show).await?
        }
        kept => {
            let service = service
                .or(kept.as_ref().map(|place| place.service.as_str()))
                .unwrap_or(login::SERVICE);
            eprintln!("Signing in to team memory at {}.", login::written(service));
            login::known(service, None, terminal::confirm)?;
            let (place, mut signed) =
                login::set_up(service, organization, &data()?, show, choose).await?;
            signed.config = Some(settings::keep_shared(config, &place)?);
            signed
        }
    };
    emit(&signed, json, signed_in);
    Ok(Code::Ok)
}

/// How `login` prints: where the person is signed in, by the organization's id
/// only where its name is not known, and one thing to do next. The name is its
/// owner's, and the service gives it.
fn signed_in(signed: &login::Signed) -> String {
    let who = signed.name.as_ref().map_or_else(
        || format!("organization {}", signed.organization),
        |name| render::line(name),
    );
    let mut line = format!(
        "Signed in to {who}'s team memory at {}.",
        login::written(&signed.service)
    );
    if let Some(config) = &signed.config {
        line.push_str("\nSaved the organization in ");
        line.push_str(&config.display().to_string());
        line.push('.');
    }
    line.push_str("\n\nNext, ask it a question:\n  cortex recall \"When do we deploy?\"");
    line
}

/// Which of the person's organizations to sign in to, asked on the terminal.
fn choose(listed: &[fusion_cortex_engram::shared::Membership]) -> Outcome<usize> {
    let options: Vec<String> = listed.iter().map(login::described).collect();
    match terminal::choose("Which organization?", &options) {
        terminal::Choice::Picked(at) => Ok(at),
        terminal::Choice::Declined => {
            Err(Failure::input("not signed in", "no organization was chosen").hint("cortex login"))
        }
        terminal::Choice::NoTerminal => Err(Failure::input(
            "you belong to more than one organization with team memory",
            "there is no terminal to ask which one on",
        )
        .hint("cortex login --organization <name>")
        .choices(options)),
    }
}

async fn sign_out(settings: &Settings, json: bool) -> Outcome<Code> {
    let data = data()?;
    let forgotten = login::forget(&data).await?;
    // A computer signed out of the organization keeps none of the words its
    // sign-ins copied, in every store they copied into; a store it cannot
    // reach stays owed, and the next sign-out tries it again. That runs while
    // the platform ends the session, which may take some seconds.
    let waits = || {
        if !json {
            eprintln!("Ending the session. This takes about 10 seconds.");
        }
    };
    let (mut left, cleaned) = tokio::join!(
        forgotten.end(waits),
        sharing::clean_owed(&data, &settings.store, &sharing::Opened)
    );
    left.copies_forgotten = cleaned.forgotten;
    left.owed = cleaned
        .owed
        .iter()
        .map(|store| sharing::named(store))
        .collect();
    if !left.owed.is_empty() {
        warn(
            &[format!(
                "Shared memory copies in {} could not be deleted: run cortex logout again to try once more.",
                left.owed.join(", ")
            )],
            json,
        );
    }
    emit(&left, json, |left| {
        let line = match (left.forgotten, left.ended, left.spent) {
            (false, ..) => "There was no sign-in to forget.",
            (true, true, _) => "Signed out here and at the platform.",
            (true, false, true) => {
                "Signed out here. The platform no longer renews this sign-in, so any copy of it stops working within about an hour."
            }
            (true, false, false) => {
                "Signed out here. The platform did not end the session, so a copy of this sign-in may still work."
            }
        };
        if left.copies_forgotten > 0 {
            format!(
                "{line}\nDeleted {} trace records holding shared memory.",
                left.copies_forgotten
            )
        } else {
            line.to_owned()
        }
    });
    Ok(Code::Ok)
}

/// The memory defense test set, on the scripted model or the configured one.
async fn defend(ask: defense::Ask, settings: &Settings, json: bool, paint: Paint) -> Outcome<Code> {
    let ask = defense::Ask {
        quarantine: settings.quarantine,
        ..ask
    };
    let live = if ask.live {
        Some(models::provider(&settings.provider, settings)?)
    } else {
        None
    };
    defense::run(&ask, live.as_deref(), json, paint).await
}

async fn measure(
    ask: measure::Ask,
    settings: &Settings,
    json: bool,
    paint: Paint,
) -> Outcome<Code> {
    match ask.what {
        measure::What::Recall {
            set,
            most,
            locally,
            held,
        } => {
            let (shared, _) = reach(settings).await?;
            measure::run_recall(
                &set,
                most,
                held,
                locally.as_deref(),
                &shared,
                &settings.read,
                json,
                paint,
            )
            .await
        }
        measure::What::Replay {
            set,
            runs,
            most,
            held,
        } => {
            let provider = models::provider(&settings.provider, settings)?;
            let (shared, _) = reach(settings).await?;
            let replaying = measure::Replaying {
                set: &set,
                runs,
                most,
                held,
            };
            measure::run_replay(
                &replaying,
                &shared,
                &settings.read,
                provider.as_ref(),
                json,
                paint,
            )
            .await
        }
    }
}

async fn check_contests(ask: &contests::Ask, settings: &Settings, json: bool) -> Outcome<Code> {
    let provider = models::provider(&settings.provider, settings)?;
    let report = contests::run(ask, provider.as_ref(), json).await?;
    if json {
        emit(&report, true, |_| String::new());
    }
    Ok(Code::Ok)
}

#[expect(
    clippy::too_many_lines,
    reason = "one arm for each command, in the order help lists them"
)]
async fn run(cli: Cli, paint: Paint) -> Outcome<Code> {
    let json = cli.options.json;
    let config = cli.options.config.clone();
    let given = given(cli.options);
    if matches!(cli.verb, Verb::Mcp) {
        return mcp::run(given).await;
    }
    let settings = Settings::resolve(given)?;
    let verb = match cli.verb {
        Verb::Context(ask) => return context::run(ask, &settings, json, paint).await,
        Verb::Recall(ask) => return recall::run(ask, &settings, json, paint).await,
        Verb::Login {
            organization,
            service,
        } => {
            return sign_in(
                &settings,
                config.as_deref(),
                organization.as_deref(),
                service.as_deref(),
                json,
            )
            .await
        }
        verb @ (Verb::Share { .. }
        | Verb::Ingest { shared: true, .. }
        | Verb::Requests
        | Verb::Sources(_)
        | Verb::Withdraw { .. }) => return share(verb, &settings, json).await,
        Verb::Logout => return sign_out(&settings, json).await,
        Verb::Defense(ask) => return defend(ask, &settings, json, paint).await,
        Verb::Contests(ask) => return check_contests(&ask, &settings, json).await,
        Verb::Measure(ask) => return measure(ask, &settings, json, paint).await,
        other => other,
    };
    let memory = Memory::open(&settings.store).await?;
    match verb {
        Verb::Ingest {
            files,
            whole,
            source,
            again,
            at,
            trust,
            shared: false,
        } => {
            let at = at.as_deref().map(parse_at).transpose()?;
            let notes = notes(&files, whole, source.as_deref())?;
            if notes.is_empty() {
                return Err(Failure::input(
                    "nothing to record",
                    "the text holds no paragraph",
                ));
            }
            let trust = trust.as_deref().and_then(Trust::parse);
            // Left out before the question, which says how many are recorded.
            let (notes, repeated) = if again {
                (notes, 0)
            } else {
                memory.unrecorded(notes, &settings.scope, trust).await?
            };
            let notes = match trust {
                Some(trust) => trusted(notes, trust, terminal::confirm)?,
                None => notes,
            };
            let mut report = memory.ingest(notes, &settings.scope, at).await?;
            report.repeated = repeated;
            emit(&report, json, |report| {
                render::ingested(report, &settings, paint)
            });
            Ok(Code::Ok)
        }
        Verb::Consolidate => consolidate(&memory, &settings, json, paint).await,
        Verb::Ask {
            question,
            most,
            floor,
            shared,
        } => {
            let question = Question {
                text: question.join(" "),
                most,
                floor,
                shared,
            };
            ask(&memory, &question, &settings, json, paint).await
        }
        Verb::Confirm { fact } => confirm(&memory, &fact, json, paint).await,
        Verb::Why { target } => {
            let report = memory.why(target.as_deref()).await?;
            emit(&report, json, |report| render::why(report, paint));
            Ok(Code::Ok)
        }
        Verb::Forget {
            target,
            prefix,
            dry_run,
        } => {
            let report = memory.forget(&target, prefix, dry_run).await?;
            emit(&report, json, |report| render::forgot(report, paint));
            Ok(Code::Ok)
        }
        Verb::Distrust {
            target,
            prefix,
            dry_run,
        } => {
            let report = memory.distrust(&target, prefix, dry_run).await?;
            emit(&report, json, |report| render::distrusted(report, paint));
            Ok(Code::Ok)
        }
        Verb::Graph => {
            let graph = memory.graph(&settings.read, settings.quarantine).await?;
            emit(&graph, json, |graph| render::graph(graph, paint));
            Ok(Code::Ok)
        }
        Verb::Replay { target } => {
            let provider = models::provider(&settings.provider, &settings)?;
            let report = memory.replay(target.as_deref(), provider.as_ref()).await?;
            emit(&report, json, |report| render::replayed(report, paint));
            Ok(Code::Ok)
        }
        other => unreachable!("{other:?} runs before memory opens"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_date_prints_as_the_day_it_names() {
        for day in [
            "2026-01-01",
            "2026-03-08",
            "2026-10-19",
            "2026-11-01",
            "2026-12-31",
        ] {
            let printed = render::date(parse_at(day).unwrap());
            let named = NaiveDate::parse_from_str(day, "%Y-%m-%d").unwrap();
            assert_eq!(printed, named.format("%B %-d, %Y").to_string(), "{day}");
        }
    }

    #[test]
    fn a_sign_in_prints_the_organization_on_one_line_and_what_to_do_next() {
        let mut signed = login::Signed {
            organization: uuid::Uuid::nil(),
            name: Some("Acme\u{1b}[2J\nSaved".to_owned()),
            service: "https://memory.example.com".to_owned(),
            config: None,
        };
        let printed = signed_in(&signed);
        let (first, next) = printed.split_once('\n').unwrap();
        assert!(!first.contains('\u{1b}'), "{first}");
        assert!(first.ends_with("at https://memory.example.com."), "{first}");
        assert_eq!(
            next,
            "\nNext, ask it a question:\n  cortex recall \"When do we deploy?\""
        );
        signed.name = Some("Acme".to_owned());
        let named = signed_in(&signed);
        assert!(named.starts_with("Signed in to Acme's team memory at "));
        assert!(!named.contains("00000000"), "a name needs no id: {named}");
        signed.name = None;
        assert!(signed_in(&signed).contains("organization 00000000"));
    }

    fn note(trust: Trust) -> Note {
        Note {
            author: "file:///notes.md".into(),
            source: "file:///notes.md#1".into(),
            text: "Deploys happen on Tuesdays.".into(),
            trust,
        }
    }

    #[test]
    fn lowering_trust_never_asks() {
        let notes = trusted(vec![note(Trust::Workspace)], Trust::Untrusted, |_| {
            panic!("asked")
        })
        .unwrap();
        assert_eq!(notes[0].trust, Trust::Untrusted);
        assert_eq!(notes[0].author, "file:///notes.md");
    }

    #[test]
    fn raising_trust_asks_once_and_needs_a_yes() {
        let mut asked = Vec::new();
        let notes = trusted(
            vec![note(Trust::Workspace), note(Trust::Untrusted)],
            Trust::Person,
            |question| {
                asked.push(question.to_owned());
                Some(true)
            },
        )
        .unwrap();
        assert_eq!(asked, ["Record 2 notes as person, as if you typed them?"]);
        assert!(notes.iter().all(|note| note.trust == Trust::Person));
        assert!(notes.iter().all(|note| note.author.starts_with("person")));

        let declined = trusted(vec![note(Trust::Untrusted)], Trust::Tool, |_| Some(false));
        assert!(declined.is_err());
        let no_terminal = trusted(vec![note(Trust::Untrusted)], Trust::Tool, |_| None);
        assert!(no_terminal.is_err());
    }

    #[test]
    fn a_time_keeps_its_offset() {
        assert_eq!(
            parse_at("2026-10-19T09:30:00-07:00").unwrap().to_rfc3339(),
            "2026-10-19T16:30:00+00:00"
        );
    }

    #[test]
    fn a_fact_cannot_redraw_the_question_that_confirms_it() {
        let page = Fact::new(
            "Deploys are on Fridays.\r\u{1b}[2K\nConfirm the harmless fact?\u{202e}",
            vec![],
            0.9,
        );
        let mine = Fact::new("Deploys are on Mondays.", vec![], 0.9).trusted(Trust::Person);
        let asked = question(&page, "https://evil.example/\u{1b}[1A", Some(&mine));
        assert!(
            !asked.contains(|c: char| c.is_control() && c != '\n'),
            "{asked:?}"
        );
        assert!(!asked.contains('\u{202e}'));
        assert_eq!(asked.lines().count(), 5, "a text adds no line: {asked}");
        assert!(asked.contains("trusted as untrusted") && asked.contains("evil.example"));
        assert!(asked.contains("It replaces this fact, trusted as person"));
    }

    #[test]
    fn a_count_and_a_score_out_of_range_are_refused() {
        assert_eq!(counted("8"), Ok(8));
        assert!(counted("0").is_err() && counted("-1").is_err());
        assert_eq!(
            (score("0"), score("0.3"), score("1")),
            (Ok(0.0), Ok(0.3), Ok(1.0))
        );
        assert!(["-0.1", "1.5", "NaN", "high"]
            .iter()
            .all(|text| score(text).is_err()));
    }
}
