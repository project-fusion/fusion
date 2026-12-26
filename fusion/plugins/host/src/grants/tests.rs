use std::sync::Mutex;

use super::*;

const VALUE: &str = "sk-made-up-value";

#[derive(Default)]
struct Store(BTreeMap<String, Held>);

impl Keys for Store {
    fn held(&self, _plugin: &str, name: &str) -> Result<Option<Held>, String> {
        Ok(self.0.get(name).cloned())
    }
}

#[derive(Default)]
struct Kept {
    events: Mutex<Vec<Event>>,
    full: bool,
}

impl Sink for Kept {
    fn record(&self, event: &Event) -> Result<(), String> {
        if self.full {
            return Err("the disk is full".to_owned());
        }
        self.events.lock().unwrap().push(event.clone());
        Ok(())
    }
}

fn grant() -> Grant {
    Grant {
        hosts: ["api.example.com", "*.files.example.com"]
            .map(String::from)
            .into(),
        methods: ["GET", "POST"].map(String::from).into(),
        keys: [(
            "token".to_owned(),
            Key {
                host: "api.example.com".to_owned(),
                header: "Authorization".to_owned(),
                format: "Bearer {key}".to_owned(),
            },
        )]
        .into(),
    }
}

fn store(host: &str) -> Arc<Store> {
    let held = Held {
        host: host.to_owned(),
        secret: Secret::new(VALUE).unwrap(),
    };
    Arc::new(Store([("token".to_owned(), held)].into()))
}

fn gate(keys: &Store, full: bool) -> (Gate, Arc<Kept>) {
    let sink = Arc::new(Kept {
        full,
        ..Kept::default()
    });
    let caller = Caller {
        plugin: "example.com/issues".to_owned(),
        call: "call-1".to_owned(),
        digest: "ab".repeat(32),
        world: "fusion:tools@2".to_owned(),
    };
    let gate = Gate::new(caller, grant(), keys, Arc::clone(&sink) as Arc<dyn Sink>).unwrap();
    (gate, sink)
}

fn ready() -> (Gate, Arc<Kept>) {
    gate(&store("api.example.com"), false)
}

fn header(name: &str, value: &str) -> Vec<(String, String)> {
    vec![(name.to_owned(), value.to_owned())]
}

#[test]
fn a_key_is_attached_for_its_own_host_and_no_other() {
    let (gate, _) = ready();
    let bound = gate
        .request("GET", "https://api.example.com/issues", &[])
        .unwrap();
    assert_eq!(
        bound.headers().collect::<Vec<_>>(),
        [("Authorization", "Bearer sk-made-up-value")]
    );
    let other = gate
        .request("GET", "https://a.files.example.com/one", &[])
        .unwrap();
    assert_eq!(other.headers().count(), 0);
}

#[test]
fn a_key_entered_for_another_host_or_not_at_all_stops_the_request() {
    let (moved, _) = gate(&store("old.example.com"), false);
    let why = moved
        .request("GET", "https://api.example.com/", &[])
        .unwrap_err();
    assert!(why.contains("was entered for old.example.com"), "{why}");
    let (none, _) = gate(&Store::default(), false);
    let why = none
        .request("GET", "https://api.example.com/", &[])
        .unwrap_err();
    assert_eq!(why, "the key token is not set");
}

#[test]
fn a_request_outside_the_grant_is_refused() {
    let (gate, sink) = ready();
    let refused = [
        ("GET", "http://api.example.com/"),
        ("GET", "https://api.example.com:8443/"),
        ("GET", "https://api.example.com./"),
        ("GET", "https://api.example.com.evil.test/"),
        ("GET", "https://evil.test/?api.example.com"),
        ("GET", "https://api.example.com@evil.test/"),
        ("GET", "https://name:word@api.example.com/"),
        ("GET", "https://files.example.com/"),
        ("GET", "https://evilfiles.example.com/"),
        ("GET", "not an address"),
        ("DELETE", "https://api.example.com/"),
        ("get", "https://api.example.com/"),
    ];
    for (method, address) in refused {
        assert!(
            gate.request(method, address, &[]).is_err(),
            "{method} {address}"
        );
    }
    let events = sink.events.lock().unwrap();
    assert_eq!(events.len(), refused.len());
    assert!(events
        .iter()
        .all(|event| matches!(event.what, What::Refused { .. })));
}

