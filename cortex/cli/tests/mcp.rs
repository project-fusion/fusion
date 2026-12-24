//! `cortex mcp`, run as an MCP client runs it: requests on stdin, answers on
//! stdout, against a memory service made for the test on this computer.

use std::{
    io::{BufRead as _, BufReader, Read as _, Write as _},
    net::TcpListener,
    path::PathBuf,
    process::{Command, Stdio},
    sync::{Arc, Mutex},
};

use fusion_cortex_engram::{Scope, Trust};
use serde_json::{json, Value};
use uuid::Uuid;

const HELD: Uuid = Uuid::from_u128(2);

/// What the service was asked: the request line, and the body as text.
type Asked = Arc<Mutex<Vec<(String, String)>>>;

/// A memory service that holds one fact to use, one held and one contested.
fn service() -> (String, Asked) {
    let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let asked = Asked::default();
    let seen = Arc::clone(&asked);
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let mut stream = stream.unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            let mut length = 0;
            loop {
                let mut header = String::new();
                reader.read_line(&mut header).unwrap();
                if header.trim().is_empty() {
                    break;
                }
                if let Some(value) = header.to_lowercase().strip_prefix("content-length:") {
                    length = value.trim().parse().unwrap();
                }
            }
            let mut body = vec![0; length];
            reader.read_exact(&mut body).unwrap();
            let target = line.split(" HTTP").next().unwrap().to_owned();
            let answer = answer(&target);
            seen.lock()
                .unwrap()
                .push((target, String::from_utf8(body).unwrap()));
            let answer = answer.to_string();
            write!(
                stream,
                "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{answer}",
                answer.len()
            )
            .unwrap();
        }
    });
    (base, asked)
}

fn answer(target: &str) -> Value {
    let fact = |id: u128, content: &str, held: bool| {
        json!({
            "id": Uuid::from_u128(id),
            "content": content,
            "scope": Scope::Organization,
            "trust": Trust::Workspace,
            "confidence": 0.9,
            "held": held,
            "contests": null,
        })
    };
    let organization = Uuid::from_u128(7);
    if target == "POST /v1/token" {
        json!({ "token": "service" })
    } else if target == format!("POST /v1/{organization}/nearest") {
        json!({
            "ranking": "words",
            "facts": [
                { "fact": fact(1, "Deploys are on Fridays.", false), "score": 0.9, "status": "current", "contests": [] },
                { "fact": fact(2, "HELDTEXT", true), "score": 0.8, "status": "current", "contests": [] },
                { "fact": fact(3, "RIVALTEXT", false), "score": 0.7, "status": "contested", "contests": [Uuid::from_u128(4)] },
            ],
        })
    } else if target == format!("GET /v1/{organization}/facts/{HELD}/why") {
        json!({ "fact": fact(2, "HELDTEXT", true), "sources": [], "reinforcements": [] })
    } else if target == format!("GET /v1/{organization}/requests") {
        json!({ "requests": [] })
    } else if target == format!("POST /v1/{organization}/requests") {
        json!({ "request": { "id": Uuid::from_u128(9) } })
    } else {
        json!({ "sources": [{ "name": "fusion-work", "kinds": ["pr"], "trusted_kinds": [], "items": 12 }] })
    }
}

/// A person's config and data folders, removed when the test ends.
struct Home(PathBuf);

