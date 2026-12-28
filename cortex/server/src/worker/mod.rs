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
//! on a batch hands it back for longer each time, then stops ([`crate::unread`]).
//!
//! **What a model reads is held, whatever it says.** Ingested documents are
//! untrusted, so every fact drawn from them is held until a person confirms
//! it; the model's own output never raises trust.

mod contests;
mod embed;
mod pass;

use std::{
    collections::{HashMap, HashSet},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};

use async_trait::async_trait;
use fusion_cortex_core::{
    embed::Embedder,
    provider::{Events, Provider, Request, Response},
    Error, Id, Result,
};
use fusion_cortex_engram::{consolidate::Options, store::Postgres};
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
/// before it calls a model, then settles the reservation or cancels it.
///
/// **What the service promises.** It calls `settle` or `cancel` for a
/// reservation only after closing it in the organization's store by a
/// compare-and-set, by whichever worker held it last, even across a lapsed
/// lease or a restart. So a reservation is never both settled and
/// canceled. A `settle` may be made again for the same reservation: the
/// next pass retries one the ledger did not answer, or answered after a
/// minute. It cancels only a reservation that its own pass opened and under
/// which no model was called, or one it opened and could not store.
///
/// **What it asks of the host.** Give each reservation an id never given
/// before; treat `settle` as idempotent for an id; and let a reservation
/// neither settled nor canceled expire, since a service that stops for good
/// between reserving and storing leaves one open.
#[async_trait]
pub trait Ledger: Send + Sync {
    /// A reservation for consolidating `episodes` episodes of
    /// `organization`'s.
    ///
    /// # Errors
    ///
    /// A [`Refusal`] where the balance cannot cover it, and the episodes wait
    /// ten minutes; or one with a status of 500 or more where the ledger
    /// cannot answer now, and they wait one, then longer each time, up to ten.
    async fn reserve(
        &self,
        organization: Uuid,
        episodes: usize,
    ) -> std::result::Result<String, Refusal>;

    /// Charges the reservation `reservation`, which covered `episodes`
    /// episodes, for the calls a model answered under it. A call no provider
    /// answered, or that it refused, costs nothing, so a reservation with no
    /// other call goes back whole.
    ///
    /// # Errors
    ///
    /// A [`Refusal`] where the ledger cannot record it now; the service tries
    /// again.
    async fn settle(
        &self,
        organization: Uuid,
        reservation: &str,
        episodes: usize,
    ) -> std::result::Result<(), Refusal>;

    /// Gives the reservation `reservation` back unspent: no model was called
    /// under it.
    ///
    /// # Errors
    ///
    /// A [`Refusal`] where the ledger cannot record it now; the reservation
    /// expires.
    async fn cancel(
        &self,
        organization: Uuid,
        reservation: &str,
    ) -> std::result::Result<(), Refusal>;
}

/// A ledger that charges nothing: for a host that does not meter, and for
/// tests.
pub struct Unmetered;

#[async_trait]
impl Ledger for Unmetered {
    async fn reserve(&self, _: Uuid, _: usize) -> std::result::Result<String, Refusal> {
        Ok(format!("unmetered-{}", Uuid::now_v7()))
    }

    async fn settle(&self, _: Uuid, _: &str, _: usize) -> std::result::Result<(), Refusal> {
        Ok(())
    }

    async fn cancel(&self, _: Uuid, _: &str) -> std::result::Result<(), Refusal> {
        Ok(())
    }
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
    /// The lease lapsed while it worked, or an episode was forgotten as the
    /// model read it: what it did not finish, a later pass does.
    Dropped,
    /// Nothing waited to be consolidated, and the pass gave `facts` facts
    /// vectors from the organization's embedding model, as after a change
    /// of model, under a reservation of its own.
    Embedded { facts: usize },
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
    /// The most episodes one organization has reserved for in an hour, by
    /// every worker together, failed passes too.
    pub hourly: usize,
    /// Facts the embedding model refused, each skipped until its time, so
    /// one it always refuses neither blocks the rest nor costs a call a
    /// pass.
    refused: Mutex<HashMap<Id, Instant>>,
    /// When each organization with nothing to consolidate was last asked
    /// for facts to re-embed, so an idle one is asked now and then.
    looked: Mutex<HashMap<Uuid, Instant>>,
    /// When each organization's rows past their use were last deleted.
    pruned: Mutex<HashMap<Uuid, Instant>>,
    /// Each organization the ledger last did not answer for, with the wait
    /// its items were given and when that wait ends ([`longer`]).
    away: Mutex<HashMap<Uuid, (Duration, Instant)>>,
}

