//! Claims: one worker at a time holds an author's episodes and what it may spend.

use std::collections::HashSet;

use fusion_cortex_core::{Error, Id, Result};
use sqlx::{PgConnection, Row};

use super::{
    rows::{episode, storage_error, uuids},
    Postgres,
};
use crate::Episode;

/// Episodes a consolidation worker claimed, all by one author in one scope
/// at one trust, and the AI reservation an earlier claim of them left open,
/// which this claim now holds.
#[derive(Clone, Debug, PartialEq)]
pub struct Claim {
    pub episodes: Vec<Episode>,
    pub reservation: Option<String>,
}

/// A reservation a worker adopted from a holder whose lease lapsed with its
/// work done, or whose ledger call failed: settle it, with its episodes.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Adopted {
    pub reservation: String,
    pub episodes: usize,
}

impl Postgres {
    /// The same store, writing for the consolidation worker `worker`. In
    /// shared mode each write that consolidates (asserting a fact, adding a
    /// source or a reinforcement, marking episodes consolidated) checks,
    /// under the write lock, that `worker` still holds a live lease on every
    /// episode it uses, and fails otherwise, so a worker whose lease lapsed
    /// cannot write what the next claimant is writing. `unconsolidated`
    /// returns only its own claim, less what already became a fact, so a
    /// retry after [`Error::Busy`] does not consolidate an episode twice.
    ///
    /// A handle that is not fenced passes every lease check: it is for the
    /// service's own requests (a confirmation, an owner's or admin's
    /// decision), never for a consolidation worker.
    #[must_use]
    pub fn fenced(mut self, worker: impl Into<String>) -> Self {
        self.worker = Some(worker.into());
        self
    }

    /// Fails unless this handle's worker holds a live lease on every episode
    /// in `episodes`. A handle with no worker is not consolidating, and
    /// passes.
    pub(super) async fn fence(
        &self,
        connection: &mut PgConnection,
        episodes: &[uuid::Uuid],
    ) -> Result<()> {
        let Some(worker) = &self.worker else {
            return Ok(());
        };
        let held: i64 = self
            .database
            .scalar(
                "SELECT count(DISTINCT id) FROM episodes
                 WHERE id = ANY($1::uuid[]) AND claimed_by = $2
                   AND claimed_until >= clock_timestamp()",
            )
            .bind(episodes)
            .bind(worker)
            .fetch_one(&mut *connection)
            .await
            .map_err(storage_error)?;
        let wanted = episodes.iter().collect::<HashSet<_>>().len();
        if usize::try_from(held).unwrap_or(0) == wanted {
            Ok(())
        } else {
            Err(Error::Conflict(format!(
                "{worker}'s lease on these episodes lapsed or was never held"
            )))
        }
    }

