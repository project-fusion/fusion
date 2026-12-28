//! The notes a command reads, and how far each is trusted.

use std::{io::Read as _, path::PathBuf};

use chrono::{DateTime, Local, NaiveDate, NaiveTime, TimeZone as _, Utc};
use fusion_cortex_engram::Trust;
use fusion_rules::error::{Failure, Outcome};

use super::{person, source};
use crate::{ceiling::Ceiling, memory::Note};

/// `--at` as a time: a date is the start of that day where the writer is, so
/// it prints as the same date. Where a clock change skips midnight, the day
/// starts at the first time that exists, an hour later.
pub(super) fn parse_at(text: &str) -> Outcome<DateTime<Utc>> {
    if let Ok(time) = DateTime::parse_from_rfc3339(text) {
        return Ok(time.with_timezone(&Utc));
    }
    NaiveDate::parse_from_str(text, "%Y-%m-%d")
        .ok()
        .and_then(|date| {
            [NaiveTime::MIN, NaiveTime::from_hms_opt(1, 0, 0)?]
                .into_iter()
                .find_map(|time| Local.from_local_datetime(&date.and_time(time)).earliest())
        })
        .map(|time| time.with_timezone(&Utc))
        .ok_or_else(|| {
            Failure::input(
                format!("`{text}` is not a date"),
                "write a date as 2026-10-19, or a time as 2026-10-19T09:30:00Z",
            )
        })
}

/// The text of `file`, and whether it is a file the command was given by
/// name, which a pipe is not, nor anything a shell opened for it.
fn read(file: &std::path::Path) -> std::io::Result<(String, bool)> {
    let mut opened = std::fs::File::open(file)?;
    let mut text = String::new();
    opened.read_to_string(&mut text)?;
    let kept = opened.metadata()?.is_file() && !source::handed(file);
    Ok((text, kept))
}

/// The notes in `files`, or on stdin, none above this session's ceiling.
pub(super) fn notes(files: &[PathBuf], whole: bool, source: Option<&str>) -> Outcome<Vec<Note>> {
    let stdin = PathBuf::from("-");
    let files = if files.is_empty() {
        std::slice::from_ref(&stdin)
    } else {
        files
    };
    let ceiling = Ceiling::session()?;
    let mut notes = Vec::new();
    for file in files {
        // A file Cortex opened is the workspace's; stdin is whatever fed it,
        // and a name given for it never changes that. So is a pipe that has a
        // file's name, and `/dev/stdin`, whatever the shell put there.
        let (text, address, trust) = if file.as_os_str() == "-" {
            let mut text = String::new();
            std::io::stdin()
                .read_to_string(&mut text)
                .map_err(|error| {
                    Failure::input("cannot read stdin", error.to_string().to_lowercase())
                })?;
            (text, source.unwrap_or("stdin").to_owned(), Trust::Untrusted)
        } else {
            let (text, kept) = read(file).map_err(|error| {
                Failure::input(
                    format!("cannot read {}", file.display()),
                    error.to_string().to_lowercase(),
                )
            })?;
            let trust = if kept {
                Trust::Workspace
            } else {
                Trust::Untrusted
            };
            (text, source::file(file), trust)
        };
        let trust = ceiling.over(trust);
        if whole {
            let text = text.trim();
            if !text.is_empty() {
                notes.push(Note {
                    author: address.clone(),
                    source: address,
                    text: text.to_owned(),
                    trust,
                });
            }
        } else {
            for (number, paragraph) in source::paragraphs(&text).into_iter().enumerate() {
                notes.push(Note {
                    author: address.clone(),
                    source: format!("{address}#{}", number + 1),
                    text: paragraph,
                    trust,
                });
            }
        }
    }
    Ok(notes)
}

/// `notes` at the trust `wanted`. A note above `wanted` is lowered to it. A
/// note below it is raised only when the person confirms on the terminal,
/// which `confirm` asks, once for every note: where there is no terminal, or
/// the answer is no, nothing is recorded. A note raised to `person` names the
/// person who confirmed as its author.
pub(super) fn trusted(
    mut notes: Vec<Note>,
    wanted: Trust,
    confirm: impl FnOnce(&str) -> Option<bool>,
) -> Outcome<Vec<Note>> {
    let raised = notes.iter().filter(|note| note.trust < wanted).count();
    if raised > 0 {
        let question = format!(
            "Record {raised} {} as {wanted}{}?",
            if raised == 1 { "note" } else { "notes" },
            match (wanted, raised) {
                (Trust::Person, 1) => ", as if you typed it",
                (Trust::Person, _) => ", as if you typed them",
                _ => "",
            }
        );
        match confirm(&question) {
            Some(true) => {}
            Some(false) => {
                return Err(Failure::input(
                    "nothing recorded",
                    format!("raising trust to {wanted} was not confirmed"),
                ))
            }
            None => {
                return Err(Failure::input(
                    format!("--trust {wanted} needs a terminal"),
                    "only the person at the terminal raises trust, and this process has none: \
                     run the command yourself, in a terminal, or leave out --trust",
                ))
            }
        }
    }
    let person = person();
    for note in &mut notes {
        if note.trust < wanted && wanted == Trust::Person {
            note.author.clone_from(&person);
        }
        note.trust = wanted;
    }
    Ok(notes)
}
