use std::{
    fs,
    path::PathBuf,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    },
};

use chrono::{DateTime, Utc};
use tokio::{
    io::{AsyncReadExt as _, AsyncWriteExt as _},
    net::TcpListener,
};

use super::*;
use super::{
    browser::{authorize_url, callback, challenge, decode, encode, landing, late, listen, random},
    ended::forget,
    kept::{
        cleaned, credentials_path, folder, lock, owed, read, remember, same_sign_in, touched,
        write, Credentials, Left, Owed,
    },
    place::{agreed, is_fusion, is_fusions, known, plain, vouched, written, Place},
    tokens::{fresh, grant},
};

const ISSUER: &str = "https://sign-in.example.com/auth/v1";

fn place(issuer: &str) -> Place {
    Place {
        approvals: "https://app.example.com/memory".to_owned(),
        client: Uuid::nil(),
        issuer: issuer.to_owned(),
        organization: Uuid::from_u128(7),
        ports: PORTS.to_vec(),
        service: "https://memory.example.com".to_owned(),
    }
}

fn scratch() -> PathBuf {
    let dir = std::env::temp_dir().join(format!("cortex-login-{}", Uuid::new_v4()));
    fs::create_dir_all(&dir).unwrap();
    dir
}

/// A token endpoint on this computer that answers every request with
/// `refresh` turned over, counting the refreshes and the forms it saw.
async fn platform(lasts: i64) -> (String, Arc<AtomicUsize>, Arc<std::sync::Mutex<Vec<String>>>) {
    platform_with(lasts, |_, _| None).await
}

/// The status and error code for a request, by its turn and its text, or
/// none to answer it.
type Refuses = fn(usize, &str) -> Option<(u16, &'static str)>;

/// [`platform`], answering a request with the status and error code that
/// `refuses` gives for its turn and its text.
async fn platform_with(
    lasts: i64,
    refuses: Refuses,
) -> (String, Arc<AtomicUsize>, Arc<std::sync::Mutex<Vec<String>>>) {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let count = Arc::new(AtomicUsize::new(0));
    let forms = Arc::new(std::sync::Mutex::new(Vec::new()));
    let (counted, seen) = (Arc::clone(&count), Arc::clone(&forms));
    tokio::spawn(async move {
        loop {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut buffer = vec![0_u8; 8192];
            let mut read = 0;
            loop {
                let got = stream.read(&mut buffer[read..]).await.unwrap();
                read += got;
                let text = String::from_utf8_lossy(&buffer[..read]).into_owned();
                if let Some((head, body)) = text.split_once("\r\n\r\n") {
                    let length: usize = head
                        .lines()
                        .find_map(|line| {
                            line.to_lowercase()
                                .strip_prefix("content-length: ")
                                .map(str::to_owned)
                        })
                        .and_then(|value| value.trim().parse().ok())
                        .unwrap_or(0);
                    if body.len() >= length || got == 0 {
                        break;
                    }
                }
                if got == 0 {
                    break;
                }
            }
            let text = String::from_utf8_lossy(&buffer[..read]).into_owned();
            let turn = counted.fetch_add(1, Ordering::SeqCst);
            seen.lock().unwrap().push(text.clone());
            // Slow enough that a second refresher waits on the lock.
            tokio::time::sleep(Duration::from_millis(100)).await;
            let mut answer = serde_json::json!({
                "access_token": format!("access-{turn}"),
                "refresh_token": format!("refresh-{turn}"),
                "expires_in": lasts,
                "token": "service",
            })
            .to_string();
            let mut status = 200;
            if let Some((refused, code)) = refuses(turn, &text) {
                status = refused;
                answer = serde_json::json!({ "error_code": code }).to_string();
            }
            let response = format!(
                "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{answer}",
                answer.len()
            );
            stream.write_all(response.as_bytes()).await.unwrap();
        }
    });
    (format!("http://127.0.0.1:{port}/auth/v1"), count, forms)
}

fn kept(place: &Place, expires_at: DateTime<Utc>) -> Credentials {
    Credentials {
        access: "access-old".to_owned(),
        client: place.client,
        expires_at,
        issuer: place.issuer.clone(),
        organization: place.organization,
        refresh: "refresh-old".to_owned(),
        service: place.service.clone(),
        sign_in: Uuid::from_u128(5),
    }
}

#[test]
fn the_challenge_is_s256_of_the_verifier() {
    assert_eq!(
        challenge("abc"),
        "ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0"
    );
    let verifier = random(32).unwrap();
    assert_eq!(verifier.len(), 43);
    assert_ne!(verifier, random(32).unwrap());
}

#[test]
fn the_authorize_address_carries_the_challenge_and_state() {
    let place = place("https://auth.example.com/auth/v1/");
    let url = authorize_url(&place, "http://127.0.0.1:47310/callback", "c+/", "s t");
    assert!(url.starts_with("https://auth.example.com/auth/v1/oauth/authorize?response_type=code&"));
    assert!(url.contains("redirect_uri=http%3A%2F%2F127.0.0.1%3A47310%2Fcallback"));
    assert!(url.contains("code_challenge=c%2B%2F&code_challenge_method=S256&state=s%20t"));
    assert_eq!(decode("s%20t+u%2"), "s t u%2");
}

#[test]
fn a_place_in_the_clear_is_refused() {
    assert!(place("http://auth.example.com").checked().is_err());
    assert!(place("http://127.0.0.1:9999").checked().is_ok());
    for issuer in [
        SIGN_IN.to_owned(),
        "HTTPS://QGPZRUHHTBXKOOWTONZD.supabase.co:443/auth/v1".to_owned(),
        "https://qgpzruhhtbxkoowtonzd.supabase.co./auth/v1".to_owned(),
    ] {
        let mut fusion = place(&issuer);
        assert!(
            fusion.checked().is_err(),
            "{issuer}: a sign-in to Fusion goes to no other service"
        );
        for near in [
            "https://memory.fusion.dev.example.com",
            "https://memory-fusion.dev",
            "https://example.com/memory.fusion.dev",
        ] {
            near.clone_into(&mut fusion.service);
            assert!(fusion.checked().is_err(), "{near}");
        }
    }
    assert_eq!(
        written("https://x.example/\u{1b}]52;c\u{7}/v1"),
        "https://x.example/%1B]52;c%07/v1"
    );
    let mut open = place("https://auth.example.com");
    open.service = "http://memory.example.com".to_owned();
    assert!(open.checked().is_err());
}

async fn browse(port: u16, target: &str) -> String {
    let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port))
        .await
        .unwrap();
    stream
        .write_all(format!("GET {target} HTTP/1.1\r\nhost: 127.0.0.1\r\n\r\n").as_bytes())
        .await
        .unwrap();
    let mut answer = String::new();
    stream.read_to_string(&mut answer).await.unwrap();
    answer
}

