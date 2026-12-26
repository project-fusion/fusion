//! What a plugin may reach, and the keys only the host holds.
//!
//! **A plugin never holds a key.** It asks for a request, and a [`Gate`]
//! judges it: the host and the method against the [`Grant`] the person
//! approved, and the headers against the ones a plugin may set. Where the
//! grant names a key for that host, the gate adds it after the plugin has let
//! go of the request, and takes every key the grant names out of each answer
//! before the plugin reads it.
//!
//! **A key goes to one host.** It is attached only where three agree: the
//! request's host, the host the grant binds the key to, and the host the key
//! was filed with when the person entered it, which the product's [`Keys`]
//! keeps beside the secret. So neither a changed manifest nor a changed grant
//! sends it anywhere else.
//!
//! **Every request is an event, and one that cannot be recorded is not
//! made.** The product's [`Sink`] is told of each request before it is sent,
//! or why it was refused, and then how it ended. An event holds a key's name
//! and never its value, and no path, query, or body.
//!
//! **What this does not do.** It opens no connection: the embedder sends the
//! request, follows no redirect, so the next address is judged like any
//! other, asks for no compressed answer, and connects only to an address the
//! guard in `net` lets through. A service that answers with a key encoded
//! some other way passes the match, so take the match as a second lock.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use url::Url;

/// What stands where a key's value was taken out.
pub const TAKEN_OUT: &str = "[key]";

/// The shortest secret a key may be. A shorter one could not be taken out of
/// an answer without taking ordinary text with it.
const SHORTEST: usize = 8;

/// The longest format a key may have, so a person reads all of it.
const LONGEST_FORMAT: usize = 64;

/// The longest method a grant names and an event keeps.
const LONGEST_METHOD: usize = 16;

/// What stands at the end of an answer that was cut off, in place of its last
/// bytes. It is the same whatever those were, so it says nothing of a key.
pub const CUT_OFF: &str = "[cut off]";

/// Headers a plugin may not set, beside the ones [`frames`] names. The first
/// two carry a credential, the next name another method than the one that was
/// judged, and the last ask for an answer a key could not be found in:
/// compressed, or in pieces.
const KEPT: &[&str] = &[
    "authorization",
    "cookie",
    "x-http-method",
    "x-http-method-override",
    "x-method-override",
    "accept-encoding",
    "if-range",
    "range",
];

/// Headers that frame or route a request, which neither a plugin nor a key
/// goes in.
const FRAMING: &[&str] = &[
    "connection",
    "content-length",
    "expect",
    "forwarded",
    "host",
    "keep-alive",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
];

/// The start of more headers that route a request.
const ROUTING: &[&str] = &["proxy-", "x-forwarded-"];

/// The entry `header`, as [`as_read`] gives it, frames or routes a request
/// by.
fn frames(header: &str) -> Option<&'static str> {
    let exact = FRAMING.iter().find(|one| **one == header);
    let start = || ROUTING.iter().find(|one| header.starts_with(**one));
    exact.or_else(start).copied()
}

/// A header's name as a server may read it: in lowercase, with `_` as `-`.
fn as_read(name: &str) -> String {
    name.to_ascii_lowercase().replace('_', "-")
}

/// What a plugin may reach. Empty, it reaches nothing.
#[derive(Clone, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(default, deny_unknown_fields)]
pub struct Grant {
    /// The hosts it may reach over HTTPS, each exactly as written, such as
    /// `api.example.com`. `*.example.com` is every name under that one, and
    /// `api.example.com:8443` another port than 443.
    pub hosts: BTreeSet<String>,
    /// The methods it may send, in capitals, such as `GET`.
    pub methods: BTreeSet<String>,
    /// The keys the host attaches, by the name the plugin declares each by.
    pub keys: BTreeMap<String, Key>,
}

/// Where one key goes. It says nothing of the key's value.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Key {
    /// The one host it is attached for, which the grant must reach.
    pub host: String,
    /// The header it goes in, such as `Authorization`. A key never goes in an
    /// address, since servers and proxies log those.
    pub header: String,
    /// The header's value, with `{key}` where the key goes, such as
    /// `Bearer {key}`. It has no `"`.
    pub format: String,
}

