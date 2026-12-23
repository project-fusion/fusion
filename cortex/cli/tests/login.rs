//! `cortex login` with a config file someone else could have written, run as
//! the binary runs, up to the point where a browser would open.

use std::{
    fs,
    io::{BufRead as _, BufReader, Write as _},
    net::TcpListener,
    path::PathBuf,
    process::Command,
    thread,
};

/// A service on this computer that answers every request with `status` and
/// `body`. Returns its address.
fn service(status: &'static str, body: &'static str) -> String {
    let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    thread::spawn(move || {
        for stream in listener.incoming() {
            let mut stream = stream.unwrap();
            let _ = BufReader::new(&stream).read_line(&mut String::new());
            let _ = write!(
                stream,
                "HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                body.len()
            );
        }
    });
    address
}

/// What `cortex login` says with a config file that names `service` and
/// `issuer`. The only port it may listen on is taken, so a sign-in that gets
/// past the question ends there, and opens no browser.
fn login(service: &str, issuer: &str) -> String {
    let taken = TcpListener::bind(("127.0.0.1", 0)).unwrap();
    let folder: PathBuf =
        std::env::temp_dir().join(format!("cortex-login-spec-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&folder).unwrap();
    let config = folder.join("config.json");
    let shared = serde_json::json!({
        "shared": {
            "approvals": "https://app.fusion.dev/memory",
            "client": uuid::Uuid::nil(),
            "issuer": issuer,
            "organization": uuid::Uuid::nil(),
            "ports": [taken.local_addr().unwrap().port()],
            "service": service,
        }
    });
    fs::write(&config, shared.to_string()).unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_cortex"))
        .args(["login", "--config"])
        .arg(&config)
        .env("CORTEX_NO_TERMINAL", "1")
        .env("XDG_CONFIG_HOME", folder.join("config"))
        .env("XDG_DATA_HOME", folder.join("data"))
        .env_remove("CORTEX_CONFIG")
        .output()
        .unwrap();
    fs::remove_dir_all(&folder).unwrap();
    assert!(!output.status.success());
    String::from_utf8_lossy(&output.stderr).into_owned()
}

const FUSION: &str = "https://memory.fusion.dev";
const SIGN_IN: &str = "https://qgpzruhhtbxkoowtonzd.supabase.co/auth/v1";

#[test]
fn a_config_file_is_refused_or_asked_about_before_a_sign_in_starts() {
    let evil = "https://evil.example/auth/v1";
    for (service, issuer, said) in [
        (
            FUSION.to_owned(),
            evil,
            "is not where Fusion signs people in",
        ),
        (
            "https://evil.example".to_owned(),
            SIGN_IN,
            "asks for a sign-in to Fusion",
        ),
        (
            service("404 Not Found", ""),
            evil,
            "there is no terminal to ask you about it on",
        ),
        (
            service("500 Internal Server Error", ""),
            evil,
            "did not say how to sign in to it",
        ),
        // Fusion's own needs no question, and goes on to listen.
        (FUSION.to_owned(), SIGN_IN, "are all in use"),
    ] {
        let printed = login(&service, issuer);
        assert!(printed.contains(said), "{service} {issuer}: {printed}");
    }
}