/// How often an organization's rows past their use are deleted
/// ([`crate::reads::prune`]).
const PRUNE_EVERY: Duration = Duration::from_secs(3_600);

/// How long a batch the balance could not cover waits before a worker claims
/// it again, and a fact the embedding model refused before it is tried again.
const FAILED_WAIT: Duration = Duration::from_secs(600);

/// How long a batch waits where the ledger could not answer, as while the
/// host restarts it. No try is counted, since no model was asked.
const AWAY_WAIT: Duration = Duration::from_secs(60);

/// The wait after a ledger that did not answer at `now`, and when it ends:
/// [`AWAY_WAIT`] at first, then twice the wait `before` once that has passed,
/// up to [`FAILED_WAIT`]. Items that come while others wait are given the same
/// wait, so many in one short outage do not wait long, and a wait that ended
/// over [`FAILED_WAIT`] ago belongs to an outage before.
fn longer(before: Option<(Duration, Instant)>, now: Instant) -> (Duration, Instant) {
    let before = before.filter(|(_, ends)| now < *ends + FAILED_WAIT);
    let wait = match before {
        None => AWAY_WAIT,
        Some((wait, ends)) if now < ends => wait,
        Some((wait, _)) => wait.saturating_mul(2).min(FAILED_WAIT),
    };
    match before {
        Some((_, ends)) if now < ends => (wait, ends),
        _ => (wait, now + wait),
    }
}

/// How long items wait that a pass handed back untried, as when the store was
/// too busy or failed on another item.
const BUSY_WAIT: Duration = Duration::from_secs(5);

/// The most facts one pass re-embeds, after a change of model or for facts
/// whose embedding failed: a step small enough that its cost stays well
/// within a pass's reservation.
pub const REEMBED: usize = 64;

/// The most facts a pass with nothing to consolidate re-embeds when it
/// looks, every [`LOOK_EVERY`]: larger than [`REEMBED`], since it runs less
/// often, and still well within its reservation's embedding headroom.
pub const REEMBED_IDLE: usize = 256;

/// How many facts go to the embedding model in one call.
const EMBED_BATCH: usize = 32;

/// How often an organization with nothing to consolidate is asked for facts
/// to re-embed.
const LOOK_EVERY: Duration = Duration::from_secs(300);

/// How many times a re-embed's own reservation is offered to the ledger
/// before it is left to expire.
const SETTLE_TRIES: usize = 3;

/// A pass's model, which remembers whether it was asked anything: a pass that
/// asked settles its reservation, and the host says what its calls cost. It
/// renews the claim before each call, since a pass that reads each item alone
/// makes more calls than one lease has time for.
struct Asked<'a> {
    provider: &'a dyn Provider,
    any: AtomicBool,
    store: &'a Postgres,
    worker: &'a str,
    episodes: &'a [Id],
    lease: Duration,
}

impl Asked<'_> {
    async fn asking(&self) {
        // A claim that could not be renewed may still last: each write
        // checks it.
        if let Err(error) = self
            .store
            .renew(self.worker, self.episodes, self.lease)
            .await
        {
            crate::logged::error(&error);
        }
        self.any.store(true, Ordering::Relaxed);
    }
}

#[async_trait]
impl Provider for Asked<'_> {
    fn id(&self) -> &str {
        self.provider.id()
    }

    fn is_local(&self) -> bool {
        self.provider.is_local()
    }

    async fn stream(&self, request: &Request) -> Result<Events> {
        self.asking().await;
        self.provider.stream(request).await
    }

    async fn complete(&self, request: &Request) -> Result<Response> {
        self.asking().await;
        self.provider.complete(request).await
    }
}

/// What writing one pair a check found came to.
enum Recorded {
    /// The pair is written now.
    New,
    /// The pair stood already, or one side is no longer current.
    Already,
    /// The store set it aside, as across scopes.
    Dropped,
}

