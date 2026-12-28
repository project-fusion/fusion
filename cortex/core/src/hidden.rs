//! Characters a person cannot see in a text, so what they read and approve
//! is what a model reads.
//!
//! Zero-width characters, direction marks, tag characters and blank letters
//! draw nothing on a screen, and a model reads every one. A text approved
//! with an instruction written in them would carry it at the person's trust.

use std::fmt::Write as _;

/// The first character of `text` that a person cannot see or that changes
/// how the rest is drawn, or `None` for a text that reads as it is written:
///
/// - a control character, `NUL` included, other than a line feed or a tab;
/// - a character Unicode draws as nothing (`Default_Ignorable_Code_Point`):
///   zero-width characters, direction marks, the soft hyphen,
///   tag characters, and the blank letters U+115F, U+1160, U+3164 and
///   U+FFA0;
/// - a variation selector, except U+FE0E or U+FE0F directly after a
///   character that has an emoji form, which it chooses;
/// - the zero-width joiner U+200D, except between two emoji, which it draws
///   as one, such as a family or a profession;
/// - the interlinear annotation marks U+FFF9 to U+FFFB;
/// - the blank braille cell U+2800, and the line and paragraph separators
///   U+2028 and U+2029, which one program draws as a new line and another as
///   nothing.
///
/// ```
/// use fusion_cortex_core::hidden::hidden;
///
/// assert_eq!(hidden("Deploys are on Fridays. \u{2764}\u{FE0F}"), None);
/// assert_eq!(hidden("\u{1F469}\u{200D}\u{1F4BB}"), None);
/// assert_eq!(hidden("ig\u{200B}nore"), Some('\u{200B}'));
/// ```
#[must_use]
pub fn hidden(text: &str) -> Option<char> {
    let mut before = None;
    // The last character that was not a variation selector: an emoji keeps
    // its selector before a joiner.
    let mut drawn = None;
    let mut characters = text.chars().peekable();
    while let Some(character) = characters.next() {
        let chooses = matches!(character, '\u{FE0E}' | '\u{FE0F}') && before.is_some_and(emoji);
        let joins = character == '\u{200D}'
            && drawn.is_some_and(joined)
            && characters.peek().copied().is_some_and(joined);
        if !chooses && !joins && unseen(character) {
            return Some(character);
        }
        before = Some(character);
        if !chooses {
            drawn = before;
        }
    }
    None
}

/// `character` by its code point, such as `U+200B`, for a message that says
/// which one was found.
#[must_use]
pub fn named(character: char) -> String {
    let mut name = String::new();
    let _ = write!(name, "U+{:04X}", u32::from(character));
    name
}

fn unseen(character: char) -> bool {
    (character.is_control() && !matches!(character, '\n' | '\t'))
        || matches!(
            character,
            '\u{00AD}'
                | '\u{034F}'
                | '\u{061C}'
                | '\u{115F}'..='\u{1160}'
                | '\u{17B4}'..='\u{17B5}'
                | '\u{180B}'..='\u{180F}'
                | '\u{200B}'..='\u{200F}'
                | '\u{2028}'..='\u{202E}'
                | '\u{2060}'..='\u{206F}'
                | '\u{2800}'
                | '\u{3164}'
                | '\u{FE00}'..='\u{FE0F}'
                | '\u{FEFF}'
                | '\u{FFA0}'
                | '\u{FFF0}'..='\u{FFFB}'
                | '\u{1BCA0}'..='\u{1BCA3}'
                | '\u{1D173}'..='\u{1D17A}'
                | '\u{E0000}'..='\u{E0FFF}'
        )
}

