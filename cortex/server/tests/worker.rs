//! The consolidation worker against a real database, on a scripted model:
//! one person's episodes a pass, waiting when there is no model, no balance
//! or no room in the hour, and `nearest` over what it embedded. They need
//! `CORTEX_POSTGRES_URL` to name a database whose login is a superuser, as
//! CI's is, and skip without.

use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use chrono::Utc;
use fusion_cortex_core::{
    embed::{self, Embedder},
    postgres::{Database, TEST_DATABASE},
    provider::{Block, Provider, Response, Scripted, Stop, Usage},
    storage,
};
use fusion_cortex_engram::store::Store;
use fusion_cortex_server::{
    Authorizer, Claims, Keys, Kind, Ledger, Member, Models, Organization, Pass, Refusal, Role,
    Server, Stores, Unmetered, Worker,
};
use http_body_util::BodyExt;
use hyper::{body::Bytes, Method, Request, StatusCode};
use serde_json::{json, Value};
use uuid::Uuid;

const MODEL: &str = "scripted/1";

struct Platform {
    organization: Uuid,
}

#[async_trait]
impl Authorizer for Platform {
    async fn member(&self, _: &str, _: Uuid) -> Result<Member, Refusal> {
        Err(Refusal::signed_out("unused"))
    }

    async fn viewer(&self, _: &str, _: Uuid) -> Result<Member, Refusal> {
        Err(Refusal::signed_out("unused"))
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
            embedding_model: Some(MODEL.to_owned()),
            facts: 10_000,
        })
    }
}

fn reply(text: &str) -> Response {
    Response {
        content: vec![Block::text(text)],
        id: None,
        model: MODEL.into(),
        stop: Stop::EndTurn,
        usage: Usage::default(),
    }
}

/// A host's models: the scripted model's replies in order, and a scripted
/// embedder, or none at all.
struct Scripts {
    provider: Option<Arc<dyn Provider>>,
    embedder: Arc<dyn Embedder>,
}

impl Models for Scripts {
    fn provider(&self, _: &Organization) -> Option<Arc<dyn Provider>> {
        self.provider.clone()
    }

    fn embedder(&self, _: &Organization) -> Option<Arc<dyn Embedder>> {
        Some(Arc::clone(&self.embedder))
    }
}

fn scripts(replies: &[&str]) -> Arc<Scripts> {
    Arc::new(Scripts {
        provider: Some(Arc::new(Scripted::new(
            MODEL,
            replies.iter().map(|text| Ok(reply(text))).collect(),
        ))),
        embedder: Arc::new(
            embed::Scripted::new(MODEL, 2)
                .with("Deploys are on Fridays.", vec![1.0, 0.0])
                .with("The API is in Go.", vec![0.0, 1.0])
                .with("when do we ship?", vec![0.9, 0.1]),
        ),
    })
}

/// A ledger that refuses, and counts what it was asked.
struct Broke {
    asked: Mutex<usize>,
}

#[async_trait]
impl Ledger for Broke {
    async fn reserve(&self, _: Uuid, _: usize) -> Result<String, Refusal> {
        *self.asked.lock().unwrap() += 1;
        Err(Refusal::new(402, "balance", "No balance left."))
    }

    async fn settle(&self, _: Uuid, _: &str) {}

    async fn cancel(&self, _: Uuid, _: &str) {}
}

struct World {
    stores: Arc<Stores>,
    platform: Arc<Platform>,
    organization: Uuid,
    server: Server,
    signer: Keys,
}

async fn world(models: Arc<Scripts>) -> Option<World> {
    let Ok(url) = std::env::var(TEST_DATABASE) else {
        eprintln!("skipped: set {TEST_DATABASE} to a Postgres database");
        return None;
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
        return None;
    }
    let organization = Uuid::now_v7();
    let stores = Arc::new(Stores::new(database));
    stores.provision(organization).await.unwrap();
    let platform = Arc::new(Platform { organization });
    let (keys, pkcs8) = Keys::generate("k1").unwrap();
    let server =
        Server::new(platform.clone(), Arc::clone(&stores), keys, "cortex").with_models(models);
    Some(World {
        stores,
        platform,
        organization,
        server,
        signer: Keys::from_pkcs8("k1", &pkcs8).unwrap(),
    })
}

impl World {
    async fn call(
        &self,
        kind: Kind,
        account: &str,
        path: &str,
        body: Value,
    ) -> (StatusCode, Value) {
        let now = Utc::now();
        let token = self.signer.sign(&Claims {
            kind,
            organization: self.organization,
            account: account.to_owned(),
            signed_in_at: now,
            issued_at: now,
            expires_at: now + chrono::Duration::minutes(10),
        });
        let request = Request::builder()
            .method(Method::POST)
            .uri(format!("/v1/{}/{path}", self.organization))
            .header("authorization", format!("Bearer {token}"))
            .body(Bytes::from(body.to_string()))
            .unwrap();
        let response = self.server.respond(request).await;
        let status = response.status();
        let bytes = response.into_body().collect().await.unwrap().to_bytes();
        (status, serde_json::from_slice(&bytes).unwrap())
    }