impl Grant {
    /// Refuses a grant that does not say plainly what it reaches.
    ///
    /// # Errors
    ///
    /// A sentence naming the host, method, or key, and why.
    pub fn check(&self) -> Result<(), String> {
        for host in &self.hosts {
            let name = host.strip_prefix("*.").unwrap_or(host);
            if !plain_host(name) || (name.len() < host.len() && !name.contains('.')) {
                return Err(format!("{host} is not a host a grant can name"));
            }
        }
        for method in &self.methods {
            let known = (1..=LONGEST_METHOD).contains(&method.len())
                && method.bytes().all(|byte| byte.is_ascii_uppercase());
            if !known || matches!(method.as_str(), "CONNECT" | "TRACE") {
                return Err(format!("{method} is not a method a grant can name"));
            }
        }
        let mut places = BTreeSet::new();
        for (name, key) in &self.keys {
            if !plain_name(name) {
                return Err(
                    "a key's name is up to 64 lowercase letters, digits, dashes, and underscores"
                        .to_owned(),
                );
            }
            if !plain_host(&key.host) || !self.reaches(&key.host) {
                return Err(format!(
                    "the key {name} is for {}, which the grant does not reach",
                    key.host
                ));
            }
            let header = as_read(&key.header);
            if !token(&header) || frames(&header).is_some() {
                return Err(format!(
                    "the key {name} goes in {}, which is not a header a key can go in",
                    key.header
                ));
            }
            if key.format.matches("{key}").count() != 1
                || !visible(&key.format)
                // It is shown to the person in quotes, so it may not end them.
                || key.format.contains('"')
                || key.format.len() > LONGEST_FORMAT
            {
                return Err(format!(
                    "the format of the key {name} is one short line with a single {{key}} and no quotes in it"
                ));
            }
            if !places.insert((key.host.clone(), header)) {
                return Err(format!(
                    "the key {name} goes in {} for {}, where another key goes",
                    key.header, key.host
                ));
            }
        }
        Ok(())
    }

    /// Whether the grant names `host`, which has its port where that is not
    /// 443.
    pub fn reaches(&self, host: &str) -> bool {
        self.hosts.iter().any(|one| covers(one, host))
    }

    /// What this grant reaches that `before` did not, a sentence for each, so
    /// an update that widens a grant is shown to the person as new.
    ///
    /// # Errors
    ///
    /// As [`Grant::check`], so nothing a grant holds can pass for a sentence.
    pub fn widens(&self, before: &Self) -> Result<Vec<String>, String> {
        self.check()?;
        let mut said = Vec::new();
        for host in &self.hosts {
            if !before.hosts.iter().any(|one| covers(one, host)) {
                said.push(format!("It reaches {host}."));
            }
        }
        for method in self.methods.difference(&before.methods) {
            said.push(format!("It sends {method} requests."));
        }
        for (name, key) in &self.keys {
            if before.keys.get(name) != Some(key) {
                said.push(format!(
                    "It uses the key {name}, sent to {} alone, in the header \"{}: {}\".",
                    key.host, key.header, key.format
                ));
            }
        }
        Ok(said)
    }

    /// The keys of `before` this grant sends to another host or no longer
    /// names. A product drops the secret of each, and the person enters it
    /// again after they read where it goes now.
    pub fn moved(&self, before: &Self) -> Vec<String> {
        before
            .keys
            .iter()
            .filter(|(name, key)| self.keys.get(*name).is_none_or(|now| now.host != key.host))
            .map(|(name, _)| name.clone())
            .collect()
    }
}

/// Whether the granted `one` covers `host`: the same, or a name under a `*.`,
/// at the same port. A wider `*.` covers a narrower one.
fn covers(one: &str, host: &str) -> bool {
    let Some(under) = one.strip_prefix("*.") else {
        return one == host;
    };
    let name = host.strip_prefix("*.").unwrap_or(host);
    (name.len() < host.len() && name == under)
        || name
            .strip_suffix(under)
            .is_some_and(|front| front.len() > 1 && front.ends_with('.'))
}

/// Whether `host` is written as the URL parser writes it, so what a person
/// reads is what a request is held to: lowercase, in its ASCII form, with no
/// path, no user name, and no `:443`.
fn plain_host(host: &str) -> bool {
    !host.is_empty()
        && !host.contains('*')
        && !host.ends_with('.')
        && Url::parse(&format!("https://{host}/"))
            .is_ok_and(|url| url.as_str() == format!("https://{host}/") && named(&url) == host)
}

