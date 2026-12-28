//! `helix mcp`: Helix, as tools an agent can call.
//!
//! **Lookups that answer for the installed version, and the derivation.** The
//! lookups read the `api.json`, `examples.json`, and `tokens.json` the
//! project's Helix packages ship, every one that documents its elements, so
//! each answer is one decision an agent makes while writing a page, from the
//! same catalog the site is written from, at the version the project builds
//! with. The derivation answers what no file
//! can hold: what a brand color derives to. `tools` has the list.
//!
//! **It runs on the reader's machine and Fusion operates nothing.** A server we
//! hosted would be one more thing to keep running and one more thing to trust,
//! and this is a subcommand of a binary they already installed, speaking over
//! stdio to a client they chose. There is no network in it.
//!
//! The protocol is [`fusion_rules::mcp`], which `cortex mcp` speaks through too.

pub mod init;
mod tools;

use fusion_rules::error::Outcome;
use fusion_rules::exit::Code;
use fusion_rules::mcp::{self, Server, Step};
use std::io::{BufRead, IsTerminal};
use std::path::PathBuf;

use serde_json::{json, Value};

/// What the client is told once, at `initialize`: the rules an agent writing
/// Helix needs before its first call.
///
/// **Under 2,048 characters**, where one client cuts what it shows, and a test
/// holds it there. The rules are repeated in the tool descriptions, which no
/// client cuts.
pub const INSTRUCTIONS: &str = "Helix is a library of web components. These tools answer from the Helix packages installed in this project, and each answer names the packages and versions it read.\n\n\
- Look up a family with helix_family before writing its tags. Write only the tags, attributes, values, slots, parts, events, and custom properties it lists. If it is not listed, it does not exist, so do not use it.\n\
- Find a family by name or purpose with helix_find.\n\
- Use a Helix element for everything Helix has a family for, and a native element only for page structure such as main, section, form, div, and a. helix_find answers a native tag, such as button or h1, with the family that replaces it.\n\
- Import every family you write. Copy the lines from `usage` or from an example's `imports`, or call helix_imports with every tag the file writes. A family does not register another family's elements written inside it, such as Option inside Select.\n\
- In React, use each event's `reactProp` exactly, such as onhelix-before-change.\n\
- Style with the tokens helix_tokens lists, then a component's custom properties, then its parts. Never read a --_helix- primitive.\n\
- For a theme, call helix_audit_theme with the brand color, then helix_derive_theme.\n\
- After writing, call helix_check with the files you changed, or with a snippet before you write it, and fix every finding.\n\
- With the page running, call helix_check_page with its address, and fix every finding.";

/// The line printed on stderr where a person starts the server in a terminal,
/// and `None` where a client starts it with its requests on a pipe.
///
/// **A server in a terminal looks like a command that hangs.** It prints
/// nothing and reads requests nobody will type, so a person who ran
/// `helix mcp` to see what it does gets a blinking cursor. Stderr, because
/// stdout is the protocol's, and a client reads every line of it.
fn hint(terminal: bool) -> Option<&'static str> {
    terminal.then_some(
        "helix mcp: an MCP server for a client to start, reading requests on stdin. Add it to a client with `helix mcp init --client <client>`, or press Ctrl-C to stop.",
    )
}

/// Serves until the client closes the pipe.
///
/// # Errors
///
/// [`Failure`](fusion_rules::error::Failure) on a genuine write failure. **A closed pipe is not one**: a client
/// that has finished and gone is the normal end of a session, and it is also what
/// `helix mcp | head` looks like, so treating it as an error would make the tool
/// fail on a shell idiom.
///
/// A malformed *request* is never an error here. It is answered with a JSON-RPC
/// error object and the loop continues, because a client that sends one bad
/// message is still a client and a server that exits takes every later call with
/// it.
pub fn run() -> Outcome<Code> {
    if let Some(line) = hint(std::io::stdin().is_terminal()) {
        eprintln!("{line}");
    }
    let input = std::io::stdin().lock();
    let mut output = std::io::stdout().lock();
    let server = Server {
        catalog: || Value::Array(tools::catalog()),
        instructions: INSTRUCTIONS,
        name: "helix",
        title: "Helix",
        version: crate::shipped(),
    };

    for line in input.lines() {
        let Ok(line) = line else {
            break;
        };
        if line.trim().is_empty() {
            continue;
        }
        let reply = match server.read(&line).step {
            Step::Call(call) => {
                let arguments = call.arguments.clone().unwrap_or_else(|| json!({}));
                /* The project is where the client started the server, which is
                where its `node_modules` is. */
                let from = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
                let result = match tools::call(&call.name, &arguments, &from) {
                    Ok(answer) => mcp::structured(&answer.text, &answer.structured),
                    /* An unparseable intent is an answer, which a model can
                    read and try again. */
                    Err(why) => mcp::failed(&why),
                };
                server.answer(&call, Ok(result))
            }
            /* `notifications/initialized` is the one every client sends. */
            Step::Nothing => continue,
            Step::Reply(reply) => reply,
        };
        if !mcp::send(&mut output, &reply)? {
            return Ok(Code::Ok);
        }
    }
    Ok(Code::Ok)
}

#[cfg(test)]
mod tests {
    use super::hint;

    #[test]
    fn a_terminal_is_told_what_the_server_is_and_a_pipe_is_not() {
        let said = hint(true).expect("a line for a terminal");
        assert!(said.contains("helix mcp init --client"), "{said}");
        assert!(!said.contains('\n'), "one line: {said}");
        assert_eq!(hint(false), None);
    }
}
