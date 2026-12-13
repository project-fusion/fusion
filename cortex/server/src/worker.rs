//! The consolidation worker: an organization's approved episodes become
//! facts, one person's at a time, under a lease, paid for from the
//! organization's AI balance.
//!
//! **A pass claims, reserves, consolidates, then settles.** It claims the
//! oldest free episodes and others by the same author in the same scope at
//! the same trust ([`Postgres::claim`]); takes a reservation from the
//! organization's balance, or reuses the one a lapsed claim of the same
//! episodes left; consolidates them through a fenced handle, so nothing is
//! written once the lease lapses; and settles the reservation. A busy store
//! hands the episodes back for a moment; a lease that lapsed is dropped, for
//! the next claimant to finish with the same reservation; a model that fails
//! on a batch hands it back for longer, so it does not lead the queue.
//!
//! **What a model reads is held, whatever it says.** Ingested documents are
//! untrusted, so every fact drawn from them is held until a person confirms
//! it; the model's own output never raises trust.

use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use async_trait::async_trait;
use fusion_cortex_core::{embed::Embedder, provider::Provider, Error, Id, Result};
use fusion_cortex_engram::{
    consolidate::{consolidate_with, Options},
    store::Postgres,
};
use uuid::Uuid;

use crate::{Authorizer, Organization, Refusal, Stores};

/// The models an organization's memory is consolidated and embedded with,
/// as the host chooses them from its settings.
pub trait Models: Send + Sync {
    /// The model that draws facts from `organization`'s episodes, or `None`
    /// where it has none, and then its episodes wait.
    fn provider(&self, organization: &Organization) -> Option<Arc<dyn Provider>>;

    /// The embedder of the model `organization` pinned, or `None` where it
    /// pinned none, and then its facts are kept without vectors.
    fn embedder(&self, organization: &Organization) -> Option<Arc<dyn Embedder>>;
}

/// An organization's AI balance, as the host keeps it: each pass reserves
/// before it calls a model and settles after.
#[async_trait]
pub trait Ledger: Send + Sync {
    /// A reservation for consolidating `episodes` episodes of
    /// `organization`'s.
    ///
    /// # Errors
    ///
    /// A [`Refusal`] where the balance cannot cover it; the episodes wait.
    async fn reserve(
        &self,
        organization: Uuid,
        episodes: usize,
    ) -> std::result::Result<String, Refusal>;

    /// Spends the reservation `reservation`.
    async fn settle(&self, organization: Uuid, reservation: &str);

    /// Gives the reservation `reservation` back unspent.
    async fn cancel(&self, organization: Uuid, reservation: &str);
}

/// A ledger that charges nothing: for a host that does not meter, and for
/// tests.
pub struct Unmetered;

#[async_trait]
impl Ledger for Unmetered {
    async fn reserve(&self, _: Uuid, _: usize) -> std::result::Result<String, Refusal> {
        Ok(format!("unmetered-{}", Uuid::now_v7()))
    }

    async fn settle(&self, _: Uuid, _: &str) {}

    async fn cancel(&self, _: Uuid, _: &str) {}
}