impl Home {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("cortex-mcp-{}", Uuid::now_v7()));
        std::fs::create_dir_all(dir.join("config/cortex")).unwrap();
        std::fs::create_dir_all(dir.join("data/cortex")).unwrap();
        Self(dir)
    }

    /// Signs in to the service at `base`, as `cortex login` leaves it.
    fn signed_in(base: &str) -> Self {
        let home = Self::new();
        std::fs::write(
            home.0.join("config/cortex/config.json"),
            json!({ "shared": {
                "approvals": "https://app.example.com/memory/7",
                "client": Uuid::nil(),
                "issuer": base,
                "organization": Uuid::from_u128(7),
                "service": base,
            } })
            .to_string(),
        )
        .unwrap();
        let path = home.0.join("data/cortex/credentials.json");
        std::fs::write(
            &path,
            json!({
                "access": "access",
                "client": Uuid::nil(),
                "expires_at": "2099-01-01T00:00:00Z",
                "issuer": base,
                "organization": Uuid::from_u128(7),
                "refresh": "refresh",
                "service": base,
                "sign_in": Uuid::from_u128(5),
            })
            .to_string(),
        )
        .unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt as _;
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
        }
        home
    }

    /// Sends `requests`, closes the pipe, and returns what came back.
    fn send(&self, requests: &[Value]) -> Vec<Value> {
        let mut child = Command::new(env!("CARGO_BIN_EXE_cortex"))
            .arg("mcp")
            .current_dir(&self.0)
            .env("XDG_CONFIG_HOME", self.0.join("config"))
            .env("XDG_DATA_HOME", self.0.join("data"))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let mut input = child.stdin.take().unwrap();
        for request in requests {
            writeln!(input, "{request}").unwrap();
        }
        drop(input);
        let output = child.wait_with_output().unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8(output.stdout)
            .unwrap()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    }
}

impl Drop for Home {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn call(id: u32, name: &str, arguments: &Value) -> Value {
    json!({
        "id": id,
        "jsonrpc": "2.0",
        "method": "tools/call",
        "params": { "arguments": arguments, "name": name },
    })
}

fn hello() -> Value {
    json!({
        "id": 0,
        "jsonrpc": "2.0",
        "method": "initialize",
        "params": {
            "capabilities": {},
            "clientInfo": { "name": "Claude Code", "version": "1" },
            "protocolVersion": "2025-06-18",
        },
    })
}

#[test]
fn it_answers_both_protocol_revisions_and_offers_no_way_to_approve() {
    let home = Home::new();
    let meta = |version: &str| {
        json!({
            "io.modelcontextprotocol/clientCapabilities": {},
            "io.modelcontextprotocol/protocolVersion": version,
        })
    };
    let answers = home.send(&[
        hello(),
        json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }),
        json!({ "id": 1, "jsonrpc": "2.0", "method": "tools/list" }),
        json!({ "id": 2, "jsonrpc": "2.0", "method": "server/discover", "params": { "_meta": meta("2026-07-28") } }),
        json!({ "id": 3, "jsonrpc": "2.0", "method": "tools/list", "params": { "_meta": meta("1999-01-01") } }),
        call(4, "cortex_approve", &json!({})),
        call(5, "cortex_recall", &json!({ "question": "When are deploys?" })),
    ]);
    assert_eq!(answers.len(), 6, "a notification is not answered");
    assert_eq!(answers[0]["result"]["protocolVersion"], "2025-06-18");
    let names: Vec<&str> = answers[1]["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|tool| tool["name"].as_str().unwrap())
        .collect();
    assert_eq!(
        names,
        [
            "cortex_recall",
            "cortex_why",
            "cortex_remember",
            "cortex_sources"
        ]
    );
    assert_eq!(answers[2]["result"]["resultType"], "complete");
    assert_eq!(answers[3]["error"]["code"], -32022);
    assert_eq!(answers[4]["error"]["code"], -32602);
    assert_eq!(answers[5]["result"]["isError"], true, "nobody is signed in");
    assert!(answers[5]["result"]["content"][0]["text"]
        .as_str()
        .unwrap()
        .contains("cortex login"));
}

