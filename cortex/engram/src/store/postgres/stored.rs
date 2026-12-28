//! The [`Store`] the Postgres store is.

use async_trait::async_trait;
use fusion_cortex_core::{embed::Embedding, Error, Id, Result};
use sqlx::Row;

use super::{
    rows::{episode, scope, storage_error, uuids},
    Postgres, Vectors,
};
use crate::{
    graph::{Graph, Reading},
    store::{Derived, Store},
    Episode, Fact, Scope, Trust,
};

#[async_trait]
impl Store for Postgres {
    async fn record(&self, episode: &Episode) -> Result<()> {
        self.recordable(episode)?;
        let mut transaction = self.write().await?;
        self.record_in(&mut transaction, std::slice::from_ref(episode))
            .await?;
        transaction.commit().await.map_err(storage_error)
    }

    async fn assert_fact(&self, fact: &Fact, supersedes: Option<Id>) -> Result<()> {
        self.put_fact(fact, supersedes, None).await.map(drop)
    }

    async fn derive_fact(
        &self,
        fact: &Fact,
        supersedes: Option<Id>,
        read: &[Id],
    ) -> Result<Derived> {
        self.put_fact(fact, supersedes, Some(read)).await
    }

    async fn set_embedding(&self, fact: Id, embedding: &Embedding) -> Result<bool> {
        embedding.check()?;
        // The write lock, so two stores never create one index at once.
        let mut transaction = self.write().await?;
        let set = self
            .database
            .query("UPDATE facts SET embedding = $1, embedding_model = $2 WHERE id = $3")
            .bind(&embedding.values)
            .bind(&embedding.model)
            .bind(fact.0)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let index = self.index(&mut transaction, embedding).await?;
        transaction.commit().await.map_err(storage_error)?;
        self.made(index)?;
        Ok(set.rows_affected() > 0)
    }

    async fn nearest(
        &self,
        query: &Embedding,
        scopes: &[Scope],
        most: usize,
    ) -> Result<Vec<(Fact, f32)>> {
        if query.check().is_err() || most == 0 || scopes.is_empty() {
            return Ok(Vec::new());
        }
        if let Vectors::Pgvector(schema) = &self.vectors {
            return self.nearest_by_pgvector(schema, query, scopes, most).await;
        }
        let mut transaction = self.database.snapshot().await?;
        let rows = self
            .database
            .query(concat!(
                "SELECT ",
                fact_columns!(),
                " FROM facts
                 WHERE superseded_by IS NULL AND embedding_model = $1 AND cardinality(embedding) = $2
                   AND EXISTS (
                       SELECT 1 FROM unnest($3::text[], $4::text[]) AS readable (kind, name)
                       WHERE readable.kind = facts.scope
                         AND readable.name IS NOT DISTINCT FROM facts.scope_name
                   )
                 ORDER BY seq"
            ))
            .bind(&query.model)
            .bind(i32::try_from(query.values.len()).map_err(storage_error)?)
            .bind(scopes.iter().map(Scope::kind).collect::<Vec<_>>())
            .bind(scopes.iter().map(Scope::name).collect::<Vec<_>>())
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let facts = self.read(&mut transaction, rows).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(crate::nearest(facts, query, scopes, most))
    }

    async fn supersede(&self, old: Id, new: Id) -> Result<bool> {
        let mut transaction = self.write().await?;
        let older = self.chain(&mut transaction, old).await?;
        let newer = self.chain(&mut transaction, new).await?;
        let (Some(head), Some(target)) = (
            crate::store::head(&older, old),
            crate::store::head(&newer, new),
        ) else {
            return Ok(false);
        };
        if head == target {
            return Ok(false);
        }
        if self.shared {
            let row = self
                .database
                .query("SELECT scope, scope_name FROM facts WHERE id = $1")
                .bind(target.0)
                .fetch_one(&mut *transaction)
                .await
                .map_err(storage_error)?;
            self.same_scope(&mut transaction, head, &scope(&row)?)
                .await?;
        }
        let old = self.fact_trust(&mut transaction, head).await?;
        let new = self.fact_trust(&mut transaction, target).await?;
        let owner = if self.shared {
            self.owner_of_fact(&mut transaction, target).await?
        } else {
            None
        };
        let allowed = self
            .may_supersede(&mut transaction, head, owner.as_deref())
            .await?;
        if old > new || !allowed {
            self.add_contest(&mut transaction, target.0, head.0).await?;
            self.log_facts(&mut transaction, "fact.contested", &[target.0])
                .await?;
            transaction.commit().await.map_err(storage_error)?;
            return Ok(false);
        }
        self.database
            .query(self.replacement())
            .bind(target.0)
            .bind(head.0)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let uncontested = self.end_replaced(&mut transaction, target).await?;
        self.log_facts(&mut transaction, "fact.superseded", &[head.0])
            .await?;
        self.log_facts(&mut transaction, "fact.uncontested", &uncontested)
            .await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(true)
    }