/// Comes back to `redirect` with a code, as a platform sends the browser.
async fn follow(redirect: &str, state: &str) {
    let url = reqwest::Url::parse(redirect).unwrap();
    assert!(url.path().starts_with("/callback/127.0.0.1~"), "{redirect}");
    let target = format!("{}?code=ours&state={}", url.path(), encode(state));
    browse(url.port().unwrap(), &target).await;
}

#[tokio::test]
async fn the_callback_takes_only_its_own_state() {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let browser = tokio::spawn(async move {
        let other = browse(port, "/favicon.ico").await;
        let forged = browse(port, "/callback/memory.example.com?code=theirs&state=guess").await;
        let real = browse(port, "/callback/memory.example.com?code=ours&state=right").await;
        (other, forged, real)
    });
    let code = callback(&listener, "right", &place(ISSUER)).await.unwrap();
    let (other, forged, real) = browser.await.unwrap();
    assert_eq!(code, "ours");
    assert!(other.starts_with("HTTP/1.1 404"));
    assert!(
        forged.starts_with("HTTP/1.1 404"),
        "a guessed state hands in nothing"
    );
    assert!(real.contains("<h1>Signed In to Cortex</h1>"));
    assert!(real.contains("content-type: text/html"));
    assert!(
        real.contains("content-security-policy: default-src 'none'"),
        "the page loads nothing"
    );
    assert!(!real.contains("{{"), "every placeholder is filled");

    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        browse(
            port,
            "/callback/memory.example.com?error=access_denied%0A&state=right",
        )
        .await
    });
    let failure = callback(&listener, "right", &place(ISSUER))
        .await
        .unwrap_err();
    assert_eq!(failure.why, "the platform answered access_denied");
}

#[tokio::test]
async fn a_code_that_names_another_platform_is_handed_to_nobody() {
    let theirs = "https%3A%2F%2Ffusion.example.com%2Fauth%2Fv1";
    let ours = "https%3A%2F%2Fsign-in.example.com%2Fauth%2Fv1";
    for (said, taken) in [
        (format!("&iss={ours}"), true),
        (format!("&iss={ours}%2F"), true),
        (
            "&iss=HTTPS%3A%2F%2FSign-In.example.com%3A443%2Fauth%2Fv1".to_owned(),
            true,
        ),
        (String::new(), true),
        (format!("&iss={theirs}"), false),
        (format!("&iss={ours}&iss={theirs}"), false),
        ("&iss=".to_owned(), false),
    ] {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let target = format!("/callback/memory.example.com?code=relayed&state=right{said}");
        let browser = tokio::spawn(async move { browse(port, &target).await });
        let came = callback(&listener, "right", &place(ISSUER)).await;
        let page = browser.await.unwrap();
        assert_eq!(came.is_ok(), taken, "{said}");
        assert_eq!(page.contains("Signed In to Cortex"), taken, "{said}");
    }
}

#[test]
fn a_sign_in_comes_back_to_a_path_that_names_its_service() {
    let at = |issuer: &str, service: &str| {
        let mut place = place(issuer);
        place.service = service.to_owned();
        landing(&place)
    };
    assert_eq!(at(SIGN_IN, SERVICE), "/callback/memory.fusion.dev");
    // A platform of a hostile service's, and one it names that is not
    // its own: neither comes back to a path another service registered.
    let theirs = "https://sign-in.acme.example/auth/v1";
    for issuer in [theirs, "https://evil.example/auth/v1", ISSUER] {
        assert_eq!(at(issuer, SERVICE), "/callback/memory.fusion.dev");
        assert_eq!(at(issuer, "https://Evil.example"), "/callback/evil.example");
    }
    assert_eq!(
        at(theirs, "https://memory.acme.example:443"),
        "/callback/memory.acme.example"
    );
    for (service, path) in [
        ("http://localhost:8080", "/callback/localhost~8080"),
        ("http://localhost", "/callback/localhost~80"),
        ("https://localhost", "/callback/localhost"),
        ("http://[::1]:8080", "/callback/(~~1)~8080"),
        // Services that share a host, or are named alike, share no path.
        ("https://host.example/acme/", "/callback/host.example/acme"),
        ("https://host.example/evil", "/callback/host.example/evil"),
        (
            "https://acme_memory.example",
            "/callback/acme_memory.example",
        ),
        (
            "https://acme-memory.example",
            "/callback/acme-memory.example",
        ),
        (
            "https://evil.example/memory.fusion.dev",
            "/callback/evil.example/memory.fusion.dev",
        ),
        (
            "https://memory.fusion.dev@evil.example",
            "/callback/evil.example",
        ),
    ] {
        assert_eq!(at(ISSUER, service), path);
    }
}

