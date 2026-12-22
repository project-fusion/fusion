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

/// What a person answered to [`choose`].
pub enum Choice {
    /// The option at this place in the list.
    Picked(usize),
    /// None of them.
    Declined,
    /// There is no terminal to ask on.
    NoTerminal,
}

/// Asks which of `options` the person at the terminal picks, by its number.
#[must_use]
pub fn choose(question: &str, options: &[String]) -> Choice {
    if std::env::var_os(NO_TERMINAL).is_some() {
        return Choice::NoTerminal;
    }
    let Some((input, output)) = open() else {
        return Choice::NoTerminal;
    };
    pick(
        question,
        options,
        &mut std::io::BufReader::new(input),
        &mut std::io::BufWriter::new(output),
    )
    .map_or(Choice::Declined, Choice::Picked)
}

/// Writes `options` numbered from one to `output`, and reads a number from
/// `input`, asking again up to three times. An empty line is none.
fn pick(
    question: &str,
    options: &[String],
    input: &mut impl BufRead,
    output: &mut impl Write,
) -> Option<usize> {
    for (at, option) in options.iter().enumerate() {
        writeln!(output, "  {}. {option}", at + 1).ok()?;
    }
    for _ in 0..3 {
        write!(output, "{question} [1-{}] ", options.len())
            .and_then(|()| output.flush())
            .ok()?;
        let mut line = String::new();
        input.read_line(&mut line).ok()?;
        if line.trim().is_empty() {
            return None;
        }
        if let Some(at) = line
            .trim()
            .parse::<usize>()
            .ok()
            .filter(|number| (1..=options.len()).contains(number))
        {
            return Some(at - 1);
        }
    }
    None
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

    #[test]
    fn a_choice_is_a_number_in_the_list() {
        let options = ["Acme".to_owned(), "Globex".to_owned()];
        let picked = |typed: &str| pick("Which?", &options, &mut typed.as_bytes(), &mut Vec::new());
        assert_eq!(picked("2\n"), Some(1));
        assert_eq!(picked("3\nAcme\n1\n"), Some(0), "asked again");
        assert_eq!(picked("0\n9\nx\n1\n"), None, "three tries");
        assert_eq!(picked("\n"), None);
        assert_eq!(picked(""), None, "the end of input is none");
    }
}
