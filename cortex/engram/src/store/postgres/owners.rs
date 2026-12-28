//! Who owns a fact in a shared memory, and what only its owner may do.

use std::collections::HashSet;

use fusion_cortex_core::{Error, Id, Result};
use sqlx::{PgConnection, Row};

use super::{
    rows::{scope, storage_error, uuids},
    Postgres,
};
use crate::{store::Store, Fact, Scope};

impl Postgres {
    /// The one author of the episodes `sources`, where they have one.
    pub(super) async fn owner_of_sources(
        &self,
        connection: &mut PgConnection,
        sources: &[uuid::Uuid],
    ) -> Result<Option<String>> {
        self.database
            .scalar(
                "SELECT CASE WHEN count(*) > 0 AND count(DISTINCT author) = 1
                                  AND count(author) = count(*)
                             THEN min(author) END
                 FROM episodes WHERE id = ANY($1::uuid[])",
            )
            .bind(sources)
            .fetch_one(&mut *connection)
            .await
            .map_err(storage_error)
    }

    /// The one author of the fact `fact`'s sources, where it has one.
    pub(super) async fn owner_of_fact(
        &self,
        connection: &mut PgConnection,
        fact: Id,
    ) -> Result<Option<String>> {
        let owner: Option<Option<String>> = self
            .database
            .scalar("SELECT owner FROM facts WHERE id = $1")
            .bind(fact.0)
            .fetch_optional(&mut *connection)
            .await
            .map_err(storage_error)?;
        Ok(owner.flatten())
    }

    /// Whether `old` may be superseded by a fact owned by `owner`: in shared
    /// mode, only by the same one author, which a deleted account's name is
    /// not.
    pub(super) async fn may_supersede(
        &self,
        connection: &mut PgConnection,
        old: Id,
        owner: Option<&str>,
    ) -> Result<bool> {
        if !self.shared {
            return Ok(true);
        }
        let held = self.owner_of_fact(connection, old).await?;
        Ok(owner.is_some_and(|owner| owner != crate::DELETED_ACCOUNT) && held.as_deref() == owner)
    }

    /// In shared mode, checks `fact`'s sources (all held, all under this
    /// handle's lease, all one author's) and returns that author, the owner
    /// the fact keeps. `None` for a store that is not shared.
    pub(super) async fn owner_to_keep(
        &self,
        connection: &mut PgConnection,
        fact: &Fact,
    ) -> Result<Option<String>> {
        if !self.shared {
            return Ok(None);
        }
        let sources = uuids(&fact.derived_from);
        self.all_held(connection, &sources).await?;
        self.fence(connection, &sources).await?;
        let owner = self.owner_of_sources(connection, &sources).await?;
        if owner.is_none() {
            return Err(Error::Conflict(
                "a shared fact rests on one author's episodes, and these have none or several"
                    .to_owned(),
            ));
        }
        Ok(owner)
    }

    /// In shared mode, fails unless the fact `head` is in `scope`: a fact
    /// neither replaces nor contests one in another scope, since no one
    /// could then resolve the contest.
    pub(super) async fn same_scope(
        &self,
        connection: &mut PgConnection,
        head: Id,
        wanted: &Scope,
    ) -> Result<()> {
        if !self.shared {
            return Ok(());
        }
        let row = self
            .database
            .query("SELECT scope, scope_name FROM facts WHERE id = $1")
            .bind(head.0)
            .fetch_one(&mut *connection)
            .await
            .map_err(storage_error)?;
        if scope(&row)? == *wanted {
            Ok(())
        } else {
            Err(Error::Conflict(format!(
                "a {wanted} fact neither replaces nor contests one in another scope"
            )))
        }
    }

    /// Whether the store holds every episode in `episodes`.
    pub(super) async fn holds_all(
        &self,
        connection: &mut PgConnection,
        episodes: &[Id],
    ) -> Result<bool> {
        let ids: Vec<uuid::Uuid> = episodes.iter().map(|id| id.0).collect();
        let missing: i64 = self
            .database
            .scalar(
                "SELECT count(*) FROM unnest($1::uuid[]) AS named (id)
                 WHERE NOT EXISTS (SELECT 1 FROM episodes WHERE episodes.id = named.id)",
            )
            .bind(ids)
            .fetch_one(connection)
            .await
            .map_err(storage_error)?;
        Ok(missing == 0)
    }

