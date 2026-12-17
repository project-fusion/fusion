//! Contest detection: the check that finds where a fact contradicts an
//! earlier one in its scope, so both are not read as true.
//!
//! Consolidation shows its model the known facts and asks which one a new
//! fact contradicts, but two facts drawn in one batch are never compared, and
//! the question rides along with extraction. [`check`] asks it on its own,
//! for facts already written: each fact against the earlier current facts of
//! its scope, held facts included, whatever pass drew them.
//!
//! **A shortlist first, then the model.** A fact is compared only with the
//! [`Options::shortlist`] earlier facts of its scope that share the most
//! words with it, and the model is shown those alone. A fact that shares
//! fewer than two words with every earlier one is not sent. A reply naming a
//! pair outside the shortlist is set aside, so the model cannot tie two facts
//! it was not shown together.
//!
//! **Earlier, in the order the facts were written.** `current` comes in that
//! order, and a fact is compared only with the facts before it, so a pair is
//! found once, from the later fact. A fact's own update time moves when a
//! person confirms it, so it is not used.
//!
//! **One call reads one kind of fact.** A caller that lets a pair replace one
//! fact with another passes one person's facts alone in `facts` and
//! `current`, so no source's words are in the prompt that decides it.
//!
//! **It finds and writes nothing.** [`check`] returns each pair it found and
//! the trace nodes of its calls; the caller decides what a pair does, and
//! appends the nodes. A batch whose call failed is reported in
//! [`Checked::failed`], so its facts are checked again.

use std::{
    collections::{HashMap, HashSet},
    fmt::Write as _,
};

use fusion_cortex_core::{provider::Provider, Error, Id, Result};
use fusion_cortex_extract::{extract, JsonSchema, Prompt, Schema};
use fusion_cortex_trace::Node;
use serde::Deserialize;

use crate::Fact;

/// The name and version every output of the check records.
pub const PROMPT_VERSION: &str = "contest/v1";

/// The instruction the check gives the model.
const INSTRUCTION: &str = "You keep a memory of facts and find the ones that cannot \
both be true. Each numbered fact below is followed by earlier facts, lettered. For each \
numbered fact, name an earlier fact it contradicts: one that cannot be true at the same \
time, such as a different answer to the same question, a status that changed (signed and \
not signed, open and closed), or a rule and a decision that breaks it. Facts that add \
detail, name a different thing, or could both hold are not contradictions. Name at most \
one earlier fact for each numbered fact, and leave a fact out where it contradicts none. \
Reply with an empty list where no fact contradicts an earlier one.";

/// What the model replies with.
#[derive(Clone, Debug, Deserialize, JsonSchema, PartialEq)]
pub struct Contradictions {
    pub contradictions: Vec<Contradiction>,
}

/// One pair, as the model names it.
#[derive(Clone, Debug, Deserialize, JsonSchema, PartialEq)]
pub struct Contradiction {
    /// The number of the fact that contradicts an earlier one.
    pub fact: u32,
    /// The letter of the earlier fact it contradicts, under that number.
    pub earlier: String,
}

/// How much one check asks of the model.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Options {
    /// The most facts one call checks.
    pub batch: usize,
    /// The most earlier facts each fact is compared with.
    pub shortlist: usize,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            batch: 10,
            shortlist: 6,
        }
    }
}

/// A fact that contradicts an earlier one.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Found {
    /// The later fact.
    pub fact: Id,
    /// The earlier fact it contradicts.
    pub earlier: Id,
}

/// What a check did.
#[derive(Debug, Default)]
pub struct Checked {
    /// The facts it compared, whether or not it found a pair for them.
    pub checked: Vec<Id>,
    /// Each pair it found.
    pub found: Vec<Found>,
    /// The facts of a batch whose call failed, to check again.
    pub failed: Vec<Id>,
    /// Why each failed call failed, as the extraction says it, one line for
    /// each call.
    pub errors: Vec<String>,
    /// How many calls it made to the model.
    pub calls: usize,
    /// Every trace node its calls wrote, for the caller to append.
    pub nodes: Vec<Node>,
}

/// The prompt the check sends.
#[must_use]
pub fn prompt() -> Prompt {
    Prompt {
        text: INSTRUCTION.to_owned(),
        version: PROMPT_VERSION.to_owned(),
    }
}

/// Words too common to tie two facts together.
const COMMON: &[&str] = &[
    "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has", "have", "in", "is",
    "it", "its", "not", "of", "on", "or", "that", "the", "their", "this", "to", "was", "were",
    "will", "with", "yet",
];