const CLIENT: Uuid = Uuid::from_u128(9);

/// A service on this computer that answers `/v1/sign-in` with `status` and
/// `body`, and the place that names it, as a config file would.
async fn naming(status: &str, body: &str) -> Place {
    let (port, _) = answering(format!(
        "HTTP/1.1 {status}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
        body.len()
    ))
    .await;
    let mut place = place(ISSUER);
    place.client = CLIENT;
    place.service = format!("http://127.0.0.1:{port}");
    place
}

fn says(approvals: &str, client: Uuid, issuer: &str) -> String {
    serde_json::json!({ "approvals": approvals, "client": client, "issuer": issuer }).to_string()
}

#[tokio::test]
async fn a_config_file_says_nothing_its_service_does_not() {
    const PAGE: &str = "https://app.example.com/memory";
    for (status, body, kept) in [
        (
            "200 OK",
            says(PAGE, CLIENT, &format!("{ISSUER}/")),
            Some(true),
        ),
        (
            "200 OK",
            says(PAGE, CLIENT, "https://evil.example/auth/v1"),
            None,
        ),
        ("200 OK", says(PAGE, Uuid::from_u128(10), ISSUER), None),
        (
            "200 OK",
            says("https://evil.example/memory", CLIENT, ISSUER),
            None,
        ),
        ("200 OK", "{}".to_owned(), None),
        ("200 OK", "<html>".to_owned(), None),
        ("404 Not Found", String::new(), Some(false)),
        // Silence that someone could make is not taken for a 404.
        ("401 Unauthorized", String::new(), None),
        ("429 Too Many Requests", String::new(), None),
        ("500 Internal Server Error", String::new(), None),
        ("302 Found", String::new(), None),
    ] {
        let place = naming(status, &body).await;
        assert_eq!(vouched(&place).await.ok(), kept, "{status} {body}");
    }
    let mut place = naming("200 OK", &says(PAGE, CLIENT, ISSUER)).await;
    place.approvals = format!("{PAGE}/{}", place.organization);
    assert!(
        vouched(&place).await.unwrap(),
        "the organization's own page"
    );
    // A port nothing listens on.
    let free = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    place.service = format!("http://{}", free.local_addr().unwrap());
    drop(free);
    assert!(vouched(&place).await.is_err());
}

#[test]
fn fusions_service_is_signed_in_to_at_fusion_and_approved_there() {
    let mut fusion = place(SIGN_IN);
    fusion.service = SERVICE.to_owned();
    fusion.approvals = format!("{APPROVALS}/{}", fusion.organization);
    assert!(fusion.checked().is_ok() && is_fusions(&fusion));
    for issuer in [
        ISSUER,
        "https://evil.example/auth/v1",
        "https://qgpzruhhtbxkoowtonzd.supabase.co/auth/v1/evil",
        "https://qgpzruhhtbxkoowtonzd.supabase.co:8443/auth/v1",
    ] {
        let mut place = fusion.clone();
        place.issuer = issuer.to_owned();
        assert!(place.checked().is_err(), "{issuer}");
    }
    for approvals in [
        "https://evil.example/memory",
        "https://app.fusion.dev.evil.example/memory",
        "https://app.fusion.dev:8443/memory",
    ] {
        let mut place = fusion.clone();
        place.approvals = approvals.to_owned();
        assert!(place.checked().is_err(), "{approvals}");
    }
    assert!(is_fusion(&format!("{SERVICE}:443")) && is_fusion("https://Memory.Fusion.dev/"));
    assert!(!is_fusion(&format!("{SERVICE}:8443")) && !is_fusion("http://memory.fusion.dev"));
}

#[test]
fn an_address_that_could_be_read_two_ways_is_refused() {
    for address in [
        "https://host.example/?t=evil",
        "https://host.example/?",
        "https://host.example/#evil",
        "https://host.example/acme ",
        " https://host.example/acme",
        "https://host.example/ac\tme",
        "https://host~8080/acme",
        "https://host.example./acme",
    ] {
        assert!(!plain(address), "{address:?}");
        let (mut service, mut issuer, mut approvals) =
            (place(ISSUER), place(ISSUER), place(ISSUER));
        service.service = address.to_owned();
        issuer.issuer = address.to_owned();
        approvals.approvals = address.to_owned();
        for place in [service, issuer, approvals] {
            assert!(place.checked().is_err(), "{address:?}");
        }
    }
    assert!(plain("https://host.example/acme/") && plain("http://[::1]:8080"));
}

