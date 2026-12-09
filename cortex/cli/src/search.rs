//! `cortex context --search`: the notes and decision paragraphs that hold
//! every word asked for, in the scopes read.
//!
//! **A search reads every record.** The notes come from Hartley's backlog and
//! the paragraphs from the decision logs, each read in full and matched in
//! Rust: 5,000 notes holding 16 MB of text take 0.2 seconds with the debug
//! build (December 9, 2026). A backlog that grows past a full read moves to
//! Trace's trigram index.

/// What a search asks for: its words, each folded to lowercase.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Query {
    words: Vec<String>,
}

/// The most characters of a line an excerpt shows.
const LINE: usize = 240;

/// The most lines an excerpt shows.
const LINES: usize = 3;

impl Query {
    /// The words of `text`, split at whitespace. `None` where it has none.
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        let words: Vec<String> = text.split_whitespace().map(str::to_lowercase).collect();
        (!words.is_empty()).then_some(Self { words })
    }

    /// The words, as the search was read.
    #[must_use]
    pub fn text(&self) -> String {
        self.words.join(" ")
    }

    /// Whether `text` holds every word, in any case, anywhere: inside a
    /// longer word too, so `postgres` finds `CORTEX_POSTGRES_URL`.
    #[must_use]
    pub fn matches(&self, text: &str) -> bool {
        let text = text.to_lowercase();
        self.words.iter().all(|word| text.contains(word.as_str()))
    }

    /// The lines of `text` that hold one of the words, at most three, each
    /// trimmed and cut to 240 characters.
    #[must_use]
    pub fn excerpt(&self, text: &str) -> Vec<String> {
        text.lines()
            .filter(|line| {
                let line = line.to_lowercase();
                self.words.iter().any(|word| line.contains(word.as_str()))
            })
            .take(LINES)
            .map(|line| {
                let line = line.trim();
                if line.chars().count() > LINE {
                    let cut: String = line.chars().take(LINE).collect();
                    format!("{}…", cut.trim_end())
                } else {
                    line.to_owned()
                }
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_word_must_appear_in_any_case_and_inside_longer_words() {
        let query = Query::parse("  Postgres   CI ").unwrap();
        assert_eq!(query.text(), "postgres ci");
        assert!(query.matches("Set CORTEX_POSTGRES_URL in CI."));
        assert!(query.matches("ci first\nthen postgres"));
        assert!(!query.matches("Postgres alone"));
        assert!(Query::parse(" \t\n").is_none());
        let unicode = Query::parse("ÉCOLE").unwrap();
        assert!(unicode.matches("une école"));
    }

    #[test]
    fn an_excerpt_is_the_lines_that_hold_a_word() {
        let query = Query::parse("baseline").unwrap();
        let body = "## State\nRunner merged, baseline next.\n## Next\nRun the Baseline.\nb\nbaseline 3\nbaseline 4";
        assert_eq!(
            query.excerpt(body),
            [
                "Runner merged, baseline next.",
                "Run the Baseline.",
                "baseline 3"
            ]
        );
        let long = format!("baseline {}", "x".repeat(300));
        let cut = &query.excerpt(&long)[0];
        assert_eq!(cut.chars().count(), LINE + 1);
        assert!(cut.ends_with('…'));
    }
}