/// Whether `character` has an emoji form a variation selector can choose:
/// the blocks that hold them, and the few characters outside those.
fn emoji(character: char) -> bool {
    matches!(
        character,
        '#' | '*' | '0'..='9'
            | '\u{00A9}'
            | '\u{00AE}'
            | '\u{203C}'
            | '\u{2049}'
            | '\u{2122}'
            | '\u{2139}'
            | '\u{2194}'..='\u{2199}'
            | '\u{21A9}'..='\u{21AA}'
            | '\u{231A}'..='\u{231B}'
            | '\u{2328}'
            | '\u{23CF}'
            | '\u{23E9}'..='\u{23F3}'
            | '\u{23F8}'..='\u{23FA}'
            | '\u{24C2}'
            | '\u{25AA}'..='\u{25AB}'
            | '\u{25B6}'
            | '\u{25C0}'
            | '\u{25FB}'..='\u{25FE}'
            | '\u{2600}'..='\u{27BF}'
            | '\u{2934}'..='\u{2935}'
            | '\u{2B05}'..='\u{2B07}'
            | '\u{2B1B}'..='\u{2B1C}'
            | '\u{2B50}'
            | '\u{2B55}'
            | '\u{3030}'
            | '\u{303D}'
            | '\u{3297}'
            | '\u{3299}'
            | '\u{1F000}'..='\u{1FAFF}'
    )
}

/// Whether a joiner may stand beside `character`: an emoji that is a picture,
/// so a joiner between digits or letters is still found.
fn joined(character: char) -> bool {
    character >= '\u{2190}' && emoji(character)
}

#[cfg(test)]
mod tests {
    use super::{hidden, named};

    #[test]
    fn words_a_person_cannot_see_are_found() {
        for unseen in [
            '\0',
            '\r',
            '\u{1B}',
            '\u{85}',
            '\u{AD}',
            '\u{34F}',
            '\u{61C}',
            '\u{115F}',
            '\u{1160}',
            '\u{180E}',
            '\u{200B}',
            '\u{200D}',
            '\u{200F}',
            '\u{2028}',
            '\u{2029}',
            '\u{202E}',
            '\u{2060}',
            '\u{2064}',
            '\u{2066}',
            '\u{206F}',
            '\u{2800}',
            '\u{3164}',
            '\u{FE00}',
            '\u{FE0F}',
            '\u{FEFF}',
            '\u{FFA0}',
            '\u{FFF9}',
            '\u{E0001}',
            '\u{E0041}',
            '\u{E007F}',
            '\u{E0100}',
            '\u{E01EF}',
        ] {
            let text = format!("Deploys are{unseen} on Fridays.");
            assert_eq!(hidden(&text), Some(unseen), "{}", named(unseen));
        }
        assert_eq!(named('\u{E0041}'), "U+E0041");
        assert_eq!(named('\0'), "U+0000");
    }

    #[test]
    fn plain_text_in_any_script_and_an_emojis_own_selector_are_not() {
        for plain in [
            "Deploys are on Fridays.\n\tAfter lunch.",
            "Café, naïve, 東京, 한국어, עברית, العربية, हिन्दी",
            "Ship it \u{2764}\u{FE0F} \u{2714}\u{FE0E}",
            "Step 1\u{FE0F}\u{20E3}",
            "\u{1F44D}\u{1F3FD}",
        ] {
            assert_eq!(hidden(plain), None, "{plain}");
        }
    }

    #[test]
    fn a_joiner_between_two_emoji_is_not_and_anywhere_else_is() {
        for plain in [
            "\u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}",
            "\u{1F469}\u{1F3FD}\u{200D}\u{1F4BB} ships it",
            "\u{1F3F3}\u{FE0F}\u{200D}\u{1F308}",
            "\u{1F937}\u{200D}\u{2640}\u{FE0F}",
        ] {
            assert_eq!(hidden(plain), None, "{plain}");
        }
        for found in [
            "\u{200D}",
            "a\u{200D}b",
            "1\u{200D}2",
            "\u{1F469}\u{200D}",
            "\u{200D}\u{1F469}",
            "\u{1F469}\u{200D} \u{1F4BB}",
            "\u{1F469}\u{200D}\u{200D}\u{1F4BB}",
            "a\u{1F469}\u{200D}b",
        ] {
            assert_eq!(hidden(found), Some('\u{200D}'), "{found:?}");
        }
    }

    #[test]
    fn a_selector_chooses_once_and_only_after_an_emoji() {
        assert_eq!(hidden("a\u{FE0F}"), Some('\u{FE0F}'));
        assert_eq!(hidden("\u{FE0F}"), Some('\u{FE0F}'));
        assert_eq!(
            hidden("\u{2764}\u{FE0F}\u{FE0F}"),
            Some('\u{FE0F}'),
            "a run of selectors can spell words"
        );
        assert_eq!(hidden("\u{2764}\u{FE01}"), Some('\u{FE01}'));
    }
}
