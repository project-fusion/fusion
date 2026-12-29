//! Writes: a fact, its sources, their trust, and what forgetting removes.

use std::collections::{HashMap, HashSet};

use chrono::{DateTime, Utc};
use fusion_cortex_core::{postgres::Database, Error, Id, Result};
use sqlx::PgConnection;

use super::{
    lock,
    rows::{scope, storage_error, trust, uuids},
    vectors::created_index,
    Postgres, INDEXES, SUCCESSORS,
};
use crate::{store::Derived, Episode, Fact, Scope, Trust};

/// Adds [`SUCCESSORS`] and [`INDEXES`] where the schema lacks them, under
/// the write lock. It reads which exist first, so an open that finds them all
/// runs no DDL: `CREATE INDEX` locks its table against writes and needs the
/// role to own it, even when the index exists.
pub(super) async fn successors(database: &Database) -> Result<()> {
    let wanted: Vec<(&str, &str)> = std::iter::once(SUCCESSORS)
        .chain(INDEXES.iter().copied())
        .map(|sql| (created_index(sql), sql))
        .collect();
    let names: Vec<&str> = wanted.iter().map(|(name, _)| *name).collect();
    let mut transaction = database.begin().await?;
    let held: Vec<String> = database
        .scalar(
            "SELECT indexname::text FROM pg_indexes
             WHERE schemaname = current_schema() AND indexname = ANY($1::text[])",
        )
        .bind(&names)
        .fetch_all(&mut *transaction)
        .await
        .map_err(storage_error)?;
    let missing: Vec<&str> = wanted
        .iter()
        .filter(|(name, _)| !held.iter().any(|held| held == name))
        .map(|(_, sql)| *sql)
        .collect();
    if !missing.is_empty() {
        lock(database, &mut transaction).await?;
        for sql in missing {
            database
                .query(sql)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
    }
    transaction.commit().await.map_err(storage_error)
}

impl Postgres {
    /// The narrowest scope of the episodes in `sources` the store holds.
    async fn scope_of(
        &self,
        connection: &mut PgConnection,
        sources: &[Id],
    ) -> Result<Option<Scope>> {
        let rows = self
            .database
            .query("SELECT scope, scope_name FROM episodes WHERE id = ANY($1::uuid[])")
            .bind(uuids(sources))
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        let scopes = rows.iter().map(scope).collect::<Result<Vec<_>>>()?;
        Ok(Scope::narrowest(&scopes))
    }

    /// The highest trust of the episodes in `sources` the store holds.
    pub(super) async fn trust_of(
        &self,
        connection: &mut PgConnection,
        sources: &[Id],
    ) -> Result<Option<Trust>> {
        let rows = self
            .database
            .query("SELECT trust FROM episodes WHERE id = ANY($1::uuid[])")
            .bind(uuids(sources))
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        let trusts = rows
            .iter()
            .map(|row| Ok(trust(row)?.unwrap_or_default()))
            .collect::<Result<Vec<_>>>()?;
        Ok(Trust::highest(trusts))
    }

    /// The trust of the fact `fact`, or `None` where the store holds none
    /// with the id.
    pub(super) async fn fact_trust(
        &self,
        connection: &mut PgConnection,
        fact: Id,
    ) -> Result<Option<Trust>> {
        let row = self
            .database
            .query("SELECT trust FROM facts WHERE id = $1")
            .bind(fact.0)
            .fetch_optional(&mut *connection)
            .await
            .map_err(storage_error)?;
        row.map(|row| Ok(trust(&row)?.unwrap_or_default()))
            .transpose()
    }

    /// Recomputes the trust of each fact in `facts` from the sources the store
    /// holds, leaving a fact with none as it was.
    async fn retrust(&self, connection: &mut PgConnection, facts: &[uuid::Uuid]) -> Result<()> {
        for fact in facts {
            let sources: Vec<uuid::Uuid> = self
                .database
                .scalar("SELECT episode FROM sources WHERE fact = $1")
                .bind(fact)
                .fetch_all(&mut *connection)
                .await
                .map_err(storage_error)?;
            let sources: Vec<Id> = sources.into_iter().map(Id).collect();
            if let Some(trust) = self.trust_of(&mut *connection, &sources).await? {
                // Only a shared store keeps an owner, and a source's fact
                // stays below what people state.
                let owner: Option<String> = if self.shared {
                    self.database
                        .scalar("SELECT owner FROM facts WHERE id = $1")
                        .bind(fact)
                        .fetch_optional(&mut *connection)
                        .await
                        .map_err(storage_error)?
                        .flatten()
                } else {
                    None
                };
                let trust = crate::trust_for(owner.as_deref(), trust);
                self.database
                    .query("UPDATE facts SET trust = $1 WHERE id = $2")
                    .bind(trust.as_str())
                    .bind(fact)
                    .execute(&mut *connection)
                    .await
                    .map_err(storage_error)?;
            }
        }
        Ok(())
    }

    /// Marks the episodes `ids` as consolidated, where they are not already.
    pub(super) async fn consolidate(
        &self,
        connection: &mut PgConnection,
        ids: &[uuid::Uuid],
    ) -> Result<()> {
        // A shared store's consolidated episodes leave their lease too.
        let sql = if self.shared {
            "UPDATE episodes SET consolidated_at = $1, claimed_by = NULL, claimed_until = NULL
             WHERE consolidated_at IS NULL AND id = ANY($2::uuid[])"
        } else {
            "UPDATE episodes SET consolidated_at = $1
             WHERE consolidated_at IS NULL AND id = ANY($2::uuid[])"
        };
        self.database
            .query(sql)
            .bind(crate::now())
            .bind(ids)
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?;
        Ok(())
    }
}

impl Postgres {
    /// Repoints every supersession link that leads to a fact in `doomed` past
    /// it, as [`crate::past`] does. In shared mode a link that passes over one
    /// a person settled is settled too, and a fact made current again has no
    /// settled link. Returns the facts made current again, and every fact
    /// moved.
    async fn repoint(
        &self,
        connection: &mut PgConnection,
        doomed: &HashMap<Id, Option<Id>>,
    ) -> Result<(Vec<uuid::Uuid>, Vec<uuid::Uuid>)> {
        let (mut reinstated, mut moved) = (Vec::new(), Vec::new());
        let ids: Vec<uuid::Uuid> = doomed.keys().map(|id| id.0).collect();
        let links = self.links_of(&mut *connection, &ids, true).await?;
        let settled: HashSet<uuid::Uuid> = if self.shared {
            let known: Vec<uuid::Uuid> = links.keys().chain(doomed.keys()).map(|id| id.0).collect();
            self.database
                .scalar("SELECT id FROM facts WHERE settled AND id = ANY($1::uuid[])")
                .bind(known)
                .fetch_all(&mut *connection)
                .await
                .map_err(storage_error)?
                .into_iter()
                .collect()
        } else {
            HashSet::new()
        };
        for (id, next) in &links {
            if doomed.contains_key(id) {
                continue;
            }
            let after = crate::past(*next, doomed);
            if after != *next {
                if after.is_none() {
                    reinstated.push(id.0);
                }
                moved.push(id.0);
                self.database
                    .query("UPDATE facts SET superseded_by = $1 WHERE id = $2")
                    .bind(after.map(|id| id.0))
                    .bind(id.0)
                    .execute(&mut *connection)
                    .await
                    .map_err(storage_error)?;
                if self.shared {
                    // Where the line has an end, it has no cycle to follow.
                    let mut passed = std::iter::successors(Some(*id), |at| {
                        let next = if at == id { *next } else { doomed[at] };
                        next.filter(|next| doomed.contains_key(next))
                    });
                    let stays = after.is_some() && passed.any(|at| settled.contains(&at.0));
                    self.database
                        .query("UPDATE facts SET settled = $1 WHERE id = $2 AND settled <> $1")
                        .bind(stays)
                        .bind(id.0)
                        .execute(&mut *connection)
                        .await
                        .map_err(storage_error)?;
                }
            }
        }
        Ok((reinstated, moved))
    }

    /// The confirmation episodes (person trust, in shared mode) that are
    /// sources of `facts` alone: they hold those facts' text, so they go with
    /// them.
    async fn confirmations_of(
        &self,
        connection: &mut PgConnection,
        facts: &[uuid::Uuid],
    ) -> Result<Vec<uuid::Uuid>> {
        if !self.shared || facts.is_empty() {
            return Ok(Vec::new());
        }
        self.database
            .scalar(
                "SELECT DISTINCT sources.episode FROM sources
                 JOIN episodes ON episodes.id = sources.episode
                 WHERE sources.fact = ANY($1::uuid[]) AND episodes.trust = 'person'
                   AND NOT EXISTS (
                       SELECT 1 FROM sources AS elsewhere
                       WHERE elsewhere.episode = sources.episode
                         AND NOT (elsewhere.fact = ANY($1::uuid[]))
                   )",
            )
            .bind(facts)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)
    }

    /// Refuses an episode a shared store does not keep.
    pub(super) fn recordable(&self, episode: &Episode) -> Result<()> {
        if !self.shared {
            return Ok(());
        }
        let refused = match (&episode.scope, &episode.author) {
            (Scope::Personal, _) => Some("no personal episode"),
            (Scope::Team(_), _) => Some("no team episode until the platform has teams"),
            (_, None) => Some("no episode without an author"),
            _ if episode.trust == Trust::Person => {
                Some("no person-trust episode but a confirmation's")
            }
            _ => None,
        };
        refused.map_or(Ok(()), |refused| {
            Err(Error::Storage(format!("a shared store keeps {refused}")))
        })
    }

    /// Records `episodes`, in their order, in the write `connection` holds:
    /// one statement for all of them, so a call of many is as few round
    /// trips as a call of one.
    pub(super) async fn record_in(
        &self,
        connection: &mut PgConnection,
        episodes: &[Episode],
    ) -> Result<()> {
        let ids: Vec<uuid::Uuid> = episodes.iter().map(|one| one.id.0).collect();
        let traces: Vec<uuid::Uuid> = episodes.iter().map(|one| one.trace_id.0).collect();
        let nodes: Vec<Option<uuid::Uuid>> = episodes
            .iter()
            .map(|one| one.node.map(|node| node.0))
            .collect();
        let times: Vec<DateTime<Utc>> = episodes.iter().map(|one| one.occurred_at).collect();
        let contents: Vec<String> = episodes.iter().map(|one| one.content.clone()).collect();
        let kinds: Vec<String> = episodes
            .iter()
            .map(|one| one.scope.kind().to_owned())
            .collect();
        let names: Vec<Option<String>> = episodes
            .iter()
            .map(|one| one.scope.name().map(str::to_owned))
            .collect();
        let trusts: Vec<String> = episodes
            .iter()
            .map(|one| one.trust.as_str().to_owned())
            .collect();
        let authors: Vec<Option<String>> = episodes.iter().map(|one| one.author.clone()).collect();
        self.database
            .query(
                "INSERT INTO episodes
                     (id, trace, node, occurred_at, content, scope, scope_name, trust, author)
                 SELECT id, trace, node, occurred_at, content, scope, scope_name, trust, author
                 FROM unnest($1::uuid[], $2::uuid[], $3::uuid[], $4::timestamptz[], $5::text[],
                             $6::text[], $7::text[], $8::text[], $9::text[])
                     WITH ORDINALITY AS one (id, trace, node, occurred_at, content, scope,
                                             scope_name, trust, author, position)
                 ORDER BY position",
            )
            .bind(&ids)
            .bind(&traces)
            .bind(&nodes)
            .bind(&times)
            .bind(&contents)
            .bind(&kinds)
            .bind(&names)
            .bind(&trusts)
            .bind(&authors)
            .execute(&mut *connection)
            .await
            .map_err(|error| match error {
                sqlx::Error::Database(database) if database.is_unique_violation() => {
                    Error::Storage(match ids.as_slice() {
                        [id] => format!("episode {id} is already held"),
                        _ => "one of the episodes is already held".to_owned(),
                    })
                }
                other => storage_error(other),
            })?;
        self.log_episodes(connection, &ids).await
    }

    /// [`Postgres::forget_in`] for the episodes `sql` selects with `id` bound,
    /// read inside the write, so none recorded meanwhile stays behind.
    pub(super) async fn forget_where(&self, sql: &'static str, id: Id) -> Result<Vec<Id>> {
        let mut transaction = self.write().await?;
        let episodes = self
            .database
            .scalar(sql)
            .bind(id.0)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let gone = self.forget_in(&mut transaction, episodes).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(gone)
    }

    /// Forgets `episodes`, every fact that rests on them alone, and their
    /// edges, in the write `connection` holds, and returns the ids removed,
    /// episodes first.
    pub(super) async fn forget_in(
        &self,
        connection: &mut PgConnection,
        episodes: Vec<uuid::Uuid>,
    ) -> Result<Vec<Id>> {
        let mut episodes = episodes;
        // In shared mode a confirmation is support, not origin: it holds the
        // fact's text, so a fact goes when the episodes it was drawn from go,
        // and its confirmations with it.
        let sql = if self.shared {
            "SELECT id FROM facts
             WHERE id IN (SELECT fact FROM sources WHERE episode = ANY($1::uuid[]))
               AND NOT EXISTS (
                   SELECT 1 FROM sources
                   JOIN episodes ON episodes.id = sources.episode
                   WHERE sources.fact = facts.id
                     AND NOT (sources.episode = ANY($1::uuid[]))
                     AND episodes.trust IS DISTINCT FROM 'person'
               )
             ORDER BY seq"
        } else {
            "SELECT id FROM facts
             WHERE id IN (SELECT fact FROM sources WHERE episode = ANY($1::uuid[]))
               AND NOT EXISTS (
                   SELECT 1 FROM sources
                   JOIN episodes ON episodes.id = sources.episode
                   WHERE sources.fact = facts.id
                     AND NOT (sources.episode = ANY($1::uuid[]))
               )
             ORDER BY seq"
        };
        let doomed: Vec<uuid::Uuid> = self
            .database
            .scalar(sql)
            .bind(&episodes)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        for confirmation in self.confirmations_of(connection, &doomed).await? {
            if !episodes.contains(&confirmation) {
                episodes.push(confirmation);
            }
        }
        let lost: Vec<uuid::Uuid> = self
            .database
            .scalar("SELECT DISTINCT fact FROM sources WHERE episode = ANY($1::uuid[])")
            .bind(&episodes)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        let links = self.links_of(connection, &doomed, false).await?;
        let doomed_links: HashMap<Id, Option<Id>> = doomed
            .iter()
            .map(|id| (Id(*id), links.get(&Id(*id)).copied().flatten()))
            .collect();
        let (reinstated, moved) = self.repoint(connection, &doomed_links).await?;
        // Every contest a doomed fact is in ends with it.
        let ending = self.touching(connection, &doomed).await?;
        let uncontested: Vec<uuid::Uuid> = self
            .settle_pairs(connection, &ending)
            .await?
            .into_iter()
            .filter(|id| !doomed.contains(id))
            .collect();
        // The facts, and the reverse index over them with the rows.
        for sql in [
            "DELETE FROM facts WHERE id = ANY($1::uuid[])",
            "DELETE FROM sources WHERE episode = ANY($1::uuid[])",
            "DELETE FROM reinforcements WHERE episode = ANY($1::uuid[])",
            "DELETE FROM episodes WHERE id = ANY($1::uuid[])",
        ] {
            let ids = if sql.contains("FROM facts") || sql.starts_with("UPDATE facts") {
                &doomed
            } else {
                &episodes
            };
            self.database
                .query(sql)
                .bind(ids)
                .execute(&mut *connection)
                .await
                .map_err(storage_error)?;
        }
        let lost: Vec<uuid::Uuid> = lost.into_iter().filter(|id| !doomed.contains(id)).collect();
        self.retrust(connection, &lost).await?;
        let touched: Vec<uuid::Uuid> = lost.iter().chain(&moved).copied().collect();
        let (revived, contesting) = self.unsupersede(connection, &touched).await?;
        self.log_forgotten(connection, &doomed, &episodes).await?;
        self.log_facts(connection, "fact.retrusted", &lost).await?;
        self.log_side_effects(connection, &reinstated, &revived, &uncontested)
            .await?;
        self.log_contesting(connection, &contesting, &lost).await?;
        Ok(episodes
            .iter()
            .chain(doomed.iter())
            .copied()
            .map(Id)
            .collect())
    }

    /// Deletes `fact` in the write `connection` holds, as
    /// [`Store::delete_fact`] does. Returns whether the store held it.
    pub(super) async fn delete_in(&self, connection: &mut PgConnection, fact: Id) -> Result<bool> {
        let links = self.links_of(connection, &[fact.0], false).await?;
        let Some(next) = links.get(&fact) else {
            return Ok(false);
        };
        let sources: Vec<uuid::Uuid> = self
            .database
            .scalar("SELECT episode FROM sources WHERE fact = $1")
            .bind(fact.0)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        // Another person's confirmation of the fact holds its text, so it
        // goes with it, as it does when the fact's episodes are forgotten.
        let confirmations = self.confirmations_of(connection, &[fact.0]).await?;
        let (reinstated, moved) = self
            .repoint(connection, &HashMap::from([(fact, *next)]))
            .await?;
        self.database
            .query("DELETE FROM facts WHERE id = $1")
            .bind(fact.0)
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?;
        // Every contest the forgotten fact was in ends with it.
        let ending = self.touching(connection, &[fact.0]).await?;
        let uncontested: Vec<uuid::Uuid> = self
            .settle_pairs(connection, &ending)
            .await?
            .into_iter()
            .filter(|id| *id != fact.0)
            .collect();
        for sql in [
            "DELETE FROM sources WHERE episode = ANY($1::uuid[])",
            "DELETE FROM reinforcements WHERE episode = ANY($1::uuid[])",
            "DELETE FROM episodes WHERE id = ANY($1::uuid[])",
        ] {
            if confirmations.is_empty() {
                break;
            }
            self.database
                .query(sql)
                .bind(&confirmations)
                .execute(&mut *connection)
                .await
                .map_err(storage_error)?;
        }
        let (revived, contesting) = self.unsupersede(connection, &moved).await?;
        self.consolidate(connection, &sources).await?;
        self.log_forgotten(connection, &[fact.0], &confirmations)
            .await?;
        self.log_side_effects(connection, &reinstated, &revived, &uncontested)
            .await?;
        self.log_contesting(connection, &contesting, &[]).await?;
        Ok(true)
    }
}

