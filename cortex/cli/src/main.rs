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

mod args;
mod notes;
mod team;

use std::path::PathBuf;

use fusion_cortex_engram::{Fact, Trust};
use fusion_rules::{
    error::{Failure, Outcome},
    exit::Code,
    style::Paint,
};
use serde::Serialize;

use crate::{
    memory::{Asking, Memory},
    settings::{Given, Settings},
};

use args::{Cli, Options, Verb};
use notes::{notes, parse_at, trusted};
use team::{share, sign_in, sign_out};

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
mod record;
mod render;
mod script;
mod search;
mod settings;
mod sharing;
mod source;
mod terminal;

/// The word every printed failure opens with.
const PRODUCT: &str = "cortex";

/// The package this binary ships in, which is what tells it its version.
const PACKAGE: &str = "@fusion.dev/cortex-cli";

fn shipped() -> &'static str {
    fusion_rules::version::shipped(PACKAGE, env!("CARGO_PKG_VERSION"))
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
    let shown = old.map(|old| old.id);
    let report = memory.confirm(fact.id, &person(), shown).await?;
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
        Failure::input(
            "not signed in",
            "your organization's facts are in Cortex for Teams",
        )
        .hint("cortex login")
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
        Verb::Trace(record::Ask {
            what: record::What::Verify { file, heads },
        }) => return record::verify(&file, heads.as_deref(), json, paint),
        Verb::Trace(record::Ask {
            what: record::What::Heads { trace, account },
        }) => {
            let (shared, _) = reach(&settings).await?;
            return record::heads(&shared, &trace, account.as_deref()).await;
        }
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
        Verb::Trace(record::Ask {
            what: record::What::Export { trace },
        }) => record::export(&memory, &trace).await,
        Verb::Trace(record::Ask {
            what: record::What::Witness { trace, closing },
        }) => {
            let (shared, _) = reach(&settings).await?;
            record::witness(&memory, &shared, &trace, closing, json).await
        }
        Verb::Forget {
            target,
            prefix,
            dry_run,
        } => {
            let report = memory.forget(&target, prefix, dry_run).await?;
            warn(&report.warnings, json);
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
    use chrono::NaiveDate;

    use super::*;
    use crate::{memory::Note, team::signed_in};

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
        assert!(named.starts_with("Signed in to Acme at "));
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
