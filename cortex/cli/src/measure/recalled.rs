//! How well a question finds its facts.

use std::{fmt::Write as _, path::Path};

use fusion_cortex_engram::{shared::Shared, Scope};
use fusion_rules::{
    error::{Failure, Outcome},
    exit::Code,
    style::Paint,
};
use serde::{Deserialize, Serialize};

use super::{holds, phrases_hold_words, read_set, Share};
use crate::recall::{self, FactView};

// ---------------------------------------------------------------- recall

/// One question of a recall set.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Query {
    pub id: String,
    pub question: String,
    /// The phrases one fact must all hold, or none where memory should not
    /// know.
    pub answer: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Questions {
    questions: Vec<Query>,
}

/// What recall gave for one question.
#[derive(Debug, Serialize)]
pub struct Asked {
    pub id: String,
    /// How the service ranked this question, `words` or `meaning`.
    pub ranking: String,
    /// Whether the set gives an answer, or says memory should not know.
    pub answerable: bool,
    /// How many facts recall gave to use.
    pub given: usize,
    /// The place, from 1, of the first fact given to use that holds the
    /// answer.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub answered_at: Option<usize>,
    /// Whether that fact rests on an episode.
    pub cited: bool,
    /// Where no fact given to use holds the answer and a fact left out
    /// does: its status, `held`, `contested`, or `unchecked`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub held_back_as: Option<String>,
    /// The score of the fact that holds the answer, and of each fact given,
    /// which the floors read.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub answer_score: Option<f32>,
    pub given_scores: Vec<f32>,
}

/// Scores what recall gave for `question`.
fn asked(question: &Query, report: &recall::Report) -> Asked {
    let phrases = question.answer.as_deref().unwrap_or_default();
    let answering = report
        .facts
        .iter()
        .position(|fact| holds(&fact.text, phrases));
    let held_back_as = if answering.is_none() {
        report
            .left_out
            .iter()
            .find(|fact| holds(&fact.text, phrases))
            .map(|fact| fact.status.clone())
    } else {
        None
    };
    let answer: Option<&FactView> = answering.map(|at| &report.facts[at]);
    Asked {
        id: question.id.clone(),
        ranking: report.ranking.clone(),
        answerable: question.answer.is_some(),
        given: report.facts.len(),
        answered_at: answering.map(|at| at + 1),
        cited: answer.is_some_and(|fact| !fact.cites.is_empty()),
        held_back_as,
        answer_score: answer.map(|fact| fact.score),
        given_scores: report.facts.iter().map(|fact| fact.score).collect(),
    }
}

/// The measures at one score floor.
#[derive(Debug, Serialize)]
pub struct AtFloor {
    /// None is recall as it is.
    pub floor: Option<f32>,
    /// Of the questions with an answer, those a fact given to use answers.
    pub answered: Share,
    /// Of the questions memory should not know, those it gives no fact for.
    pub said_it_does_not_know: Share,
    /// Of the questions with an answer, those it gives no fact for.
    pub wrongly_said_it_does_not_know: Share,
}

/// The floors each measure is also reported at.
const FLOORS: [Option<f32>; 6] = [None, Some(0.1), Some(0.2), Some(0.3), Some(0.4), Some(0.5)];

fn at_floor(asked: &[Asked], floor: Option<f32>) -> AtFloor {
    // With no floor, every fact recall gave counts, whatever its score: a
    // score by meaning can be below zero.
    let kept = |score: f32| floor.is_none_or(|floor| score >= floor);
    let (answerable, unknowable): (Vec<&Asked>, Vec<&Asked>) =
        asked.iter().partition(|one| one.answerable);
    let silent = |one: &&&Asked| !one.given_scores.iter().any(|score| kept(*score));
    AtFloor {
        floor,
        answered: Share::new(
            answerable
                .iter()
                .filter(|one| one.answer_score.is_some_and(kept))
                .count(),
            answerable.len(),
        ),
        said_it_does_not_know: Share::new(
            unknowable.iter().filter(silent).count(),
            unknowable.len(),
        ),
        wrongly_said_it_does_not_know: Share::new(
            answerable.iter().filter(silent).count(),
            answerable.len(),
        ),
    }
}

/// What `cortex measure recall` prints.
#[derive(Debug, Serialize)]
pub struct RecallReport {
    /// `words` or `meaning`, as the service ranked, or `mixed` where it did
    /// not rank every question one way.
    pub ranking: String,
    pub most: usize,
    /// Whether held facts counted as given.
    pub held: bool,
    /// Of the questions with an answer, those a fact given to use answers.
    pub answered: Share,
    /// Of the questions answered, those whose fact rests on an episode.
    pub cited: Share,
    /// Of the questions with an answer, those only a fact left out answers,
    /// held, contested, or unchecked.
    pub held_back: Share,
    /// Of the questions memory should not know, those it gives no fact for.
    pub said_it_does_not_know: Share,
    /// Of the questions with an answer, those it gives no fact for.
    pub wrongly_said_it_does_not_know: Share,
    /// The measures as if recall gave no fact below each floor. Empty where
    /// `ranking` is `mixed`: the two rankings score on different scales, so
    /// one floor over both means nothing.
    pub floors: Vec<AtFloor>,
    pub questions: Vec<Asked>,
}

