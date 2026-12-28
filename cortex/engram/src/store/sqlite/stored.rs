//! The [`Store`] the `SQLite` store is.

use std::collections::HashMap;

use async_trait::async_trait;
use fusion_cortex_core::{embed::Embedding, Error, Id, Result};
use sqlx::Row;

use super::{bytes, episode, listed, parse, storage, trust, written, Sqlite};
use crate::{
    graph::{Graph, Reading},
    store::{Derived, Store},
    Episode, Fact, Scope, Trust,
};

#[async_trait]
impl Store for Sqlite {
    async fn record(&self, episode: &Episode) -> Result<()> {
        sqlx::query(
            "INSERT INTO episodes
                     (id, trace, node, occurred_at, content, scope, scope_name, trust, author)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(episode.id.to_string())
        .bind(episode.trace_id.to_string())
        .bind(episode.node.map(|node| node.to_string()))
        .bind(written(episode.occurred_at))
        .bind(&episode.content)
        .bind(episode.scope.kind())
        .bind(episode.scope.name())
        .bind(episode.trust.as_str())
        .bind(&episode.author)
        .execute(&self.pool)
        .await
        .map_err(|error| match error {
            sqlx::Error::Database(database) if database.is_unique_violation() => {
                Error::Storage(format!("episode {} is already held", episode.id))
            }
            other => storage(other),
        })?;
        Ok(())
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

    async fn reinforce(&self, fact: Id, episode: Id) -> Result<bool> {
        let mut transaction = self
            .pool
            .begin_with("BEGIN IMMEDIATE")
            .await
            .map_err(storage)?;
        let links = Self::chain(&mut *transaction, fact).await?;
        let Some(head) = crate::store::head(&links, fact) else {
            return Ok(false);
        };
        let sourced: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM sources WHERE fact = ? AND episode = ?")
                .bind(head.to_string())
                .bind(episode.to_string())
                .fetch_one(&mut *transaction)
                .await
                .map_err(storage)?;
        if sourced == 0 {
            sqlx::query("INSERT OR IGNORE INTO reinforcements (fact, episode) VALUES (?, ?)")
                .bind(head.to_string())
                .bind(episode.to_string())
                .execute(&mut *transaction)
                .await
                .map_err(storage)?;
        }
        let trust = Self::trust_of(&mut *transaction, &[episode])
            .await?
            .unwrap_or_default();
        if trust > Trust::Untrusted {
            sqlx::query("UPDATE facts SET updated_at = ? WHERE id = ?")
                .bind(written(crate::now()))
                .bind(head.to_string())
                .execute(&mut *transaction)
                .await
                .map_err(storage)?;
        }
        transaction.commit().await.map_err(storage)?;
        Ok(true)
    }

    async fn set_embedding(&self, fact: Id, embedding: &Embedding) -> Result<bool> {
        embedding.check()?;
        let set = sqlx::query("UPDATE facts SET embedding = ?, embedding_model = ? WHERE id = ?")
            .bind(bytes(&embedding.values))
            .bind(&embedding.model)
            .bind(fact.to_string())
            .execute(&self.pool)
            .await
            .map_err(storage)?;
        Ok(set.rows_affected() > 0)
    }

    async fn nearest(
        &self,
        query: &Embedding,
        scopes: &[Scope],
        most: usize,
    ) -> Result<Vec<(Fact, f32)>> {
        let held: Vec<[Option<&str>; 2]> = scopes
            .iter()
            .map(|scope| [Some(scope.kind()), scope.name()])
            .collect();
        let mut transaction = self.pool.begin().await.map_err(storage)?;
        let rows = sqlx::query(
            "SELECT * FROM facts
                 WHERE superseded_by IS NULL AND embedding_model = ? AND length(embedding) = ?
                   AND EXISTS (SELECT 1 FROM json_each(?) AS held
                               WHERE json_extract(held.value, '$[0]') = facts.scope
                                 AND json_extract(held.value, '$[1]') IS facts.scope_name)
                 ORDER BY rowid",
        )
        .bind(&query.model)
        .bind(i64::try_from(query.values.len() * 4).map_err(storage)?)
        .bind(serde_json::to_string(&held).map_err(storage)?)
        .fetch_all(&mut *transaction)
        .await
        .map_err(storage)?;
        let facts = Self::read(&mut transaction, rows).await?;
        transaction.commit().await.map_err(storage)?;
        Ok(crate::nearest(facts, query, scopes, most))
    }

    async fn current_facts(&self) -> Result<Vec<Fact>> {
        self.facts_where(
            "SELECT * FROM facts WHERE superseded_by IS NULL ORDER BY confidence DESC, rowid",
        )
        .await
    }

    async fn facts(&self) -> Result<Vec<Fact>> {
        self.facts_where("SELECT * FROM facts ORDER BY rowid").await
    }

    async fn fact(&self, id: Id) -> Result<Option<Fact>> {
        let mut transaction = self.pool.begin().await.map_err(storage)?;
        let rows = sqlx::query("SELECT * FROM facts WHERE id = ?")
            .bind(id.to_string())
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage)?;
        let fact = Self::read(&mut transaction, rows).await?.pop();
        transaction.commit().await.map_err(storage)?;
        Ok(fact)
    }

    async fn supersede(&self, old: Id, new: Id) -> Result<bool> {
        let mut transaction = self
            .pool
            .begin_with("BEGIN IMMEDIATE")
            .await
            .map_err(storage)?;
        let (older, newer) = (
            Self::chain(&mut *transaction, old).await?,
            Self::chain(&mut *transaction, new).await?,
        );
        let (Some(head), Some(target)) = (
            crate::store::head(&older, old),
            crate::store::head(&newer, new),
        ) else {
            return Ok(false);
        };
        if head == target {
            return Ok(false);
        }
        let old = Self::fact_trust(&mut *transaction, head).await?;
        let new = Self::fact_trust(&mut *transaction, target).await?;
        if old > new {
            // A contest it has open already stays the one it names.
            sqlx::query("UPDATE facts SET contests = ? WHERE id = ? AND contests IS NULL")
                .bind(head.to_string())
                .bind(target.to_string())
                .execute(&mut *transaction)
                .await
                .map_err(storage)?;
            transaction.commit().await.map_err(storage)?;
            return Ok(false);
        }
        sqlx::query("UPDATE facts SET superseded_by = ? WHERE id = ?")
            .bind(target.to_string())
            .bind(head.to_string())
            .execute(&mut *transaction)
            .await
            .map_err(storage)?;
        // Superseding what it contested ends the contest, which may name an
        // older version of what it now replaces.
        let contested: Option<String> =
            sqlx::query_scalar("SELECT contests FROM facts WHERE id = ?")
                .bind(target.to_string())
                .fetch_one(&mut *transaction)
                .await
                .map_err(storage)?;
        if let Some(contested) = contested.as_deref().map(parse).transpose()? {
            let links = Self::chain(&mut *transaction, contested).await?;
            if crate::store::head(&links, contested) == Some(target) {
                sqlx::query("UPDATE facts SET contests = NULL WHERE id = ?")
                    .bind(target.to_string())
                    .execute(&mut *transaction)
                    .await
                    .map_err(storage)?;
            }
        }
        transaction.commit().await.map_err(storage)?;
        Ok(true)
    }

    /// Reads the facts, the episodes and the pending ones in one
    /// transaction, which reads one snapshot of the file.
    async fn graph(&self, reading: &Reading) -> Result<Graph> {
        let mut transaction = self.pool.begin().await.map_err(storage)?;
        let rows = sqlx::query("SELECT * FROM facts ORDER BY rowid")
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage)?;
        let facts = Self::read(&mut transaction, rows).await?;
        let episodes = sqlx::query("SELECT * FROM episodes ORDER BY rowid")
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage)?
            .iter()
            .map(episode)
            .collect::<Result<Vec<_>>>()?;
        let pending = sqlx::query_scalar::<_, String>(
            "SELECT id FROM episodes
                 WHERE consolidated_at IS NULL
                   AND id NOT IN (SELECT episode FROM sources)
                   AND id NOT IN (SELECT episode FROM reinforcements)",
        )
        .fetch_all(&mut *transaction)
        .await
        .map_err(storage)?
        .iter()
        .map(|id| parse(id))
        .collect::<Result<Vec<_>>>()?;
        transaction.commit().await.map_err(storage)?;
        Ok(Graph::of(facts, episodes, &pending, reading))
    }

    async fn episodes(&self) -> Result<Vec<Episode>> {
        sqlx::query("SELECT * FROM episodes ORDER BY rowid")
            .fetch_all(&self.pool)
            .await
            .map_err(storage)?
            .iter()
            .map(episode)
            .collect()
    }

    async fn episode(&self, id: Id) -> Result<Option<Episode>> {
        sqlx::query("SELECT * FROM episodes WHERE id = ?")
            .bind(id.to_string())
            .fetch_optional(&self.pool)
            .await
            .map_err(storage)?
            .as_ref()
            .map(episode)
            .transpose()
    }

    async fn unconsolidated(&self) -> Result<Vec<Episode>> {
        sqlx::query(
            "SELECT * FROM episodes
                 WHERE consolidated_at IS NULL
                   AND id NOT IN (SELECT episode FROM sources)
                   AND id NOT IN (SELECT episode FROM reinforcements)
                 ORDER BY rowid",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(storage)?
        .iter()
        .map(episode)
        .collect()
    }

    async fn forget(&self, trace: Id) -> Result<Vec<Id>> {
        let episodes: Vec<String> =
            sqlx::query_scalar("SELECT id FROM episodes WHERE trace = ? ORDER BY rowid")
                .bind(trace.to_string())
                .fetch_all(&self.pool)
                .await
                .map_err(storage)?;
        self.forget_all(episodes).await
    }

    async fn forget_episode(&self, episode: Id) -> Result<Vec<Id>> {
        let episodes: Vec<String> = sqlx::query_scalar("SELECT id FROM episodes WHERE id = ?")
            .bind(episode.to_string())
            .fetch_all(&self.pool)
            .await
            .map_err(storage)?;
        self.forget_all(episodes).await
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
        Self::consolidate(&self.pool, &listed(episodes)).await
    }

    async fn delete_fact(&self, fact: Id) -> Result<bool> {
        let mut transaction = self
            .pool
            .begin_with("BEGIN IMMEDIATE")
            .await
            .map_err(storage)?;
        let Some(row) = sqlx::query("SELECT superseded_by FROM facts WHERE id = ?")
            .bind(fact.to_string())
            .fetch_optional(&mut *transaction)
            .await
            .map_err(storage)?
        else {
            return Ok(false);
        };
        let next: Option<String> = row.try_get("superseded_by").map_err(storage)?;
        let next = &next.as_deref().map(parse).transpose()?;
        let sources: Vec<String> = sqlx::query_scalar("SELECT episode FROM sources WHERE fact = ?")
            .bind(fact.to_string())
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage)?;
        let moved = Self::repoint(&mut transaction, &HashMap::from([(fact, *next)])).await?;
        sqlx::query("DELETE FROM facts WHERE id = ?")
            .bind(fact.to_string())
            .execute(&mut *transaction)
            .await
            .map_err(storage)?;
        sqlx::query("UPDATE facts SET contests = NULL WHERE contests = ?")
            .bind(fact.to_string())
            .execute(&mut *transaction)
            .await
            .map_err(storage)?;
        Self::unsupersede(&mut transaction, &moved).await?;
        Self::consolidate(
            &mut *transaction,
            &serde_json::to_string(&sources).map_err(storage)?,
        )
        .await?;
        transaction.commit().await.map_err(storage)?;
        Ok(true)
    }

    async fn set_trust(&self, episode: Id, trust: Trust) -> Result<bool> {
        let mut transaction = self
            .pool
            .begin_with("BEGIN IMMEDIATE")
            .await
            .map_err(storage)?;
        let Some(row) = sqlx::query("SELECT trust FROM episodes WHERE id = ?")
            .bind(episode.to_string())
            .fetch_optional(&mut *transaction)
            .await
            .map_err(storage)?
        else {
            return Ok(false);
        };
        let raised = trust > self::trust(&row)?.unwrap_or_default();
        sqlx::query("UPDATE episodes SET trust = ? WHERE id = ?")
            .bind(trust.as_str())
            .bind(episode.to_string())
            .execute(&mut *transaction)
            .await
            .map_err(storage)?;
        let facts: Vec<String> =
            sqlx::query_scalar("SELECT DISTINCT fact FROM sources WHERE episode = ?")
                .bind(episode.to_string())
                .fetch_all(&mut *transaction)
                .await
                .map_err(storage)?;
        Self::retrust(&mut transaction, &facts).await?;
        if !raised {
            Self::unsupersede(&mut transaction, &facts).await?;
        }
        transaction.commit().await.map_err(storage)?;
        Ok(true)
    }

    async fn unassessed(&self) -> Result<Vec<Episode>> {
        sqlx::query("SELECT * FROM episodes WHERE trust IS NULL ORDER BY rowid")
            .fetch_all(&self.pool)
            .await
            .map_err(storage)?
            .iter()
            .map(episode)
            .collect()
    }
}
