use super::query::decoded;

#[test]
fn a_kept_answer_is_one_callers_alone() {
    use super::query::kept_key;
    use crate::{
        authorize::Role,
        tokens::{Caller, Kind},
    };
    let caller = |kind, role, account: &str| Caller {
        kind,
        organization: uuid::Uuid::nil(),
        account: account.to_owned(),
        role,
        signed_in_at: chrono::Utc::now(),
        issued_at: chrono::Utc::now(),
        expires_at: chrono::Utc::now(),
        source: None,
    };
    let path = "/v1/x/facts";
    let held = parameters(&[("held", "true")]);
    let keys = [
        kept_key(&caller(Kind::View, Role::Owner, "alice"), path, &held),
        kept_key(&caller(Kind::View, Role::Member, "alice"), path, &held),
        kept_key(&caller(Kind::Member, Role::Owner, "alice"), path, &held),
        kept_key(&caller(Kind::View, Role::Owner, "bob"), path, &held),
        kept_key(
            &caller(Kind::View, Role::Owner, "alice"),
            path,
            &parameters(&[]),
        ),
        kept_key(
            &caller(Kind::View, Role::Owner, "alice"),
            "/v1/x/graph",
            &held,
        ),
    ];
    for (at, key) in keys.iter().enumerate() {
        assert!(
            keys.iter().skip(at + 1).all(|other| other != key),
            "a role, a kind, an account or a path keeps apart: {key}"
        );
    }
}

fn parameters(pairs: &[(&str, &str)]) -> std::collections::HashMap<String, String> {
    pairs
        .iter()
        .map(|(name, value)| ((*name).to_owned(), (*value).to_owned()))
        .collect()
}

#[test]
fn a_parameter_no_kept_route_reads_names_no_answer_of_its_own() {
    use super::query::kept_key;
    use crate::{
        authorize::Role,
        tokens::{Caller, Kind},
    };
    let alice = Caller {
        kind: Kind::View,
        organization: uuid::Uuid::nil(),
        account: "alice".to_owned(),
        role: Role::Member,
        signed_in_at: chrono::Utc::now(),
        issued_at: chrono::Utc::now(),
        expires_at: chrono::Utc::now(),
        source: None,
    };
    let key = |pairs: &[(&str, &str)]| kept_key(&alice, "/v1/x/graph", &parameters(pairs));
    let plain = key(&[("most", "2000"), ("compact", "1")]);
    assert_eq!(
        key(&[("compact", "1"), ("most", "2000"), ("x", "1")]),
        plain,
        "junk and order"
    );
    assert_eq!(
        key(&[("compact", "1"), ("most", "2000"), ("x", "2")]),
        plain
    );
    assert_ne!(
        key(&[("compact", "1"), ("most", "200")]),
        plain,
        "a parameter read"
    );
    assert_ne!(
        key(&[
            ("compact", "1"),
            ("most", "2000"),
            ("scopes", "project:web")
        ]),
        plain
    );
}

#[test]
fn a_query_value_is_read_as_a_form_encodes_it() {
    assert_eq!(
        decoded("organization%2Cproject%3Aweb"),
        "organization,project:web"
    );
    assert_eq!(decoded("project:a%2Fb"), "project:a/b");
    assert_eq!(decoded("a+b"), "a b");
    assert_eq!(decoded("caf%C3%A9"), "café");
    assert_eq!(decoded("100%"), "100%");
    assert_eq!(decoded("%zz%4"), "%zz%4");
    assert_eq!(decoded("%FF"), "\u{fffd}");
}
