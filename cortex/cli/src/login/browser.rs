//! The sign-in in a browser, and the page it comes back to.

use std::{fmt::Write as _, time::Duration};

use aws_lc_rs::{
    digest,
    rand::{SecureRandom as _, SystemRandom},
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use fusion_rules::error::{Failure, Outcome};
use tokio::{
    io::{AsyncReadExt as _, AsyncWriteExt as _},
    net::TcpListener,
};

use super::{
    place::{host, written, Place},
    tokens::{grant, Tokens},
    WAIT,
};

/// The path on this computer a sign-in for `place` comes back to, which names
/// its service: `/callback/memory.fusion.dev` for Fusion's,
/// `/callback/localhost~8080` for one with a port, and
/// `/callback/example.com/memory` for one with a path.
///
/// **So a platform signs people in for its own service alone.** A platform's
/// tokens name no service, so whoever is handed one can use it at the
/// platform's own. A service can name someone else's platform, or a platform
/// of its own whose page sends the browser on to someone else's. Either way
/// the browser would have to come back to a path that names that service,
/// and a platform returns it only to the addresses it has registered. **A
/// platform registers its own service's path and no other.** `/callback`
/// alone names no service, and a version before this one came back to it for
/// every service, so no platform may register it.
///
/// No two services that listen at once have one path: `~`, `(` and `)` stand
/// where an address has `:`, `[` and `]`, and [`plain`] refuses a host that
/// holds them.
pub(super) fn landing(place: &Place) -> String {
    let named = host(&place.service).unwrap_or_default();
    let url = reqwest::Url::parse(&place.service).ok();
    let port = url
        .as_ref()
        .filter(|url| url.port().is_some() || url.scheme() != "https")
        .and_then(reqwest::Url::port_or_known_default)
        .map_or_else(String::new, |port| format!(":{port}"));
    let under = url
        .as_ref()
        .map_or("", |url| url.path().trim_end_matches('/'));
    let named = format!("{named}{port}")
        .replace(':', "~")
        .replace('[', "(")
        .replace(']', ")");
    format!("/callback/{named}{under}")
}

/// No sign-in came back to `redirect` in time. A platform that does not know
/// that address says so in the browser and sends nothing here, so the address
/// is named: it is what the platform has to register.
pub(super) fn late(redirect: &str) -> Failure {
    Failure::input(
        "not signed in",
        format!(
            "the browser did not come back to {redirect} within five minutes. Where it shows an \
             error about redirect_uri, the platform has not registered that address"
        ),
    )
    .hint("cortex login")
}

/// The platform's tokens for `place`, from a sign-in in the browser.
pub(super) async fn browse(place: &Place, show: impl FnOnce(&str)) -> Outcome<Tokens> {
    place.checked()?;
    let (listener, port) = listen(&place.ports).await?;
    let redirect = format!("http://127.0.0.1:{port}{}", landing(place));
    let verifier = random(32)?;
    let state = random(16)?;
    show(&authorize_url(
        place,
        &redirect,
        &challenge(&verifier),
        &state,
    ));
    let code = tokio::time::timeout(WAIT, callback(&listener, &state, place))
        .await
        .map_err(|_| late(&redirect))??;
    drop(listener);
    grant(
        &place.issuer,
        &[
            ("grant_type", "authorization_code"),
            ("code", &code),
            ("redirect_uri", &redirect),
            ("client_id", &place.client.to_string()),
            ("code_verifier", &verifier),
        ],
    )
    .await
}

/// The first of `ports` free on the loopback address.
pub(super) async fn listen(ports: &[u16]) -> Outcome<(TcpListener, u16)> {
    for &port in ports {
        if let Ok(listener) = TcpListener::bind(("127.0.0.1", port)).await {
            return Ok((listener, port));
        }
    }
    let list: Vec<String> = ports.iter().map(u16::to_string).collect();
    Err(Failure::input(
        "cannot sign in",
        format!("ports {} on this computer are all in use", list.join(", ")),
    )
    .hint("close what holds one of them, such as another cortex login"))
}

/// `bytes` random bytes, as unpadded base64url.
pub(super) fn random(bytes: usize) -> Outcome<String> {
    let mut buffer = vec![0_u8; bytes];
    SystemRandom::new()
        .fill(&mut buffer)
        .map_err(|_| Failure::input("cannot sign in", "this computer gave no random bytes"))?;
    Ok(URL_SAFE_NO_PAD.encode(buffer))
}

/// PKCE's S256 challenge for `verifier`.
pub(super) fn challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(digest::digest(&digest::SHA256, verifier.as_bytes()))
}

pub(super) fn authorize_url(place: &Place, redirect: &str, challenge: &str, state: &str) -> String {
    let query = [
        ("response_type", "code"),
        ("client_id", &place.client.to_string()),
        ("redirect_uri", redirect),
        ("code_challenge", challenge),
        ("code_challenge_method", "S256"),
        ("state", state),
    ];
    format!("{}?{}", place.at("/oauth/authorize"), encoded(&query))
}

pub(super) fn encoded(pairs: &[(&str, &str)]) -> String {
    pairs
        .iter()
        .map(|(name, value)| format!("{}={}", encode(name), encode(value)))
        .collect::<Vec<_>>()
        .join("&")
}

pub(super) fn encode(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            out.push(char::from(byte));
        } else {
            let _ = write!(out, "%{byte:02X}");
        }
    }
    out
}

