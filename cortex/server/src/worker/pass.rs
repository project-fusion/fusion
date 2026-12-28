//! A pass: one author's waiting episodes, read into facts.

use std::{
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};

use fusion_cortex_core::{embed::Embedder, Error, Id, Result};
use fusion_cortex_engram::{
    consolidate::{consolidate_into, Consolidation},
    store::{Postgres, Store},
};
use uuid::Uuid;

use super::{drew, Asked, Pass, Worker, BUSY_WAIT, FAILED_WAIT, SETTLE_TRIES};
use crate::unread::Reason;

impl Worker {
    /// Settles `reservation`, which covered `episodes` episodes, if this
    /// worker can close it: only one worker ever can.
    async fn settle(
        &self,
        store: &Postgres,
        organization: Uuid,
        reservation: &str,
        episodes: usize,
    ) -> Result<bool> {
        if !store.close(&self.id, reservation, true).await? {
            return Ok(false);
        }
        self.charge(store, organization, reservation, episodes)
            .await?;
        Ok(true)
    }

    /// Asks the ledger to charge a reservation this worker closed as
    /// settling, and records it charged; a ledger that cannot answer now
    /// leaves it settling, for the next pass to adopt.
    async fn charge(
        &self,
        store: &Postgres,
        organization: Uuid,
        reservation: &str,
        episodes: usize,
    ) -> Result<()> {
        if self
            .ledger
            .settle(organization, reservation, episodes)
            .await
            .is_ok()
        {
            store.settled(&self.id, reservation).await?;
        }
        Ok(())
    }

    /// One pass over `organization`.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the organization's settings or store cannot
    /// be read, or the model fails in a way the pass cannot hand back.
    pub async fn pass(&self, organization: Uuid) -> Result<Pass> {
        // Laid out by itself, as a request's steps are, for the host's build.
        let passing: std::pin::Pin<
            Box<dyn std::future::Future<Output = Result<Pass>> + Send + '_>,
        > = Box::pin(self.passing(organization));
        crate::logged::doing(organization, "a worker's pass", passing).await
    }