    /// Fails unless the store holds every episode in `episodes`, so a fact
    /// never rests on a source the store cannot weigh or forget.
    pub(super) async fn all_held(
        &self,
        connection: &mut PgConnection,
        episodes: &[uuid::Uuid],
    ) -> Result<()> {
        let held: i64 = self
            .database
            .scalar("SELECT count(*) FROM episodes WHERE id = ANY($1::uuid[])")
            .bind(episodes)
            .fetch_one(&mut *connection)
            .await
            .map_err(storage_error)?;
        let wanted = episodes.iter().collect::<HashSet<_>>().len();
        if wanted > 0 && usize::try_from(held).unwrap_or(0) == wanted {
            Ok(())
        } else {
            Err(Error::Conflict(
                "a shared store keeps no fact on a source it does not hold".to_owned(),
            ))
        }
    }

    /// How many current facts sources wrote are held, untrusted until a
    /// person confirms them: the held facts a source wrote, of those `page`
    /// lists with `held`, as the review shows them, in one read. Nothing in a
    /// store that is not shared.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the read fails.
    pub async fn held_from_sources(&self) -> Result<i64> {
        if !self.shared {
            return Ok(0);
        }
        let mut transaction = self.database.begin().await?;
        let count: i64 = self
            .database
            .scalar(
                "SELECT COUNT(*) FROM facts
                 WHERE superseded_by IS NULL AND trust = 'untrusted'
                   AND owner LIKE $1",
            )
            .bind(format!("{}%", crate::SOURCE_AUTHOR))
            .fetch_one(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(count)
    }

    /// The owner of each of `facts` the store holds with one, in a shared
    /// store: who a reader is told a fact came from, such as a source.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the read fails.
    pub async fn owners(&self, facts: &[Id]) -> Result<std::collections::HashMap<Id, String>> {
        if !self.shared || facts.is_empty() {
            return Ok(std::collections::HashMap::new());
        }
        let mut transaction = self.database.begin().await?;
        let rows = self
            .database
            .query("SELECT id, owner FROM facts WHERE id = ANY($1::uuid[]) AND owner IS NOT NULL")
            .bind(uuids(facts))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        rows.iter()
            .map(|row| {
                Ok((
                    Id(row.try_get("id").map_err(storage_error)?),
                    row.try_get("owner").map_err(storage_error)?,
                ))
            })
            .collect()
    }

    /// The facts that rest on any of `episodes`, as a source of each.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the read fails.
    pub async fn derived_from(&self, episodes: &[Id]) -> Result<Vec<Id>> {
        if episodes.is_empty() {
            return Ok(Vec::new());
        }
        let mut transaction = self.database.begin().await?;
        let ids: Vec<uuid::Uuid> = self
            .database
            .scalar("SELECT DISTINCT fact FROM sources WHERE episode = ANY($1::uuid[])")
            .bind(uuids(episodes))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(ids.into_iter().map(Id).collect())
    }

    /// Those of `facts` a source wrote that no source's text supports any
    /// more, in the read or write `connection` holds.
    pub(super) async fn orphans(
        &self,
        connection: &mut PgConnection,
        facts: &[uuid::Uuid],
    ) -> Result<Vec<uuid::Uuid>> {
        self.database
            .scalar(
                // Only confirmations, a person's yes at `person` trust, may
                // be left: a person's own words that came to support a fact
                // keep it.
                "SELECT f.id FROM facts f
                 WHERE f.id = ANY($1::uuid[]) AND f.owner LIKE 'source:%' AND NOT EXISTS (
                     SELECT 1 FROM sources s JOIN episodes e ON e.id = s.episode
                     WHERE s.fact = f.id
                       AND (e.author LIKE 'source:%' OR e.trust IS DISTINCT FROM 'person')
                 )
                 ORDER BY f.seq",
            )
            .bind(facts)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)
    }