/// The host `url` reaches, with its port where that is not 443.
fn named(url: &Url) -> String {
    let host = url.host_str().unwrap_or_default();
    url.port()
        .map_or_else(|| host.to_owned(), |port| format!("{host}:{port}"))
}

/// Whether `name` can be a key's name, which a person reads and a store files
/// by.
fn plain_name(name: &str) -> bool {
    (1..=64).contains(&name.len())
        && name.bytes().all(|byte| {
            byte.is_ascii_lowercase() || byte.is_ascii_digit() || matches!(byte, b'-' | b'_')
        })
}

/// Whether `name` is a header's name.
fn token(name: &str) -> bool {
    !name.is_empty()
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

/// Whether `value` can be a header's value: one line, with nothing hidden.
fn visible(value: &str) -> bool {
    value.bytes().all(|byte| (0x20..0x7f).contains(&byte))
}

/// A key's value. It is never shown, by `Debug` or anything else here.
#[derive(Clone, Eq, PartialEq)]
pub struct Secret(String);

impl Secret {
    /// Takes `value` as a secret.
    ///
    /// # Errors
    ///
    /// A sentence, without the value, where it is too short to be a key or is
    /// not one line of plain characters.
    pub fn new(value: impl Into<String>) -> Result<Self, String> {
        let value = value.into();
        if value.len() < SHORTEST {
            return Err(format!("a key has at least {SHORTEST} characters"));
        }
        if !visible(&value) || value.contains(' ') {
            return Err("a key is one word of plain characters".to_owned());
        }
        Ok(Self(value))
    }

    /// The value, for the one who sends the request.
    pub fn reveal(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for Secret {
    fn fmt(&self, into: &mut fmt::Formatter<'_>) -> fmt::Result {
        into.write_str(TAKEN_OUT)
    }
}

/// A key as the product's store holds it: the secret, and the host it was
/// bound to as the person entered it, kept together.
#[derive(Clone, Debug)]
pub struct Held {
    pub host: String,
    pub secret: Secret,
}

/// Where a product keeps its plugins' keys, such as a keychain on a computer
/// or a secret store in the cloud. This crate keeps none.
pub trait Keys: Send + Sync {
    /// The key `plugin` declares as `name`, or none where none was entered.
    ///
    /// # Errors
    ///
    /// A sentence saying why the store could not be read, without a key's
    /// value.
    fn held(&self, plugin: &str, name: &str) -> Result<Option<Held>, String>;
}

/// Where a product keeps the events, such as the session's trace.
pub trait Sink: Send + Sync {
    /// Keeps `event`.
    ///
    /// # Errors
    ///
    /// A sentence saying why it could not. A request whose event was not kept
    /// is not made.
    fn record(&self, event: &Event) -> Result<(), String>;
}

/// Who asks: the plugin, at the digest that runs, in the world it speaks.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Caller {
    /// `publisher/name`.
    pub plugin: String,
    /// The call this is, by an id no other call has.
    pub call: String,
    /// The SHA-256 of what runs.
    pub digest: String,
    /// Such as `fusion:tools@2`.
    pub world: String,
}

/// One request, or how it ended.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    #[serde(flatten)]
    pub caller: Caller,
    /// The request's number in its call, which the event that ends it carries
    /// too.
    pub request: u64,
    /// When, in milliseconds since 1970.
    pub at: u64,
    /// In capitals, or empty where what was asked for is no method.
    pub method: String,
    /// The host, or empty where the address names none.
    pub host: String,
    #[serde(flatten)]
    pub what: What,
}

/// What an [`Event`] says happened.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", tag = "event")]
pub enum What {
    /// It was allowed, with these keys attached, by name.
    Asked { keys: Vec<String> },
    /// It was not made.
    Refused { why: String },
    /// It was answered. What an answer holds is always untrusted.
    #[serde(rename_all = "camelCase")]
    Answered {
        status: u16,
        bytes: u64,
        /// It was cut off before its own end, as at a limit.
        cut: bool,
        milliseconds: u64,
        untrusted: bool,
    },
    /// It was sent, and its answer was never read to an end.
    Failed { milliseconds: u64 },
}

/// Judges one call's requests, and holds the keys its grant names for as long
/// as the call runs.
pub struct Gate {
    caller: Caller,
    grant: Grant,
    held: BTreeMap<String, Held>,
    requests: AtomicU64,
    /// Every key the grant names that is set, the longest first, so one that
    /// begins with another goes whole. **Each answer is held to all of them**,
    /// since a service may show in one what an earlier request sent.
    secrets: Vec<Secret>,
    sink: Arc<dyn Sink>,
}

impl Gate {
    /// A gate for one call of `caller`, under `grant`. It reads each key the
    /// grant names once, here. One that is not set stops only the requests
    /// that need it.
    ///
    /// # Errors
    ///
    /// As [`Grant::check`], or a sentence where a key could not be read.
    pub fn new(
        caller: Caller,
        grant: Grant,
        keys: &dyn Keys,
        sink: Arc<dyn Sink>,
    ) -> Result<Self, String> {
        grant.check()?;
        let mut held = BTreeMap::new();
        for name in grant.keys.keys() {
            if let Some(key) = keys.held(&caller.plugin, name)? {
                held.insert(name.clone(), key);
            }
        }
        let mut secrets: Vec<Secret> = held.values().map(|key: &Held| key.secret.clone()).collect();
        secrets.sort_by_key(|secret| std::cmp::Reverse(secret.0.len()));
        Ok(Self {
            caller,
            grant,
            held,
            requests: AtomicU64::new(0),
            secrets,
            sink,
        })
    }

    /// Judges a request the plugin asks for, and attaches its keys. The
    /// embedder sends what it gives back, and nothing else.
    ///
    /// # Errors
    ///
    /// A sentence for the plugin, with no key's value in it, where the grant
    /// does not cover the request, a key it needs is missing or was entered
    /// for another host, or the request could not be recorded.
    pub fn request(
        &self,
        method: &str,
        address: &str,
        headers: &[(String, String)],
    ) -> Result<Allowed<'_>, String> {
        let url = Url::parse(address)
            .ok()
            .filter(|url| url.host_str().is_some_and(|host| host.len() <= 253));
        let started = Started {
            gate: self,
            host: url.as_ref().map(named).unwrap_or_default(),
            // What is no method is not kept, since a plugin wrote it.
            method: if method.len() <= LONGEST_METHOD
                && method.bytes().all(|byte| byte.is_ascii_uppercase())
            {
                method.to_owned()
            } else {
                String::new()
            },
            request: self.requests.fetch_add(1, Ordering::Relaxed),
            since: Instant::now(),
        };
        match self.judge(method, url, headers) {
            Ok((url, headers, keys)) => {
                started.record(What::Asked { keys }).map_err(|why| {
                    format!("the request could not be recorded, so it was not made: {why}")
                })?;
                Ok(Allowed {
                    ended: false,
                    headers,
                    started,
                    url,
                })
            }
            Err(why) => {
                // It is refused either way, for the reason the plugin is told.
                let _unrecorded = started.record(What::Refused { why: why.clone() });
                Err(why)
            }
        }
    }

    fn judge(
        &self,
        method: &str,
        url: Option<Url>,
        headers: &[(String, String)],
    ) -> Result<Judged, String> {
        let url = url
            .filter(|url| {
                url.scheme() == "https"
                    && url.username().is_empty()
                    && url.password().is_none()
                    && url.has_host()
            })
            .ok_or("that is not an https address with a plain host")?;
        let host = named(&url);
        if !self.grant.reaches(&host) {
            return Err(format!("{host} is not a host this plugin may reach"));
        }
        if !self.grant.methods.contains(method) {
            return Err(format!(
                "this plugin may not send that method to {host}. It may send {}",
                self.grant
                    .methods
                    .iter()
                    .map(String::as_str)
                    .collect::<Vec<_>>()
                    .join(", ")
            ));
        }
        let here: Vec<(&String, &Key)> = self
            .grant
            .keys
            .iter()
            .filter(|(_, key)| key.host == host)
            .collect();
        let mut sent = Vec::new();
        for (name, value) in headers {
            if !token(name) || !visible(value) {
                return Err("a header is a name and one line of plain characters".to_owned());
            }
            let read = as_read(name);
            let kept = KEPT.iter().find(|one| **one == read).copied();
            if let Some(one) = kept.or_else(|| frames(&read)) {
                return Err(format!("a plugin may not set the header {one}"));
            }
            if let Some((_, key)) = here.iter().find(|(_, key)| as_read(&key.header) == read) {
                return Err(format!(
                    "a plugin may not set the header {}, where a key goes",
                    key.header
                ));
            }
            sent.push((name.clone(), Secret(value.clone())));
        }
        let mut names = Vec::new();
        for (name, key) in here {
            let held = self
                .held
                .get(name)
                .ok_or_else(|| format!("the key {name} is not set"))?;
            if held.host != host {
                return Err(format!(
                    "the key {name} was entered for {}, so it is not sent to {host}",
                    held.host
                ));
            }
            sent.push((
                key.header.clone(),
                Secret(key.format.replace("{key}", held.secret.reveal())),
            ));
            names.push(name.clone());
        }
        Ok((url, sent, names))
    }

    /// `text`, which the plugin gives back as its answer or its error, with
    /// every key its grant names taken out.
    pub fn said(&self, text: &str) -> String {
        String::from_utf8_lossy(&whole(&self.secrets, text.as_bytes())).into_owned()
    }
}