    #[allow(clippy::too_many_lines, reason = "one pass, in its order")]
    async fn passing(&self, organization: Uuid) -> Result<Pass> {
        let store = self.stores.store(organization).await?;
        self.sweep(&store, organization).await?;
        let settings = self
            .authorizer
            .organization(organization)
            .await
            .map_err(|refusal| Error::Storage(refusal.message))?;
        // Reservations left behind, by a lapsed lease with its work done or
        // a ledger that did not answer, are charged first.
        for adopted in store.adopt(&self.id).await? {
            self.charge(&store, organization, &adopted.reservation, adopted.episodes)
                .await?;
        }
        // The claim takes no more than the hour has room for, so a pass
        // cannot go past the limit by a batch.
        let room = self
            .hourly
            .saturating_sub(store.reserved_this_hour().await?);
        if room == 0 {
            return Ok(Pass::Waiting("the organization's hourly limit"));
        }
        let Some(provider) = self.models.provider(&settings) else {
            return Ok(Pass::Waiting("no model"));
        };
        let embedder = self.models.embedder(&settings);
        let claim = store
            .claim(&self.id, self.batch.min(room), self.lease)
            .await?;
        let episodes: Vec<Id> = claim.episodes.iter().map(|episode| episode.id).collect();
        if episodes.is_empty() {
            return self
                .idle(&store, organization, provider.as_ref(), embedder.as_deref())
                .await;
        }
        // Whether this pass opened the reservation, rather than taking over
        // one a lapsed worker may have called a model under.
        let opened = claim.reservation.is_none();
        let reservation = if let Some(reservation) = claim.reservation {
            reservation
        } else {
            let fresh = match self.ledger.reserve(organization, episodes.len()).await {
                Ok(fresh) => {
                    self.answered(organization);
                    fresh
                }
                Err(refusal) if refusal.status >= 500 => {
                    let wait = self.away(organization);
                    store.release(&self.id, &episodes, wait).await?;
                    return Ok(Pass::Waiting("a ledger that did not answer"));
                }
                Err(_) => {
                    self.answered(organization);
                    store.release(&self.id, &episodes, FAILED_WAIT).await?;
                    return Ok(Pass::Waiting("the organization's balance"));
                }
            };
            if !store.reserve(&self.id, &episodes, &fresh).await? {
                // Not stored: no one else can hold it, so it goes back.
                // (Where storing failed with an error, it may have been
                // stored all the same; it is left to adoption or expiry.)
                let _ = self.ledger.cancel(organization, &fresh).await;
                return Ok(Pass::Dropped);
            }
            fresh
        };
        let fenced = store.clone().fenced(&self.id);
        let options = self.options(organization, &episodes).await;
        let asked = Asked {
            provider: provider.as_ref(),
            any: AtomicBool::new(false),
            store: &store,
            worker: &self.id,
            episodes: &episodes,
            lease: self.lease,
        };
        let mut done = Consolidation::default();
        let ended =
            consolidate_into(&asked, embedder.as_deref(), &fenced, &options, &mut done).await;
        // A reservation a model was called under is settled whatever the
        // outcome, once, by whoever closes it. One it was not, as when the
        // store failed first, goes back.
        let called = asked.any.load(Ordering::Relaxed);
        // Only the items a call was made for count a try, however the pass
        // ended. The rest go back as they were.
        let lost = match &ended {
            Err(Error::Busy(_) | Error::Conflict(_)) => Reason::Passing,
            _ => Reason::Store,
        };
        let tried = self.tried(organization, &done, lost).await?;
        let left: Vec<Id> = episodes
            .iter()
            .filter(|one| !done.consolidated.contains(one) && !tried.contains(one))
            .copied()
            .collect();
        let outcome = match ended {
            Ok(()) => {
                // An episode forgotten while the model read its batch leaves
                // the rest of the batch unread: they go back for the next
                // pass, and the call is charged.
                let mut dropped = false;
                if called && !left.is_empty() {
                    store.release(&self.id, &left, BUSY_WAIT).await?;
                    dropped = done.consolidated.is_empty() && tried.is_empty();
                }
                Ok(if dropped {
                    Pass::Dropped
                } else {
                    Pass::Consolidated {
                        episodes: done.consolidated,
                        asserted: done.asserted,
                    }
                })
            }
            Err(Error::Busy(_)) => {
                self.give_back(&store, &left, BUSY_WAIT).await?;
                Ok(Pass::Waiting("a busy store"))
            }
            Err(Error::Conflict(_)) => {
                // The lease lapsed, or an episode went: hand back whatever is
                // still this worker's.
                self.give_back(&store, &left, BUSY_WAIT).await?;
                Ok(Pass::Dropped)
            }
            Err(error) => {
                // Where the store failed on one batch's reply, the others are
                // worth reading at once.
                let wait = if done.reading.is_empty() {
                    FAILED_WAIT
                } else {
                    BUSY_WAIT
                };
                self.give_back(&store, &left, wait).await?;
                Err(error)
            }
        };
        if !called && opened {
            // No model was called: the reservation goes back, if this worker
            // still holds it.
            if store.close(&self.id, &reservation, false).await? {
                let _ = self.ledger.cancel(organization, &reservation).await;
            }
            return outcome;
        }
        // Facts the organization's model has not embedded, as after a change
        // of model, are a step nearer under the same reservation, but only
        // where this pass consolidated: a lapsed lease may no longer be this
        // worker's to settle.
        let consolidated = drew(&outcome);
        self.reembed_after(&store, embedder.as_deref(), consolidated)
            .await;
        let settled = self
            .settle(&store, organization, &reservation, episodes.len())
            .await;
        // What the pass drew is checked and raised however the charge went,
        // which a later pass adopts.
        self.after(
            &store,
            organization,
            provider.as_ref(),
            &outcome,
            &options.apart,
        )
        .await;
        settled?;
        outcome
    }

