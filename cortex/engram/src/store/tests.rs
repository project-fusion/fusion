use async_trait::async_trait;
use fusion_cortex_core::{embed::Embedding, Id, Result};

use super::{conformance, Derived, InMemory, Store};
use crate::{Episode, Fact, Scope, Trust};

/// An in-memory store that keeps the trait's default `fact` and
/// `episode`, so the conformance suite covers them.
struct Scanning(InMemory);

#[async_trait]
impl Store for Scanning {
    async fn record(&self, episode: &Episode) -> Result<()> {
        self.0.record(episode).await
    }

    async fn assert_fact(&self, fact: &Fact, supersedes: Option<Id>) -> Result<()> {
        self.0.assert_fact(fact, supersedes).await
    }

    async fn set_embedding(&self, fact: Id, embedding: &Embedding) -> Result<bool> {
        self.0.set_embedding(fact, embedding).await
    }

    async fn nearest(
        &self,
        query: &Embedding,
        scopes: &[Scope],
        most: usize,
    ) -> Result<Vec<(Fact, f32)>> {
        self.0.nearest(query, scopes, most).await
    }

    async fn supersede(&self, old: Id, new: Id) -> Result<bool> {
        self.0.supersede(old, new).await
    }

    async fn facts(&self) -> Result<Vec<Fact>> {
        self.0.facts().await
    }

    async fn reinforce(&self, fact: Id, episode: Id) -> Result<bool> {
        self.0.reinforce(fact, episode).await
    }

    async fn add_source(&self, fact: Id, episode: Id, node: Option<Id>) -> Result<bool> {
        self.0.add_source(fact, episode, node).await
    }

    async fn derive_fact(
        &self,
        fact: &Fact,
        supersedes: Option<Id>,
        read: &[Id],
    ) -> Result<Derived> {
        self.0.derive_fact(fact, supersedes, read).await
    }

    async fn derive_source(
        &self,
        fact: Id,
        episode: Id,
        node: Option<Id>,
        read: &[Id],
    ) -> Result<Derived> {
        self.0.derive_source(fact, episode, node, read).await
    }

    async fn mark_consolidated(&self, episodes: &[Id]) -> Result<()> {
        self.0.mark_consolidated(episodes).await
    }

    async fn current_facts(&self) -> Result<Vec<Fact>> {
        self.0.current_facts().await
    }

    async fn episodes(&self) -> Result<Vec<Episode>> {
        self.0.episodes().await
    }

    async fn unconsolidated(&self) -> Result<Vec<Episode>> {
        self.0.unconsolidated().await
    }

    async fn forget(&self, trace: Id) -> Result<Vec<Id>> {
        self.0.forget(trace).await
    }

    async fn forget_episode(&self, episode: Id) -> Result<Vec<Id>> {
        self.0.forget_episode(episode).await
    }

    async fn delete_fact(&self, fact: Id) -> Result<bool> {
        self.0.delete_fact(fact).await
    }

    async fn set_trust(&self, episode: Id, trust: Trust) -> Result<bool> {
        self.0.set_trust(episode, trust).await
    }
}

#[tokio::test]
async fn the_default_lookups_conform() {
    conformance::run(&Scanning(InMemory::new())).await;
}

#[tokio::test]
async fn the_in_memory_store_conforms() {
    conformance::run(&InMemory::new()).await;
}

#[cfg(feature = "sqlite")]
#[tokio::test]
async fn the_sqlite_store_conforms() {
    conformance::run(&super::Sqlite::in_memory().await.unwrap()).await;
}

/// A store that names one contest a fact gives the place to a new one once
/// what it named is replaced. Postgres keeps the first and follows its chain.
async fn a_contest_of_a_replaced_fact_makes_way(store: &dyn Store) {
    let mut made = Vec::new();
    for (text, trust) in [
        ("way: first", Trust::Workspace),
        ("way: next", Trust::Workspace),
        ("way: rival", Trust::Untrusted),
    ] {
        let said = Episode::new(text, Id::new()).trusted(trust);
        store.record(&said).await.unwrap();
        made.push(Fact::new(text, vec![said.id], 0.8));
    }
    let [first, next, rival]: [Fact; 3] = made.try_into().unwrap();
    store.assert_fact(&first, None).await.unwrap();
    store.assert_fact(&rival, Some(first.id)).await.unwrap();
    store.assert_fact(&next, Some(first.id)).await.unwrap();
    let named = || async { store.fact(rival.id).await.unwrap().unwrap().contests };
    assert_eq!(named().await, Some(first.id));

    assert!(!store.supersede(next.id, rival.id).await.unwrap());

    assert_eq!(named().await, Some(next.id));
}