/// How one pass over an organization went.
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Pass {
    /// Nothing waited to be consolidated.
    Idle,
    /// The episodes it consolidated and the facts it asserted.
    Consolidated {
        episodes: Vec<Id>,
        asserted: Vec<Id>,
    },
    /// The episodes wait, for the reason given: the hour's limit, no model,
    /// no balance, or a busy store.
    Waiting(&'static str),
    /// The lease lapsed while it worked: what it did not finish, the next
    /// claimant does.
    Dropped,
}

/// The worker.
pub struct Worker {
    id: String,
    stores: Arc<Stores>,
    authorizer: Arc<dyn Authorizer>,
    models: Arc<dyn Models>,
    ledger: Arc<dyn Ledger>,
    /// The most episodes one pass claims.
    pub batch: usize,
    /// How long a claim holds.
    pub lease: Duration,
    /// The most episodes one organization has consolidated in an hour.
    pub hourly: usize,
    spent: Mutex<HashMap<Uuid, (Instant, usize)>>,
}

/// How long a batch the model failed on, or the store was too busy for,
/// waits before a worker claims it again.
const FAILED_WAIT: Duration = Duration::from_secs(600);
const BUSY_WAIT: Duration = Duration::from_secs(5);

impl Worker {
    /// A worker named `id`, unique among the service's instances, over
    /// `stores`, asking `authorizer` for each organization's settings,
    /// `models` for its models, and `ledger` for its balance.
    #[must_use]
    pub fn new(
        id: impl Into<String>,
        stores: Arc<Stores>,
        authorizer: Arc<dyn Authorizer>,
        models: Arc<dyn Models>,
        ledger: Arc<dyn Ledger>,
    ) -> Self {
        Self {
            id: id.into(),
            stores,
            authorizer,
            models,
            ledger,
            batch: 20,
            lease: Duration::from_secs(600),
            hourly: 2_000,
            spent: Mutex::new(HashMap::new()),
        }
    }

    /// Whether `organization` has room in this hour for `more` episodes.
    fn room(&self, organization: Uuid, more: usize) -> bool {
        let mut spent = self
            .spent
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let (since, count) = spent.entry(organization).or_insert((Instant::now(), 0));
        if since.elapsed() >= Duration::from_secs(3600) {
            *since = Instant::now();
            *count = 0;
        }
        *count + more <= self.hourly
    }

    fn spend(&self, organization: Uuid, episodes: usize) {
        let mut spent = self
            .spent
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let (_, count) = spent.entry(organization).or_insert((Instant::now(), 0));
        *count += episodes;
    }

    /// Hands `episodes` back for `wait`, and cancels every reservation they
    /// held.
    async fn hand_back(
        &self,
        store: &Postgres,
        organization: Uuid,
        episodes: &[Id],
        wait: Duration,
    ) -> Result<()> {
        for reservation in store.release(&self.id, episodes, wait).await? {
            self.ledger.cancel(organization, &reservation).await;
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
        if !self.room(organization, 1) {
            return Ok(Pass::Waiting("the organization's hourly limit"));
        }
        let settings = self
            .authorizer
            .organization(organization)
            .await
            .map_err(|refusal| Error::Storage(refusal.message))?;
        let Some(provider) = self.models.provider(&settings) else {
            return Ok(Pass::Waiting("no model"));
        };
        let embedder = self.models.embedder(&settings);
        let store = self.stores.store(organization).await?;
        let claim = store.claim(&self.id, self.batch, self.lease).await?;
        let episodes: Vec<Id> = claim.episodes.iter().map(|episode| episode.id).collect();
        if episodes.is_empty() {
            return Ok(Pass::Idle);
        }
        // A lapsed claim's reservation is reused; any more it left go back.
        let mut kept = claim.reservations.into_iter();
        let reservation = if let Some(reservation) = kept.next() {
            reservation
        } else if let Ok(reservation) = self.ledger.reserve(organization, episodes.len()).await {
            reservation
        } else {
            self.hand_back(&store, organization, &episodes, FAILED_WAIT)
                .await?;
            return Ok(Pass::Waiting("the organization's balance"));
        };
        for extra in kept {
            self.ledger.cancel(organization, &extra).await;
        }
        if !store.reserve(&self.id, &episodes, &reservation).await? {
            return Ok(Pass::Dropped);
        }
        let fenced = store.clone().fenced(&self.id);
        let options = Options {
            batch: self.batch,
            by_author: true,
            ..Options::default()
        };
        let done =
            consolidate_with(provider.as_ref(), embedder.as_deref(), &fenced, &options).await;
        match done {
            Ok(done) => {
                let failed: Vec<Id> = done
                    .failed
                    .iter()
                    .flat_map(|batch| batch.episodes.iter().copied())
                    .collect();
                if !failed.is_empty() {
                    store.release(&self.id, &failed, FAILED_WAIT).await?;
                }
                self.ledger.settle(organization, &reservation).await;
                self.spend(organization, done.consolidated.len());
                Ok(Pass::Consolidated {
                    episodes: done.consolidated,
                    asserted: done.asserted,
                })
            }
            Err(Error::Busy(_)) => {
                self.hand_back(&store, organization, &episodes, BUSY_WAIT)
                    .await?;
                Ok(Pass::Waiting("a busy store"))
            }
            // The lease lapsed: the next claimant finishes with the same
            // reservation, which stays on the episodes.
            Err(Error::Conflict(_)) => Ok(Pass::Dropped),
            Err(error) => {
                self.hand_back(&store, organization, &episodes, FAILED_WAIT)
                    .await?;
                Err(error)
            }
        }
    }
}