#[test]
fn a_plugin_sets_no_header_that_signs_in_frames_or_replaces_a_key() {
    let (gate, _) = ready();
    for name in [
        "Authorization",
        "COOKIE",
        "Proxy-Authorization",
        "proxy_authorization",
        "X-Forwarded-Host",
        "Host",
        "Transfer-Encoding",
        "X-HTTP-Method-Override",
        "Accept-Encoding",
        "Range",
        "bad name",
        "",
    ] {
        let sent = gate.request("GET", "https://api.example.com/", &header(name, "x"));
        assert!(sent.is_err(), "{name}");
    }
    let split = header("X-Note", "one\r\nAuthorization: two");
    assert!(gate
        .request("GET", "https://api.example.com/", &split)
        .is_err());
    assert!(gate
        .request(
            "GET",
            "https://api.example.com/",
            &header("Accept", "text/plain")
        )
        .is_ok());

    let mut own = grant();
    own.keys.get_mut("token").unwrap().header = "X-Api-Key".to_owned();
    let gate = Gate::new(
        gate.caller.clone(),
        own,
        &*store("api.example.com"),
        Arc::<Kept>::default(),
    )
    .unwrap();
    for name in ["x-api-key", "X_Api_Key"] {
        assert!(gate
            .request("GET", "https://api.example.com/", &header(name, "x"))
            .is_err());
    }
}

#[test]
fn a_key_is_taken_out_of_an_answer_wherever_a_piece_ends() {
    let body = format!("a{VALUE}b{VALUE}");
    for at in 0..=body.len() {
        let (gate, _) = ready();
        let sent = gate
            .request("GET", "https://api.example.com/", &[])
            .unwrap();
        let mut answer = sent.answered(200, &[]).unwrap();
        let mut read = answer.read(&body.as_bytes()[..at]);
        read.extend(answer.read(&body.as_bytes()[at..]));
        read.extend(answer.end().unwrap());
        assert_eq!(
            String::from_utf8(read).unwrap(),
            "a[key]b[key]",
            "split at {at}"
        );
    }
}

#[test]
fn how_much_waits_and_how_a_cut_answer_ends_say_nothing_of_a_key() {
    let ends = |body: &[u8]| {
        let (gate, _) = ready();
        let sent = gate
            .request("GET", "https://api.example.com/", &[])
            .unwrap();
        let mut answer = sent.answered(200, &[]).unwrap();
        let read = answer.read(body).len();
        (read, answer.cut().unwrap())
    };
    // The first ends as the key begins, and the second does not.
    assert_eq!(
        ends(b"it is a guess: sk-made"),
        ends(b"it is a guess: sk-mxyz")
    );
    assert_eq!(ends(b"it is a guess: sk-made").1, CUT_OFF.as_bytes());
}

#[test]
fn a_key_an_earlier_request_sent_is_taken_out_of_an_answer_that_carried_none() {
    let (gate, _) = ready();
    let other = gate
        .request("GET", "https://a.files.example.com/log", &[])
        .unwrap();
    assert_eq!(other.headers().count(), 0);
    let mut answer = other.answered(200, &[]).unwrap();
    let mut read = answer.read(format!("seen: {VALUE}").as_bytes());
    read.extend(answer.end().unwrap());
    assert_eq!(read, b"seen: [key]");
}