/// What a request is sent as: its address, its headers, and the names of the
/// keys among them.
type Judged = (Url, Vec<(String, Secret)>, Vec<String>);

/// A request that was numbered and timed.
struct Started<'gate> {
    gate: &'gate Gate,
    host: String,
    method: String,
    request: u64,
    since: Instant,
}

impl Started<'_> {
    fn record(&self, what: What) -> Result<(), String> {
        let at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |since| millis(since.as_millis()));
        self.gate.sink.record(&Event {
            caller: self.gate.caller.clone(),
            request: self.request,
            at,
            method: self.method.clone(),
            host: self.host.clone(),
            what,
        })
    }

    fn milliseconds(&self) -> u64 {
        millis(self.since.elapsed().as_millis())
    }
}

fn millis(count: u128) -> u64 {
    u64::try_from(count).unwrap_or(u64::MAX)
}

/// A request the grant covers, with its keys attached. Dropped before its
/// answer ends, it is recorded as failed.
pub struct Allowed<'gate> {
    ended: bool,
    headers: Vec<(String, Secret)>,
    started: Started<'gate>,
    url: Url,
}

impl fmt::Debug for Allowed<'_> {
    fn fmt(&self, into: &mut fmt::Formatter<'_>) -> fmt::Result {
        into.debug_struct("Allowed")
            .field("host", &self.started.host)
            .field("method", &self.started.method)
            .field("headers", &self.headers)
            .finish_non_exhaustive()
    }
}