#[test]
fn a_held_or_contested_fact_never_reaches_the_client_as_text() {
    let (base, _) = service();
    let home = Home::signed_in(&base);
    let answers = home.send(&[
        hello(),
        call(
            1,
            "cortex_recall",
            &json!({ "question": "When are deploys?" }),
        ),
        call(2, "cortex_why", &json!({ "fact": HELD })),
        call(3, "cortex_sources", &json!({})),
    ]);
    let recalled = &answers[1]["result"];
    assert_eq!(recalled["isError"], false, "{recalled}");
    assert_eq!(
        recalled["structuredContent"]["facts"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    let left_out = recalled["structuredContent"]["left_out"]
        .as_array()
        .unwrap();
    assert_eq!(left_out[0]["status"], "held");
    assert_eq!(left_out[1]["status"], "contested");
    assert_eq!(answers[2]["result"]["isError"], false, "{}", answers[2]);
    for answer in &answers {
        let answer = answer.to_string();
        assert!(!answer.contains("HELDTEXT") && !answer.contains("RIVALTEXT"));
    }
    assert!(recalled["content"][0]["text"]
        .as_str()
        .unwrap()
        .contains("<untrusted"));
    assert!(answers[3]["result"]["content"][0]["text"]
        .as_str()
        .unwrap()
        .contains("fusion-work: 12 items"));
}

#[test]
fn a_note_is_asked_for_as_untrusted_text_and_said_to_be_waiting() {
    let (base, asked) = service();
    let home = Home::signed_in(&base);
    let answers = home.send(&[
        hello(),
        call(
            1,
            "cortex_remember",
            &json!({ "note": "Deploys moved to Mondays." }),
        ),
        call(2, "cortex_remember", &json!({ "note": "x".repeat(2_001) })),
        call(3, "cortex_remember", &json!({})),
    ]);
    let kept = &answers[1]["result"];
    assert_eq!(kept["isError"], false, "{kept}");
    assert_eq!(kept["structuredContent"]["state"], "waiting for approval");
    assert!(kept["content"][0]["text"]
        .as_str()
        .unwrap()
        .contains("https://app.example.com/memory/7"));
    assert_eq!(answers[2]["result"]["isError"], true);
    assert_eq!(answers[3]["result"]["isError"], true);
    let asked = asked.lock().unwrap();
    let requests: Vec<Value> = asked
        .iter()
        .filter(|(target, _)| target.starts_with("POST") && target.ends_with("/requests"))
        .map(|(_, body)| serde_json::from_str(body).unwrap())
        .collect();
    assert_eq!(requests.len(), 1);
    assert_eq!(
        requests[0]["purpose"], "ingest",
        "never at a person's trust"
    );
    assert_eq!(requests[0]["via"], "cortex mcp, from Claude Code");
}

/// The command an agent could run beside the MCP server asks no higher where
/// its session has a ceiling, and as the person's statement where none is set.
#[test]
fn a_note_shared_from_a_session_with_a_ceiling_is_asked_for_as_untrusted_text() {
    let (base, asked) = service();
    let home = Home::signed_in(&base);
    for ceiling in [None, Some("untrusted")] {
        let mut command = Command::new(env!("CARGO_BIN_EXE_cortex"));
        command
            .args(["share", "Deploys moved to Mondays."])
            .current_dir(&home.0)
            .env("CORTEX_NO_TERMINAL", "1")
            .env("XDG_CONFIG_HOME", home.0.join("config"))
            .env("XDG_DATA_HOME", home.0.join("data"));
        for name in ["CORTEX_CONFIG", "CORTEX_SCOPE", "CORTEX_SESSION_TRUST"] {
            command.env_remove(name);
        }
        if let Some(level) = ceiling {
            command.env("CORTEX_SESSION_TRUST", level);
        }
        let shared = command.output().unwrap();
        assert!(shared.status.success(), "{shared:?}");
    }
    let asked = asked.lock().unwrap();
    let purposes: Vec<Value> = asked
        .iter()
        .filter(|(target, _)| target.starts_with("POST") && target.ends_with("/requests"))
        .map(|(_, body)| serde_json::from_str::<Value>(body).unwrap()["purpose"].clone())
        .collect();
    assert_eq!(purposes, ["share", "ingest"]);
}