impl Postgres {
    /// As [`Store::set_trust`], in the write `connection` holds.
    pub(super) async fn set_trust_in(
        &self,
        connection: &mut PgConnection,
        episode: Id,
        trust: Trust,
    ) -> Result<bool> {
        let Some(row) = self
            .database
            .query("SELECT trust FROM episodes WHERE id = $1 FOR UPDATE")
            .bind(episode.0)
            .fetch_optional(&mut *connection)
            .await
            .map_err(storage_error)?
        else {
            return Ok(false);
        };
        let raised = trust > self::trust(&row)?.unwrap_or_default();
        self.database
            .query("UPDATE episodes SET trust = $1 WHERE id = $2")
            .bind(trust.as_str())
            .bind(episode.0)
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?;
        let facts: Vec<uuid::Uuid> = self
            .database
            .scalar("SELECT DISTINCT fact FROM sources WHERE episode = $1")
            .bind(episode.0)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        self.retrust(&mut *connection, &facts).await?;
        // Trust rising supersedes nothing and brings nothing back.
        let (revived, contesting) = if raised {
            (Vec::new(), Vec::new())
        } else {
            self.unsupersede(&mut *connection, &facts).await?
        };
        self.log_facts(&mut *connection, "fact.retrusted", &facts)
            .await?;
        self.log_side_effects(&mut *connection, &[], &revived, &[])
            .await?;
        self.log_contesting(&mut *connection, &contesting, &facts)
            .await?;
        Ok(true)
    }