pub(super) fn decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        match bytes[at] {
            b'+' => out.push(b' '),
            b'%' if at + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[at + 1..at + 3]).ok();
                match hex.and_then(|hex| u8::from_str_radix(hex, 16).ok()) {
                    Some(byte) => {
                        out.push(byte);
                        at += 2;
                    }
                    None => out.push(b'%'),
                }
            }
            byte => out.push(byte),
        }
        at += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Waits for the browser's return with `state`, and answers it. A request for
/// another path, or with another state, is answered and passed over, so a page
/// that guesses the port can neither end the wait nor hand in its own code.
///
/// The path names the service ([`landing`]), so no code made for another
/// service is taken. A return that names its issuer too (`iss`, RFC 9207)
/// must name the place's, where the code is about to go. One that names none is
/// taken, since a platform need not send it.
pub(super) async fn callback(
    listener: &TcpListener,
    state: &str,
    place: &Place,
) -> Outcome<String> {
    let (issuer, landing) = (place.issuer.as_str(), landing(place));
    loop {
        let Ok((mut stream, _)) = listener.accept().await else {
            continue;
        };
        let mut buffer = vec![0_u8; 8192];
        let mut read = 0;
        // A connection that sends nothing, as a browser's preconnect may,
        // is let go after a few seconds, so the real return is not kept
        // waiting behind it.
        let reading = async {
            while read < buffer.len() {
                match stream.read(&mut buffer[read..]).await {
                    Ok(0) | Err(_) => break,
                    Ok(count) => read += count,
                }
                if buffer[..read]
                    .windows(4)
                    .any(|window| window == b"\r\n\r\n")
                {
                    break;
                }
            }
        };
        if tokio::time::timeout(Duration::from_secs(5), reading)
            .await
            .is_err()
        {
            continue;
        }
        let head = String::from_utf8_lossy(&buffer[..read]);
        let target = head
            .lines()
            .next()
            .and_then(|line| line.strip_prefix("GET "))
            .and_then(|rest| rest.split(' ').next())
            .unwrap_or_default();
        let (path, query) = target.split_once('?').unwrap_or((target, ""));
        let params: Vec<(String, String)> = query
            .split('&')
            .filter_map(|pair| pair.split_once('='))
            .map(|(name, value)| (decode(name), decode(value)))
            .collect();
        let get = |name: &str| {
            params
                .iter()
                .find(|(key, _)| key == name)
                .map(|(_, value)| value.clone())
        };
        if path != landing || get("state").as_deref() != Some(state) {
            answer(&mut stream, 404, "text/plain", "Not found.").await;
            continue;
        }
        // Every one of them, so a second cannot hide behind the first.
        let other = params
            .iter()
            .find(|(name, value)| name == "iss" && written(value) != written(issuer));
        if let Some((_, other)) = other {
            answer(&mut stream, 200, "text/html", &NOT_SIGNED_IN.page()).await;
            return Err(Failure::input(
                format!("the sign-in came from {}", short(other)),
                format!(
                    "{} was asked for it, and would have been given a sign-in that is not its own; nothing was sent to it",
                    short(issuer)
                ),
            ));
        }
        if let Some(code) = get("code").filter(|code| !code.is_empty()) {
            answer(&mut stream, 200, "text/html", &SIGNED_IN.page()).await;
            return Ok(code);
        }
        answer(&mut stream, 200, "text/html", &NOT_SIGNED_IN.page()).await;
        let why = get("error").unwrap_or_else(|| "no code came back".to_owned());
        return Err(Failure::input(
            "not signed in",
            format!("the platform answered {}", short(&why)),
        )
        .hint("cortex login"));
    }
}

/// A page the browser shows when it comes back: the Cortex mark, a heading
/// and one line of fixed text, never anything from the address, in the system's light or dark. It is one file with its
/// style inside, and its policy lets it load nothing from anywhere.
struct Page {
    heading: &'static str,
    line: &'static str,
}

impl Page {
    fn page(&self) -> String {
        include_str!("../callback.html")
            .replace("{{HEADING}}", self.heading)
            .replace("{{LINE}}", self.line)
    }
}

const SIGNED_IN: Page = Page {
    heading: "Signed In to Cortex",
    line: "You can close this tab and go back to the terminal.",
};

const NOT_SIGNED_IN: Page = Page {
    heading: "Not Signed In",
    line: "The terminal says why. Run <code>cortex login</code> to try again.",
};

pub(super) async fn answer(
    stream: &mut tokio::net::TcpStream,
    status: u16,
    kind: &str,
    text: &str,
) {
    let reason = if status == 200 { "OK" } else { "Not Found" };
    let response = format!(
        "HTTP/1.1 {status} {reason}\r\ncontent-type: {kind}; charset=utf-8\r\ncontent-length: {}\r\ncontent-security-policy: default-src 'none'; style-src 'unsafe-inline'\r\nx-content-type-options: nosniff\r\ncache-control: no-store\r\nconnection: close\r\n\r\n{text}",
        text.len()
    );
    let _ = stream.write_all(response.as_bytes()).await;
    let _ = stream.shutdown().await;
}

/// At most 120 characters of what the platform said, with nothing but
/// printable ASCII, since it reaches the terminal.
pub(super) fn short(text: &str) -> String {
    text.chars()
        .filter(|character| character.is_ascii_graphic() || *character == ' ')
        .take(120)
        .collect()
}

/// Opens `address` in the browser, where this computer has a way to.
pub fn open_browser(address: &str) {
    let opener = if cfg!(target_os = "macos") {
        "open"
    } else if cfg!(windows) {
        "explorer"
    } else {
        "xdg-open"
    };
    let _ = std::process::Command::new(opener)
        .arg(address)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn();
}
