//! What a stylesheet writes after `::part()`, which a browser reads or drops.
//!
//! **A part is a box and never an element.** Only a state or another
//! pseudo-element can follow `::part()`: `::part(thumb):hover` and
//! `::part(field)::placeholder` are read, and `::part(item)[hidden]` is not a
//! selector. An attribute, a class, an id, a place in the tree, or a further
//! element makes the whole rule invalid, and the browser drops it with every
//! other selector in its list. Nothing says so: four examples shipped with a
//! rule that no browser had ever read, and one of them showed two photos at
//! once.
//!
//! **What is refused is named, and not what is allowed.** Engines differ about
//! the rest: Chromium calls `::-moz-range-thumb` invalid and Firefox needs it,
//! so asking one browser would refuse a rule another one reads.
//! Each kind refused here was dropped by Chromium and `WebKit` alike on December
//! 24, 2026, but for `:has()` and `::slotted()`, which `WebKit` keeps.
//!
//! **Only `::part()` is judged.** Inside a component's own sheet,
//! `[part="item"][hidden]` is an ordinary selector.

use std::ops::Range;
use std::path::Path;
use std::sync::LazyLock;

use regex::Regex;

use crate::component::text::blanked;

/// Pseudo-classes that ask where an element sits in the tree, which a part
/// does not say. `nth-` covers its four forms.
const PLACES: [&str; 9] = [
    "empty",
    "first-child",
    "first-of-type",
    "has",
    "last-child",
    "last-of-type",
    "only-child",
    "only-of-type",
    "root",
];

static STYLE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?is)<style\b[^>]*>(.*?)</style>").expect("a literal pattern compiles")
});

static FENCE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?s)```css[^\n]*\n(.*?)```").expect("a literal pattern compiles")
});

