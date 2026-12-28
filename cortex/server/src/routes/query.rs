//! What a request's address asks for.

use std::collections::HashMap;

use hyper::{body::Bytes, Request};

use super::{bad, GRAPH_MOST};
use crate::{tokens::Caller, Refusal};

/// Refuses a graph of `held` facts and episodes past [`GRAPH_MOST`].
pub(super) fn fits(held: usize) -> Result<(), Refusal> {
    if held > GRAPH_MOST {
        return Err(Refusal::new(
            413,
            "too_large",
            "The graph holds too much to send at once. Name fewer scopes.",
        ));
    }
    Ok(())
}

/// The query parameters a kept route reads. Only these name a kept
/// answer, so a parameter no route reads, such as `?x=1`, finds the same
/// answer and cannot fill the store with copies.
const KEPT_PARAMETERS: &[&str] = &[
    "after",
    "compact",
    "contested",
    "held",
    "most",
    "scope",
    "scopes",
];

/// The key a kept answer for `caller` at `path` with `parameters` is kept
/// under: the token's kind, the caller's role now, their account, the path,
/// and the parameters a kept route reads, in one order (which name the
/// scopes, the page, and whether held or contested facts are read). No
/// route kept today answers by any of the caller's own, but one that comes
/// to can never hand one caller another's answer.
pub(super) fn kept_key(
    caller: &Caller,
    path: &str,
    parameters: &HashMap<String, String>,
) -> String {
    let mut read: Vec<(&str, &str)> = parameters
        .iter()
        .filter(|(name, _)| KEPT_PARAMETERS.contains(&name.as_str()))
        .map(|(name, value)| (name.as_str(), value.as_str()))
        .collect();
    read.sort_unstable();
    let read: Vec<String> = read
        .into_iter()
        .map(|(name, value)| format!("{name}={value:?}"))
        .collect();
    format!(
        "{:?} {:?} {:?} {path:?} {}",
        caller.kind,
        caller.role,
        caller.account,
        read.join("&")
    )
}

/// The query string of `request` as pairs.
pub(super) fn query(request: &Request<Bytes>) -> HashMap<String, String> {
    request
        .uri()
        .query()
        .unwrap_or_default()
        .split('&')
        .filter_map(|pair| pair.split_once('='))
        .map(|(key, value)| (decoded(key), decoded(value)))
        .collect()
}

/// `text` from a query string, as a form encodes it: `+` is a space and
/// `%XX` a byte, so `project%3Aweb` reads as `project:web`. A `%` that
/// starts no pair of hex digits stays as it is, and bytes that are not
/// UTF-8 read as the replacement character.
pub(super) fn decoded(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        let hex = |byte: u8| char::from(byte).to_digit(16);
        match bytes[at] {
            b'+' => out.push(b' '),
            b'%' if at + 2 < bytes.len() => match (hex(bytes[at + 1]), hex(bytes[at + 2])) {
                (Some(high), Some(low)) => {
                    out.push(u8::try_from(high * 16 + low).unwrap_or(b'?'));
                    at += 3;
                    continue;
                }
                _ => out.push(b'%'),
            },
            byte => out.push(byte),
        }
        at += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// `part` of a path with each `%XX` read as its byte, once, as
/// `encodeURIComponent` writes a principal's colon. A `+` is itself in a
/// path. None where an escape is broken or the bytes are not UTF-8.
pub(super) fn unescaped(part: &str) -> Option<String> {
    let mut bytes = part.bytes();
    let mut out = Vec::with_capacity(part.len());
    while let Some(byte) = bytes.next() {
        if byte == b'%' {
            let high = char::from(bytes.next()?).to_digit(16)?;
            let low = char::from(bytes.next()?).to_digit(16)?;
            out.push(u8::try_from(high * 16 + low).ok()?);
        } else {
            out.push(byte);
        }
    }
    String::from_utf8(out).ok()
}

/// The number `asked` names as `name`, or none where it names none. One
/// that does not read is refused, so a client whose cursor broke is told,
/// and does not read the first page again and again.
pub(super) fn numbered<Number: std::str::FromStr>(
    asked: &HashMap<String, String>,
    name: &str,
) -> Result<Option<Number>, Refusal> {
    asked
        .get(name)
        .map(|text| {
            text.parse()
                .map_err(|_| bad(format!("`{name}` is not a number this route reads.")))
        })
        .transpose()
}