impl<'gate> Allowed<'gate> {
    /// The address as it was judged, which is the one to connect to.
    pub fn url(&self) -> &Url {
        &self.url
    }

    /// The method, as it was judged.
    pub fn method(&self) -> &str {
        &self.started.method
    }

    /// Every header to send, the keys' among them.
    pub fn headers(&self) -> impl Iterator<Item = (&str, &str)> {
        self.headers
            .iter()
            .map(|(name, value)| (name.as_str(), value.reveal()))
    }

    /// Takes the answer's head. The plugin reads the body through what this
    /// gives back.
    ///
    /// # Errors
    ///
    /// A sentence where the grant has a key and the answer came compressed,
    /// which was not asked for, and in which a key could not be found.
    pub fn answered(
        self,
        status: u16,
        headers: &[(String, String)],
    ) -> Result<Answer<'gate>, String> {
        let secrets = &self.started.gate.secrets;
        let packed = headers.iter().any(|(name, value)| {
            name.eq_ignore_ascii_case("content-encoding")
                && !value.trim().is_empty()
                && !value.trim().eq_ignore_ascii_case("identity")
        });
        if packed && !secrets.is_empty() {
            return Err(format!(
                "{} answered compressed, which was not asked for",
                self.started.host
            ));
        }
        let headers = headers
            .iter()
            // A cookie signs its holder in, as a key does.
            .filter(|(name, _)| !name.to_ascii_lowercase().starts_with("set-cookie"))
            .map(|(name, value)| {
                let clean = |text: &str| {
                    String::from_utf8_lossy(&whole(secrets, text.as_bytes())).into_owned()
                };
                (clean(name), clean(value))
            })
            .collect();
        Ok(Answer {
            bytes: 0,
            headers,
            scrub: Scrub::new(secrets),
            status,
            allowed: self,
        })
    }
}