static TEMPLATE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\bcss`((?:[^`\\]|\\(?s:.))*)`").expect("a literal pattern compiles")
});

/// The star that opens a line of a doc comment, which is no part of its sample.
static MARGIN: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?m)^([ \t]*)\*( |$)").expect("a literal pattern compiles"));

/// A file with everything but its CSS blanked, so an offset still names the
/// line: a stylesheet whole, and of anything else its `<style>` elements, its
/// fenced samples, and its `css` templates.
pub fn css_in(path: &Path, text: &str) -> String {
    if path.extension().is_some_and(|one| one == "css") {
        return blanked(text);
    }
    let kept: Vec<Range<usize>> = [&STYLE, &FENCE, &TEMPLATE]
        .into_iter()
        .flat_map(|one| one.captures_iter(text))
        .filter_map(|one| Some(one.get(1)?.range()))
        .collect();
    let masked: String = text
        .char_indices()
        .map(|(at, one)| {
            if one == '\n' || kept.iter().any(|range| range.contains(&at)) {
                one.to_string()
            } else {
                " ".repeat(one.len_utf8())
            }
        })
        .collect();
    blanked(&MARGIN.replace_all(&masked, "$1 $2"))
}

/// A selector a browser drops: where it starts, the part of it that is at
/// fault, and what that part is.
#[derive(Debug, Eq, PartialEq)]
pub struct Dropped {
    pub at: usize,
    pub kind: &'static str,
    pub written: String,
}

/// Every `::part()` in `css` followed by something no part can be asked.
pub fn dropped(css: &str) -> Vec<Dropped> {
    css.match_indices("::part(")
        .filter_map(|(at, opening)| {
            let inside = at + opening.len();
            let after = inside + css[inside..].find(')')? + 1;
            let (end, kind) = refused(css, after)?;
            Some(Dropped {
                at,
                kind,
                written: css[at..end]
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" "),
            })
        })
        .collect()
}

/// The first thing from `at` on that a part cannot carry, and where it ends.
fn refused(css: &str, mut at: usize) -> Option<(usize, &'static str)> {
    loop {
        let rest = &css[at..];
        let next = rest.trim_start();
        let gap = rest.len() - next.len();
        let first = next.chars().next()?;
        /* The selector is over, or an interpolation decides the rest of it. */
        if matches!(first, ',' | '{' | '}' | ')' | ';' | '$') {
            return None;
        }
        if gap > 0 || matches!(first, '>' | '+' | '~' | '|') {
            let element = next.trim_start_matches(['>', '+', '~', '|', ' ', '\n', '\t', '\r']);
            let from = css.len() - element.len();
            let until = element
                .find([',', '{', '}', ')', ';', ' ', '\n'])
                .unwrap_or(element.len());
            return Some((from + until, "another element"));
        }
        match first {
            '[' => {
                return Some((
                    at + rest.find(']').map_or(rest.len(), |one| one + 1),
                    "an attribute",
                ))
            }
            '.' => return Some((at + 1 + word(&rest[1..]), "a class")),
            '#' => return Some((at + 1 + word(&rest[1..]), "an id")),
            ':' => {}
            _ => return Some((at + word(rest).max(first.len_utf8()), "another element")),
        }
        let colons = if rest.starts_with("::") { 2 } else { 1 };
        let name = &rest[colons..colons + word(&rest[colons..])];
        let mut end = at + colons + name.len();
        let mut arguments = "";
        if css[end..].starts_with('(') {
            let closes = closing(css, end)?;
            arguments = &css[end + 1..closes];
            end = closes + 1;
        }
        if colons == 2 {
            if matches!(name, "part" | "slotted") {
                return Some((end, "another element's part"));
            }
        } else if PLACES.contains(&name) || name.starts_with("nth-") {
            return Some((end, "a place in the tree"));
        } else if name == "not" {
            /* One argument a part cannot be asked makes `:not()` invalid. */
            for one in alternatives(arguments) {
                if let Some((_, kind)) = refused(one, 0) {
                    return Some((end, kind));
                }
            }
        }
        at = end;
    }
}

/// How many bytes of `text` a CSS name takes from its start.
fn word(text: &str) -> usize {
    text.find(|one: char| !(one.is_alphanumeric() || one == '-' || one == '_'))
        .unwrap_or(text.len())
}

/// Where the parenthesis opening at `at` closes.
fn closing(css: &str, at: usize) -> Option<usize> {
    let mut depth = 0;
    for (offset, one) in css[at..].char_indices() {
        match one {
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    return Some(at + offset);
                }
            }
            _ => {}
        }
    }
    None
}

/// The selectors in a list, split at the commas that are in no parenthesis.
fn alternatives(list: &str) -> Vec<&str> {
    let mut found = Vec::new();
    let mut depth = 0;
    let mut from = 0;
    for (at, one) in list.char_indices() {
        match one {
            '(' => depth += 1,
            ')' => depth -= 1,
            ',' if depth == 0 => {
                found.push(list[from..at].trim());
                from = at + 1;
            }
            _ => {}
        }
    }
    found.push(list[from..].trim());
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kinds(selector: &str) -> Vec<&'static str> {
        dropped(&format!("{selector} {{ color: red }}"))
            .iter()
            .map(|one| one.kind)
            .collect()
    }

    #[test]
    fn a_state_or_a_pseudo_element_is_read() {
        for one in [
            "a-b::part(x)",
            "a-b::part(x), a-b::part(y z)",
            "a-b::part(x):hover",
            "a-b::part(x):focus-visible::before",
            "a-b::part(x):not(:hover, :active)",
            "a-b::part(x):popover-open",
            "a-b::part(x)::backdrop",
            "a-b::part(x)::-webkit-slider-thumb:hover",
            "a-b::part(x)::-moz-range-thumb",
            "a-b:not(:state(current))::part(x)",
            "a-b[hidden]::part(x)",
            "[part=\"x\"][hidden]",
        ] {
            assert!(kinds(one).is_empty(), "{one}");
        }
    }

    #[test]
    fn anything_else_is_dropped() {
        for (one, kind) in [
            ("a-b::part(x)[hidden]", "an attribute"),
            ("a-b::part(x):hover[data-on='a']", "an attribute"),
            ("a-b::part(x).on", "a class"),
            ("a-b::part(x)#on", "an id"),
            ("a-b::part(x):empty", "a place in the tree"),
            ("a-b::part(x):nth-child(2)", "a place in the tree"),
            ("a-b::part(x):has(p)", "a place in the tree"),
            ("a-b::part(x):not([hidden])", "an attribute"),
            ("a-b::part(x) p", "another element"),
            ("a-b::part(x) > p", "another element"),
            ("a-b::part(x)::part(y)", "another element's part"),
        ] {
            assert_eq!(kinds(one), [kind], "{one}");
        }
    }

    #[test]
    fn the_rule_is_named_as_it_is_written() {
        let css = "a-b::part(x):hover,\na-b::part(y)[aria-pressed=\"true\"] { color: red }";
        let found = dropped(css);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].written, "::part(y)[aria-pressed=\"true\"]");
        assert_eq!(&css[found[0].at..found[0].at + 9], "::part(y)");
    }

    #[test]
    fn css_is_read_where_a_page_or_a_module_holds_it() {
        let lines = |name: &str, text: &str| -> Vec<usize> {
            let css = css_in(Path::new(name), text);
            assert_eq!(css.len(), text.len());
            dropped(&css)
                .iter()
                .map(|one| css[..one.at].matches('\n').count() + 1)
                .collect()
        };
        let rule = "a-b::part(x)[hidden] { color: red }";
        assert_eq!(lines("a.css", &format!("/* {rule} */\n{rule}")), [2]);
        assert_eq!(
            lines("a.html", &format!("<p>\n<style>\n{rule}\n</style>")),
            [3]
        );
        assert_eq!(
            lines("a.mdx", &format!("Not {rule}\n\n```css\n{rule}\n```")),
            [4]
        );
        assert_eq!(
            lines(
                "a.ts",
                &format!("/**\n * ```css\n * {rule}\n * ```\n */\ncss`{rule}`")
            ),
            [3, 6]
        );
        assert_eq!(
            lines("a.ts", &format!("/** \u{2014} {rule} */")),
            Vec::<usize>::new()
        );
    }
}