    /// Deletes each of `facts` that a source wrote and no source's text
    /// supports any more, whatever confirmations it kept: a confirmation
    /// vouches for the text, and with the text gone it vouches for nothing.
    /// Returns the facts deleted.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where a read or a deletion fails.
    pub async fn drop_quoted(&self, facts: &[Id]) -> Result<Vec<Id>> {
        let mut dropped = Vec::new();
        if !self.shared {
            return Ok(dropped);
        }
        for fact in facts {
            let mut transaction = self.database.begin().await?;
            let orphan = !self.orphans(&mut transaction, &[fact.0]).await?.is_empty();
            transaction.commit().await.map_err(storage_error)?;
            if orphan && self.delete_fact(*fact).await? {
                dropped.push(*fact);
            }
        }
        Ok(dropped)
    }

    /// Who owns `fact` in a shared store: the author its first sources were
    /// written by, such as a person's account or a source's `source:<name>`.
    /// `None` where the store holds no such fact, or keeps no owner.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the read fails.
    pub async fn owner(&self, fact: Id) -> Result<Option<String>> {
        if !self.shared {
            return Ok(None);
        }
        let mut transaction = self.database.begin().await?;
        let owner: Option<Option<String>> = self
            .database
            .scalar("SELECT owner FROM facts WHERE id = $1")
            .bind(fact.0)
            .fetch_optional(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(owner.flatten())
    }

    /// Which of `facts` this store still holds, current or superseded: a
    /// fact forgotten with its episodes is held no longer. A reader that
    /// copied shared facts asks, to drop its copies of the rest.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the read fails.
    pub async fn held_facts(&self, facts: &[Id]) -> Result<Vec<Id>> {
        let ids: Vec<uuid::Uuid> = facts.iter().map(|fact| fact.0).collect();
        let mut transaction = self.database.begin().await?;
        let held: Vec<uuid::Uuid> = self
            .database
            .scalar("SELECT id FROM facts WHERE id = ANY($1::uuid[])")
            .bind(&ids)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(held.into_iter().map(Id).collect())
    }

    /// Every current or superseded fact `author` owns: what forgetting a
    /// person forgets along with their episodes, since a fact holds their
    /// words even where others' confirmations still support it.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the read fails.
    pub async fn owned(&self, author: &str) -> Result<Vec<Id>> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store keeps owners".to_owned(),
            ));
        }
        let mut transaction = self.database.begin().await?;
        let ids: Vec<uuid::Uuid> = self
            .database
            .scalar("SELECT id FROM facts WHERE owner = $1 ORDER BY seq")
            .bind(author)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(ids.into_iter().map(Id).collect())
    }

    /// Writes `to` in place of `author` wherever a shared store names them:
    /// as the author of their episodes, the owner of their facts, and in the
    /// change log. What a person whose account was deleted shared stays the
    /// organization's, under a name that is no longer theirs. Returns how
    /// many episodes it relabeled.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the write fails.
    pub async fn relabel(&self, author: &str, to: &str) -> Result<u64> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store keeps authors".to_owned(),
            ));
        }
        let mut transaction = self.write().await?;
        let episodes = self
            .database
            .query("UPDATE episodes SET author = $2 WHERE author = $1")
            .bind(author)
            .bind(to)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?
            .rows_affected();
        // What a server from before `settled` settled on this store shows only
        // in the two owners, and one of them goes now.
        self.database
            .query(
                "UPDATE facts SET settled = true FROM facts AS newer
                 WHERE newer.id = facts.superseded_by AND NOT facts.settled
                   AND facts.owner IS DISTINCT FROM newer.owner
                   AND $1 IN (facts.owner, newer.owner)",
            )
            .bind(author)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        for sql in [
            "UPDATE facts SET owner = $2 WHERE owner = $1",
            "UPDATE changes SET author = $2 WHERE author = $1",
        ] {
            self.database
                .query(sql)
                .bind(author)
                .bind(to)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        transaction.commit().await.map_err(storage_error)?;
        Ok(episodes)
    }

    /// Every episode `author` wrote, oldest first: what forgetting a person's
    /// shared memory forgets.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the read fails.
    pub async fn authored(&self, author: &str) -> Result<Vec<Id>> {
        let mut transaction = self.database.begin().await?;
        let ids: Vec<uuid::Uuid> = self
            .database
            .scalar("SELECT id FROM episodes WHERE author = $1 ORDER BY seq")
            .bind(author)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(ids.into_iter().map(Id).collect())
    }
}