    /// Adds `fact`, and where it is `derived`, only while every episode it is
    /// derived from is held.
    #[allow(clippy::too_many_lines, reason = "one write, in its order")]
    pub(super) async fn put_fact(
        &self,
        fact: &Fact,
        supersedes: Option<Id>,
        read: Option<&[Id]>,
    ) -> Result<Derived> {
        crate::store::checked(fact)?;
        let mut transaction = self.write().await?;
        if let Some(read) = read {
            let read = [read, &fact.derived_from].concat();
            if !self.holds_all(&mut transaction, &read).await? {
                return Ok(Derived::Gone);
            }
        }
        let owner = self.owner_to_keep(&mut transaction, fact).await?;
        let sourced = self.trust_of(&mut transaction, &fact.derived_from).await?;
        let trust = crate::trust_for(owner.as_deref(), sourced.unwrap_or(fact.trust));
        let scope = self
            .scope_of(&mut transaction, &fact.derived_from)
            .await?
            .unwrap_or_else(|| fact.scope.clone());
        if self.shared && scope == Scope::Personal {
            return Err(Error::Storage(
                "a shared store keeps no personal fact, and these sources make one".to_owned(),
            ));
        }
        let (contests, replaced) = match supersedes {
            Some(old) => {
                self.replacing(&mut transaction, fact, &scope, trust, old)
                    .await?
            }
            None => (fact.contests, None),
        };
        self.database
            .query(
                "INSERT INTO facts
                     (id, content, confidence, embedding, embedding_model, superseded_by,
                      updated_at, scope, scope_name, node, trust, contests)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)",
            )
            .bind(fact.id.0)
            .bind(&fact.content)
            .bind(fact.confidence)
            .bind(fact.embedding.as_ref().map(|embedding| &embedding.values))
            .bind(fact.embedding.as_ref().map(|embedding| &embedding.model))
            .bind(fact.superseded_by.map(|id| id.0))
            .bind(fact.updated_at)
            .bind(scope.kind())
            .bind(scope.name())
            .bind(fact.node.map(|node| node.0))
            .bind(trust.as_str())
            .bind(contests.map(|id| id.0))
            .execute(&mut *transaction)
            .await
            .map_err(|error| match error {
                sqlx::Error::Database(database) if database.is_unique_violation() => {
                    Error::Storage(format!("fact {} is already held", fact.id))
                }
                other => storage_error(other),
            })?;
        if let Some(owner) = &owner {
            self.database
                .query("UPDATE facts SET owner = $1 WHERE id = $2")
                .bind(owner)
                .bind(fact.id.0)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        self.database
            .query(
                "INSERT INTO sources (fact, position, episode)
                 SELECT $1, (place - 1)::integer, episode
                 FROM unnest($2::uuid[]) WITH ORDINALITY AS listed (episode, place)",
            )
            .bind(fact.id.0)
            .bind(uuids(&fact.derived_from))
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        for episode in &fact.reinforced_by {
            self.database
                .query(
                    "INSERT INTO reinforcements (fact, episode) VALUES ($1, $2)
                     ON CONFLICT DO NOTHING",
                )
                .bind(fact.id.0)
                .bind(episode.0)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        let index = match &fact.embedding {
            Some(embedding) => self.index(&mut transaction, embedding).await?,
            None => None,
        };
        let kind = if contests.is_some() {
            "fact.contested"
        } else {
            "fact.asserted"
        };
        self.log_facts(&mut transaction, kind, &[fact.id.0]).await?;
        if let Some(head) = replaced {
            self.log_facts(&mut transaction, "fact.superseded", &[head])
                .await?;
        }
        transaction.commit().await.map_err(storage_error)?;
        self.made(index)?;
        Ok(Derived::Written)
    }

    /// Adds `episode` to the sources of `fact`'s lineage, and where it is
    /// `derived`, only while the episode is held.
    #[allow(clippy::too_many_lines, reason = "one write, in its order")]
    pub(super) async fn put_source(
        &self,
        fact: Id,
        episode: Id,
        node: Option<Id>,
        read: Option<&[Id]>,
    ) -> Result<Derived> {
        let mut transaction = self.write().await?;
        if let Some(read) = read {
            let read = [read, &[episode]].concat();
            if !self.holds_all(&mut transaction, &read).await? {
                return Ok(Derived::Gone);
            }
        }
        if self.shared {
            self.all_held(&mut transaction, &[episode.0]).await?;
            self.fence(&mut transaction, &[episode.0]).await?;
        }
        let links = self.chain(&mut transaction, fact).await?;
        let Some(head) = crate::store::head(&links, fact) else {
            return Ok(Derived::Replaced);
        };
        if read.is_some() && head != fact {
            return Ok(Derived::Replaced);
        }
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
                    "INSERT INTO sources (fact, position, episode)
                     SELECT $1, COALESCE(MAX(position) + 1, 0), $2 FROM sources WHERE fact = $1",
                )
                .bind(head.0)
                .bind(episode.0)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        self.database
            .query("DELETE FROM reinforcements WHERE fact = $1 AND episode = $2")
            .bind(head.0)
            .bind(episode.0)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let row = self
            .database
            .query("SELECT scope, scope_name, trust FROM facts WHERE id = $1")
            .bind(head.0)
            .fetch_one(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let before = scope(&row)?;
        let added = self.scope_of(&mut transaction, &[episode]).await?;
        let narrowed = added
            .and_then(|added| Scope::narrowest([&before, &added]))
            .unwrap_or(before);
        if self.shared && narrowed == Scope::Personal {
            return Err(Error::Storage(
                "a shared store keeps no personal fact, and this source would make one".to_owned(),
            ));
        }
        let source = self
            .trust_of(&mut transaction, &[episode])
            .await?
            .unwrap_or_default();
        let owner: Option<String> = if self.shared {
            self.database
                .scalar("SELECT owner FROM facts WHERE id = $1")
                .bind(head.0)
                .fetch_optional(&mut *transaction)
                .await
                .map_err(storage_error)?
                .flatten()
        } else {
            None
        };
        // A source's fact stays below people, whatever comes to support it.
        let raised = crate::trust_for(
            owner.as_deref(),
            trust(&row)?.unwrap_or_default().max(source),
        );
        self.database
            .query(
                "UPDATE facts SET scope = $1, scope_name = $2, node = COALESCE($3, node),
                     trust = $4, updated_at = CASE WHEN $5 THEN $6 ELSE updated_at END
                 WHERE id = $7",
            )
            .bind(narrowed.kind())
            .bind(narrowed.name())
            .bind(node.map(|node| node.0))
            .bind(raised.as_str())
            .bind(source > Trust::Untrusted)
            .bind(crate::now())
            .bind(head.0)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let kind = if source == Trust::Person {
            "fact.confirmed"
        } else {
            "fact.reinforced"
        };
        self.log_facts(&mut transaction, kind, &[head.0]).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(Derived::Written)
    }
}
