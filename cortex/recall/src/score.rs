//! How well a fact meets a question: by words, by stems, by meaning, or by a mean of them.

use fusion_cortex_core::{
    embed::{Embedder, Embedding, Purpose},
    Result,
};
use fusion_cortex_engram::Fact;

/// Ranks facts by how well each answers a query.
pub trait Scorer: Send + Sync {
    /// The scorer's pinned, versioned name, which a context records. A
    /// scorer that reads vectors names their model in it.
    fn id(&self) -> &str;

    /// How well `fact` answers `query`, from 0 to 1.
    fn score(&self, query: &str, fact: &Fact) -> f32;

    /// Why `fact` scored as it did, for the reason a context records: the
    /// scorer's id and the score, and for a combination, each part.
    fn explain(&self, query: &str, fact: &Fact) -> String {
        format!("{} {:.2}", self.id(), self.score(query, fact))
    }
}

/// Scores a fact by the share of its words the query holds, ignoring case,
/// words of fewer than three letters, and common words such as `the`, `with`,
/// and `which`.
#[derive(Clone, Copy, Debug, Default)]
pub struct Overlap;

const COMMON: &[&str] = &[
    "about", "after", "again", "all", "also", "and", "any", "are", "because", "been", "before",
    "being", "between", "both", "but", "can", "could", "did", "does", "during", "each", "every",
    "few", "for", "from", "had", "has", "have", "her", "here", "him", "his", "how", "into", "its",
    "just", "may", "might", "more", "most", "much", "must", "nor", "not", "now", "off", "only",
    "onto", "other", "our", "out", "over", "own", "same", "shall", "she", "should", "some", "such",
    "than", "that", "the", "their", "them", "then", "there", "these", "they", "this", "those",
    "through", "too", "under", "upon", "very", "was", "were", "what", "when", "where", "which",
    "while", "who", "whom", "whose", "why", "will", "with", "within", "without", "would", "yet",
    "you", "your",
];

/// The words [`Overlap`] scores by: letters and digits of three or more,
/// in lower case, with the common words left out. A shared store's word
/// search reads the same words, so it finds the facts [`Overlap`] would
/// score above zero.
///
/// ```
/// let words = fusion_cortex_recall::words("Why did the Fly.io addendum stall?");
/// assert!(words.contains("addendum") && words.contains("fly"));
/// assert!(!words.contains("why") && !words.contains("io"), "common, and short");
/// ```
#[must_use]
pub fn words(text: &str) -> std::collections::HashSet<String> {
    each_word(text).collect()
}

/// Each word of `text` that [`words`] counts, in the text's order.
fn each_word(text: &str) -> impl Iterator<Item = String> + '_ {
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|word| word.chars().count() >= 3)
        .map(str::to_lowercase)
        .filter(|word| !COMMON.contains(&word.as_str()))
}

impl Scorer for Overlap {
    // A literal satisfies the trait's `&str`, which a scorer naming its
    // model needs, and that trips the lint.
    #[allow(clippy::unnecessary_literal_bound)]
    fn id(&self) -> &str {
        "overlap/2"
    }

    fn score(&self, query: &str, fact: &Fact) -> f32 {
        let asked = words(query);
        let said = words(&fact.content);
        if said.is_empty() {
            return 0.0;
        }
        #[expect(
            clippy::cast_precision_loss,
            reason = "two word counts, far below where a float loses a unit"
        )]
        let share = said.intersection(&asked).count() as f32 / said.len() as f32;
        share
    }
}

