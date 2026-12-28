//! The Model Context Protocol, as `helix mcp` and `cortex mcp` speak it.
//!
//! **It reads a message and shapes an answer, and does neither's work.** A
//! tool call is handed back for the server to run, since one server waits on
//! a network and the other never does, and each reads its own stdin.
//!
//! **JSON-RPC by hand rather than a framework.** The protocol surface used here
//! is a few methods and a handful of shapes, and the alternative is a
//! dependency whose version has to be kept in step with whatever a client
//! speaks. The versions it speaks are a constant with their dates in it.

use std::io::Write;

use serde_json::{json, Value};

use crate::{
    error::{Failure, Outcome},
    exit::Code,
};

/// The handshake revisions this speaks, newest first.
///
/// A client that opens with `initialize` and asks for one of these is answered
/// in it, and any other is answered with the newest, which is the negotiation
/// the specification asks for.
const PROTOCOLS: [&str; 4] = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

/// The per-request revision this speaks.
///
/// **Both eras on one pipe**, which the specification allows a server: a
/// request carrying its version in `_meta` is served by this revision's rules,
/// with no handshake and no state, and `initialize` selects the old ones. A
/// client of both eras probes with `server/discover`, which this answers.
const MODERN: &str = "2026-07-28";

/// The `_meta` keys this revision reads and writes.
const VERSION_KEY: &str = "io.modelcontextprotocol/protocolVersion";
const CAPABILITIES_KEY: &str = "io.modelcontextprotocol/clientCapabilities";
const CLIENT_KEY: &str = "io.modelcontextprotocol/clientInfo";
const SERVER_KEY: &str = "io.modelcontextprotocol/serverInfo";

/// What a request is refused with: a JSON-RPC error's code and message.
pub type Refused = (i64, String);

/// What a server says about itself.
pub struct Server {
    /// The tools it offers, as `tools/list` answers them.
    pub catalog: fn() -> Value,
    /// What the client is told once: under 2,048 characters, where one client
    /// cuts what it shows.
    pub instructions: &'static str,
    pub name: &'static str,
    pub title: &'static str,
    pub version: &'static str,
}

/// One message, read.
pub struct Message {
    /// The client's name, where this message says it.
    pub client: Option<String>,
    pub step: Step,
}

/// What to do about a message.
pub enum Step {
    /// A tool to run. [`Server::answer`] shapes what it gives.
    Call(Call),
    /// Nothing: a notification, which by specification gets no response at
    /// all, since a reply to one is a message a client cannot match.
    Nothing,
    /// An answer to send.
    Reply(Value),
}

/// A tool call to run.
pub struct Call {
    pub arguments: Option<Value>,
    pub name: String,
    id: Value,
    modern: bool,
}

impl Server {
    /// Reads one message, and answers it where it asks for no tool.
    ///
    /// A malformed request is answered with an error object, because a client
    /// that sends one bad message is still a client.
    #[must_use]
    pub fn read(&self, line: &str) -> Message {
        let only = |step| Message { client: None, step };
        let request: Value = match serde_json::from_str(line) {
            Ok(request) => request,
            Err(why) => {
                return only(Step::Reply(error(&Value::Null, -32700, &why.to_string())));
            }
        };
        // No id means a notification.
        let (Some(method), Some(id)) = (
            request.get("method").and_then(Value::as_str),
            request.get("id"),
        ) else {
            return only(Step::Nothing);
        };
        let meta = request.pointer("/params/_meta");
        let Some(asked) = meta.and_then(|meta| meta.get(VERSION_KEY)) else {
            if method == "server/discover" {
                return only(Step::Reply(error(
                    id,
                    -32602,
                    &format!("server/discover needs `{VERSION_KEY}` in `_meta`"),
                )));
            }
            let client = (method == "initialize")
                .then(|| request["params"]["clientInfo"]["name"].as_str())
                .flatten()
                .map(str::to_owned);
            return Message {
                client,
                step: self.step(&request, method, id, false),
            };
        };
        if asked.as_str() != Some(MODERN) {
            return only(Step::Reply(json!({
                "error": {
                    "code": -32022,
                    "data": { "requested": asked, "supported": supported() },
                    "message": "Unsupported protocol version",
                },
                "id": id,
                "jsonrpc": "2.0",
            })));
        }
        if meta.and_then(|meta| meta.get(CAPABILITIES_KEY)).is_none() {
            return only(Step::Reply(error(
                id,
                -32602,
                &format!("`_meta` needs `{CAPABILITIES_KEY}`"),
            )));
        }
        let step = match method {
            "server/discover" => Step::Reply(self.shaped(
                id,
                true,
                Ok(json!({
                    "capabilities": { "tools": {} },
                    "instructions": self.instructions,
                    "supportedVersions": supported(),
                })),
            )),
            "initialize" => Step::Reply(error(
                id,
                -32601,
                &format!("initialize is not part of {MODERN}; send each request with its `_meta`"),
            )),
            _ => self.step(&request, method, id, true),
        };
        Message {
            client: meta
                .and_then(|meta| meta[CLIENT_KEY]["name"].as_str())
                .map(str::to_owned),
            step,
        }
    }