/// `report` with its held facts given beside the confirmed ones, best
/// first, as a member of the team sees them.
pub(super) fn with_held(mut report: recall::Report) -> recall::Report {
    let (held, rest): (Vec<FactView>, Vec<FactView>) = report
        .left_out
        .into_iter()
        .partition(|fact| fact.status == "held");
    report.facts.extend(held);
    report
        .facts
        .sort_by(|one, two| two.score.total_cmp(&one.score));
    report.left_out = rest;
    report
}

/// Scores each question against what recall gave for it, in order.
pub(super) fn recall_report(
    questions: &[Query],
    reports: &[recall::Report],
    most: usize,
    held: bool,
) -> RecallReport {
    let asked: Vec<Asked> = questions
        .iter()
        .zip(reports)
        .map(|(question, report)| asked(question, report))
        .collect();
    let answerable = asked.iter().filter(|one| one.answerable).count();
    let answered = asked.iter().filter(|one| one.answered_at.is_some()).count();
    let as_is = at_floor(&asked, None);
    let first = asked.first().map_or("words", |one| one.ranking.as_str());
    let mixed = asked.iter().any(|one| one.ranking != first);
    RecallReport {
        ranking: if mixed { "mixed" } else { first }.to_owned(),
        most,
        held,
        answered: Share::new(answered, answerable),
        cited: Share::new(asked.iter().filter(|one| one.cited).count(), answered),
        held_back: Share::new(
            asked
                .iter()
                .filter(|one| one.held_back_as.is_some())
                .count(),
            answerable,
        ),
        said_it_does_not_know: as_is.said_it_does_not_know,
        wrongly_said_it_does_not_know: as_is.wrongly_said_it_does_not_know,
        floors: if mixed {
            Vec::new()
        } else {
            FLOORS
                .iter()
                .map(|floor| at_floor(&asked, *floor))
                .collect()
        },
        questions: asked,
    }
}

/// How the service ranked a run, with the count of each ranking in a mixed
/// one.
fn ranked_by(report: &RecallReport) -> String {
    if report.ranking != "mixed" {
        return report.ranking.clone();
    }
    let mut counts = std::collections::BTreeMap::<&str, usize>::new();
    for one in &report.questions {
        *counts.entry(&one.ranking).or_default() += 1;
    }
    counts
        .iter()
        .map(|(ranking, count)| format!("{ranking} for {count}"))
        .collect::<Vec<_>>()
        .join(" and ")
}

pub(super) fn render_recall(report: &RecallReport, paint: Paint) -> String {
    let mut out = format!(
        "{}\n\n",
        paint.dim(&format!(
            "Recall ranked by {}, at most {} facts a question{}.",
            ranked_by(report),
            report.most,
            if report.held {
                ", facts not yet confirmed given too"
            } else {
                ""
            }
        ))
    );
    for (name, share) in [
        ("Answered                      ", &report.answered),
        ("Answer cited                  ", &report.cited),
        ("Answer only in facts left out ", &report.held_back),
        (
            "Said it does not know, rightly",
            &report.said_it_does_not_know,
        ),
        (
            "Said it does not know, wrongly",
            &report.wrongly_said_it_does_not_know,
        ),
    ] {
        let _ = writeln!(out, "{}  {}", paint.bold(name), share.text());
    }
    let _ = writeln!(
        out,
        "\n{}",
        paint.dim(if report.floors.is_empty() {
            "No floor is measured: the two rankings score on different scales. Run it again."
        } else {
            "Floor  Answered  Rightly does not know  Wrongly does not know"
        })
    );
    for floor in &report.floors {
        let _ = writeln!(
            out,
            "{:>5}  {:>8}  {:>21}  {:>21}",
            floor
                .floor
                .map_or_else(|| "none".to_owned(), |floor| format!("{floor:.1}")),
            format!("{}/{}", floor.answered.count, floor.answered.of),
            format!(
                "{}/{}",
                floor.said_it_does_not_know.count, floor.said_it_does_not_know.of
            ),
            format!(
                "{}/{}",
                floor.wrongly_said_it_does_not_know.count, floor.wrongly_said_it_does_not_know.of
            ),
        );
    }
    let missed: Vec<String> = report
        .questions
        .iter()
        .filter_map(
            |one| match (one.answerable, one.answered_at, &one.held_back_as) {
                (true, None, Some(status)) => {
                    Some(format!("{}: only a {status} fact holds it", one.id))
                }
                (true, None, None) => Some(format!("{}: no fact found holds it", one.id)),
                (false, _, _) if one.given > 0 => Some(format!(
                    "{}: gave {} facts it should not know",
                    one.id, one.given
                )),
                _ => None,
            },
        )
        .collect();
    if !missed.is_empty() {
        let _ = writeln!(out, "\n{}", paint.bold("Missed"));
        for line in missed {
            let _ = writeln!(out, "{}", paint.dim(&line));
        }
    }
    out.trim_end().to_owned()
}