/// A word's stem, as [`Stemmed`] compares words. Each rule takes letters
/// off the end, so a stem is always a prefix of each word it comes from,
/// which lets a word search find the words by the stem:
///
/// - `ing` or `ed` comes off where a vowel stays and four letters do (or
///   three, after a doubled letter made single): `running` and `skipped`
///   are `run` and `skip`, while `string`, `speed` and `embed` stay;
/// - `es` comes off after `s`, `x`, `z`, `ch` or `sh`, and `ies` is `i`:
///   `branches` is `branch`, and `policies` is `polic`;
/// - a plural `s` comes off, but not `ss`;
/// - then a final `e` or `y` comes off where four letters stay, so `merge`
///   and `merged` are both `merg`, and `policy` is `polic`.
///
/// ```
/// use fusion_cortex_recall::stem;
/// for (word, stemmed) in [
///     ("running", "run"), ("runs", "run"), ("requests", "request"),
///     ("skipped", "skip"), ("merge", "merg"), ("merged", "merg"),
///     ("release", "releas"), ("released", "releas"), ("policy", "polic"),
///     ("policies", "polic"), ("branches", "branch"), ("branch", "branch"),
///     ("string", "string"), ("strings", "string"), ("speed", "speed"),
///     ("embed", "embed"), ("class", "class"), ("bed", "bed"),
/// ] {
///     assert_eq!(stem(word), stemmed, "{word}");
/// }
/// ```
#[must_use]
pub fn stem(word: &str) -> String {
    let word = word.to_lowercase();
    let vowel = |text: &str| text.chars().any(|c| "aeiouy".contains(c));
    let undouble = |rest: &str| -> Option<String> {
        let mut last = rest.chars().rev();
        match (last.next(), last.next()) {
            (Some(a), Some(b)) if a == b && !"aeiouls".contains(a) => {
                let mut single = rest.to_owned();
                single.pop();
                Some(single)
            }
            _ => None,
        }
    };
    let mut stemmed = word.clone();
    for suffix in ["ing", "ed"] {
        if let Some(rest) = word.strip_suffix(suffix) {
            if !vowel(rest) || (suffix == "ed" && rest.ends_with('e')) {
                break;
            }
            if let Some(single) = undouble(rest).filter(|single| single.chars().count() >= 3) {
                stemmed = single;
            } else if rest.chars().count() >= 4 {
                rest.clone_into(&mut stemmed);
            }
            break;
        }
    }
    if stemmed == word {
        if let Some(rest) = word
            .strip_suffix("ies")
            .filter(|rest| rest.chars().count() >= 3)
        {
            stemmed = format!("{rest}i");
        } else if let Some(rest) = word.strip_suffix("es").filter(|rest| {
            rest.chars().count() >= 3
                && ["s", "x", "z", "ch", "sh"]
                    .iter()
                    .any(|end| rest.ends_with(end))
        }) {
            rest.clone_into(&mut stemmed);
        } else if let Some(rest) = word
            .strip_suffix('s')
            .filter(|rest| !rest.ends_with('s') && rest.chars().count() >= 3)
        {
            rest.clone_into(&mut stemmed);
        }
    }
    if stemmed.chars().count() >= 5
        && (stemmed.ends_with('e') || stemmed.ends_with('y') || stemmed.ends_with('i'))
    {
        stemmed.pop();
    }
    stemmed
}

/// The stems of a text's words, as [`words`] finds them.
#[must_use]
pub fn stems(text: &str) -> std::collections::HashSet<String> {
    each_word(text).map(|word| stem(&word)).collect()
}

/// At most `most` of a text's [`stems`], each once and in the text's order,
/// so the same text always gives the same ones. Of a longer text, half are
/// its first and half its last: a question typed around a pasted text comes
/// before it or after it.
///
/// ```
/// let text = "Deploys and deploys of the site stall in Dublin";
/// let sought = fusion_cortex_recall::sought_stems(text, 2);
/// assert_eq!(sought, ["deplo", "dublin"]);
/// ```
#[must_use]
pub fn sought_stems(text: &str, most: usize) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    let mut all: Vec<String> = each_word(text)
        .map(|word| stem(&word))
        .filter(|stem| seen.insert(stem.clone()))
        .collect();
    if all.len() > most {
        let last = most / 2;
        all.drain(most - last..all.len() - last);
    }
    all
}