/// A fact's words, lowercase, with common words left out.
fn words(text: &str) -> HashSet<String> {
    text.split(|letter: char| !letter.is_alphanumeric() && letter != '#' && letter != '.')
        .map(|word| word.trim_matches('.').to_lowercase())
        .filter(|word| word.len() > 1 && !COMMON.contains(&word.as_str()))
        .collect()
}

/// The earlier facts of `fact`'s scope that share the most words with it, at
/// most `most`, most shared first. `current` is every current fact, in the
/// order they were written; a fact not in it has nothing earlier.
fn shortlist<'a>(fact: &Fact, current: &'a [Fact], most: usize) -> Vec<&'a Fact> {
    let Some(at) = current.iter().position(|other| other.id == fact.id) else {
        return Vec::new();
    };
    let mine = words(&fact.content);
    let mut scored: Vec<(usize, &Fact)> = current[..at]
        .iter()
        .filter(|other| other.scope == fact.scope)
        .map(|other| (words(&other.content).intersection(&mine).count(), other))
        .filter(|(shared, _)| *shared > 1)
        .collect();
    scored.sort_by_key(|(shared, _)| std::cmp::Reverse(*shared));
    scored
        .into_iter()
        .take(most)
        .map(|(_, other)| other)
        .collect()
}

/// Whether [`check`] would ask the model about any fact in `facts`: one that
/// shares words with an earlier fact of its scope. A caller that pays for
/// calls asks this first, and reserves nothing where it says no.
#[must_use]
pub fn asks(facts: &[Fact], current: &[Fact], options: &Options) -> bool {
    facts
        .iter()
        .any(|fact| !shortlist(fact, current, options.shortlist.min(26)).is_empty())
}

/// The letter for the `index`th earlier fact: a, b, c.
fn letter(index: usize) -> String {
    char::from_u32(u32::from(b'a') + u32::try_from(index % 26).unwrap_or(0))
        .map_or_else(String::new, String::from)
}

/// Finds where each fact in `facts` contradicts an earlier current fact of
/// its scope, among `current`, the current facts held and placed alike, in
/// the order they were written.
///
/// # Errors
///
/// [`Error::InvalidOutput`] where the reply's schema cannot be built. A
/// failed call is no error: its facts are in [`Checked::failed`].
pub async fn check(
    provider: &dyn Provider,
    facts: &[Fact],
    current: &[Fact],
    options: &Options,
) -> Result<Checked> {
    let schema = Schema::of::<Contradictions>("contradictions")
        .map_err(|error| Error::InvalidOutput(error.to_string()))?;
    let prompt = prompt();
    let mut done = Checked::default();
    let lists: Vec<(&Fact, Vec<&Fact>)> = facts
        .iter()
        .map(|fact| (fact, shortlist(fact, current, options.shortlist.min(26))))
        .collect();
    // A fact that shares nothing with an earlier one has nothing to contest.
    let (asked, alone): (Vec<_>, Vec<_>) = lists
        .into_iter()
        .partition(|(_, earlier)| !earlier.is_empty());
    done.checked.extend(alone.iter().map(|(fact, _)| fact.id));
    for batch in asked.chunks(options.batch.max(1)) {
        let mut input = String::new();
        let mut pairs: HashMap<(u32, String), Found> = HashMap::new();
        for (number, (fact, earlier)) in (1u32..).zip(batch) {
            let _ = writeln!(input, "{number}. {}", fact.content);
            for (index, other) in earlier.iter().enumerate() {
                let mark = letter(index);
                let _ = writeln!(input, "   {mark}. {}", other.content);
                pairs.insert(
                    (number, mark),
                    Found {
                        fact: fact.id,
                        earlier: other.id,
                    },
                );
            }
        }
        let ids: Vec<Id> = batch.iter().map(|(fact, _)| fact.id).collect();
        let parents: Vec<Id> = batch.iter().filter_map(|(fact, _)| fact.node).collect();
        done.calls += 1;
        match extract::<Contradictions>(provider, &prompt, &schema, &input, &parents).await {
            Ok(extraction) => {
                done.nodes.extend(extraction.nodes);
                let mut named = HashSet::new();
                for said in extraction.value.contradictions {
                    let key = (said.fact, said.earlier.trim().to_lowercase());
                    // A pair outside a fact's own list is set aside, and a
                    // fact contests one earlier fact at most.
                    if let Some(found) = pairs.get(&key) {
                        if named.insert(found.fact) {
                            done.found.push(*found);
                        }
                    }
                }
                done.checked.extend(ids);
            }
            Err(error) => {
                done.nodes.extend(error.nodes().iter().cloned());
                done.errors.push(error.to_string());
                done.failed.extend(ids);
            }
        }
    }
    Ok(done)
}