    async fn fact(&self, id: Id) -> Result<Option<Fact>> {
        let mut transaction = self.database.snapshot().await?;
        let rows = self
            .database
            .query(concat!(
                "SELECT ",
                fact_columns!(),
                " FROM facts WHERE id = $1"
            ))
            .bind(id.0)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let facts = self.read(&mut transaction, rows).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(facts.into_iter().next())
    }

    async fn facts(&self) -> Result<Vec<Fact>> {
        self.facts_where(concat!(
            "SELECT ",
            fact_columns!(),
            " FROM facts ORDER BY seq"
        ))
        .await
    }

    async fn reinforce(&self, fact: Id, episode: Id) -> Result<bool> {
        let mut transaction = self.write().await?;
        if self.shared {
            self.fence(&mut transaction, &[episode.0]).await?;
        }
        let links = self.chain(&mut transaction, fact).await?;
        let Some(head) = crate::store::head(&links, fact) else {
            return Ok(false);
        };
        let sourced: bool = self
            .database
            .scalar("SELECT EXISTS (SELECT 1 FROM sources WHERE fact = $1 AND episode = $2)")
            .bind(head.0)
            .bind(episode.0)
            .fetch_one(&mut *transaction)
            .await
            .map_err(storage_error)?;
        if !sourced {
            self.database
                .query(
                    "INSERT INTO reinforcements (fact, episode) VALUES ($1, $2)
                     ON CONFLICT DO NOTHING",
                )
                .bind(head.0)
                .bind(episode.0)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        let trust = self
            .trust_of(&mut transaction, &[episode])
            .await?
            .unwrap_or_default();
        if trust > Trust::Untrusted {
            self.database
                .query("UPDATE facts SET updated_at = $1 WHERE id = $2")
                .bind(crate::now())
                .bind(head.0)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        self.log_facts(&mut transaction, "fact.reinforced", &[head.0])
            .await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(true)
    }

    async fn add_source(&self, fact: Id, episode: Id, node: Option<Id>) -> Result<bool> {
        self.put_source(fact, episode, node, None)
            .await
            .map(|written| written == Derived::Written)
    }

    async fn derive_source(
        &self,
        fact: Id,
        episode: Id,
        node: Option<Id>,
        read: &[Id],
    ) -> Result<Derived> {
        self.put_source(fact, episode, node, Some(read)).await
    }

    async fn mark_consolidated(&self, episodes: &[Id]) -> Result<()> {
        let mut transaction = self.write().await?;
        if self.shared {
            self.fence(&mut transaction, &uuids(episodes)).await?;
        }
        self.consolidate(&mut transaction, &uuids(episodes)).await?;
        transaction.commit().await.map_err(storage_error)
    }

    async fn current_facts(&self) -> Result<Vec<Fact>> {
        self.facts_where(concat!(
            "SELECT ",
            fact_columns!(),
            " FROM facts WHERE superseded_by IS NULL ORDER BY confidence DESC, seq"
        ))
        .await
    }

    /// Oldest first, so a worker that asks for a few at a time after a change
    /// of model reaches them all.
    async fn unembedded(
        &self,
        model: &str,
        dimensions: Option<usize>,
        most: usize,
    ) -> Result<Vec<Fact>> {
        let mut transaction = self.database.snapshot().await?;
        let rows = self
            .database
            .query(sqlx::AssertSqlSafe(concat!(
                "SELECT ",
                fact_columns!(),
                " FROM facts
                 WHERE superseded_by IS NULL
                   AND (embedding IS NULL
                        OR embedding_model IS DISTINCT FROM $1
                        OR ($2::bigint IS NOT NULL AND array_length(embedding, 1) <> $2))
                 ORDER BY seq LIMIT $3"
            )))
            .bind(model)
            .bind(dimensions.and_then(|length| i64::try_from(length).ok()))
            .bind(i64::try_from(most).unwrap_or(i64::MAX))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let facts = self.read(&mut transaction, rows).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(facts)
    }

    /// Reads what each fact says, and then only the chosen ones whole.
    async fn known(
        &self,
        scope: &Scope,
        trust: Trust,
        about: &[&str],
        most: usize,
    ) -> Result<Vec<Fact>> {
        let trusts: Vec<&str> = Trust::ALL
            .into_iter()
            .filter(|one| *one >= trust)
            .map(Trust::as_str)
            .collect();
        let mut transaction = self.database.snapshot().await?;
        let rows = self
            .database
            .query(
                "SELECT id, content FROM facts WHERE superseded_by IS NULL AND scope = $1
                     AND scope_name IS NOT DISTINCT FROM $2
                     AND (trust = ANY($3::text[]) OR (trust IS NULL AND $4))
                 ORDER BY confidence DESC, seq",
            )
            .bind(scope.kind())
            .bind(scope.name())
            .bind(&trusts)
            .bind(Trust::default() >= trust)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let near = {
            let contents: Vec<&str> = rows
                .iter()
                .map(|row| row.try_get("content").map_err(storage_error))
                .collect::<Result<_>>()?;
            crate::nearby::nearby(&contents, about, most)
        };
        let near: Vec<uuid::Uuid> = near
            .into_iter()
            .map(|at| rows[at].try_get("id").map_err(storage_error))
            .collect::<Result<_>>()?;
        let rows = self
            .database
            .query(concat!(
                "SELECT ",
                fact_columns!(),
                " FROM facts WHERE id = ANY($1::uuid[]) ORDER BY array_position($1::uuid[], id)"
            ))
            .bind(near)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let facts = self.read(&mut transaction, rows).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(facts)
    }

    async fn episodes(&self) -> Result<Vec<Episode>> {
        self.episodes_where(concat!(
            "SELECT ",
            episode_columns!(),
            " FROM episodes ORDER BY seq"
        ))
        .await
    }

    async fn episode(&self, id: Id) -> Result<Option<Episode>> {
        let mut transaction = self.database.begin().await?;
        let row = self
            .database
            .query(concat!(
                "SELECT ",
                episode_columns!(),
                " FROM episodes WHERE id = $1"
            ))
            .bind(id.0)
            .fetch_optional(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        row.as_ref().map(episode).transpose()
    }

    async fn unconsolidated(&self) -> Result<Vec<Episode>> {
        if self.shared {
            // A shared store's episodes are consolidated one author at a
            // time, under a lease: a fenced worker sees only its own claim.
            let Some(worker) = &self.worker else {
                return Err(Error::Storage(
                    "a shared store's episodes are consolidated through claim and fenced"
                        .to_owned(),
                ));
            };
            let mut transaction = self.database.begin().await?;
            let rows = self
                .database
                .query(concat!(
                    "SELECT ",
                    episode_columns!(),
                    " FROM episodes
                     WHERE consolidated_at IS NULL AND claimed_by = $1
                       AND claimed_until >= clock_timestamp()
                       AND NOT EXISTS (SELECT 1 FROM sources WHERE sources.episode = episodes.id)
                       AND NOT EXISTS (
                           SELECT 1 FROM reinforcements
                           WHERE reinforcements.episode = episodes.id
                       )
                     ORDER BY seq"
                ))
                .bind(worker)
                .fetch_all(&mut *transaction)
                .await
                .map_err(storage_error)?;
            transaction.commit().await.map_err(storage_error)?;
            return rows.iter().map(episode).collect();
        }
        self.episodes_where(concat!(
            "SELECT ",
            episode_columns!(),
            " FROM episodes
             WHERE consolidated_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM sources WHERE sources.episode = episodes.id)
               AND NOT EXISTS (
                   SELECT 1 FROM reinforcements WHERE reinforcements.episode = episodes.id
               )
             ORDER BY seq"
        ))
        .await
    }

    /// Reads the facts, the episodes and the pending ones in one
    /// repeatable-read transaction, which sees one snapshot: Postgres's
    /// default, read committed, takes a new snapshot for each statement, so
    /// a fact read before a forget could appear beside episodes read after
    /// it. A pending episode is one no fact rests on and no pass has marked,
    /// claimed or not, so a shared store's graph needs no worker.
    ///
    /// **Only the reading's scopes leave the database**, every scope for a
    /// reading of `every`, and an episode leaves as its first
    /// [`SUMMARY`](crate::graph::SUMMARY) characters, with no fact's vector. A shared store also gives each fact
    /// the newest change that touched it, and the graph the newest change in
    /// the log, from the same snapshot.
    async fn graph(&self, reading: &Reading) -> Result<Graph> {
        Ok(self.graph_read(reading, None, None).await?.0)
    }

    async fn forget(&self, trace: Id) -> Result<Vec<Id>> {
        self.forget_where(
            "SELECT id FROM episodes WHERE trace = $1 ORDER BY seq",
            trace,
        )
        .await
    }

    async fn forget_episode(&self, episode: Id) -> Result<Vec<Id>> {
        self.forget_where("SELECT id FROM episodes WHERE id = $1", episode)
            .await
    }

    async fn delete_fact(&self, fact: Id) -> Result<bool> {
        let mut transaction = self.write().await?;
        let deleted = self.delete_in(&mut transaction, fact).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(deleted)
    }

    async fn set_trust(&self, episode: Id, trust: Trust) -> Result<bool> {
        let mut transaction = self.write().await?;
        let held = self.set_trust_in(&mut transaction, episode, trust).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(held)
    }

    async fn unassessed(&self) -> Result<Vec<Episode>> {
        self.episodes_where(concat!(
            "SELECT ",
            episode_columns!(),
            " FROM episodes WHERE trust IS NULL ORDER BY seq"
        ))
        .await
    }
}