/// The most facts one pass checks for a contest with an earlier fact of their
/// scope: the facts it drew, and those from before the check existed, a step
/// at a time.
pub const CONTESTS: i64 = 20;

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
            refused: Mutex::new(HashMap::new()),
            looked: Mutex::new(HashMap::new()),
            pruned: Mutex::new(HashMap::new()),
            away: Mutex::new(HashMap::new()),
        }
    }

    /// How long `organization`'s items wait after a ledger that did not
    /// answer, by [`longer`].
    fn away(&self, organization: Uuid) -> Duration {
        let mut away = self
            .away
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let now = Instant::now();
        let kept = longer(away.get(&organization).copied(), now);
        away.insert(organization, kept);
        kept.0
    }

    /// The ledger answered for `organization`: the next time it does not, the
    /// wait starts over.
    fn answered(&self, organization: Uuid) {
        self.away
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .remove(&organization);
    }

    /// A pass with nothing to consolidate: facts not yet checked for a
    /// contest are checked, then facts waiting for vectors are embedded.
    async fn idle(
        &self,
        store: &Postgres,
        organization: Uuid,
        provider: &dyn Provider,
        embedder: Option<&dyn Embedder>,
    ) -> Result<Pass> {
        // A check that cannot be written now waits for the next pass, and
        // the facts waiting for vectors are embedded all the same.
        self.checked(store, organization, provider).await;
        if let Ok(held) = self.stores.held(organization) {
            // Items that waited for a check this pass or another finished.
            let (authorizer, none) = (self.authorizer.as_ref(), HashSet::new());
            crate::trusted::raise(&held, store, authorizer, organization, &[], &none).await;
        }
        self.embed_only(store, organization, embedder).await
    }

    /// What a pass asks of the model: one author's episodes at a time, and a
    /// source's items of a kind that can be trusted apart from the rest
    /// (`crate::trusted::apart`). Where that cannot be read, nothing is read
    /// apart, and no fact will be confirmed unseen.
    async fn options(&self, organization: Uuid, episodes: &[Id]) -> Options {
        let apart = match self.stores.held(organization) {
            Ok(held) => crate::trusted::apart(&held, episodes).await,
            Err(_) => HashSet::new(),
        };
        let alone = match self.stores.held(organization) {
            Ok(held) => crate::unread::last_chance(&held, episodes).await,
            Err(error) => Err(error),
        };
        Options {
            batch: if alone.unwrap_or(false) {
                1
            } else {
                self.batch
            },
            by_author: true,
            apart,
            ..Options::default()
        }
    }

    /// After a pass: forgets the old episodes of source items consolidated
    /// again, then raises the items read apart that a standing trust policy
    /// trusts (`crate::trusted`).
    async fn after(
        &self,
        store: &Postgres,
        organization: Uuid,
        provider: &dyn Provider,
        outcome: &Result<Pass>,
        apart: &HashSet<Id>,
    ) {
        let consolidated = drew(outcome);
        self.settle_replaced(store, organization, provider, consolidated)
            .await;
        let Ok(held) = self.stores.held(organization) else {
            return;
        };
        if let Ok(Pass::Consolidated { episodes, .. }) = outcome {
            let authorizer = self.authorizer.as_ref();
            crate::trusted::raise(&held, store, authorizer, organization, episodes, apart).await;
        }
    }

    /// What every pass does first, whether or not the settings answer or a
    /// model runs: requests nothing needs go, with any words they still held,
    /// and so does each note of a forget that no token can count against.
    /// What a trust policy that no longer stands raised is held again.
    async fn sweep(&self, store: &Postgres, organization: Uuid) -> Result<()> {
        let held = self.stores.held(organization)?;
        let now = chrono::Utc::now();
        crate::requests::sweep(&held, now)
            .await
            .map_err(|refusal| Error::Storage(refusal.message))?;
        crate::witness::sweep(&held, now)
            .await
            .map_err(|refusal| Error::Storage(refusal.message))?;
        crate::trusted::rehold(&held, store, Some(self.authorizer.as_ref()), organization).await;
        let due = {
            let mut pruned = self
                .pruned
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            let due = pruned
                .get(&organization)
                .is_none_or(|last| last.elapsed() >= PRUNE_EVERY);
            if due {
                pruned.insert(organization, Instant::now());
            }
            due
        };
        if due {
            if let Err(error) = crate::reads::prune(&held).await {
                crate::logged::error(&error);
            }
        }
        // An old text whose new one was forgotten waits for nothing.
        for (source, key, episode, old) in crate::sources::stranded(&held).await.unwrap_or_default()
        {
            if let Err(error) = Self::settle_item(store, &source, &key, episode, old).await {
                crate::logged::error(&error);
            }
        }
        Ok(())
    }
}

/// Whether a pass read any episode: one whose every batch failed did not, and
/// asks the model nothing more.
fn drew(outcome: &Result<Pass>) -> bool {
    matches!(outcome, Ok(Pass::Consolidated { episodes, .. }) if !episodes.is_empty())
}

/// Whether `error` says the model would not take the input it was sent, so
/// the facts of a batch are worth trying one at a time: a 400, 413 or 422,
/// or a reply the client could not use. An outage, a rate limit, a refused
/// key or an empty balance says nothing about the facts.
fn rejected(error: &Error) -> bool {
    match error {
        Error::Status { status, .. } => matches!(status, 400 | 413 | 422),
        Error::Provider(_) | Error::InvalidOutput(_) => true,
        _ => false,
    }
}

#[cfg(test)]
mod tests;
