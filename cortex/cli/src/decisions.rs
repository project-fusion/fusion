//! Decision logs: Markdown files of decisions, read paragraph by paragraph,
//! and the paragraphs that name an item.
//!
//! A log is any Markdown file. Its `##` headings, such as a date, label the
//! paragraphs under them, and a paragraph is a run of lines between blank
//! lines. A paragraph names a queue row when it says `#557`, `row 557`,
//! `rows 486 and 557`, `fusion 557`, or `fusion#557`, and names a question
//! when it says `question 23`, `questions 5 and 23`, or `Q23`. A row of
//! another queue, such as `console 12`, is not row 12 of this one.

use serde::Serialize;

/// What an item reference names in a decision log.
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Reference {
    /// A row of the queue, by its number.
    Row(u32),
    /// A question, by its number.
    Question(u32),
}

impl Reference {
    /// The reference `text` names: `#557` or `row 557` is a row, `Q23` or
    /// `question 23` is a question. `None` for anything else.
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        let text = text.trim();
        let lower = text.to_lowercase();
        let text = text
            .strip_prefix("fusion")
            .filter(|rest| rest.starts_with('#'))
            .unwrap_or(text);
        if let Some(rest) = text.strip_prefix('#') {
            return rest.parse().ok().map(Self::Row);
        }
        if let Some(rest) = lower.strip_prefix("row ") {
            return rest.trim().parse().ok().map(Self::Row);
        }
        if let Some(rest) = lower.strip_prefix("question ") {
            return rest.trim().parse().ok().map(Self::Question);
        }
        if let Some(rest) = lower.strip_prefix('q') {
            return rest.parse().ok().map(Self::Question);
        }
        None
    }
}

/// One paragraph of a decision log.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Paragraph {
    /// Where it is: the file and the line it starts on.
    pub address: String,
    /// The `##` heading it sits under, where it sits under one.
    pub heading: Option<String>,
    pub text: String,
}

/// The paragraphs of `text`, read from the file at `path`. Headings are not
/// paragraphs, and fenced code is skipped.
#[must_use]
pub fn paragraphs(path: &str, text: &str) -> Vec<Paragraph> {
    let mut found = Vec::new();
    let mut heading = None;
    let mut current: Vec<&str> = Vec::new();
    let mut start = 0;
    let mut fenced = false;
    let mut flush = |current: &mut Vec<&str>, start: usize, heading: &Option<String>| {
        if !current.is_empty() {
            found.push(Paragraph {
                address: format!("file:{path}:{start}"),
                heading: heading.clone(),
                text: current.join("\n"),
            });
            current.clear();
        }
    };
    for (index, line) in text.lines().enumerate() {
        if line.trim_start().starts_with("```") {
            flush(&mut current, start, &heading);
            fenced = !fenced;
            continue;
        }
        if fenced {
            continue;
        }
        if let Some(title) = line.strip_prefix("## ") {
            flush(&mut current, start, &heading);
            heading = Some(title.trim().to_owned());
        } else if line.trim().is_empty()
            || (line.starts_with('#') && line.trim_start_matches('#').starts_with(' '))
        {
            flush(&mut current, start, &heading);
        } else {
            if current.is_empty() {
                start = index + 1;
            }
            current.push(line);
        }
    }
    flush(&mut current, start, &heading);
    found
}

/// Whether `text` names `reference`.
#[must_use]
pub fn names(text: &str, reference: &Reference) -> bool {
    let (number, words) = match reference {
        Reference::Row(number) => (*number, &["row", "rows", "fusion"][..]),
        Reference::Question(number) => (*number, &["question", "questions"][..]),
    };
    let wanted = number.to_string();
    let bytes = text.as_bytes();
    let mut from = 0;
    while let Some(found) = text[from..].find(&wanted) {
        let at = from + found;
        let end = at + wanted.len();
        from = end;
        // A whole number: no digit on either side.
        let digit_before = at > 0 && bytes[at - 1].is_ascii_digit();
        let digit_after = end < bytes.len() && bytes[end].is_ascii_digit();
        if digit_before || digit_after {
            continue;
        }
        let before = &text[..at];
        if named_before(before, words, reference) {
            return true;
        }
    }
    false
}

