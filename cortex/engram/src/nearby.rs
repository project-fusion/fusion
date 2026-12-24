//! Choosing the facts nearest a text by the words they share, for a store
//! that holds more than a model is shown. It needs no embedder and no model,
//! so it works the same on every store.

use std::collections::{BTreeMap, BTreeSet};

/// Words too common to tie two texts together.
const COMMON: &[&str] = &[
    "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has", "have", "in", "is",
    "it", "its", "not", "of", "on", "or", "that", "the", "their", "this", "to", "was", "were",
    "will", "with", "yet",
];

/// The letters a word is matched on: its first five, so the forms of one
/// word match (migration and migrations, escalate and escalates).
const STEM: usize = 5;

/// A text's words, lowercase, each cut to its first [`STEM`] letters, with
/// common words left out.
pub(crate) fn words(text: &str) -> BTreeSet<String> {
    text.split(|letter: char| !letter.is_alphanumeric() && letter != '#' && letter != '.')
        .map(|word| word.trim_matches('.').to_lowercase())
        .filter(|word| word.len() > 1 && !COMMON.contains(&word.as_str()))
        .map(|word| word.chars().take(STEM).collect())
        .collect()
}

/// Where in `facts` the ones to show beside the texts `about` are, at most
/// `most`: all of them in their order where they fit, and otherwise the
/// nearest to each text in turn, so one long text does not crowd out the
/// rest. The places left go to the first of `facts`.
///
/// **A fact is near a text that holds most of its words**, each counting for
/// more the fewer facts hold it: a word most facts share says little.
pub(crate) fn nearby(facts: &[&str], about: &[&str], most: usize) -> Vec<usize> {
    if facts.len() <= most {
        return (0..facts.len()).collect();
    }
    let mut holding: BTreeMap<String, Vec<usize>> = BTreeMap::new();
    for (at, fact) in facts.iter().enumerate() {
        for word in words(fact) {
            holding.entry(word).or_default().push(at);
        }
    }
    let mut whole = vec![0.0; facts.len()];
    for held in holding.values() {
        for at in held {
            whole[*at] += weight(facts.len(), held.len());
        }
    }
    let ranked: Vec<Vec<usize>> = about
        .iter()
        .map(|text| {
            let mut shared: BTreeMap<usize, f64> = BTreeMap::new();
            for held in words(text).iter().filter_map(|word| holding.get(word)) {
                for at in held {
                    *shared.entry(*at).or_default() += weight(facts.len(), held.len());
                }
            }
            let mut near: Vec<(usize, f64)> = shared
                .into_iter()
                .map(|(at, shared)| (at, shared / whole[at].sqrt()))
                .collect();
            near.sort_by(|a, b| b.1.total_cmp(&a.1));
            near.into_iter().take(most).map(|(at, _)| at).collect()
        })
        .collect();
    let mut taken = BTreeSet::new();
    let turns = (0..most).flat_map(|turn| ranked.iter().filter_map(move |near| near.get(turn)));
    turns
        .copied()
        .chain(0..facts.len())
        .filter(|at| taken.insert(*at))
        .take(most)
        .collect()
}

/// How much a word counts that `held` of `all` facts hold.
#[expect(
    clippy::cast_precision_loss,
    reason = "a count of facts, far below what an f64 holds"
)]
fn weight(all: usize, held: usize) -> f64 {
    (1.0 + all as f64 / held as f64).ln()
}

#[cfg(test)]
mod tests {
    use super::nearby;

    const FACTS: [&str; 5] = [
        "The team meets on Monday.",
        "The team eats lunch at noon.",
        "The team ships from the Reno office.",
        "Invoices go out on Fridays.",
        "The staging database resets every night.",
    ];

    #[test]
    fn a_fact_said_again_is_shown_however_far_down_it_is() {
        let about = ["Reminder for the team: the staging database is reset at night."];
        assert_eq!(nearby(&FACTS, &about, 1), [4]);
    }

    #[test]
    fn each_text_is_shown_its_nearest_before_any_is_shown_a_second() {
        let long =
            "The team meets Monday, the team eats lunch at noon, and the team ships from Reno.";
        let shown = nearby(&FACTS, &[long, "An invoice went out."], 2);
        assert!(shown.contains(&3), "{shown:?}");
    }

    #[test]
    fn the_places_left_go_to_the_first_facts_and_none_is_shown_twice() {
        let about = ["Staging resets.", "The staging database."];
        assert_eq!(nearby(&FACTS, &about, 3), [4, 0, 1]);
        assert_eq!(nearby(&FACTS, &[], 2), [0, 1]);
        assert_eq!(nearby(&FACTS, &["会議は月曜日です。"], 2), [0, 1]);
    }

    #[test]
    fn facts_that_all_fit_keep_their_order() {
        assert_eq!(nearby(&FACTS, &["Staging resets."], 5), [0, 1, 2, 3, 4]);
        assert!(nearby(&FACTS, &["Staging resets."], 0).is_empty());
        assert!(nearby(&[], &["Staging resets."], 3).is_empty());
    }
}
