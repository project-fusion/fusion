//! The arguments of the command.

use std::path::PathBuf;

use clap::{Args, Parser, Subcommand};

use super::{contests, context, counted, defense, measure, recall, record, score, shipped};

#[derive(Debug, Parser)]
#[command(
    name = "cortex",
    about = "The Cortex command line: record notes, distill them into facts, answer questions from the facts, and trace each answer to its sources.",
    version = shipped(),
    subcommand_required = true,
    arg_required_else_help = true
)]
pub(super) struct Cli {
    #[command(subcommand)]
    pub(super) verb: Verb,

    #[command(flatten)]
    pub(super) options: Options,
}

#[derive(Debug, Args)]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each is a flag on the command line, which clap reads as a bool"
)]
pub(super) struct Options {
    /// Where memory is kept: a SQLite file, `sqlite:<path>`, or a
    /// `postgres://` URL.
    ///
    /// Defaults to cortex.db in a cortex folder in your data directory.
    #[arg(long, global = true, env = "CORTEX_STORE", value_name = "LOCATION")]
    pub(super) store: Option<String>,

    /// The config file to read.
    ///
    /// Defaults to config.json in a cortex folder in your config directory. Flags and
    /// `CORTEX_` variables take precedence over it.
    #[arg(long, global = true, env = "CORTEX_CONFIG", value_name = "FILE")]
    pub(super) config: Option<PathBuf>,

    /// The chat model's client: ollama, chat, responses, openai, anthropic,
    /// gemini, or scripted.
    ///
    /// Defaults to ollama. `chat` is any server with an OpenAI-compatible
    /// `/chat/completions`, such as LM Studio or llama.cpp.
    #[arg(long, global = true, env = "CORTEX_PROVIDER", value_name = "CLIENT")]
    pub(super) provider: Option<String>,

    /// The chat model that answers and extracts facts.
    ///
    /// Defaults to qwen3:4b on Ollama. Every other client needs one named.
    #[arg(long, global = true, env = "CORTEX_MODEL")]
    pub(super) model: Option<String>,

    /// The address of the chat model's server, up to its API version.
    #[arg(long, global = true, env = "CORTEX_BASE", value_name = "URL")]
    pub(super) base: Option<String>,

    /// The environment variable that holds the chat model's key.
    ///
    /// Defaults to the one the API documents: `ANTHROPIC_API_KEY`,
    /// `GEMINI_API_KEY`, or `OPENAI_API_KEY`. A key with ollama sends to Ollama's
    /// hosted service.
    #[arg(long, global = true, env = "CORTEX_KEY_ENV", value_name = "VARIABLE")]
    pub(super) key_env: Option<String>,

    /// Count a chat or responses server as running on this machine.
    #[arg(long, global = true)]
    pub(super) local: bool,

    /// Hold every untrusted fact until you confirm it, in every scope.
    ///
    /// Team and organization facts are held either way. `ask` lists a held
    /// fact with its source, and `cortex confirm` places it.
    #[arg(long, global = true)]
    pub(super) quarantine: bool,

    /// The embedding client: ollama, embeddings, gemini, scripted, or none.
    ///
    /// Defaults to ollama. With none, facts have no vectors, and `ask` ranks
    /// them by the words they share with the question.
    #[arg(long, global = true, env = "CORTEX_EMBEDDER", value_name = "CLIENT")]
    pub(super) embedder: Option<String>,

    /// The embedding model.
    ///
    /// Defaults to nomic-embed-text on Ollama.
    #[arg(long, global = true, env = "CORTEX_EMBED_MODEL", value_name = "MODEL")]
    pub(super) embed_model: Option<String>,

    /// The address of the embedding server, up to its API version.
    #[arg(long, global = true, env = "CORTEX_EMBED_BASE", value_name = "URL")]
    pub(super) embed_base: Option<String>,