    /// Counts a try for each item of `done` a model was asked about and did
    /// not read, hands those back and returns them, and lets go of the tries
    /// of the items it read. Each waits longer than it did before, or for a
    /// person where it was tried enough ([`crate::unread`]). `lost` is why the
    /// store did not take the last answer, where it did not.
    async fn tried(
        &self,
        organization: Uuid,
        done: &Consolidation,
        lost: Reason,
    ) -> Result<Vec<Id>> {
        let held = self.stores.held(organization)?;
        let mut tried: Vec<Id> = Vec::new();
        for batch in &done.failed {
            let reason = if batch.error.is_unanswered() {
                Reason::Unanswered
            } else {
                Reason::Unreadable
            };
            crate::unread::record(&held, &self.id, &batch.episodes, reason).await?;
            tried.extend(batch.episodes.iter().copied());
        }
        if !done.reading.is_empty() {
            crate::unread::record(&held, &self.id, &done.reading, lost).await?;
            tried.extend(done.reading.iter().copied());
        }
        if !done.consolidated.is_empty() {
            // A row left behind names an item already read, which no list
            // shows.
            if let Err(error) = crate::unread::read(&held, &done.consolidated).await {
                crate::logged::error(&error);
            }
        }
        Ok(tried)
    }

    /// Hands back `episodes`, which no model was asked about, for `wait`.
    /// Where there are none, a busy store is not asked.
    async fn give_back(&self, store: &Postgres, episodes: &[Id], wait: Duration) -> Result<()> {
        if episodes.is_empty() {
            return Ok(());
        }
        store.release(&self.id, episodes, wait).await
    }

    /// Settles a reservation the store does not keep, for `calls`. One the
    /// ledger does not take in [`SETTLE_TRIES`] is kept as owed, which a
    /// later pass adopts and charges, as it does an episode's.
    pub(super) async fn pay(
        &self,
        held: &fusion_cortex_core::postgres::Database,
        organization: Uuid,
        reservation: &str,
        calls: usize,
    ) {
        for _ in 0..SETTLE_TRIES {
            let settled = self.ledger.settle(organization, reservation, calls);
            if settled.await.is_ok() {
                return;
            }
        }
        if let Err(error) = self.owe(held, reservation, calls).await {
            crate::logged::error(&error);
        }
    }

    /// Keeps `reservation` as closed and not yet charged, where
    /// [`Postgres::adopt`] finds it after a minute.
    async fn owe(
        &self,
        held: &fusion_cortex_core::postgres::Database,
        reservation: &str,
        calls: usize,
    ) -> Result<()> {
        let storage = |error: sqlx::Error| Error::Storage(error.to_string());
        let mut tx = held.begin().await?;
        sqlx::query(
            "INSERT INTO reservations (id, worker, state, episodes, decided_at)
             VALUES ($1, $2, 'settling', $3, now()) ON CONFLICT (id) DO NOTHING",
        )
        .bind(reservation)
        .bind(&self.id)
        .bind(i32::try_from(calls).unwrap_or(i32::MAX))
        .execute(&mut *tx)
        .await
        .map_err(storage)?;
        tx.commit().await.map_err(storage)
    }

    /// The facts waiting for `embedder`, at most `most`, leaving out those
    /// it refused lately.
    pub(super) async fn pending(
        &self,
        store: &Postgres,
        embedder: &dyn Embedder,
        most: usize,
    ) -> Result<Vec<fusion_cortex_engram::Fact>> {
        let skipped: Vec<Id> = {
            let mut refused = self
                .refused
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            let now = Instant::now();
            refused.retain(|_, until| *until > now);
            refused.keys().copied().collect()
        };
        Ok(store
            .unembedded(
                embedder.model(),
                embedder.dimensions(),
                most + skipped.len(),
            )
            .await?
            .into_iter()
            .filter(|fact| !skipped.contains(&fact.id))
            .take(most)
            .collect())
    }
}