/// Scores a fact by how well its words and the question's meet: the
/// harmonic mean of the share of the fact's stems the question holds and
/// the share of the question's stems the fact holds (the Dice coefficient,
/// twice the stems they share over both counts), each word cut to its
/// [`stem`]. **A question counts as at most [`COUNTED`] stems**, so what a
/// person types around a question does not push the fact that answers it
/// down to nothing. A long fact that answers every word of a short question scores
/// above a short fact that shares only a few of them, which the share of
/// the fact's words alone ([`Overlap`]) ranked the other way.
///
/// ```
/// use fusion_cortex_engram::Fact;
/// use fusion_cortex_recall::{Overlap, Scorer, Stemmed};
/// let question = "Does verify run on every products pull request?";
/// let answer = Fact::new("The constraint requires that verify keeps running on every products pull request, with no paths filter that skips it, before loop/verify becomes a required check.", vec![], 0.8);
/// let nearby = Fact::new("A Helix bump pull request that carries a label gets a preview deployment in the products repository.", vec![], 0.8);
/// assert!(Overlap.score(question, &answer) < Overlap.score(question, &nearby));
/// assert!(Stemmed.score(question, &answer) > Stemmed.score(question, &nearby));
/// ```
#[derive(Clone, Copy, Debug, Default)]
pub struct Stemmed;

/// The most stems a question counts as in a [`Stemmed`] score, which is from
/// zero to one.
///
/// Measured December 24, 2026, on 72 made-up questions of about 5, 15, 30,
/// and 60 different words over 40 facts (`cortex/cli/tests/sets/words.json`),
/// with a floor of 0.3. Counting every stem found 12, 8, 0, and 0 of 12
/// answers. Counting at most 10 found 12, 10, 10, and 10, with 0.1, 0.1,
/// 0.6, and 1.6 other facts a question. At most 8 found no more, with more
/// other facts, and at most 12 found 9 from 15 words on. A larger memory
/// gives a long question more other facts: two stems in common place a fact
/// of three.
pub const COUNTED: usize = 10;

impl Scorer for Stemmed {
    #[allow(clippy::unnecessary_literal_bound)]
    fn id(&self) -> &str {
        "overlap/4"
    }

    fn score(&self, query: &str, fact: &Fact) -> f32 {
        let asked = stems(query);
        let said = stems(&fact.content);
        if said.is_empty() || asked.is_empty() {
            return 0.0;
        }
        #[expect(
            clippy::cast_precision_loss,
            reason = "word counts, far below where a float loses a unit"
        )]
        let (shared, said, asked) = (
            said.intersection(&asked).count() as f32,
            said.len() as f32,
            asked.len().min(COUNTED) as f32,
        );
        (2.0 * shared / (said + asked)).min(1.0)
    }
}

/// Scores a fact by the cosine similarity of its embedding to the question's,
/// below zero counted as zero.
///
/// **Only a fact embedded by the question's model, at its length, scores.**
/// One with no embedding, or another model's, scores zero, so a change of
/// model loses the vector's share until Engram's backfill embeds the facts
/// again, and never compares two spaces. Its id names the model, as in
/// `vector/1 ollama/nomic-embed-text`.
///
/// ```
/// # use fusion_cortex_core::embed::{Embedder, Purpose, Scripted};
/// # use fusion_cortex_engram::{Fact, Scope};
/// # use fusion_cortex_recall::{relevant, Overlap, Scorer, Selection, Vector, Weighted};
/// # #[tokio::main]
/// # async fn main() {
/// let embedder = Scripted::new("scripted/1", 2)
///     .with("Dana owns the release notes", vec![0.9, 0.1])
///     .with("each version changed what the docs site looks like", vec![0.1, 0.9])
///     .with("who writes up what changed in each version?", vec![0.8, 0.3]);
/// let mut facts = vec![
///     Fact::new("Dana owns the release notes", vec![], 0.8),
///     Fact::new("each version changed what the docs site looks like", vec![], 0.8),
/// ];
/// for fact in &mut facts {
///     fact.embedding = Some(embedder.embed_one(&fact.content, Purpose::Document).await.unwrap());
/// }
/// let question = "who writes up what changed in each version?";
///
/// let vector = Vector::of(&embedder, question).await.unwrap();
/// let both = Weighted::new(vec![(&Overlap, 0.3), (&vector, 0.7)]);
/// let placed = relevant(&facts, &[Scope::Personal], question, &both, Selection::top(1), |_| 0.0);
///
/// assert_eq!(placed[0].0.content, "Dana owns the release notes");
/// let by_words = relevant(&facts, &[Scope::Personal], question, &Overlap, Selection::top(1), |_| 0.0);
/// assert_eq!(by_words[0].0.content, "each version changed what the docs site looks like");
/// # }
/// ```
#[derive(Clone, Debug, PartialEq)]
pub struct Vector {
    id: String,
    query: Embedding,
}

