//! The client of hosted team memory, end to end: `Shared` over HTTP against
//! this server, on a port of this computer. It needs `CORTEX_POSTGRES_URL`
//! to name a database whose login is a superuser, as CI's is, and skips
//! without.

use std::{net::SocketAddr, sync::Arc};

use async_trait::async_trait;
use chrono::Utc;
use fusion_cortex_core::{
    postgres::{Database, TEST_DATABASE},
    storage, Error, Id,
};
use fusion_cortex_engram::{
    shared::{Purpose, Shared},
    store::Store,
    Fact, Scope, Trust,
};
use fusion_cortex_server::{
    serve, Authorizer, Member, Organization, Refusal, Role, Server, Stores,
};
use hyper::{body::Bytes, Request, StatusCode};
use serde_json::json;
use uuid::Uuid;

const CORTEX: &str = "cortex-client";

struct Platform {
    organization: Uuid,
}

impl Platform {
    fn sign_in(&self, token: &str, organization: Uuid) -> Result<Member, Refusal> {
        let (kind, name) = token
            .split_once('-')
            .ok_or_else(|| Refusal::signed_out("No such sign-in."))?;
        if organization != self.organization {
            return Err(Refusal::forbidden("Not a member."));
        }
        Ok(Member {
            account: name.to_owned(),
            organization,
            role: Role::Member,
            signed_in_at: Utc::now(),
            client: (kind == "cli").then(|| CORTEX.to_owned()),
        })
    }
}

#[async_trait]
impl Authorizer for Platform {
    async fn member(&self, token: &str, organization: Uuid) -> Result<Member, Refusal> {
        self.sign_in(token, organization)
    }

    async fn viewer(&self, token: &str, organization: Uuid) -> Result<Member, Refusal> {
        self.sign_in(token, organization)
    }

    async fn still(&self, _: &str, organization: Uuid) -> Result<Role, Refusal> {
        if organization == self.organization {
            Ok(Role::Member)
        } else {
            Err(Refusal::forbidden("Not a member."))
        }
    }

    async fn organization(&self, organization: Uuid) -> Result<Organization, Refusal> {
        Ok(Organization {
            id: organization,
            embedding_model: None,
            facts: 10_000,
        })
    }
}