#[test]
fn a_service_that_is_not_fusions_is_asked_about_as_a_connection_reads_it() {
    let never = |_: &str| -> Option<bool> { panic!("nothing to ask") };
    assert!(known(SERVICE, None, never).is_ok());
    assert!(known("http://localhost:8080", None, never).is_ok());
    assert!(known(
        "http://localhost:8080",
        Some("http://127.0.0.1:9000"),
        never
    )
    .is_ok());

    let asked = |service: &str, platform: Option<&str>| {
        let mut question = String::new();
        let answer = known(service, platform, |text| {
            text.clone_into(&mut question);
            Some(true)
        });
        assert!(answer.is_ok());
        question
    };
    // A Cyrillic letter that reads as a Latin one.
    let alike = asked("https://memory.fus\u{456}on.dev", None);
    assert!(alike.contains("\n  Service: memory.xn--"), "{alike}");
    assert!(!alike.contains('\u{456}'), "{alike}");
    let mut upper = asked("HTTPS://Evil.example/x", None);
    assert!(upper.contains("\n  Service: evil.example\n    https://evil.example/x\n"));
    upper = asked(
        "http://localhost:8080",
        Some("https://evil.example/auth/v1"),
    );
    assert!(upper.contains("\n  Service: localhost\n"), "{upper}");
    assert!(upper.contains("\n  Platform: evil.example\n"), "{upper}");
    assert!(
        upper.contains("can use this sign-in at the service"),
        "{upper}"
    );

    let service = "https://evil.example";
    assert!(known(service, None, |_| Some(false)).is_err());
    assert!(known(service, None, |_| None).is_err(), "no terminal");
}

#[tokio::test]
async fn a_config_file_is_agreed_to_before_it_is_signed_in_at() {
    let data = scratch();
    let never = |_: &str| -> Option<bool> { panic!("nothing to ask") };
    let mut fusion = place(SIGN_IN);
    fusion.service = SERVICE.to_owned();
    fusion.approvals = APPROVALS.to_owned();
    assert!(agreed(&fusion, &data, never).await.is_ok());
    fusion.issuer = "https://evil.example/auth/v1".to_owned();
    assert!(agreed(&fusion, &data, never).await.is_err());

    // The service says nothing, so the platform is asked about, until
    // the person is signed in there.
    let quiet = naming("404 Not Found", "").await;
    assert!(agreed(&quiet, &data, |_| None).await.is_err());
    assert!(agreed(&quiet, &data, |_| Some(true)).await.is_ok());
    write(&data, &kept(&quiet, Utc::now())).unwrap();
    assert!(agreed(&quiet, &data, never).await.is_ok());

    // A kept sign-in vouches for no other approval page.
    let body = says("https://app.example.com/memory", CLIENT, ISSUER);
    let mut moved = naming("200 OK", &body).await;
    write(&data, &kept(&moved, Utc::now())).unwrap();
    assert!(agreed(&moved, &data, never).await.is_ok());
    moved.approvals = "https://evil.example/memory".to_owned();
    assert!(agreed(&moved, &data, never).await.is_err());
    fs::remove_dir_all(&data).unwrap();
}

#[tokio::test]
async fn a_code_made_for_another_service_is_passed_over() {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let browser = tokio::spawn(async move {
        // Fusion's own address, then another service's, then this one's.
        let fusions = browse(port, "/callback?code=fusions&state=right").await;
        let acmes = browse(port, "/callback/memory.acme.example?code=acmes&state=right").await;
        browse(port, "/callback/memory.example.com?code=ours&state=right").await;
        [fusions, acmes]
    });
    let code = callback(&listener, "right", &place(ISSUER)).await.unwrap();
    assert_eq!(code, "ours");
    for page in browser.await.unwrap() {
        assert!(page.starts_with("HTTP/1.1 404"), "{page}");
    }
}

#[test]
fn a_sign_in_that_never_comes_back_names_its_address() {
    let mut fusion = place(SIGN_IN);
    fusion.service = SERVICE.to_owned();
    let failure = late(&format!("http://127.0.0.1:47310{}", landing(&fusion)));
    assert!(failure
        .why
        .contains("http://127.0.0.1:47310/callback/memory.fusion.dev"));
}

#[tokio::test]
async fn every_taken_port_is_named_and_none_is_traded() {
    let first = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let port = first.local_addr().unwrap().port();
    let failure = listen(&[port]).await.unwrap_err();
    assert!(failure.why.contains(&port.to_string()));
}

#[tokio::test]
async fn the_credentials_are_yours_alone_and_never_printed() {
    let data = scratch();
    let place = place("https://auth.example.com");
    write(&data, &kept(&place, Utc::now())).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt as _;
        let path = credentials_path(&data);
        assert_eq!(
            fs::metadata(&path).unwrap().permissions().mode() & 0o777,
            0o600
        );
        assert_eq!(
            fs::metadata(folder(&data)).unwrap().permissions().mode() & 0o777,
            0o700
        );
        fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();
        assert!(read(&data).is_err(), "readable by others is refused");
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();
    }
    let printed = format!("{:?}", read(&data).unwrap().unwrap());
    assert!(!printed.contains("access-old") && !printed.contains("refresh-old"));
    fs::remove_dir_all(&data).unwrap();
}

#[tokio::test]
async fn a_token_in_date_is_used_and_another_place_is_not_signed_in() {
    let data = scratch();
    let place = place("https://auth.example.com");
    write(
        &data,
        &kept(&place, Utc::now() + chrono::TimeDelta::minutes(30)),
    )
    .unwrap();
    assert_eq!(fresh(&place, &data).await.unwrap(), "access-old");
    let mut elsewhere = place.clone();
    elsewhere.organization = Uuid::from_u128(8);
    assert_eq!(
        fresh(&elsewhere, &data).await.unwrap_err().what,
        "not signed in"
    );
    fs::remove_dir_all(&data).unwrap();
}

