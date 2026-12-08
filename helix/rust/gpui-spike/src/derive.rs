//! Rust copies of core's derivations the spike's families read, written by
//! hand. `helix/neutral/RUST.md` plans each one held to core's shared
//! vectors; these are not yet.

/// What a badge's mark reads and says, as core's `badgeMark` works it out,
/// without `format-options`, a locale, or plural forms in its label.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct BadgeMark {
    pub blank: bool,
    pub capped: bool,
    pub dot: bool,
    pub single: bool,
    pub text: String,
    pub unset: bool,
    pub words: String,
}

/// The mark of a badge whose value is `value`, capped at `max`, named by
/// `label`, with an icon passed in where `icon` holds.
pub fn badge_mark(value: &str, max: Option<f64>, label: &str, icon: bool) -> BadgeMark {
    let given = value.trim();
    let count = given.parse::<f64>().ok().filter(|one| one.is_finite());
    let blank = !given.is_empty() && count == Some(0.0);
    let capped = matches!((max, count), (Some(max), Some(count)) if count > max);
    let text = if capped {
        format!("{}+", max.unwrap_or_default())
    } else {
        value.to_owned()
    };
    let words = if blank || (text.is_empty() && label.is_empty()) {
        String::new()
    } else if label.is_empty() {
        text.clone()
    } else {
        label.replace("{count}", &text)
    };
    BadgeMark {
        blank,
        capped,
        dot: given.is_empty() && !icon,
        single: text.chars().count() <= 1,
        unset: given.is_empty(),
        text,
        words,
    }
}

#[cfg(test)]
mod tests {
    use super::badge_mark;

    #[test]
    fn a_count_past_max_is_capped() {
        let mark = badge_mark("120", Some(99.0), "{count} unread", false);
        assert!(mark.capped);
        assert_eq!(mark.text, "99+");
        assert_eq!(mark.words, "99+ unread");
    }

    #[test]
    fn nothing_is_a_dot_and_zero_is_blank() {
        assert!(badge_mark("", None, "", false).dot);
        assert!(!badge_mark("", None, "", true).dot);
        assert!(badge_mark("0", None, "", false).blank);
        assert!(badge_mark("7", None, "", false).single);
    }
}
