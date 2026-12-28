//! The facts nearest a question, by meaning or by words.

use fusion_cortex_core::{Error, Id};
use fusion_cortex_engram::{store::Store, Fact, Scope};
use fusion_cortex_recall::{Scorer, Stemmed};
use hyper::StatusCode;
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;

use super::{
    bad,
    json::{cites, fact_json, quoted, standing, with_source},
    stored, Answered, On, GRAPH_SCOPES,
};
use crate::{
    http::{answer, Server},
    settings, sources, Refusal,
};

impl Server {
    /// `POST nearest` with `{"question": …, "scopes": [...], "most": n}`:
    /// the facts nearest a question that nothing replaced, in the scopes named (the
    /// organization's alone where none are). Held facts come labeled, for
    /// the client's recall to hold. The question is neither logged nor kept.
    ///
    /// **It ranks by meaning where the organization pinned an embedding
    /// model, and by words where it pinned none**, as `ranking` says: the
    /// facts that hold the question's words, through the word index, scored
    /// by Recall's [`Stemmed`], so the read stays flat as memory grows.
    /// It also ranks by words where the embedding model does not answer: a
    /// model that is away is no reason to answer nothing.
    ///
    /// **Each fact carries its `status`**: `contested`, with the facts on the
    /// other side of its open contests in `contests`; `unchecked`, where the
    /// worker has not checked it for a contest, or parked its check; or
    /// `current`. An agent uses only a `current` fact. **Every read is logged**, with who
    /// asked and which facts it returned, and a read the log cannot record
    /// is refused.
    pub(super) async fn nearest(&self, on: &On<'_>) -> Answered {
        #[derive(Deserialize)]
        struct Asked {
            question: String,
            #[serde(default)]
            scopes: Vec<Scope>,
            most: Option<usize>,
        }
        let asked: Asked =
            serde_json::from_slice(on.request.body()).map_err(|_| bad("Ask a question."))?;
        if asked.question.trim().is_empty() || asked.question.chars().count() > 2_000 {
            return Err(bad("A question is 1 to 2000 characters."));
        }
        let scopes = if asked.scopes.is_empty() {
            vec![Scope::Organization]
        } else {
            asked.scopes
        };
        if scopes
            .iter()
            .any(|scope| !matches!(scope, Scope::Organization | Scope::Project(_)))
        {
            return Err(bad(
                "Shared memory holds organization and project scopes only.",
            ));
        }
        if scopes.len() > GRAPH_SCOPES {
            return Err(bad(format!(
                "Name at most {GRAPH_SCOPES} scopes at a time."
            )));
        }
        self.each_account()
            .asks(on.caller.organization, &on.caller.account)?;
        let most = asked.most.unwrap_or(10).clamp(1, 50);
        let settings = self
            .authorizer()
            .organization(on.caller.organization)
            .await?;
        let embedder = self.models().and_then(|models| models.embedder(&settings));
        let query = match embedder {
            Some(embedder) => embedded(embedder.as_ref(), &asked.question).await?,
            None => None,
        };
        let (found, ranking) = match query {
            Some(query) => {
                let found = on
                    .store
                    .nearest(&query, &scopes, most)
                    .await
                    .map_err(stored)?;
                (found, "meaning")
            }
            None => (by_words(on, &asked.question, &scopes, most).await?, "words"),
        };
        let ids: Vec<Id> = found.iter().map(|(fact, _)| fact.id).collect();
        let contests = on.store.contests_of(&ids).await.map_err(stored)?;
        let checked =
            crate::contests::checked(&on.held, &ids.iter().map(|id| id.0).collect::<Vec<_>>())
                .await?;
        let sources = quoted(on, &ids).await?;
        let episodes: Vec<Uuid> = found
            .iter()
            .flat_map(|(fact, _)| fact.derived_from.iter().map(|episode| episode.0))
            .collect();
        let origins = sources::origins(&on.held, &episodes).await?;
        let returned: Vec<Uuid> = ids.iter().map(|id| id.0).collect();
        crate::reads::log(&on.held, on.caller, "nearest", &returned).await?;
        // A project's held fact its organization lets agents read, labeled,
        // where an owner or admin turned that on (`crate::settings`).
        // A setting that cannot be read is off: the question is still answered.
        let unverified = settings::read(&on.held)
            .await
            .is_ok_and(|read| read.unverified_in_projects);
        let facts: Vec<Value> = found
            .iter()
            .map(|(fact, score)| {
                let against: Vec<Uuid> = contests
                    .get(&fact.id)
                    .map(|ids| ids.iter().map(|id| id.0).collect())
                    .unwrap_or_default();
                let mut shown = with_source(fact_json(fact), &sources);
                shown["unverified"] = json!(unverified && settings::readable_unverified(fact));
                json!({
                    "fact": shown,
                    "score": score,
                    "status": standing(fact, &against, &checked),
                    "contests": against,
                    "cites": cites(fact, &origins),
                })
            })
            .collect();
        Ok(answer(
            StatusCode::OK,
            json!({ "facts": facts, "ranking": ranking }),
        ))
    }
}