/// Whether the text before a number makes it the reference: a `#` or a `Q`
/// right before it, or a word of `words` before it in the same list.
fn named_before(before: &str, words: &[&str], reference: &Reference) -> bool {
    match reference {
        Reference::Row(_) => {
            if let Some(head) = before.strip_suffix('#') {
                // `console#12` and `console #12` are another queue's rows.
                let head = head.trim_end().to_lowercase();
                return !head.ends_with("console") && !head.ends_with("products");
            }
        }
        Reference::Question(_) => {
            if let Some(head) = before.strip_suffix('Q') {
                return head.chars().last().is_none_or(|c| !c.is_alphanumeric());
            }
        }
    }
    // The list the number sits in: back to the last sentence or clause end,
    // at most 60 characters, so "rows 486 and 488" names 488 and "row 486.
    // The 488 tests" does not.
    let tail: String = before
        .chars()
        .rev()
        .take(60)
        .take_while(|c| !matches!(c, '.' | ';' | ':' | '(' | ')' | '\n'))
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    let lower = tail.to_lowercase();
    let mut tokens: Vec<&str> = lower
        .split(|c: char| !c.is_alphanumeric() && c != '#')
        .filter(|token| !token.is_empty())
        .collect();
    // Walk back over numbers and joining words to the word that names them.
    while let Some(token) = tokens.pop() {
        if words.contains(&token) {
            return true;
        }
        let joining = token.chars().all(|c| c.is_ascii_digit() || c == '#')
            || matches!(token, "and" | "or" | "to");
        if !joining {
            return false;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    const LOG: &str = "# Decisions

## 6 Dec 2026

**Q5. The weekly model window: open.** Under assessment, together with model
choice and a central context store.

**Q6. Plan 32 and row 486: extend.** Row 486's decisions stand.

```text
row 557 in a fence is not a decision
```

## 7 Dec 2026

The verifier lands in rows 486 and 557. See console 12 and console#13.
";

    #[test]
    fn a_log_reads_as_paragraphs_under_their_headings() {
        let found = paragraphs("decisions.md", LOG);
        let headings: Vec<Option<&str>> = found.iter().map(|p| p.heading.as_deref()).collect();
        assert_eq!(
            headings,
            [Some("6 Dec 2026"), Some("6 Dec 2026"), Some("7 Dec 2026")]
        );
        assert_eq!(found[0].address, "file:decisions.md:5");
        assert!(found[0].text.starts_with("**Q5."));
        assert!(found.iter().all(|p| !p.text.contains("in a fence")));
    }

    #[test]
    fn a_reference_parses_from_what_a_session_types() {
        assert_eq!(Reference::parse("#557"), Some(Reference::Row(557)));
        assert_eq!(Reference::parse("row 557"), Some(Reference::Row(557)));
        assert_eq!(Reference::parse("fusion#557"), Some(Reference::Row(557)));
        assert_eq!(Reference::parse("Q23"), Some(Reference::Question(23)));
        assert_eq!(
            Reference::parse("question 23"),
            Some(Reference::Question(23))
        );
        assert_eq!(Reference::parse("0193a1b2"), None);
        assert_eq!(Reference::parse("#abc"), None);
    }

    #[test]
    fn a_paragraph_names_a_row_in_the_ways_the_logs_write_one() {
        let row = |n| Reference::Row(n);
        assert!(names("Plan 32 and row 486: extend.", &row(486)));
        assert!(names("lands in rows 486 and 557.", &row(557)));
        assert!(names("lands in rows 486, 488 and 557.", &row(488)));
        assert!(names("fusion 483's mechanical part", &row(483)));
        assert!(names("see #557 for the plan", &row(557)));
        assert!(names("see fusion#557", &row(557)));
        assert!(!names("row 5570 is another row", &row(557)));
        assert!(!names(
            "console 12 and console#12 and console #12",
            &row(12)
        ));
        assert!(!names("it took 557 seconds", &row(557)));
        assert!(!names("row 486. The 557 tests ran", &row(557)));
    }

    #[test]
    fn a_paragraph_names_a_question_in_the_ways_the_logs_write_one() {
        let question = |n| Reference::Question(n);
        assert!(names("**Q5. The weekly model window**", &question(5)));
        assert!(names("under question 9 in decisions.md", &question(9)));
        assert!(names("questions 5 and 25", &question(25)));
        assert!(!names("FAQ5 is not a question", &question(5)));
        assert!(!names("Q55 is another", &question(5)));
        assert!(!names("row 5", &question(5)));
    }
}