    /// The environment variable that holds the embedding model's key.
    #[arg(
        long,
        global = true,
        env = "CORTEX_EMBED_KEY_ENV",
        value_name = "VARIABLE"
    )]
    pub(super) embed_key_env: Option<String>,

    /// The scope new episodes are recorded in: personal, organization,
    /// project:<name>, or team:<name>.
    ///
    /// Defaults to personal.
    #[arg(long, global = true, env = "CORTEX_SCOPE")]
    pub(super) scope: Option<String>,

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
    pub(super) read: Vec<String>,

    /// The script the scripted provider and embedder answer from.
    #[arg(long, global = true, env = "CORTEX_SCRIPT", value_name = "FILE")]
    pub(super) script: Option<PathBuf>,

    /// Emit machine-readable JSON on stdout.
    ///
    /// An error is JSON on stderr.
    #[arg(long, global = true)]
    pub(super) json: bool,

    /// Never color the output.
    #[arg(long, global = true)]
    pub(super) no_color: bool,
}

/// What `cortex sources` does.
#[derive(Debug, Subcommand)]
pub(super) enum Sources {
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
pub(super) enum Verb {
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

        /// Ask to add the text to Cortex for Teams instead.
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

        /// Place your organization's facts from Cortex for Teams beside yours.
        ///
        /// The question goes to the service, which finds the facts nearest it
        /// in the organization's scope and the projects you read, and keeps
        /// nothing of it. A shared fact below `tool` trust, or one waiting
        /// for a person, is held, with the page to confirm it on.
        #[arg(long)]
        shared: bool,
    },
    /// Print your organization's facts nearest a question, from Cortex for
    /// Teams, each with its source. For your own notes, use `ask`.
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
    /// Print a trace for someone else to check, or check one you were given.
    ///
    /// Each step of a trace is linked to the one before it by a hash.
    /// `export` prints the steps and the links. `verify` checks such a file
    /// against heads that were witnessed as the work happened, and says which
    /// steps are unchanged since. `witness` gives a head to Cortex for Teams,
    /// and `heads` reads what it holds.
    Trace(record::Ask),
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
    /// Measure Cortex for Teams for your organization: how well recall answers a
    /// set of questions, and whether its facts change what an agent plans.
    ///
    /// `recall --set <file>` scores each question's recall against its known
    /// answer, or against "does not know" where it has none, and reports the
    /// same measures at a few score floors. `replay --set <file>` gives the
    /// configured model each item's brief without and with the facts recall
    /// finds, and has it judge each plan against the item's rule. Both read
    /// Cortex for Teams as `cortex recall` does, which the service logs, and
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
    /// Ask to add a note to Cortex for Teams, for your organization.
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
    /// List your requests to add to Cortex for Teams that wait for your yes.
    Requests,
    /// Your organization's sources, which write into Cortex for Teams.
    #[command(subcommand)]
    Sources(Sources),
    /// Take back a request to add to Cortex for Teams.
    Withdraw {
        /// The request's id, or the start of it, as `requests` lists it.
        request: String,
    },
    /// Serve Cortex for Teams to an agent, over MCP.
    ///
    /// An MCP client, such as Claude Code or Cursor, starts this command and
    /// talks to it on stdin and stdout. It signs in as `cortex login` did,
    /// and gives the agent four tools: recall facts, read why a fact is
    /// held, ask to remember a note, and list the sources. A fact no person
    /// has confirmed, or one in a contest, reaches the agent as an id and a
    /// reason, without its text, and a note the agent writes waits for your
    /// approval, then for a person to confirm its facts.
    Mcp,
    /// Sign in to Cortex for Teams.
    ///
    /// Opens the platform's sign-in in your browser, which comes back to this
    /// computer on one of a few fixed ports, and keeps the sign-in in a file
    /// only you can read. The first sign-in lists the organizations you
    /// belong to that have Cortex for Teams, asks which one where there are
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
    /// Forget the sign-in to Cortex for Teams, and end it at the platform.
    Logout,
}