    /// The answer to a tool call, in the revision it was asked in.
    #[must_use]
    pub fn answer(&self, call: &Call, payload: Result<Value, Refused>) -> Value {
        self.shaped(&call.id, call.modern, payload)
    }

    /// What one request asks for, in either revision.
    fn step(&self, request: &Value, method: &str, id: &Value, modern: bool) -> Step {
        let params = &request["params"];
        let payload = match method {
            "initialize" => {
                let spoken = params["protocolVersion"]
                    .as_str()
                    .and_then(|asked| PROTOCOLS.iter().find(|known| **known == asked))
                    .unwrap_or(&PROTOCOLS[0]);
                Ok(json!({
                    "capabilities": { "tools": {} },
                    "instructions": self.instructions,
                    "protocolVersion": spoken,
                    "serverInfo": self.info(),
                }))
            }
            // Answered with an empty result, as the specification requires of
            // every receiver, so a client checking the server is alive is told
            // so.
            "ping" => Ok(json!({})),
            "tools/call" => {
                return Step::Call(Call {
                    arguments: params.get("arguments").cloned(),
                    id: id.clone(),
                    modern,
                    name: params["name"].as_str().unwrap_or_default().to_owned(),
                });
            }
            "tools/list" => Ok(json!({ "tools": (self.catalog)() })),
            _ => Err((-32601, format!("no method named {method}"))),
        };
        Step::Reply(self.shaped(id, modern, payload))
    }

    /// A result or an error, with each per-request result marked complete and
    /// signed.
    fn shaped(&self, id: &Value, modern: bool, payload: Result<Value, Refused>) -> Value {
        match payload {
            Ok(mut payload) => {
                if modern {
                    payload["resultType"] = json!("complete");
                    payload["_meta"] = json!({ SERVER_KEY: self.info() });
                }
                json!({ "id": id, "jsonrpc": "2.0", "result": payload })
            }
            Err((code, message)) => error(id, code, &message),
        }
    }

    /// The server's name and version, as both eras report them.
    fn info(&self) -> Value {
        json!({ "name": self.name, "title": self.title, "version": self.version })
    }
}

/// A tool's result with its structured content and the same as text.
#[must_use]
pub fn structured(text: &str, structured: &Value) -> Value {
    json!({
        "content": [{ "text": text, "type": "text" }],
        "isError": false,
        "structuredContent": structured,
    })
}

/// What a tool that failed says.
///
/// **A tool failure is a result, not a protocol error.** The specification is
/// explicit and the reason is practical: a model can read `isError` and try
/// again, where a JSON-RPC error is the transport saying the call never
/// happened.
#[must_use]
pub fn failed(text: &str) -> Value {
    json!({
        "content": [{ "text": text, "type": "text" }],
        "isError": true,
    })
}

/// Sends one reply, and says whether the client is still there.
///
/// Newline-delimited, and flushed every time. A client is blocked reading a
/// line, so a buffered reply is a hang rather than a slow answer.
///
/// # Errors
///
/// [`Failure`] on a genuine write failure. **A closed pipe is not one**: a
/// client that has finished and gone is the normal end of a session, and it is
/// also what `helix mcp | head` looks like.
pub fn send(output: &mut impl Write, reply: &Value) -> Outcome<bool> {
    match writeln!(output, "{reply}").and_then(|()| output.flush()) {
        Ok(()) => Ok(true),
        Err(why) if why.kind() == std::io::ErrorKind::BrokenPipe => Ok(false),
        Err(why) => Err(Failure::new(
            Code::Internal,
            "cannot write to stdout",
            why.to_string(),
        )),
    }
}

fn supported() -> Vec<&'static str> {
    let mut all = vec![MODERN];
    all.extend(PROTOCOLS);
    all
}

fn error(id: &Value, code: i64, message: &str) -> Value {
    json!({ "error": { "code": code, "message": message }, "id": id, "jsonrpc": "2.0" })
}