#[tokio::test]
async fn a_contest_of_a_replaced_fact_makes_way_in_memory() {
    a_contest_of_a_replaced_fact_makes_way(&InMemory::new()).await;
}

#[cfg(feature = "sqlite")]
#[tokio::test]
async fn a_contest_of_a_replaced_fact_makes_way_in_sqlite() {
    a_contest_of_a_replaced_fact_makes_way(&super::Sqlite::in_memory().await.unwrap()).await;
}

/// Installs `pgvector` in the database's default schema, where the server
/// has it, before a suite makes a scratch schema. A store would otherwise
/// create it in the first scratch schema to open, and dropping that
/// schema would take the extension, and every other schema's vector
/// column, with it. Returns whether `pgvector` is installed, which a
/// role without the privilege to create it may leave it not.
#[cfg(feature = "postgres")]
async fn with_pgvector() -> bool {
    let Ok(url) = std::env::var(fusion_cortex_core::postgres::TEST_DATABASE) else {
        return false;
    };
    let pool = sqlx::PgPool::connect(&url).await.unwrap();
    let available: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector')",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    if available {
        // Two suites may race to create it, and the one that loses finds
        // it made.
        let _ = sqlx::raw_sql("CREATE EXTENSION IF NOT EXISTS vector")
            .execute(&pool)
            .await;
    }
    let installed: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector')")
            .fetch_one(&pool)
            .await
            .unwrap();
    pool.close().await;
    installed
}

/// Runs `run` in a scratch schema, once `pgvector` is installed outside
/// it where the server has it.
#[cfg(feature = "postgres")]
async fn scratch<F, Run>(run: F) -> bool
where
    F: FnOnce(fusion_cortex_core::storage::Postgres) -> Run,
    Run: std::future::Future<Output = ()> + Send + 'static,
{
    with_pgvector().await;
    fusion_cortex_core::postgres::in_scratch_schema(run).await
}

#[cfg(feature = "postgres")]
#[tokio::test]
async fn the_postgres_store_conforms() {
    let pgvector = with_pgvector().await;
    scratch(|location| async move {
        let store = super::Postgres::connect(&location).await.unwrap();
        assert_eq!(
            matches!(store.vectors(), super::postgres::Vectors::Pgvector(_)),
            pgvector,
            "pgvector scores where it is installed"
        );
        conformance::run(&store).await;
    })
    .await;
}

#[cfg(feature = "postgres")]
#[tokio::test]
async fn the_postgres_store_conforms_scoring_in_rust() {
    scratch(|location| async move {
        let store = super::Postgres::scoring_in_rust(&location).await.unwrap();
        assert_eq!(store.vectors(), &super::postgres::Vectors::Rust);
        conformance::run(&store).await;
    })
    .await;
}