impl Vector {
    /// The scorer for a question already embedded.
    #[must_use]
    pub fn new(query: Embedding) -> Self {
        Self {
            id: format!("vector/1 {}", query.model),
            query,
        }
    }

    /// Embeds `question` as a query and returns its scorer.
    ///
    /// # Errors
    ///
    /// Anything [`Embedder::embed`] returns.
    pub async fn of(embedder: &dyn Embedder, question: &str) -> Result<Self> {
        Ok(Self::new(
            embedder.embed_one(question, Purpose::Query).await?,
        ))
    }

    /// The question's embedding, which a store's `nearest` takes to find the
    /// candidates in a large memory.
    #[must_use]
    pub fn query(&self) -> &Embedding {
        &self.query
    }
}

impl Scorer for Vector {
    fn id(&self) -> &str {
        &self.id
    }

    fn score(&self, _query: &str, fact: &Fact) -> f32 {
        fact.embedding
            .as_ref()
            .and_then(|embedding| self.query.cosine(embedding))
            .map_or(0.0, |cosine| cosine.max(0.0))
    }
}

/// Scores a fact by several scorers, each by its weight: the weighted mean of
/// their scores. A weight below zero, or not a number, counts as zero.
#[derive(Clone)]
pub struct Weighted<'a> {
    id: String,
    parts: Vec<(&'a dyn Scorer, f32)>,
}

impl std::fmt::Debug for Weighted<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Weighted")
            .field("id", &self.id)
            .finish_non_exhaustive()
    }
}

impl<'a> Weighted<'a> {
    /// The scorers and their weights. The id names each, as in
    /// `weighted/1 (overlap/2 0.30, vector/1 ollama/nomic-embed-text 0.70)`.
    #[must_use]
    pub fn new(parts: Vec<(&'a dyn Scorer, f32)>) -> Self {
        let parts: Vec<(&dyn Scorer, f32)> = parts
            .into_iter()
            .map(|(scorer, weight)| (scorer, if weight > 0.0 { weight } else { 0.0 }))
            .collect();
        let named: Vec<String> = parts
            .iter()
            .map(|(scorer, weight)| format!("{} {weight:.2}", scorer.id()))
            .collect();
        Self {
            id: format!("weighted/1 ({})", named.join(", ")),
            parts,
        }
    }
}

impl Scorer for Weighted<'_> {
    fn id(&self) -> &str {
        &self.id
    }

    fn score(&self, query: &str, fact: &Fact) -> f32 {
        let total: f32 = self.parts.iter().map(|(_, weight)| weight).sum();
        if total <= 0.0 {
            return 0.0;
        }
        self.parts
            .iter()
            .map(|(scorer, weight)| scorer.score(query, fact) * weight)
            .sum::<f32>()
            / total
    }

    fn explain(&self, query: &str, fact: &Fact) -> String {
        let parts: Vec<String> = self
            .parts
            .iter()
            .map(|(scorer, weight)| format!("{} weighed {weight:.2}", scorer.explain(query, fact)))
            .collect();
        format!(
            "weighted/1 {:.2}: {}",
            self.score(query, fact),
            parts.join(", ")
        )
    }
}