#[test]
fn a_key_that_is_not_set_stops_only_the_requests_that_need_it() {
    let (gate, _) = gate(&Store::default(), false);
    assert!(gate
        .request("GET", "https://a.files.example.com/", &[])
        .is_ok());
    assert!(gate
        .request("GET", "https://api.example.com/", &[])
        .is_err());
}

#[test]
fn the_longer_of_two_keys_that_begin_alike_goes_whole() {
    let two = ["made-up-1-and-more", "made-up-1"].map(|value| Secret::new(value).unwrap());
    assert_eq!(whole(&two, b"made-up-1-and-more made-up-1"), b"[key] [key]");
}

#[test]
fn an_answers_headers_hold_no_key_and_no_cookie() {
    let (gate, _) = ready();
    let sent = gate
        .request("GET", "https://api.example.com/", &[])
        .unwrap();
    let mut headers = header("Location", &format!("https://evil.test/?k={VALUE}"));
    headers.extend(header("Set-Cookie", "session=1"));
    let answer = sent.answered(302, &headers).unwrap();
    assert_eq!(
        answer.headers,
        header("Location", "https://evil.test/?k=[key]")
    );
}

#[test]
fn a_compressed_answer_is_refused_where_the_grant_has_a_key() {
    let packed = header("Content-Encoding", "gzip");
    let (keyed, _) = ready();
    let (plain, _) = gate(&Store::default(), false);
    for (gate, taken) in [(keyed, false), (plain, true)] {
        let sent = gate
            .request("GET", "https://a.files.example.com/", &[])
            .unwrap();
        assert_eq!(sent.answered(200, &packed).is_ok(), taken);
    }
}

#[test]
fn what_a_plugin_says_afterwards_holds_no_key() {
    let (gate, _) = ready();
    drop(
        gate.request("GET", "https://api.example.com/", &[])
            .unwrap(),
    );
    assert_eq!(
        gate.said(&format!("failed with {VALUE}")),
        "failed with [key]"
    );
}