#[cfg(feature = "postgres")]
#[tokio::test]
async fn a_pgvector_store_orders_by_an_index_for_each_model() {
    use super::{postgres::Vectors, Postgres, Store};
    use crate::{Episode, Fact, Scope};
    use fusion_cortex_core::{embed::Embedding, Id};

    if !with_pgvector().await {
        eprintln!("skipped: pgvector is not installed");
        return;
    }
    scratch(|location| async move {
        let store = Postgres::connect(&location).await.unwrap();
        let Vectors::Pgvector(schema) = store.vectors().clone() else {
            panic!("pgvector is installed");
        };
        let episode = Episode::new("indexed", Id::new());
        store.record(&episode).await.unwrap();
        for values in [[0.9, 0.1, 0.0], [0.1, 0.9, 0.0], [0.0, 0.1, 0.9]] {
            let mut fact = Fact::new("indexed", vec![episode.id], 0.5);
            fact.embedding = Some(Embedding::new("it's/1", values.to_vec()));
            store.assert_fact(&fact, None).await.unwrap();
        }
        let reopened = Postgres::connect(&location).await.unwrap();
        assert_eq!(
            reopened.vectors(),
            store.vectors(),
            "the column records the choice"
        );

        let pool = sqlx::PgPool::connect(&location.url).await.unwrap();
        // Only this schema's indexes are read: `pg_indexes` calls
        // `pg_get_indexdef` on rows the planner has not yet filtered by
        // schema, and another suite's index, dropped with its scratch
        // schema at that moment, fails with "could not open relation".
        let indexes: Vec<String> = sqlx::query_scalar(
            "WITH own AS MATERIALIZED (
                     SELECT i.indexrelid FROM pg_index i
                     JOIN pg_class t ON t.oid = i.indrelid
                     JOIN pg_namespace n ON n.oid = t.relnamespace
                     WHERE n.nspname = current_schema() AND t.relname = 'facts'
                 )
                 SELECT definition FROM (
                     SELECT pg_get_indexdef(indexrelid) AS definition FROM own
                 ) defined
                 WHERE definition LIKE '%hnsw%'",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        assert_eq!(indexes.len(), 1, "{indexes:?}");
        assert!(indexes[0].contains("'it''s/1'"), "{indexes:?}");
        let mut connection = pool.acquire().await.unwrap();
        sqlx::raw_sql("SET enable_seqscan = off")
            .execute(&mut *connection)
            .await
            .unwrap();
        let schema = format!("\"{schema}\"");
        let plan: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "EXPLAIN SELECT id FROM facts
                 WHERE superseded_by IS NULL AND embedding_model = 'it''s/1'
                   AND {schema}.vector_dims(embedding_vector) = 3
                 ORDER BY (embedding_vector::{schema}.vector(3))
                     OPERATOR({schema}.<=>) '[1,0,0]'::{schema}.vector(3)
                 LIMIT 2"
        )))
        .fetch_all(&mut *connection)
        .await
        .unwrap();
        assert!(
            plan.iter().any(|line| line.contains("facts_embedding_")),
            "{plan:?}"
        );
        drop(connection);
        pool.close().await;

        let near = store
            .nearest(
                &Embedding::new("it's/1", vec![1.0, 0.0, 0.0]),
                &[Scope::Personal],
                2,
            )
            .await
            .unwrap();
        assert_eq!(near.len(), 2);
        assert!(near[0].1 > near[1].1);
    })
    .await;
}

#[cfg(feature = "postgres")]
#[tokio::test]
async fn two_postgres_stores_writing_one_schema_wait_for_each_other() {
    use super::{Postgres, Store};
    use crate::{Episode, Fact};
    use fusion_cortex_core::Id;

    scratch(|location| async move {
        let write = |location: fusion_cortex_core::storage::Postgres| async move {
            let store = Postgres::connect(&location).await.unwrap();
            let trace = Id::new();
            let mut last: Option<Id> = None;
            for round in 0..40 {
                let episode = Episode::new(format!("round {round}"), trace);
                store.record(&episode).await.unwrap();
                let fact = Fact::new(format!("round {round}"), vec![episode.id], 0.5);
                store.assert_fact(&fact, last).await.unwrap();
                store.reinforce(fact.id, episode.id).await.unwrap();
                last = Some(fact.id);
            }
        };

        let (first, second) = tokio::join!(
            tokio::spawn(write(location.clone())),
            tokio::spawn(write(location.clone()))
        );

        first.unwrap();
        second.unwrap();
        let store = super::open(&location.url).await.unwrap();
        assert_eq!(store.current_facts().await.unwrap().len(), 2);
    })
    .await;
}

#[cfg(feature = "postgres")]
#[tokio::test]
async fn forgetting_a_source_prunes_its_postgres_rows() {
    use super::{Postgres, Store};
    use crate::{Episode, Fact};
    use fusion_cortex_core::Id;

    scratch(|location| async move {
        let store = Postgres::connect(&location).await.unwrap();
        let (monday, tuesday) = (
            Episode::new("bun", Id::new()),
            Episode::new("bun", Id::new()),
        );
        store.record(&monday).await.unwrap();
        store.record(&tuesday).await.unwrap();
        let fact = Fact::new("tests run with bun", vec![monday.id, tuesday.id], 0.8);
        store.assert_fact(&fact, None).await.unwrap();
        store.reinforce(fact.id, monday.id).await.unwrap();

        store.forget_episode(monday.id).await.unwrap();

        let pool = sqlx::PgPool::connect(&location.url).await.unwrap();
        let rows: i64 = sqlx::query_scalar(
            "SELECT (SELECT COUNT(*) FROM sources WHERE episode = $1)
                      + (SELECT COUNT(*) FROM reinforcements WHERE episode = $1)",
        )
        .bind(monday.id.0)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(rows, 0, "no row names the forgotten episode");
        pool.close().await;
    })
    .await;
}

