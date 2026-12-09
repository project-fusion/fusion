//! Asking the person at the terminal, for the one thing only they may do:
//! raise trust.
//!
//! **Only the person raises trust.** `cortex ingest --trust person`, and any
//! `--trust` above what the text would get on its own, asks on the terminal
//! itself, `/dev/tty`, and never on stdin, which a pipe fills. Where the
//! process has no terminal, as in an agent's shell or CI, the ask is refused.
//! An agent with the person's own account can still open a terminal of its
//! own, so this is friction for a local agent, and no boundary: a boundary
//! needs a host that stamps trust on what it writes.

use std::io::{BufRead, Write};

/// The variable that refuses every ask, as if there were no terminal. It can
/// only refuse, so setting it never raises trust: tests set it so a run from
/// a terminal does not stop to ask.
pub const NO_TERMINAL: &str = "CORTEX_NO_TERMINAL";

/// Asks `question` on the terminal and says whether the person answered yes,
/// or `None` where there is no terminal to ask on.
#[must_use]
pub fn confirm(question: &str) -> Option<bool> {
    if std::env::var_os(NO_TERMINAL).is_some() {
        return None;
    }
    let (input, output) = open()?;
    Some(ask(
        question,
        &mut std::io::BufReader::new(input),
        &mut std::io::BufWriter::new(output),
    ))
}

#[cfg(unix)]
fn open() -> Option<(std::fs::File, std::fs::File)> {
    let tty = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open("/dev/tty")
        .ok()?;
    let output = tty.try_clone().ok()?;
    Some((tty, output))
}

#[cfg(windows)]
fn open() -> Option<(std::fs::File, std::fs::File)> {
    let input = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open("CONIN$")
        .ok()?;
    let output = std::fs::OpenOptions::new()
        .write(true)
        .open("CONOUT$")
        .ok()?;
    Some((input, output))
}

#[cfg(not(any(unix, windows)))]
fn open() -> Option<(std::fs::File, std::fs::File)> {
    None
}

/// Writes `question` to `output`, reads one line from `input`, and says
/// whether it was yes. Anything else, an empty line or the end of input,
/// is no.
fn ask(question: &str, input: &mut impl BufRead, output: &mut impl Write) -> bool {
    if write!(output, "{question} [yes/no] ")
        .and_then(|()| output.flush())
        .is_err()
    {
        return false;
    }
    let mut line = String::new();
    if input.read_line(&mut line).is_err() {
        return false;
    }
    matches!(line.trim().to_lowercase().as_str(), "yes" | "y")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn answered(line: &str) -> (bool, String) {
        let mut output = Vec::new();
        let yes = ask("Record it?", &mut line.as_bytes(), &mut output);
        (yes, String::from_utf8(output).unwrap())
    }

    #[test]
    fn only_yes_is_yes() {
        assert_eq!(answered("yes\n"), (true, "Record it? [yes/no] ".to_owned()));
        assert!(answered("Y\n").0);
        assert!(answered("  yes  \n").0);
        assert!(!answered("no\n").0);
        assert!(!answered("\n").0);
        assert!(!answered("").0, "the end of input is no");
        assert!(!answered("yes please\n").0);
    }
}