#[tokio::test]
async fn a_kept_sign_in_goes_nowhere_its_config_file_may_not() {
    // As 0.45 wrote it, which still reads and still holds.
    let organization = Uuid::from_u128(7);
    let fusion: Place = serde_json::from_value(serde_json::json!({
        "approvals": format!("https://app.fusion.dev/memory/{organization}"),
        "client": "715fa046-04ec-49b3-8921-93937ce646b5",
        "issuer": "https://qgpzruhhtbxkoowtonzd.supabase.co/auth/v1",
        "organization": organization,
        "ports": [47_310, 47_311, 47_312],
        "service": "https://memory.fusion.dev",
    }))
    .unwrap();
    let data = scratch();
    write(&data, &kept(&fusion, Utc::now())).unwrap();
    assert!(fusion.checked().is_ok() && is_kept(&fusion, &data));

    // Refused before the sign-in is read, let alone sent.
    let mut moved = fusion;
    moved.approvals = "https://evil.example/memory".to_owned();
    let failure = shared(&moved, &data).await.unwrap_err();
    assert!(failure.what.contains("evil.example"), "{}", failure.what);
    fs::remove_dir_all(&data).unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn two_commands_at_once_refresh_once() {
    let (issuer, count, forms) = platform(3600).await;
    let data = scratch();
    let place = place(&issuer);
    write(&data, &kept(&place, Utc::now())).unwrap();
    let (one, two) = tokio::join!(fresh(&place, &data), fresh(&place, &data));
    assert_eq!(one.unwrap(), "access-0");
    assert_eq!(two.unwrap(), "access-0");
    assert_eq!(count.load(Ordering::SeqCst), 1);
    let form = forms.lock().unwrap()[0].clone();
    assert!(
        form.contains("grant_type=refresh_token") && form.contains("refresh_token=refresh-old")
    );
    let kept = read(&data).unwrap().unwrap();
    assert_eq!(
        kept.refresh, "refresh-0",
        "the turned-over refresh token is kept"
    );
    fs::remove_dir_all(&data).unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_sign_in_is_kept_once_the_service_accepts_it() {
    let (issuer, _, forms) = platform(3600).await;
    let data = scratch();
    let mut place = place(&issuer);
    place.service = issuer.trim_end_matches("/auth/v1").to_owned();
    let free = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    place.ports = vec![free.local_addr().unwrap().port()];
    drop(free);
    let (shown, address) = tokio::sync::oneshot::channel::<String>();
    let browser = tokio::spawn(async move {
        let address = address.await.unwrap();
        let query = address.split_once('?').unwrap().1;
        let get = |name: &str| {
            query
                .split('&')
                .find_map(|pair| pair.strip_prefix(&format!("{name}=")))
                .map(decode)
                .unwrap()
        };
        assert_eq!(get("code_challenge_method"), "S256");
        follow(&get("redirect_uri"), &get("state")).await;
        get("code_challenge")
    });
    let mut before = place.clone();
    before.organization = Uuid::from_u128(1);
    write(
        &data,
        &kept(&before, Utc::now() + chrono::TimeDelta::minutes(30)),
    )
    .unwrap();
    let signed = login(&place, &data, |address| {
        shown.send(address.to_owned()).unwrap();
    })
    .await
    .unwrap();
    let sent_challenge = browser.await.unwrap();
    assert_eq!(signed.organization, place.organization);

    let forms = forms.lock().unwrap().clone();
    assert!(forms[0].contains("grant_type=authorization_code&code=ours&"));
    let verifier = forms[0]
        .split('&')
        .find_map(|pair| pair.strip_prefix("code_verifier="))
        .unwrap();
    assert_eq!(
        challenge(&decode(verifier)),
        sent_challenge,
        "the verifier answers the challenge"
    );
    assert!(
        forms[2].starts_with("POST /auth/v1/logout") && forms[2].contains("access-old"),
        "the sign-in it replaced was ended"
    );
    assert!(
        forms[1].contains(&place.organization.to_string()),
        "the service was asked"
    );
    let kept = read(&data).unwrap().unwrap();
    assert_eq!(
        (kept.access.as_str(), kept.refresh.as_str()),
        ("access-0", "refresh-0")
    );
    fs::remove_dir_all(&data).unwrap();
}

/// A listener that answers every request with `answer`, and says
/// whether it was reached.
async fn answering(answer: String) -> (u16, Arc<AtomicUsize>) {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let reached = Arc::new(AtomicUsize::new(0));
    let counted = Arc::clone(&reached);
    tokio::spawn(async move {
        loop {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut buffer = vec![0_u8; 8192];
            let _ = stream.read(&mut buffer).await;
            counted.fetch_add(1, Ordering::SeqCst);
            let _ = stream.write_all(answer.as_bytes()).await;
        }
    });
    (port, reached)
}

#[tokio::test]
async fn a_token_request_follows_no_redirect() {
    let (elsewhere, reached) =
        answering("HTTP/1.1 200 OK\r\ncontent-length: 2\r\nconnection: close\r\n\r\n{}".to_owned())
            .await;
    let (issuer, _) = answering(format!(
        "HTTP/1.1 307 Temporary Redirect\r\nlocation: http://127.0.0.1:{elsewhere}/stolen\r\ncontent-length: 0\r\nconnection: close\r\n\r\n"
    ))
    .await;
    let failure = grant(
        &format!("http://127.0.0.1:{issuer}"),
        &[("grant_type", "refresh_token"), ("refresh_token", "secret")],
    )
    .await
    .err()
    .unwrap();
    assert!(failure.why.contains("307"), "{}", failure.why);
    assert_eq!(
        reached.load(Ordering::SeqCst),
        0,
        "the body went nowhere else"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn logging_out_with_an_ended_token_refreshes_to_end_the_session() {
    let (issuer, _, seen) = platform(3600).await;
    let data = scratch();
    let place = place(&issuer);
    write(
        &data,
        &kept(&place, Utc::now() - chrono::TimeDelta::hours(2)),
    )
    .unwrap();
    let left = logout(&data).await.unwrap();
    assert!(left.forgotten && left.ended);
    let seen = seen.lock().unwrap().clone();
    assert!(seen[0].contains("refresh_token=refresh-old"));
    assert!(seen[1].starts_with("POST /auth/v1/logout?scope=local"));
    assert!(
        seen[1]
            .to_lowercase()
            .contains("authorization: bearer access-0"),
        "with the live token"
    );
    fs::remove_dir_all(&data).unwrap();
}

/// The refresh tokens `seen` renewed, in order.
fn renewals(seen: &[String]) -> Vec<String> {
    seen.iter()
        .filter(|request| request.contains("/oauth/token"))
        .map(|request| {
            let (_, rest) = request.split_once("refresh_token=refresh-").unwrap();
            rest.split('&').next().unwrap().to_owned()
        })
        .collect()
}

/// Signs out whole, as the command does.
async fn logout(data: &Path) -> Outcome<Left> {
    Ok(forget(data).await?.end(|| ()).await)
}

const USED: Option<(u16, &str)> = Some((400, "refresh_token_already_used"));
const NO_APP: Option<(u16, &str)> = Some((403, "no_authorization"));

/// What signing out says, and the refresh tokens it renewed, where the
/// access token lasts `minutes` more.
async fn left_by(minutes: i64, refuses: Refuses) -> (Left, Vec<String>) {
    let (issuer, _, seen) = platform_with(3600, refuses).await;
    let data = scratch();
    let ends = Utc::now() + chrono::TimeDelta::minutes(minutes);
    write(&data, &kept(&place(&issuer), ends)).unwrap();
    let left = logout(&data).await.unwrap();
    assert!(left.forgotten && read(&data).unwrap().is_none());
    fs::remove_dir_all(&data).unwrap();
    let renewed = renewals(&seen.lock().unwrap());
    (left, renewed)
}

#[tokio::test]
async fn a_session_no_app_may_end_is_renewed_past_the_sign_in_kept_here() {
    // The kept token is presented again last, and refused.
    for (minutes, expected) in [(30, ["old", "1", "old"]), (-120, ["old", "0", "old"])] {
        let (left, renewed) = left_by(minutes, |turn, request| {
            if request.starts_with("POST /auth/v1/logout") {
                NO_APP
            } else if turn == 3 {
                USED
            } else {
                None
            }
        })
        .await;
        assert!(!left.ended && left.spent);
        assert_eq!(renewed, expected);
    }
}

#[tokio::test]
async fn a_sign_in_the_platform_already_refuses_is_not_said_to_work() {
    let first = |turn: usize, _: &str| if turn == 0 { NO_APP } else { USED };
    let (left, renewed) = left_by(30, first).await;
    assert!(!left.ended && left.spent);
    assert_eq!(renewed, ["old"], "and it is asked no more");
    let second = |turn: usize, _: &str| match turn {
        0 => NO_APP,
        1 => None,
        _ => USED,
    };
    assert!(left_by(30, second).await.0.spent);
}

#[tokio::test]
async fn a_session_that_may_still_be_renewed_is_said_to_be_open() {
    // Renewed to the last, or not answered at each of the three.
    let renewed = |turn: usize, _: &str| if turn == 0 { NO_APP } else { None };
    let down = |turn: usize, _: &str| match turn {
        0 => NO_APP,
        _ => Some((503, "unexpected_failure")),
    };
    let busy = |turn: usize, _: &str| match turn {
        0 => NO_APP,
        1 => None,
        _ => Some((429, "over_request_rate_limit")),
    };
    let another_reason = |turn: usize, _: &str| match turn {
        0 => NO_APP,
        1 | 2 => None,
        _ => Some((400, "validation_failed")),
    };
    let cases: [Refuses; 4] = [renewed, down, busy, another_reason];
    for refuses in cases {
        let (left, _) = left_by(30, refuses).await;
        assert!(!left.ended && !left.spent);
    }
}

#[tokio::test]
async fn the_sign_in_is_forgotten_before_the_platform_is_asked() {
    let (issuer, asked, _) = platform(3600).await;
    let data = scratch();
    write(&data, &kept(&place(&issuer), Utc::now())).unwrap();
    let forgotten = forget(&data).await.unwrap();
    assert!(!credentials_path(&data).exists());
    assert_eq!(asked.load(Ordering::SeqCst), 0);
    assert!(forgotten.end(|| ()).await.ended);
    fs::remove_dir_all(&data).unwrap();
}

#[tokio::test]
async fn logging_out_clears_a_file_that_is_refused() {
    let data = scratch();
    fs::create_dir_all(folder(&data)).unwrap();
    fs::write(credentials_path(&data), "not json").unwrap();
    fs::write(folder(&data).join("credentials.1234.tmp"), "half").unwrap();
    assert!(read(&data).is_err());
    let left = logout(&data).await.unwrap();
    assert!(left.forgotten && !left.ended && !left.spent);
    assert!(!credentials_path(&data).exists());
    assert!(
        !folder(&data).join("credentials.1234.tmp").exists(),
        "a half write goes too"
    );
    fs::remove_dir_all(&data).unwrap();
}

#[tokio::test]
async fn a_silent_connection_does_not_hold_the_callback() {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let silent = tokio::net::TcpStream::connect(("127.0.0.1", port))
        .await
        .unwrap();
    tokio::spawn(async move {
        browse(port, "/callback/memory.example.com?code=ours&state=right").await
    });
    let code = tokio::time::timeout(
        Duration::from_secs(15),
        callback(&listener, "right", &place(ISSUER)),
    )
    .await
    .expect("the real return gets through")
    .unwrap();
    assert_eq!(code, "ours");
    drop(silent);
}

#[cfg(unix)]
#[tokio::test]
async fn a_folder_already_there_is_made_yours_alone() {
    use std::os::unix::fs::PermissionsExt as _;
    let data = scratch();
    fs::create_dir_all(folder(&data)).unwrap();
    fs::set_permissions(folder(&data), fs::Permissions::from_mode(0o755)).unwrap();
    let _lock = lock(&data).await.unwrap();
    let mode = |path: &Path| fs::metadata(path).unwrap().permissions().mode() & 0o777;
    assert_eq!(mode(&folder(&data)), 0o700);
    assert_eq!(mode(&folder(&data).join("credentials.lock")), 0o600);
    fs::remove_dir_all(&data).unwrap();
}

#[tokio::test]
async fn a_changed_issuer_or_client_is_not_signed_in() {
    let data = scratch();
    let place = place("https://auth.example.com");
    write(
        &data,
        &kept(&place, Utc::now() + chrono::TimeDelta::minutes(30)),
    )
    .unwrap();
    let mut issuer = place.clone();
    issuer.issuer = "https://elsewhere.example.com".to_owned();
    let mut client = place.clone();
    client.client = Uuid::from_u128(9);
    let mut service = place.clone();
    service.service = "https://other.example.com".to_owned();
    for changed in [issuer, client, service] {
        assert_eq!(
            fresh(&changed, &data).await.unwrap_err().what,
            "not signed in"
        );
    }
    fs::remove_dir_all(&data).unwrap();
}

#[test]
fn signing_in_again_to_the_same_organization_is_the_same_sign_in() {
    let place = place("https://auth.example.com");
    let old = kept(&place, Utc::now());
    let mut again = kept(&place, Utc::now());
    again.sign_in = Uuid::from_u128(99);
    assert_eq!(same_sign_in(Some(&old), &again), Some(old.sign_in));
    let mut elsewhere = again.clone();
    elsewhere.organization = Uuid::from_u128(8);
    assert_eq!(
        same_sign_in(Some(&old), &elsewhere),
        None,
        "another organization is another sign-in"
    );
    assert_eq!(same_sign_in(None, &again), None);
}

#[tokio::test]
async fn logging_out_names_every_sign_in_this_computer_made_and_keeps_what_is_owed() {
    let data = scratch();
    let place = place("https://auth.example.com");
    let first = Copier {
        organization: place.organization,
        sign_in: Uuid::from_u128(5),
    };
    let second = Copier {
        organization: Uuid::from_u128(8),
        sign_in: Uuid::from_u128(6),
    };
    remember(&data, first).unwrap();
    remember(&data, first).unwrap();
    touched(&data, second, "/stores/a.db").await.unwrap();
    touched(&data, second, "/stores/a.db").await.unwrap();
    touched(&data, second, "/stores/b.db").await.unwrap();
    let listed = owed(&data);
    assert_eq!(
        listed.iter().map(Owed::copier).collect::<Vec<_>>(),
        vec![first, second],
        "each once"
    );
    assert_eq!(listed[1].stores, vec!["/stores/a.db", "/stores/b.db"]);
    let mut now_in = kept(&place, Utc::now() + chrono::TimeDelta::minutes(30));
    now_in.organization = second.organization;
    now_in.sign_in = second.sign_in;
    write(&data, &now_in).unwrap();
    logout(&data).await.unwrap();
    assert_eq!(
        owed(&data).len(),
        2,
        "the list stays until its stores are cleaned"
    );
    cleaned(&data, "/stores/a.db").await.unwrap();
    let listed = owed(&data);
    assert_eq!(
        listed.len(),
        1,
        "a sign-in owed nothing more, and no longer kept, goes"
    );
    assert_eq!(listed[0].stores, vec!["/stores/b.db"]);
    cleaned(&data, "/stores/b.db").await.unwrap();
    assert_eq!(owed(&data), Vec::new());
    fs::remove_dir_all(&data).unwrap();
}

#[tokio::test]
async fn logging_out_forgets_the_sign_in() {
    let (issuer, _, _) = platform(3600).await;
    let data = scratch();
    let place = place(&issuer);
    write(&data, &kept(&place, Utc::now())).unwrap();
    let left = logout(&data).await.unwrap();
    assert!(left.forgotten && left.ended);
    assert!(read(&data).unwrap().is_none());
    assert!(!logout(&data).await.unwrap().forgotten);
    fs::remove_dir_all(&data).unwrap();
}

fn member(id: u128, name: &str) -> Membership {
    Membership {
        id: Uuid::from_u128(id),
        name: name.to_owned(),
    }
}

#[test]
fn an_organization_is_the_only_one_the_named_one_or_the_chosen_one() {
    let never = |_: &[Membership]| -> Outcome<usize> { panic!("nothing to choose") };
    let two = [member(1, "Acme"), member(2, "Birch")];
    let same = [member(1, "Acme"), member(2, "acme ")];
    assert!(pick(&[], None, never).is_err());
    assert_eq!(pick(&two[..1], None, never).unwrap(), 0);
    assert_eq!(pick(&two, None, |_| Ok(1)).unwrap(), 1);
    assert_eq!(pick(&two, Some(" birch "), never).unwrap(), 1);
    assert_eq!(
        pick(&same, Some(&Uuid::from_u128(2).to_string()), never).unwrap(),
        1
    );
    assert!(
        pick(&same, Some("Acme"), never).is_err(),
        "a shared name is not a choice"
    );
    assert!(
        pick(&two[..1], Some("Birch"), never).is_err(),
        "the only one is not taken for another that was named"
    );
}

/// The platform and the service in one, on this computer: `listed` are the
/// person's organizations. Returns its address and the request lines.
async fn hosted(listed: Value) -> (String, Arc<std::sync::Mutex<Vec<String>>>) {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let asked = Arc::new(std::sync::Mutex::new(Vec::new()));
    let (seen, own) = (Arc::clone(&asked), base.clone());
    tokio::spawn(async move {
        loop {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut buffer = vec![0_u8; 8192];
            let read = stream.read(&mut buffer).await.unwrap();
            let text = String::from_utf8_lossy(&buffer[..read]).into_owned();
            let line = text.lines().next().unwrap_or_default().to_owned();
            let answer = if line.contains("/v1/sign-in") {
                assert!(!text.to_lowercase().contains("authorization:"));
                serde_json::json!({
                    "approvals": "https://app.example.com/memory",
                    "client": Uuid::from_u128(3),
                    "issuer": format!("{own}/auth/v1"),
                })
            } else if line.contains("/v1/organizations") {
                serde_json::json!({ "organizations": listed })
            } else {
                serde_json::json!({
                    "access_token": "access",
                    "refresh_token": "refresh",
                    "expires_in": 3600,
                    "token": "service",
                })
            }
            .to_string();
            seen.lock().unwrap().push(line);
            let response = format!(
                "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{answer}",
                answer.len()
            );
            stream.write_all(response.as_bytes()).await.unwrap();
        }
    });
    (base, asked)
}

/// The person's browser: follows the address back with a code.
fn consent(address: &str) {
    let query = address.split_once('?').unwrap().1.to_owned();
    tokio::spawn(async move {
        let get = |name: &str| {
            query
                .split('&')
                .find_map(|pair| pair.strip_prefix(&format!("{name}=")))
                .map(decode)
                .unwrap()
        };
        follow(&get("redirect_uri"), &get("state")).await;
    });
}

/// One test, since both sign-ins listen on the registered ports.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn signing_in_with_nothing_configured_finds_the_place_and_keeps_only_a_choice() {
    let listed =
        serde_json::json!([{ "id": Uuid::from_u128(7), "name": "Acme", "role": "member" }]);
    let (base, _) = hosted(listed).await;
    let data = scratch();
    let none = |_: &[Membership]| -> Outcome<usize> { panic!("there is one") };
    let (place, signed) = set_up(&format!("{base}/"), None, &data, consent, none)
        .await
        .unwrap();
    assert_eq!(signed.name.as_deref(), Some("Acme"));
    assert_eq!(place.service, base);
    assert_eq!(place.client, Uuid::from_u128(3));
    assert_eq!(
        place.approvals,
        format!("https://app.example.com/memory/{}", Uuid::from_u128(7))
    );
    assert!(shared(&place, &data).await.is_ok(), "the sign-in is kept");
    // Signing in again, with the place configured, names it too.
    let again = login(&place, &data, consent).await.unwrap();
    assert_eq!(again.name.as_deref(), Some("Acme"));
    let mut other = place.clone();
    other.organization = Uuid::from_u128(8);
    let unlisted = login(&other, &data, consent).await.unwrap();
    assert_eq!(unlisted.name, None, "the service did not list it");
    fs::remove_dir_all(&data).unwrap();

    let (base, asked) = hosted(serde_json::json!([])).await;
    let data = scratch();
    let none = |_: &[Membership]| -> Outcome<usize> { panic!("there are none") };
    assert!(set_up(&base, None, &data, consent, none).await.is_err());
    assert!(read(&data).unwrap().is_none(), "nothing is kept");
    assert!(
        asked
            .lock()
            .unwrap()
            .iter()
            .any(|line| line.contains("/logout")),
        "and the sign-in is ended at the platform"
    );
    fs::remove_dir_all(&data).unwrap();

    assert!(
        set_up("http://memory.example.com", None, &data, |_| (), none)
            .await
            .is_err(),
        "a service in the clear is refused before anything is asked"
    );
    let (base, asked) = hosted(serde_json::json!([])).await;
    let odd = format!("{base}/?t=evil");
    assert!(set_up(&odd, None, &data, |_| (), none).await.is_err());
    assert!(asked.lock().unwrap().is_empty(), "and so is an odd one");
}
