use chrono::{Duration, Utc};

use super::{
    grants::{Grant, Writer},
    items::{admitted, author, plain_name, secret_like, Detail, Details, Item, AHEAD},
    origins::principal_of,
};

#[test]
fn a_credential_in_any_shape_is_refused() {
    assert!(secret_like("token ghp_abcdefghijklmnop1234"));
    assert!(secret_like("key: sk-ant-api03-xyz"));
    assert!(secret_like(
        "a header eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.c2lnbmF0dXJlcw"
    ));
    assert!(!secret_like(
        "Moves the CLI to agent-client-protocol 5; tests pass."
    ));
    assert!(!secret_like("version 1.2.3 of the crate"));
}

#[test]
fn a_name_is_plain_lowercase() {
    assert!(plain_name("fusion-work"));
    assert!(!plain_name("Fusion"));
    assert!(!plain_name("a:b"));
    assert!(!plain_name(""));
    assert_eq!(author("fusion-work"), "source:fusion-work");
    assert_eq!(
        principal_of("person:owner".to_owned()).as_deref(),
        Some("person:owner")
    );
    assert_eq!(principal_of("source:fusion-work".to_owned()), None);
    assert_eq!(principal_of("person:<b>x</b>".to_owned()), None);
}

fn feed() -> Grant {
    Grant {
        name: "feed".to_owned(),
        scopes: vec!["helix".to_owned()],
        kinds: vec!["pr".to_owned()],
        writer: Writer::Owner,
        repository: None,
        workflow: None,
        environment: None,
        hourly: 100,
        daily: 1_000,
        paused: false,
        approved_by: "account:carol".to_owned(),
        approved_at: Utc::now(),
        last_commit: None,
        workflow_changed: false,
        trusted_kinds: Vec::new(),
        trusted_by: None,
        trusted_at: None,
        trust_stopped: None,
    }
}

fn sent(title: &str, text: &str) -> Item {
    Item {
        key: "pr:1".to_owned(),
        kind: "pr".to_owned(),
        title: title.to_owned(),
        text: text.to_owned(),
        url: None,
        at: Utc::now(),
        scope: "helix".to_owned(),
        author: "github:alice".to_owned(),
        details: Details::new(),
    }
}

#[test]
fn an_item_holds_no_character_a_person_cannot_see() {
    let grant = feed();
    let plain = sent("A \u{2764}\u{FE0F} title", "Two lines,\r\nand\ta tab.");
    assert!(admitted(&grant, &[plain]).is_ok());
    for (found, named) in [
        ('\0', "U+0000"),
        ('\u{200B}', "U+200B"),
        ('\u{202E}', "U+202E"),
        ('\u{3164}', "U+3164"),
        ('\u{E0041}', "U+E0041"),
    ] {
        let text = format!("Deploys{found} are on Fridays.");
        let mut detailed = sent("A title", "A text.");
        detailed
            .details
            .insert("status".to_owned(), Detail::List(vec![text.clone()]));
        for item in [sent(&text, "A text."), sent("A title", &text)] {
            let refusal = admitted(&grant, &[item]).unwrap_err();
            assert_eq!((refusal.status, refusal.code), (400, "bad_item"));
            assert!(refusal.message.contains(named), "{}", refusal.message);
        }
        let mut keyed = sent("A title", "A text.");
        keyed.key = format!("pr:{found}1");
        let refusal = admitted(&grant, &[keyed]).unwrap_err();
        assert_eq!((refusal.status, refusal.code), (400, "bad_item"), "{named}");
        let refusal = admitted(&grant, &[detailed]).unwrap_err();
        assert_eq!((refusal.status, refusal.code), (400, "bad_item"), "{named}");
    }
}

#[test]
fn an_items_time_is_at_most_a_day_ahead() {
    let mut item = sent("A title", "A text.");
    item.at = Utc::now() + AHEAD - Duration::minutes(1);
    assert!(admitted(&feed(), std::slice::from_ref(&item)).is_ok());
    item.at = Utc::now() + AHEAD + Duration::minutes(1);
    let refusal = admitted(&feed(), &[item]).unwrap_err();
    assert_eq!((refusal.status, refusal.code), (400, "bad_item"));
}