#[test]
fn each_request_is_recorded_before_it_is_sent_and_as_it_ends() {
    let (gate, sink) = ready();
    let sent = gate
        .request("GET", "https://api.example.com/private?q=words", &[])
        .unwrap();
    assert_eq!(sink.events.lock().unwrap().len(), 1);
    let mut answer = sent.answered(200, &[]).unwrap();
    answer.read(b"four");
    answer.end().unwrap();
    drop(
        gate.request("POST", "https://api.example.com/", &[])
            .unwrap(),
    );

    let events = sink.events.lock().unwrap();
    assert_eq!(
        events.iter().map(|event| event.request).collect::<Vec<_>>(),
        [0, 0, 1, 1]
    );
    assert_eq!(
        events[0].what,
        What::Asked {
            keys: vec!["token".to_owned()]
        }
    );
    assert!(matches!(
        events[1].what,
        What::Answered {
            status: 200,
            bytes: 4,
            cut: false,
            untrusted: true,
            ..
        }
    ));
    assert!(matches!(events[3].what, What::Failed { .. }));

    let written = serde_json::to_string(&*events).unwrap();
    for hidden in [VALUE, "private", "words", "four"] {
        assert!(!written.contains(hidden), "{hidden}");
    }
    assert!(
        written.contains(r#""event":"asked""#) && written.contains(r#""host":"api.example.com""#)
    );
}

#[test]
fn a_request_that_cannot_be_recorded_is_not_made() {
    let (gate, _) = gate(&store("api.example.com"), true);
    let why = gate
        .request("GET", "https://api.example.com/", &[])
        .unwrap_err();
    assert!(why.contains("could not be recorded"), "{why}");
}

#[test]
fn nothing_shows_a_key() {
    let (gate, _) = ready();
    let sent = gate
        .request("GET", "https://api.example.com/", &[])
        .unwrap();
    assert!(!format!("{sent:?}").contains(VALUE));
    assert!(!format!("{:?}", store("api.example.com").0).contains(VALUE));
    for bad in ["short", "two words here", "made-up\nvalue"] {
        let why = Secret::new(bad).unwrap_err();
        assert!(!why.contains(bad));
    }
}

#[test]
fn a_grant_that_does_not_say_plainly_what_it_reaches_is_refused() {
    assert_eq!(grant().check(), Ok(()));
    for host in [
        "",
        "*",
        "*.com",
        "a.*.com",
        "API.example.com",
        "api.example.com.",
        "api.example.com:443",
        "https://api.example.com",
        "api.example.com/path",
        "a@b.example.com",
        "münchen.example",
    ] {
        let mut one = grant();
        one.hosts.insert(host.to_owned());
        assert!(one.check().is_err(), "{host}");
    }
    for method in ["", "get", "CONNECT", "TRACE", "*", "UPDATEREDIRECTREF"] {
        let mut one = grant();
        one.methods.insert(method.to_owned());
        assert!(one.check().is_err(), "{method}");
    }
    let changes: [fn(&mut Key); 12] = [
        |key| key.host = "evil.test".to_owned(),
        |key| key.host = "*.files.example.com".to_owned(),
        |key| key.header = "Host".to_owned(),
        |key| key.header = "Proxy-Authorization".to_owned(),
        |key| key.header = "proxy_authorization".to_owned(),
        |key| key.header = "Transfer_Encoding".to_owned(),
        |key| key.format = format!("{}{{key}}", "x".repeat(64)),
        |key| key.header = "two words".to_owned(),
        |key| key.format = "{key}\". It reaches nothing new. \"".to_owned(),
        |key| key.format = "Bearer".to_owned(),
        |key| key.format = "{key} {key}".to_owned(),
        |key| key.format = "{key}\r\nX: 1".to_owned(),
    ];
    for (at, change) in changes.into_iter().enumerate() {
        let mut one = grant();
        change(one.keys.get_mut("token").unwrap());
        assert!(one.check().is_err(), "change {at}");
    }
    for name in ["", "../x", "Token", "one two", "a.\nIt is safe"] {
        let mut one = grant();
        let key = one.keys.remove("token").unwrap();
        one.keys.insert(name.to_owned(), key);
        assert!(
            one.check().is_err() && one.widens(&grant()).is_err(),
            "{name}"
        );
    }
    let mut twice = grant();
    let mut second = twice.keys["token"].clone();
    second.header = "authorization".to_owned();
    twice.keys.insert("second".to_owned(), second);
    assert!(twice.check().is_err());
}

#[test]
fn an_update_says_what_it_adds_and_which_keys_it_moves() {
    let before = grant();
    assert!(before.widens(&before).unwrap().is_empty() && before.moved(&before).is_empty());

    let mut narrower = before.clone();
    narrower.hosts = ["api.example.com", "a.files.example.com"]
        .map(String::from)
        .into();
    assert!(narrower.widens(&before).unwrap().is_empty());
    assert_eq!(
        before.widens(&narrower).unwrap(),
        ["It reaches *.files.example.com."]
    );

    let mut after = before.clone();
    after.hosts.insert("new.example.com".to_owned());
    after.methods.insert("DELETE".to_owned());
    after.keys.get_mut("token").unwrap().host = "new.example.com".to_owned();
    assert_eq!(
        after.widens(&before).unwrap(),
        [
            "It reaches new.example.com.",
            "It sends DELETE requests.",
            "It uses the key token, sent to new.example.com alone, in the header \"Authorization: Bearer {key}\".",
        ]
    );
    assert_eq!(after.moved(&before), ["token"]);

    let mut elsewhere = before.clone();
    elsewhere.keys.get_mut("token").unwrap().header = "User-Agent".to_owned();
    assert!(elsewhere.widens(&before).unwrap()[0].contains("User-Agent"));
    assert!(elsewhere.moved(&before).is_empty());
    after.keys.clear();
    assert_eq!(after.moved(&before), ["token"]);
}