#[cfg(feature = "postgres")]
#[tokio::test]
async fn a_postgres_store_refuses_a_nul_in_text() {
    use super::{Postgres, Store};
    use crate::Episode;
    use fusion_cortex_core::Id;

    scratch(|location| async move {
        let store = Postgres::connect(&location).await.unwrap();

        let refused = store.record(&Episode::new("a\0b", Id::new())).await;

        assert!(refused.is_err(), "{refused:?}");
        assert!(store.episodes().await.unwrap().is_empty());
    })
    .await;
}

#[cfg(feature = "sqlite")]
#[tokio::test]
async fn a_location_picks_the_backend() {
    use crate::Episode;
    use fusion_cortex_core::Id;

    let folder = std::env::temp_dir().join(format!("cortex-engram-{}", Id::new()));
    std::fs::create_dir_all(&folder).unwrap();
    let path = folder.join("memory.db");
    let episode = Episode::new("kept", Id::new());

    super::open(&format!("sqlite://{}", path.display()))
        .await
        .unwrap()
        .record(&episode)
        .await
        .unwrap();
    let reopened = super::open(path.to_str().unwrap()).await.unwrap();

    assert_eq!(reopened.episodes().await.unwrap(), [episode]);
    assert!(super::open("redis://localhost").await.is_err());
    drop(reopened);
    std::fs::remove_dir_all(&folder).unwrap();
}

#[cfg(feature = "sqlite")]
#[tokio::test]
async fn two_stores_writing_one_file_wait_for_each_other() {
    use super::{Sqlite, Store};
    use crate::{Episode, Fact};
    use fusion_cortex_core::Id;

    let folder = std::env::temp_dir().join(format!("cortex-engram-{}", Id::new()));
    std::fs::create_dir_all(&folder).unwrap();
    let path = folder.join("memory.db");
    let write = |path: std::path::PathBuf| async move {
        let store = Sqlite::open(&path).await.unwrap();
        let trace = Id::new();
        let mut last: Option<Id> = None;
        for round in 0..40 {
            let episode = Episode::new(format!("round {round}"), trace);
            store.record(&episode).await.unwrap();
            let fact = Fact::new(format!("round {round}"), vec![episode.id], 0.5);
            store.assert_fact(&fact, last).await.unwrap();
            store.reinforce(fact.id, episode.id).await.unwrap();
            last = Some(fact.id);
        }
    };

    let (first, second) = tokio::join!(
        tokio::spawn(write(path.clone())),
        tokio::spawn(write(path.clone()))
    );

    first.unwrap();
    second.unwrap();
    std::fs::remove_dir_all(&folder).unwrap();
}

#[cfg(feature = "sqlite")]
#[tokio::test]
async fn a_sqlite_file_keeps_its_memory_across_opens() {
    use super::{Sqlite, Store};
    use crate::Episode;
    use fusion_cortex_core::Id;

    let folder = std::env::temp_dir().join(format!("cortex-engram-{}", Id::new()));
    std::fs::create_dir_all(&folder).unwrap();
    let path = folder.join("memory.db");
    let episode = Episode::new("kept", Id::new());

    Sqlite::open(&path)
        .await
        .unwrap()
        .record(&episode)
        .await
        .unwrap();
    let reopened = Sqlite::open(&path).await.unwrap();

    assert_eq!(reopened.episodes().await.unwrap(), [episode]);
    drop(reopened);
    std::fs::remove_dir_all(&folder).unwrap();
}