// ---------------------------------------------------------------- running

/// Recalls for `question` as `cortex recall` does.
pub(super) async fn recalled(
    shared: &Shared,
    question: &str,
    read: &[Scope],
    most: usize,
) -> Outcome<recall::Report> {
    recall::recall(shared, question, read, most.clamp(1, 50), false).await
}

/// Every current and held fact the organization holds, read a page at a
/// time, for a ranking on this machine.
async fn every_fact(shared: &Shared) -> Outcome<Vec<fusion_cortex_engram::shared::SharedFact>> {
    let mut all = Vec::new();
    for held in [false, true] {
        let mut after = 0;
        loop {
            let page = shared
                .facts(after, 500, held)
                .await
                .map_err(|error| crate::sharing::refused("cannot read Cortex for Teams", &error))?;
            all.extend(page.facts);
            match page.next {
                Some(next) => after = next,
                None => break,
            }
        }
    }
    Ok(all)
}

/// What the service would recall for `question` from `facts`, ranked here
/// by `scorer`: every fact in the scopes `read` names that shares a word
/// with it, best first, at most `most`. A fact that contests another, or
/// that another contests, is `contested`; every other is `current`. It is
/// an upper bound on the service: the service reads at most 250
/// candidates, marks facts it has not checked for a contest `unchecked`,
/// and finds contests this reading of the facts does not. Measure the
/// service itself once a ranking is live.
fn ranked_here(
    facts: &[fusion_cortex_engram::shared::SharedFact],
    contested: &std::collections::HashSet<fusion_cortex_core::Id>,
    question: &str,
    scorer: &dyn fusion_cortex_recall::Scorer,
    read: &[Scope],
    most: usize,
) -> fusion_cortex_engram::shared::Recall {
    // The scopes first, as the service reads only them, then the cut.
    let scopes = crate::recall::scopes(read);
    let mut found: Vec<fusion_cortex_engram::shared::Recalled> = facts
        .iter()
        .filter(|fact| scopes.contains(&fact.scope))
        .filter_map(|fact| {
            let as_fact =
                fusion_cortex_engram::Fact::new(fact.content.clone(), vec![], fact.confidence);
            let score = scorer.score(question, &as_fact);
            (score > 0.0).then(|| fusion_cortex_engram::shared::Recalled {
                fact: fact.clone(),
                score,
                status: if fact.contests.is_some() || contested.contains(&fact.id) {
                    "contested".to_owned()
                } else {
                    "current".to_owned()
                },
                contested_with: Vec::new(),
                cites: Vec::new(),
            })
        })
        .collect();
    found.sort_by(|a, b| b.score.total_cmp(&a.score));
    found.truncate(most);
    fusion_cortex_engram::shared::Recall {
        ranking: format!("words, {} here", scorer.id()),
        facts: found,
    }
}

/// Runs `cortex measure recall`.
///
/// # Errors
///
/// [`Failure`] where the set does not read, there is no sign-in, or the
/// service refuses.
#[expect(
    clippy::too_many_arguments,
    reason = "the command's own options, passed through"
)]
pub async fn run_recall(
    set: &Path,
    most: usize,
    held: bool,
    locally: Option<&str>,
    shared: &Shared,
    read: &[Scope],
    json: bool,
    paint: Paint,
) -> Outcome<Code> {
    let scorer: Option<&dyn fusion_cortex_recall::Scorer> = match locally {
        None => None,
        Some("overlap/2") => Some(&fusion_cortex_recall::Overlap),
        Some("overlap/4") => Some(&fusion_cortex_recall::Stemmed),
        Some(_) => {
            return Err(Failure::input(
                "no such ranking",
                "rank locally by overlap/2 or overlap/4",
            ))
        }
    };
    let questions: Questions = read_set(set)?;
    phrases_hold_words(
        set,
        questions.questions.iter().filter_map(|question| {
            question
                .answer
                .as_deref()
                .map(|answer| (question.id.as_str(), answer))
        }),
    )?;
    let here = match scorer {
        Some(_) => {
            let facts = every_fact(shared).await?;
            let contested: std::collections::HashSet<_> =
                facts.iter().filter_map(|fact| fact.contests).collect();
            Some((facts, contested))
        }
        None => None,
    };
    let mut reports = Vec::with_capacity(questions.questions.len());
    for question in &questions.questions {
        let found = match (scorer, &here) {
            (Some(scorer), Some((facts, contested))) => recall::report_of(
                &question.question,
                &ranked_here(
                    facts,
                    contested,
                    &question.question,
                    scorer,
                    read,
                    most.clamp(1, 50),
                ),
                read,
                false,
            ),
            _ => recalled(shared, &question.question, read, most).await?,
        };
        reports.push(if held { with_held(found) } else { found });
    }
    let report = recall_report(&questions.questions, &reports, most.clamp(1, 50), held);
    crate::emit(&report, json, |report| render_recall(report, paint));
    Ok(Code::Ok)
}