#[cfg(test)]
mod tests {
    use chrono::{Duration, Utc};
    use fusion_cortex_core::provider::{Block, Response, Scripted, Stop, Usage};

    use super::*;
    use crate::Scope;

    fn reply(text: &str) -> Response {
        Response {
            content: vec![Block::text(text)],
            id: None,
            model: "scripted/1".into(),
            stop: Stop::EndTurn,
            usage: Usage::default(),
        }
    }

    fn fact(text: &str, scope: Scope, minutes: i64) -> Fact {
        let mut fact = Fact::new(text, vec![Id::new()], 0.9).within(scope);
        fact.updated_at = Utc::now() - Duration::minutes(100 - minutes);
        fact
    }

    #[tokio::test]
    async fn a_fact_is_checked_against_earlier_facts_of_its_scope_that_share_its_words() {
        let signed = fact(
            "Fly.io's data processing addendum is signed.",
            Scope::Organization,
            1,
        );
        let other = fact(
            "Helix ships its tokens under new names.",
            Scope::Organization,
            2,
        );
        let elsewhere = fact(
            "Fly.io's data processing addendum is signed.",
            Scope::Project("helix".into()),
            3,
        );
        let unsigned = fact(
            "Fly.io's data processing addendum is not signed yet.",
            Scope::Organization,
            4,
        );
        let current = vec![signed.clone(), other, elsewhere, unsigned.clone()];
        let provider = Scripted::new(
            "scripted/1",
            vec![Ok(reply(
                r#"{"contradictions": [{"fact": 1, "earlier": "a"}, {"fact": 1, "earlier": "b"}]}"#,
            ))],
        );
        let done = check(
            &provider,
            std::slice::from_ref(&unsigned),
            &current,
            &Options::default(),
        )
        .await
        .unwrap();
        assert_eq!(
            done.found,
            vec![Found {
                fact: unsigned.id,
                earlier: signed.id
            }],
            "one earlier fact of its own scope, and a letter it was not shown is set aside"
        );
        assert_eq!((done.calls, done.checked.len()), (1, 1));
    }

    #[tokio::test]
    async fn a_fact_with_nothing_earlier_in_common_is_checked_without_a_call() {
        let first = fact("Fly.io's addendum is signed.", Scope::Organization, 1);
        let later = fact(
            "Helix ships its tokens under new names.",
            Scope::Organization,
            2,
        );
        let provider = Scripted::new("scripted/1", vec![]);
        let both = [first, later];
        let done = check(&provider, &both, &both, &Options::default())
            .await
            .unwrap();
        assert_eq!(done.calls, 0);
        assert_eq!(done.found, Vec::<Found>::new());
        assert_eq!(done.checked.len(), 2);
    }

    #[tokio::test]
    async fn a_later_fact_is_compared_with_earlier_ones_and_never_the_other_way() {
        let signed = fact(
            "Fly.io's data processing addendum is signed.",
            Scope::Organization,
            1,
        );
        let unsigned = fact(
            "Fly.io's data processing addendum is not signed yet.",
            Scope::Organization,
            2,
        );
        let provider = Scripted::new("scripted/1", vec![]);
        let both = [signed, unsigned];
        let done = check(&provider, &both[..1], &both, &Options::default())
            .await
            .unwrap();
        assert_eq!(done.calls, 0, "the earlier fact has nothing before it");
    }

    #[tokio::test]
    async fn a_failed_call_leaves_its_facts_to_check_again() {
        let signed = fact("Fly.io's addendum is signed.", Scope::Organization, 1);
        let unsigned = fact(
            "Fly.io's addendum is not signed yet.",
            Scope::Organization,
            2,
        );
        let provider = Scripted::new("scripted/1", vec![Ok(reply("not json"))]);
        let done = check(
            &provider,
            std::slice::from_ref(&unsigned),
            &[signed, unsigned.clone()][..],
            &Options::default(),
        )
        .await
        .unwrap();
        assert_eq!(done.failed, vec![unsigned.id]);
        assert_eq!(done.checked, Vec::<Id>::new());
    }
}