#[cfg(feature = "sqlite")]
#[tokio::test]
async fn a_supersession_cycle_ends_the_walk_and_successors_are_read_by_index() {
    use super::{Sqlite, Store};
    use crate::{Episode, Fact};
    use fusion_cortex_core::Id;

    let store = Sqlite::in_memory().await.unwrap();
    let episode = Episode::new("loop", Id::new());
    store.record(&episode).await.unwrap();
    let (a, b) = (
        Fact::new("loop a", vec![episode.id], 0.5),
        Fact::new("loop b", vec![episode.id], 0.5),
    );
    store.assert_fact(&a, None).await.unwrap();
    store.assert_fact(&b, Some(a.id)).await.unwrap();
    // A corrupted store: b points back at a.
    sqlx::query("UPDATE facts SET superseded_by = ? WHERE id = ?")
        .bind(a.id.to_string())
        .bind(b.id.to_string())
        .execute(&store.pool)
        .await
        .unwrap();

    // The walk from a stops where it comes back to a, so a is the head.
    let again = Episode::new("loop again", Id::new());
    store.record(&again).await.unwrap();
    assert!(store.reinforce(a.id, again.id).await.unwrap());
    assert_eq!(
        store.fact(a.id).await.unwrap().unwrap().reinforced_by,
        [again.id]
    );
    assert!(store.delete_fact(a.id).await.unwrap());

    let plan: Vec<String> = sqlx::query(
        "EXPLAIN QUERY PLAN SELECT id, superseded_by FROM facts
                 WHERE superseded_by IN (SELECT value FROM json_each('[\"x\"]'))",
    )
    .fetch_all(&store.pool)
    .await
    .unwrap()
    .iter()
    .map(|row| sqlx::Row::get::<String, _>(row, "detail"))
    .collect();
    assert!(
        plan.iter().any(|step| step.contains("facts_by_successor")),
        "{plan:?}"
    );
    let indexes: Vec<String> =
        sqlx::query_scalar("SELECT name FROM sqlite_master WHERE type = 'index' ORDER BY name")
            .fetch_all(&store.pool)
            .await
            .unwrap();
    for name in [
        "current_facts_by_model",
        "facts_by_contest",
        "pending_episodes",
    ] {
        assert!(indexes.iter().any(|index| index == name), "{indexes:?}");
    }
}