#[tokio::test]
#[allow(clippy::too_many_lines, reason = "one journey, end to end")]
async fn a_member_shares_reads_and_forgets_through_the_client() {
    let Ok(url) = std::env::var(TEST_DATABASE) else {
        eprintln!("skipped: set {TEST_DATABASE} to a Postgres database");
        return;
    };
    let Ok(storage::Location::Postgres(location)) = storage::Location::parse(&url) else {
        panic!("{TEST_DATABASE} is not a postgres:// URL");
    };
    let database = Database::connect(&location).await.unwrap();
    let superuser: bool =
        sqlx::query_scalar("SELECT rolsuper FROM pg_roles WHERE rolname = current_user")
            .fetch_one(database.pool())
            .await
            .unwrap();
    if !superuser {
        eprintln!("skipped: {TEST_DATABASE} must log in as a superuser to make roles");
        return;
    }
    let organization = Uuid::now_v7();
    let stores = Arc::new(Stores::new(database));
    stores.provision(organization).await.unwrap();
    let server = Arc::new(Server::new(
        Arc::new(Platform { organization }),
        Arc::clone(&stores),
        fusion_cortex_server::Keys::generate("k1").unwrap().0,
        CORTEX,
    ));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address: SocketAddr = listener.local_addr().unwrap();
    let serving = tokio::spawn(serve(listener, Arc::clone(&server)));
    let base = format!("http://{address}");

    let outcome = tokio::spawn({
        let stores = Arc::clone(&stores);
        let server = Arc::clone(&server);
        async move {
            assert!(
                Shared::exchange(&base, "page-alice", organization)
                    .await
                    .is_err(),
                "a session's sign-in makes no client token"
            );
            let alice = Shared::exchange(&base, "cli-alice", organization)
                .await
                .unwrap();
            assert_ne!(
                alice.token(),
                "cli-alice",
                "the service's token, never the sign-in it was given for"
            );
            assert!(!format!("{alice:?}").contains(alice.token()));
            let refused = alice
                .ask(Purpose::Share, &[("mine", Scope::Personal)], None, None)
                .await;
            assert!(
                matches!(refused, Err(Error::Storage(_))),
                "personal never leaves"
            );

            let request = alice
                .ask(
                    Purpose::Share,
                    &[("Deploys are on Fridays.", Scope::Organization)],
                    Some("session:test"),
                    None,
                )
                .await
                .unwrap();
            let waiting = alice.waiting().await.unwrap();
            assert_eq!(waiting[0].id, request);

            // The approval is the person's own, in their session's page.
            let view = server
                .respond(
                    Request::post("/v1/view-token")
                        .header("authorization", "Bearer page-alice")
                        .body(Bytes::from(
                            json!({ "organization": organization }).to_string(),
                        ))
                        .unwrap(),
                )
                .await;
            let view: serde_json::Value = serde_json::from_slice(
                &http_body_util::BodyExt::collect(view.into_body())
                    .await
                    .unwrap()
                    .to_bytes(),
            )
            .unwrap();
            let approved = server
                .respond(
                    Request::post(format!("/v1/{organization}/requests/{request}/approve"))
                        .header(
                            "authorization",
                            format!("Bearer {}", view["token"].as_str().unwrap()),
                        )
                        .body(Bytes::new())
                        .unwrap(),
                )
                .await;
            assert_eq!(approved.status(), StatusCode::OK);

            // A fact from it, as the worker would assert.
            let store = stores.store(organization).await.unwrap();
            let episode = store.episodes().await.unwrap()[0].id;
            let fact = Fact::new("Deploys are on Fridays.", vec![episode], 0.8);
            store.assert_fact(&fact, None).await.unwrap();

            let page = alice.facts(0, 10, false).await.unwrap();
            assert_eq!(page.facts.len(), 1);
            assert_eq!(page.facts[0].trust, Trust::Workspace);
            assert!(!page.facts[0].held);
            assert!(page.changes > 0);

            let bob = Shared::exchange(&base, "cli-bob", organization)
                .await
                .unwrap();
            let held = stores.held(organization).unwrap();
            // No embedding model is pinned, so recall ranks by words. No
            // worker ran, so the fact is not yet checked for a contest.
            let unchecked = alice.recall("deploys", &[], 5).await.unwrap();
            assert_eq!(unchecked.facts[0].status, "unchecked");
            let mut marking = held.begin().await.unwrap();
            sqlx::query("INSERT INTO contest_checks (fact, checked_at) VALUES ($1, now())")
                .bind(fact.id.0)
                .execute(&mut *marking)
                .await
                .unwrap();
            marking.commit().await.unwrap();
            let recall = alice
                .recall("When do deploys happen?", &[], 5)
                .await
                .unwrap();
            assert_eq!(recall.ranking, "words");
            assert_eq!(recall.facts.len(), 1);
            assert_eq!(recall.facts[0].fact.content, "Deploys are on Fridays.");
            assert_eq!(recall.facts[0].status, "current");
            assert!(recall.facts[0].contested_with.is_empty());
            assert_eq!(recall.facts[0].cites.len(), 1, "the episode it rests on");
            assert_eq!(recall.facts[0].cites[0].episode, episode);
            assert!(
                alice
                    .recall("Why Supabase?", &[], 5)
                    .await
                    .unwrap()
                    .facts
                    .is_empty(),
                "no word in common, nothing recalled"
            );
            assert!(
                alice
                    .recall("when?", &[], 5)
                    .await
                    .unwrap()
                    .facts
                    .is_empty(),
                "no word recall counts"
            );
            let rival = Fact::new("Deploys are on Mondays.", vec![episode], 0.8);
            store.assert_fact(&rival, None).await.unwrap();
            assert!(store.contest(rival.id, fact.id).await.unwrap());
            let contested = alice.recall("deploys", &[], 5).await.unwrap();
            assert_eq!(contested.facts.len(), 2);
            for found in &contested.facts {
                let other = if found.fact.id == fact.id {
                    rival.id
                } else {
                    fact.id
                };
                assert_eq!(found.contested_with, vec![other], "both sides");
                assert_eq!(found.status, "contested");
            }
            let mut reading = held.begin().await.unwrap();
            let reads: Vec<(String, String, String, Vec<Uuid>)> =
                sqlx::query_as("SELECT author, kind, route, facts FROM reads ORDER BY at")
                    .fetch_all(&mut *reading)
                    .await
                    .unwrap();
            reading.commit().await.unwrap();
            assert_eq!(reads.len(), 5, "every read, an empty one too");
            assert_eq!(
                reads[1],
                (
                    "account:alice".to_owned(),
                    "member".to_owned(),
                    "nearest".to_owned(),
                    vec![fact.id.0]
                )
            );
            assert!(reads[2].3.is_empty());

            // Only so many words are looked for: the question's first and
            // last ones, so a long question finds the same facts each time,
            // whichever side of a pasted text it stands on.
            let pasted = (0..90).fold(String::new(), |text, word| format!("{text} filler{word}x"));
            for long in [format!("Fridays{pasted}"), format!("{pasted} Fridays")] {
                for _ in 0..10 {
                    let found = alice.recall(&long, &[], 5).await.unwrap();
                    assert_eq!(found.facts.len(), 1, "its own word is looked for");
                }
            }

            assert!(bob.forget(episode).await.is_err(), "not bob's to forget");
            let gone = alice.forget(episode).await.unwrap();
            assert!(gone.contains(&episode));
            assert!(
                gone.contains(&Id(fact.id.0)),
                "the fact went with its one source"
            );
        }
    })
    .await;
    serving.abort();
    stores.remove(organization).await.unwrap();
    if let Err(error) = outcome {
        std::panic::resume_unwind(error.into_panic());
    }
}