impl Drop for Allowed<'_> {
    fn drop(&mut self) {
        if !self.ended {
            // It is over either way, so there is nobody left to refuse.
            let milliseconds = self.started.milliseconds();
            let _unrecorded = self.started.record(What::Failed { milliseconds });
        }
    }
}

/// An answer, read a piece at a time with the keys taken out.
pub struct Answer<'gate> {
    allowed: Allowed<'gate>,
    bytes: u64,
    /// The headers the plugin may read.
    pub headers: Vec<(String, String)>,
    scrub: Scrub<'gate>,
    pub status: u16,
}

impl Answer<'_> {
    /// Takes the next piece of the body, and gives back what the plugin may
    /// read by now. As many bytes as the longest key has, less one, wait for the
    /// next piece or the end, whatever they are.
    pub fn read(&mut self, piece: &[u8]) -> Vec<u8> {
        self.bytes = self
            .bytes
            .saturating_add(u64::try_from(piece.len()).unwrap_or(u64::MAX));
        self.scrub.push(piece)
    }

    /// Ends the body, which came whole, and gives back the last of it.
    ///
    /// # Errors
    ///
    /// A sentence where the answer could not be recorded. The embedder then
    /// ends the call.
    pub fn end(self) -> Result<Vec<u8>, String> {
        self.over(false)
    }

    /// Ends the body before its own end, as at a limit or where the
    /// connection broke. The bytes that waited are dropped, and [`CUT_OFF`]
    /// stands in their place.
    ///
    /// # Errors
    ///
    /// As [`Answer::end`].
    pub fn cut(self) -> Result<Vec<u8>, String> {
        self.over(true)
    }

    fn over(mut self, cut: bool) -> Result<Vec<u8>, String> {
        let last = if cut {
            CUT_OFF.as_bytes().to_vec()
        } else {
            self.scrub.finish()
        };
        self.allowed.ended = true;
        self.allowed
            .started
            .record(What::Answered {
                status: self.status,
                bytes: self.bytes,
                cut,
                milliseconds: self.allowed.started.milliseconds(),
                untrusted: true,
            })
            .map_err(|why| format!("the answer could not be recorded: {why}"))?;
        Ok(last)
    }
}

/// `text` with every one of `secrets` taken out.
fn whole(secrets: &[Secret], text: &[u8]) -> Vec<u8> {
    let mut scrub = Scrub::new(secrets);
    let mut clean = scrub.push(text);
    clean.extend(scrub.finish());
    clean
}

/// Takes secrets out of bytes that come in pieces, one split across two among
/// them.
///
/// **How much waits never says what waits.** Were only the bytes that could
/// begin a key held back, a plugin that has a service send it guesses would
/// learn the key a character at a time.
struct Scrub<'gate> {
    /// The longest first.
    secrets: &'gate [Secret],
    waits: Vec<u8>,
}

impl<'gate> Scrub<'gate> {
    fn new(secrets: &'gate [Secret]) -> Self {
        Self {
            secrets,
            waits: Vec::new(),
        }
    }

    fn push(&mut self, piece: &[u8]) -> Vec<u8> {
        self.waits.extend_from_slice(piece);
        let longest = self.secrets.first().map_or(1, |secret| secret.0.len());
        self.clean(longest)
    }

    fn finish(&mut self) -> Vec<u8> {
        self.clean(1)
    }

    /// Cleans what waits, as far as `least` bytes are left to judge by.
    fn clean(&mut self, least: usize) -> Vec<u8> {
        let mut clean = Vec::with_capacity(self.waits.len());
        let mut at = 0;
        while self.waits.len() - at >= least {
            let rest = &self.waits[at..];
            let found = self
                .secrets
                .iter()
                .find(|secret| rest.starts_with(secret.0.as_bytes()));
            if let Some(secret) = found {
                clean.extend_from_slice(TAKEN_OUT.as_bytes());
                at += secret.0.len();
            } else {
                clean.push(rest[0]);
                at += 1;
            }
        }
        self.waits.drain(..at);
        clean
    }
}

#[cfg(test)]
mod tests;