/// The most words of a question a recall by words looks for.
const WORDS: usize = 64;

/// `question`'s vector, or `None` where the embedding model does not answer,
/// for the caller to rank by words.
async fn embedded(
    embedder: &dyn fusion_cortex_core::embed::Embedder,
    question: &str,
) -> Result<Option<fusion_cortex_core::embed::Embedding>, Refusal> {
    match embedder
        .embed_one(question, fusion_cortex_core::embed::Purpose::Query)
        .await
    {
        Ok(query) => Ok(Some(query)),
        // The host that pays for the call refused it: the workspace's
        // balance, not the model.
        Err(Error::Exhausted(_)) => Err(Refusal::new(
            402,
            "out_of_ai",
            "The organization's AI usage cannot cover this question now.",
        )),
        // The error may quote the question, so the log carries its kind
        // alone: a refused key must not pass for a short outage.
        Err(error) => {
            crate::logged::line(&format!(
                "the embedding model did not answer a question, so it was ranked by words: {}",
                crate::logged::kind(&error)
            ));
            Ok(None)
        }
    }
}

/// The current facts in `scopes` whose words best meet `question`'s, at
/// most `most`, each with its [`Stemmed`] score: the harmonic mean of the
/// share of the fact's stems the question holds and the share of the
/// question's the fact holds. The word index finds the facts holding a word
/// that starts with one of the question's stems, and [`Stemmed`] ranks them,
/// so a question with no word Recall counts finds nothing.
///
/// **At most `MATCHED` facts are ranked, the rarest word's first**, so an
/// old fact that holds a rare word of the question is found in a large
/// memory. One that shares only common words may not be.
async fn by_words(
    on: &On<'_>,
    question: &str,
    scopes: &[Scope],
    most: usize,
) -> Result<Vec<(Fact, f32)>, Refusal> {
    // At most this many words are looked for: a question is short, and
    // each word is one more branch of the index's search.
    // A longer one gives its first and last, always the same ones.
    let words = fusion_cortex_recall::sought_stems(question, WORDS);
    // More than are wanted, since the index ranks by its own measure.
    let candidates = (most * 5).clamp(50, 250);
    let facts = on
        .store
        .by_stems(&words, scopes, candidates)
        .await
        .map_err(stored)?;
    let mut scored: Vec<(Fact, f32)> = facts
        .into_iter()
        .map(|fact| {
            let score = Stemmed.score(question, &fact);
            (fact, score)
        })
        .filter(|(_, score)| *score > 0.0)
        .collect();
    scored.sort_by(|a, b| b.1.total_cmp(&a.1));
    scored.truncate(most);
    Ok(scored)
}