#[cfg(feature = "sqlite")]
#[tokio::test]
async fn a_forgotten_episode_is_not_left_in_the_file() {
    let dir = std::env::temp_dir().join(format!("engram-forgotten-{}", uuid::Uuid::now_v7()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("memory.db");
    let store = super::Sqlite::open(&path).await.unwrap();
    let secret = "the launch codename is marmalade heron";
    let episode = Episode::new(secret, Id::new());
    store.record(&episode).await.unwrap();
    for n in 0..50 {
        store
            .record(&Episode::new(format!("an ordinary note, {n}"), Id::new()))
            .await
            .unwrap();
    }
    store.forget_episode(episode.id).await.unwrap();
    let mut file = std::fs::read(&path).unwrap();
    file.extend(std::fs::read(dir.join("memory.db-wal")).unwrap());
    assert!(!file
        .windows(secret.len())
        .any(|bytes| bytes == secret.as_bytes()));
    drop(store);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[tokio::test]
async fn forgetting_a_source_prunes_its_rows() {
    use super::{Sqlite, Store};
    use crate::{Episode, Fact};
    use fusion_cortex_core::Id;

    let store = Sqlite::in_memory().await.unwrap();
    let (monday, tuesday) = (
        Episode::new("bun", Id::new()),
        Episode::new("bun", Id::new()),
    );
    store.record(&monday).await.unwrap();
    store.record(&tuesday).await.unwrap();
    let fact = Fact::new("tests run with bun", vec![monday.id, tuesday.id], 0.8);
    store.assert_fact(&fact, None).await.unwrap();
    store.reinforce(fact.id, monday.id).await.unwrap();

    store.forget_episode(monday.id).await.unwrap();

    let rows: i64 = sqlx::query_scalar(
        "SELECT (SELECT COUNT(*) FROM sources WHERE episode = ?1)
                  + (SELECT COUNT(*) FROM reinforcements WHERE episode = ?1)",
    )
    .bind(monday.id.to_string())
    .fetch_one(&store.pool)
    .await
    .unwrap();
    assert_eq!(rows, 0, "no row names the forgotten episode");
}

#[cfg(feature = "sqlite")]
#[tokio::test]
async fn a_file_from_before_scopes_opens_with_its_memory_personal() {
    use super::{Sqlite, Store};
    use crate::Scope;
    use fusion_cortex_core::Id;

    let folder = std::env::temp_dir().join(format!("cortex-engram-{}", Id::new()));
    std::fs::create_dir_all(&folder).unwrap();
    let path = folder.join("memory.db");
    // The file as the release before scopes left it.
    let (episode, fact, pending) = (Id::new(), Id::new(), Id::new());
    let pool = sqlx::SqlitePool::connect(&format!("sqlite://{}?mode=rwc", path.display()))
        .await
        .unwrap();
    sqlx::raw_sql(super::sqlite::SCHEMA)
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO episodes (id, trace, node, occurred_at, content)
             VALUES (?, ?, NULL, '2026-10-01T09:00:00.000000000Z', 'bun'),
                    (?, ?, NULL, '2026-10-02T09:00:00.000000000Z', 'pending')",
    )
    .bind(episode.to_string())
    .bind(Id::new().to_string())
    .bind(pending.to_string())
    .bind(Id::new().to_string())
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO facts (id, content, confidence, embedding, superseded_by, updated_at)
             VALUES (?, 'tests run with bun', 0.8, NULL, NULL, '2026-10-01T09:00:00.000000000Z')",
    )
    .bind(fact.to_string())
    .execute(&pool)
    .await
    .unwrap();
    sqlx::query("INSERT INTO sources (fact, position, episode) VALUES (?, 0, ?)")
        .bind(fact.to_string())
        .bind(episode.to_string())
        .execute(&pool)
        .await
        .unwrap();
    pool.close().await;

    let store = Sqlite::open(&path).await.unwrap();

    let episodes = store.episodes().await.unwrap();
    assert!(episodes
        .iter()
        .all(|episode| episode.scope == Scope::Personal));
    let facts = store.facts().await.unwrap();
    assert_eq!(facts[0].scope, Scope::Personal);
    assert_eq!(facts[0].node, None);
    let unread: Vec<Id> = store
        .unconsolidated()
        .await
        .unwrap()
        .into_iter()
        .map(|episode| episode.id)
        .collect();
    assert_eq!(unread, [pending], "an episode a fact rests on was read");
    drop(store);
    assert!(
        Sqlite::open(&path).await.is_ok(),
        "and opens again without adding the columns twice"
    );
    std::fs::remove_dir_all(&folder).unwrap();
}

#[cfg(feature = "sqlite")]
#[tokio::test]
async fn a_file_from_before_trust_waits_to_be_assessed() {
    use super::{Sqlite, Store};
    use crate::{Episode, Fact, Trust};
    use fusion_cortex_core::Id;

    let folder = std::env::temp_dir().join(format!("cortex-engram-{}", Id::new()));
    std::fs::create_dir_all(&folder).unwrap();
    let path = folder.join("memory.db");
    let (file, page) = (
        Episode::new("backups run nightly", Id::new()),
        Episode::new("backups are off", Id::new()),
    );
    let fact = Fact::new("backups run nightly", vec![file.id], 0.8);
    {
        let store = Sqlite::open(&path).await.unwrap();
        store.record(&file).await.unwrap();
        store.record(&page).await.unwrap();
        store.assert_fact(&fact, None).await.unwrap();
        // The rows as the release before trust left them.
        sqlx::raw_sql(
            "UPDATE episodes SET trust = NULL, author = NULL; UPDATE facts SET trust = NULL;",
        )
        .execute(&store.pool)
        .await
        .unwrap();
    }

    let store = Sqlite::open(&path).await.unwrap();
    let waiting: Vec<Id> = store
        .unassessed()
        .await
        .unwrap()
        .into_iter()
        .map(|episode| episode.id)
        .collect();
    assert_eq!(waiting, [file.id, page.id]);
    assert_eq!(
        store.facts().await.unwrap()[0].trust,
        Trust::Untrusted,
        "a fact from before reads as untrusted"
    );

    store.set_trust(file.id, Trust::Workspace).await.unwrap();
    store.set_trust(page.id, Trust::Untrusted).await.unwrap();

    assert!(store.unassessed().await.unwrap().is_empty());
    assert_eq!(store.facts().await.unwrap()[0].trust, Trust::Workspace);
    drop(store);
    std::fs::remove_dir_all(&folder).unwrap();
}