    /// Claims unconsolidated episodes for `worker` until `lease` has passed:
    /// the oldest episode no live lease holds, and with it either every free
    /// episode holding the same open reservation (a reservation is never
    /// split between claims, so it is settled once), or, where it holds
    /// none, at most `most` others by the same author in the same scope at
    /// the same trust, so a fact drawn from them rests on one person's
    /// episodes. A reservation taken over this way is now `worker`'s, and
    /// the worker whose lease lapsed can no longer settle it.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the claim cannot
    /// be written.
    pub async fn claim(
        &self,
        worker: &str,
        most: usize,
        lease: std::time::Duration,
    ) -> Result<Claim> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store leases episodes".to_owned(),
            ));
        }
        let mut transaction = self.write().await?;
        let rows = self
            .database
            .query(
                "WITH free AS (
                     SELECT * FROM episodes
                     WHERE consolidated_at IS NULL
                       AND (claimed_until IS NULL OR claimed_until < clock_timestamp())
                       AND NOT EXISTS (SELECT 1 FROM sources WHERE sources.episode = episodes.id)
                       AND NOT EXISTS (
                           SELECT 1 FROM reinforcements
                           WHERE reinforcements.episode = episodes.id
                       )
                 ), first AS (
                     -- People's before any source's, oldest first, so a
                     -- source's backfill never holds up what people share.
                     SELECT author, scope, scope_name, trust, reservation
                     FROM free
                     ORDER BY COALESCE(author LIKE 'source:%', FALSE), seq
                     LIMIT 1
                 ), chosen AS (
                     SELECT free.id FROM free, first
                     WHERE (first.reservation IS NOT NULL
                            AND free.reservation = first.reservation)
                        OR (first.reservation IS NULL AND free.reservation IS NULL
                            AND free.author IS NOT DISTINCT FROM first.author
                            AND free.scope = first.scope
                            AND free.scope_name IS NOT DISTINCT FROM first.scope_name
                            AND free.trust IS NOT DISTINCT FROM first.trust)
                     ORDER BY free.seq
                     LIMIT CASE WHEN (SELECT reservation FROM first) IS NULL THEN $3 END
                 )
                 UPDATE episodes
                 SET claimed_by = $1, claimed_until = clock_timestamp() + make_interval(secs => $2)
                 FROM chosen WHERE episodes.id = chosen.id
                 RETURNING episodes.seq, episodes.id, episodes.trace, episodes.content,
                     episodes.occurred_at, episodes.scope, episodes.scope_name, episodes.node,
                     episodes.trust, episodes.author, episodes.reservation",
            )
            .bind(worker)
            .bind(lease.as_secs_f64())
            .bind(i64::try_from(most).unwrap_or(i64::MAX))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let mut rows = rows;
        rows.sort_by_key(|row| row.try_get::<i64, _>("seq").unwrap_or_default());
        let left: Option<String> = match rows.first() {
            Some(row) => row.try_get("reservation").map_err(storage_error)?,
            None => None,
        };
        let mut reservation = None;
        if let Some(left) = left {
            let taken = self
                .database
                .query(
                    "UPDATE reservations SET worker = $2
                     WHERE id = $1 AND state = 'open'",
                )
                .bind(&left)
                .bind(worker)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
            if taken.rows_affected() == 1 {
                reservation = Some(left);
            } else {
                // A reservation already closed is no one's to reuse.
                self.database
                    .query("UPDATE episodes SET reservation = NULL WHERE reservation = $1")
                    .bind(&left)
                    .execute(&mut *transaction)
                    .await
                    .map_err(storage_error)?;
            }
        }
        transaction.commit().await.map_err(storage_error)?;
        Ok(Claim {
            episodes: rows.iter().map(episode).collect::<Result<_>>()?,
            reservation,
        })
    }

    /// Opens the AI reservation `reservation`, for the `episodes` `worker`
    /// claimed, and stores it with them, so a claim of them after a lapsed
    /// lease takes it over. Writes nothing, and returns false, unless every
    /// episode is still `worker`'s under a live lease.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the write fails.
    pub async fn reserve(&self, worker: &str, episodes: &[Id], reservation: &str) -> Result<bool> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store leases episodes".to_owned(),
            ));
        }
        let mut transaction = self.write().await?;
        let set = self
            .database
            .query(
                "UPDATE episodes SET reservation = $1
                 WHERE id = ANY($2::uuid[]) AND claimed_by = $3
                   AND claimed_until >= clock_timestamp()",
            )
            .bind(reservation)
            .bind(uuids(episodes))
            .bind(worker)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        if usize::try_from(set.rows_affected()).unwrap_or(usize::MAX) != episodes.len() {
            return Ok(false);
        }
        self.database
            .query("INSERT INTO reservations (id, worker, episodes) VALUES ($1, $2, $3)")
            .bind(reservation)
            .bind(worker)
            .bind(i32::try_from(episodes.len()).unwrap_or(i32::MAX))
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(true)
    }

    /// Holds for `lease` from now those of `episodes` that `worker` still
    /// has claimed, so a pass of many model calls keeps its claim. A claim
    /// that lapsed stays lapsed.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the write fails.
    pub async fn renew(
        &self,
        worker: &str,
        episodes: &[Id],
        lease: std::time::Duration,
    ) -> Result<()> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store leases episodes".to_owned(),
            ));
        }
        let mut transaction = self.write().await?;
        self.database
            .query(
                "UPDATE episodes
                 SET claimed_until = clock_timestamp() + make_interval(secs => $3)
                 WHERE id = ANY($1::uuid[]) AND claimed_by = $2
                   AND claimed_until >= clock_timestamp()",
            )
            .bind(uuids(episodes))
            .bind(worker)
            .bind(lease.as_secs_f64())
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)
    }

    /// Closes the open reservation `reservation`, held by `worker`, as
    /// `settling` (the ledger is about to charge it) or `canceled`, and
    /// takes it off its episodes. Returns whether this call closed it: only
    /// then may the caller tell the ledger, so a reservation is charged or
    /// given back once, whoever else held it.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the write fails.
    pub async fn close(&self, worker: &str, reservation: &str, settling: bool) -> Result<bool> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store keeps reservations".to_owned(),
            ));
        }
        let mut transaction = self.write().await?;
        let closed = self
            .database
            .query(
                "UPDATE reservations SET state = $3, decided_at = now()
                 WHERE id = $1 AND worker = $2 AND state = 'open'",
            )
            .bind(reservation)
            .bind(worker)
            .bind(if settling { "settling" } else { "canceled" })
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?
            .rows_affected()
            == 1;
        if closed {
            self.database
                .query("UPDATE episodes SET reservation = NULL WHERE reservation = $1")
                .bind(reservation)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        transaction.commit().await.map_err(storage_error)?;
        Ok(closed)
    }

    /// Records that the ledger charged the reservation `reservation`, held
    /// by `worker`.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the write fails.
    pub async fn settled(&self, worker: &str, reservation: &str) -> Result<()> {
        let mut transaction = self.write().await?;
        self.database
            .query(
                "UPDATE reservations SET state = 'settled', decided_at = now()
                 WHERE id = $1 AND worker = $2 AND state = 'settling'",
            )
            .bind(reservation)
            .bind(worker)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)
    }

    /// Reservations no one is working under any more, now `worker`'s to
    /// settle: open ones whose every episode is done (consolidated, or a
    /// fact's source, which this marks consolidated) and none under a live
    /// lease, and ones left `settling` a minute ago, whose ledger call
    /// failed. Each is `settling` and `worker`'s once returned.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the write fails.
    pub async fn adopt(&self, worker: &str) -> Result<Vec<Adopted>> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store keeps reservations".to_owned(),
            ));
        }
        let mut transaction = self.write().await?;
        // Episodes that became a fact's source or reinforcement under a lease
        // that lapsed before they were marked are done.
        self.database
            .query(
                "UPDATE episodes SET consolidated_at = now(), claimed_by = NULL,
                     claimed_until = NULL
                 WHERE consolidated_at IS NULL
                   AND (claimed_until IS NULL OR claimed_until < clock_timestamp())
                   AND (EXISTS (SELECT 1 FROM sources WHERE sources.episode = episodes.id)
                        OR EXISTS (
                            SELECT 1 FROM reinforcements
                            WHERE reinforcements.episode = episodes.id
                        ))",
            )
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let rows = self
            .database
            .query(
                "UPDATE reservations SET worker = $1, state = 'settling', decided_at = now()
                 WHERE (state = 'settling' AND decided_at < now() - interval '1 minute')
                    OR (state = 'open' AND created_at < now() - interval '1 minute'
                        AND NOT EXISTS (
                            SELECT 1 FROM episodes
                            WHERE episodes.reservation = reservations.id
                              AND (episodes.consolidated_at IS NULL
                                   OR episodes.claimed_until >= clock_timestamp())
                        ))
                 RETURNING id, episodes",
            )
            .bind(worker)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let adopted: Vec<Adopted> = rows
            .iter()
            .map(|row| {
                let episodes: i32 = row.try_get("episodes").map_err(storage_error)?;
                Ok(Adopted {
                    reservation: row.try_get("id").map_err(storage_error)?,
                    episodes: usize::try_from(episodes).unwrap_or_default(),
                })
            })
            .collect::<Result<_>>()?;
        for found in &adopted {
            self.database
                .query("UPDATE episodes SET reservation = NULL WHERE reservation = $1")
                .bind(&found.reservation)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        transaction.commit().await.map_err(storage_error)?;
        Ok(adopted)
    }

    /// How many episodes reservations opened in the last hour cover,
    /// canceled ones aside: every paid model call, whichever worker made
    /// it, for the organization's hourly limit.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the read fails.
    pub async fn reserved_this_hour(&self) -> Result<usize> {
        let mut transaction = self.database.begin().await?;
        let count: i64 = self
            .database
            .scalar(
                "SELECT COALESCE(sum(episodes), 0)::bigint FROM reservations
                 WHERE created_at > now() - interval '1 hour' AND state <> 'canceled'",
            )
            .fetch_one(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(usize::try_from(count).unwrap_or_default())
    }

    /// Releases `worker`'s claim on `episodes` without consolidating them,
    /// and takes their reservation off them; closing the reservation is the
    /// caller's, with [`Postgres::close`]. An episode that already became a
    /// fact's source or reinforcement is marked consolidated instead, since
    /// no claim would take it again. No worker claims the rest until
    /// `retry_after` has passed, so an episode a model keeps failing on does
    /// not hold the head of the queue.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the write fails.
    pub async fn release(
        &self,
        worker: &str,
        episodes: &[Id],
        retry_after: std::time::Duration,
    ) -> Result<()> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store leases episodes".to_owned(),
            ));
        }
        let mut transaction = self.write().await?;
        for sql in [
            "UPDATE episodes SET consolidated_at = now(), claimed_by = NULL,
                 claimed_until = NULL, reservation = NULL
             WHERE id = ANY($1::uuid[]) AND claimed_by = $2
               AND (EXISTS (SELECT 1 FROM sources WHERE sources.episode = episodes.id)
                    OR EXISTS (
                        SELECT 1 FROM reinforcements WHERE reinforcements.episode = episodes.id
                    ))",
            "UPDATE episodes
             SET claimed_by = NULL,
                 claimed_until = clock_timestamp() + make_interval(secs => $3),
                 reservation = NULL
             WHERE id = ANY($1::uuid[]) AND claimed_by = $2",
        ] {
            self.database
                .query(sql)
                .bind(uuids(episodes))
                .bind(worker)
                .bind(retry_after.as_secs_f64())
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        transaction.commit().await.map_err(storage_error)
    }

    /// Which of `episodes` the store holds as consolidated.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the read fails.
    pub async fn consolidated(&self, episodes: &[Id]) -> Result<Vec<Id>> {
        let mut transaction = self.database.begin().await?;
        let ids: Vec<uuid::Uuid> = self
            .database
            .scalar(
                "SELECT id FROM episodes
                 WHERE id = ANY($1::uuid[]) AND consolidated_at IS NOT NULL",
            )
            .bind(uuids(episodes))
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(ids.into_iter().map(Id).collect())
    }
}