    /// `account` shares `text` and approves it.
    async fn share(&self, account: &str, text: &str) {
        let (_, asked) = self
            .call(
                Kind::Member,
                account,
                "requests",
                json!({ "purpose": "share", "items": [{ "text": text, "scope": { "kind": "organization" } }] }),
            )
            .await;
        let request = asked["request"]["id"].as_str().unwrap();
        let (status, _) = self
            .call(
                Kind::View,
                account,
                &format!("requests/{request}/approve"),
                json!({}),
            )
            .await;
        assert_eq!(status, StatusCode::OK);
    }

    fn worker(&self, models: Arc<Scripts>, ledger: Arc<dyn Ledger>) -> Worker {
        Worker::new(
            "w1",
            Arc::clone(&self.stores),
            self.platform.clone(),
            models,
            ledger,
        )
    }
}

async fn within<F, Run>(models: Arc<Scripts>, test: F)
where
    F: FnOnce(Arc<World>) -> Run,
    Run: std::future::Future<Output = ()> + Send + 'static,
{
    let Some(world) = world(models).await else {
        return;
    };
    let world = Arc::new(world);
    let outcome = tokio::spawn(test(Arc::clone(&world))).await;
    let (stores, organization) = (Arc::clone(&world.stores), world.organization);
    drop(world);
    stores.remove(organization).await.unwrap();
    if let Err(error) = outcome {
        std::panic::resume_unwind(error.into_panic());
    }
}

const FRIDAYS: &str = r#"{"facts": [{"statement": "Deploys are on Fridays.", "confidence": 0.9, "episodes": [1, 2]}]}"#;
const GO: &str =
    r#"{"facts": [{"statement": "The API is in Go.", "confidence": 0.9, "episodes": [1]}]}"#;

#[tokio::test]
async fn a_pass_consolidates_one_persons_episodes_and_the_facts_are_theirs() {
    let models = scripts(&[FRIDAYS, GO]);
    within(Arc::clone(&models), |world| async move {
        world.share("alice", "We ship on Fridays.").await;
        world.share("bob", "The API is written in Go.").await;
        world.share("alice", "Friday is release day.").await;
        let worker = world.worker(models, Arc::new(Unmetered));

        let Pass::Consolidated { episodes, asserted } =
            worker.pass(world.organization).await.unwrap()
        else {
            panic!("a pass consolidates");
        };
        assert_eq!(episodes.len(), 2, "alice's two, not bob's");
        assert_eq!(asserted.len(), 1);
        let store = world.stores.store(world.organization).await.unwrap();
        let fact = store.fact(asserted[0]).await.unwrap().unwrap();
        assert_eq!(fact.content, "Deploys are on Fridays.");
        assert_eq!(
            fact.embedding.as_ref().map(|vector| vector.model.as_str()),
            Some(MODEL)
        );

        let Pass::Consolidated { episodes, .. } = worker.pass(world.organization).await.unwrap()
        else {
            panic!("then bob's");
        };
        assert_eq!(episodes.len(), 1);
        assert_eq!(worker.pass(world.organization).await.unwrap(), Pass::Idle);

        let (status, near) = world
            .call(
                Kind::Member,
                "carol",
                "nearest",
                json!({ "question": "when do we ship?" }),
            )
            .await;
        assert_eq!(status, StatusCode::OK, "{near}");
        assert_eq!(
            near["facts"][0]["fact"]["content"],
            "Deploys are on Fridays."
        );
        let (status, _) = world
            .call(
                Kind::View,
                "carol",
                "nearest",
                json!({ "question": "when do we ship?" }),
            )
            .await;
        assert_eq!(
            status,
            StatusCode::FORBIDDEN,
            "a page asks the client, which asks"
        );
    })
    .await;
}

#[tokio::test]
async fn a_pass_waits_without_a_model_a_balance_or_room_in_the_hour() {
    let models = scripts(&[]);
    within(Arc::clone(&models), |world| async move {
        world.share("alice", "We ship on Fridays.").await;
        let none = Arc::new(Scripts {
            provider: None,
            embedder: Arc::clone(&models.embedder),
        });
        assert_eq!(
            world
                .worker(none, Arc::new(Unmetered))
                .pass(world.organization)
                .await
                .unwrap(),
            Pass::Waiting("no model")
        );

        let broke = Arc::new(Broke {
            asked: Mutex::new(0),
        });
        assert_eq!(
            world
                .worker(Arc::clone(&models), broke.clone())
                .pass(world.organization)
                .await
                .unwrap(),
            Pass::Waiting("the organization's balance")
        );
        assert_eq!(*broke.asked.lock().unwrap(), 1);
        let store = world.stores.store(world.organization).await.unwrap();
        assert_eq!(
            store.episodes().await.unwrap().len(),
            1,
            "the episode waits"
        );
        let claim = store
            .claim("w2", 10, std::time::Duration::from_secs(60))
            .await
            .unwrap();
        assert_eq!(
            claim.episodes.len(),
            0,
            "held back after a refusal, not claimed at once"
        );

        let mut full = world.worker(Arc::clone(&models), Arc::new(Unmetered));
        full.hourly = 0;
        assert_eq!(
            full.pass(world.organization).await.unwrap(),
            Pass::Waiting("the organization's hourly limit")
        );
    })
    .await;
}
