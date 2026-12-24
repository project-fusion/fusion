//! The most trust a session gives what it records, whoever wrote it.
//!
//! **Cortex cannot tell who wrote a file.** A note an agent writes after it
//! read a page, and then ingests, looks like the person's own. What starts the
//! agent's shell knows better, and says so in one variable. It is the only way
//! to set the ceiling: with a flag, or a field in a config file, a command the
//! agent writes could raise it.
//!
//! **`ingest` and `share` ask [`Ceiling::session`], and nothing else decides.**
//! The other writes need no ceiling: `confirm` asks the person at the
//! terminal, the MCP server's `cortex_remember` always asks for untrusted
//! text, and `consolidate` gives a fact the trust of its notes. Going above
//! the ceiling is raising trust, which only the person at the terminal does
//! ([`crate::terminal`]). An agent with the person's own account can still
//! start a process without the variable, or point `consolidate` at a model of
//! its own, so this is friction and no boundary, as the terminal is.

use fusion_cortex_engram::{shared::Purpose, Trust};
use fusion_rules::error::{Failure, Outcome};

/// The variable that says the ceiling, as a trust level.
pub const SESSION_TRUST: &str = "CORTEX_SESSION_TRUST";

/// The most trust text gets in this session without the person's yes.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct Ceiling(Trust);

impl Ceiling {
    /// The ceiling [`SESSION_TRUST`] says, or none where it is not set, as in
    /// the person's own shell.
    ///
    /// # Errors
    ///
    /// [`Failure`] where the variable holds anything but a trust level, an
    /// empty value included, so a mistake never reads as no ceiling.
    pub fn session() -> Outcome<Self> {
        Self::said(std::env::var_os(SESSION_TRUST).as_deref())
    }

    fn said(value: Option<&std::ffi::OsStr>) -> Outcome<Self> {
        let Some(value) = value else {
            return Ok(Self(Trust::Person));
        };
        value
            .to_str()
            .and_then(Trust::parse)
            .map(Self)
            .ok_or_else(|| {
                Failure::input(
                    format!("{SESSION_TRUST} is not a trust level"),
                    "set it to person, workspace, tool, or untrusted",
                )
            })
    }

    /// The trust text gets here that would get `trust` with no ceiling.
    #[must_use]
    pub fn over(self, trust: Trust) -> Trust {
        trust.min(self.0)
    }

    /// What `cortex share` asks for: a person's own statement, or, where this
    /// session gives a statement less than that, text no person stated, whose
    /// facts are held until one confirms them.
    #[must_use]
    pub fn sharing(self) -> Purpose {
        if self.0 < Trust::Workspace {
            Purpose::Ingest
        } else {
            Purpose::Share
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn said(value: &str) -> Outcome<Ceiling> {
        Ceiling::said(Some(value.as_ref()))
    }

    #[test]
    fn a_ceiling_only_lowers() {
        for ceiling in Trust::ALL {
            let held = said(ceiling.as_str()).unwrap();
            for trust in Trust::ALL {
                assert!(held.over(trust) <= trust);
                assert!(held.over(trust) <= ceiling);
            }
        }
        let none = Ceiling::said(None).unwrap();
        assert!(Trust::ALL
            .into_iter()
            .all(|trust| none.over(trust) == trust));
    }

    #[test]
    fn a_value_that_is_no_level_is_refused_and_never_no_ceiling() {
        for value in ["", " ", "none", "Untrusted", "untrusted ", "high", "4"] {
            assert!(said(value).is_err(), "{value:?}");
        }
    }

    #[test]
    fn a_note_shared_under_a_ceiling_is_no_person_s_statement() {
        assert_eq!(Ceiling::said(None).unwrap().sharing(), Purpose::Share);
        assert_eq!(said("person").unwrap().sharing(), Purpose::Share);
        assert_eq!(said("workspace").unwrap().sharing(), Purpose::Share);
        assert_eq!(said("tool").unwrap().sharing(), Purpose::Ingest);
        assert_eq!(said("untrusted").unwrap().sharing(), Purpose::Ingest);
    }
}
