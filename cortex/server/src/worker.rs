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
    embed::{Embedder, Purpose},
    provider::{Events, Provider, Request, Response},
    Error, Id, Result,
};
use fusion_cortex_engram::{
    consolidate::{consolidate_into, Consolidation, Options},
    contest,
    store::{Postgres, Store},
    Fact,
};
use uuid::Uuid;

use crate::{unread::Reason, Authorizer, Organization, Refusal, Stores};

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

    /// [`Worker::contests`], for a caller that goes on whatever it comes to:
    /// a failure is logged, and a new contest holds again at once what a
    /// trust policy raised and a more trusted fact contradicts.
    async fn checked(&self, store: &Postgres, organization: Uuid, provider: &dyn Provider) {
        match self.contests(store, organization, provider).await {
            Ok(0) => {}
            Ok(_) => {
                if let Ok(held) = self.stores.held(organization) {
                    let authorizer = Some(self.authorizer.as_ref());
                    crate::trusted::rehold(&held, store, authorizer, organization).await;
                }
            }
            Err(error) => crate::logged::error(&error),
        }
    }

    /// Checks up to [`CONTESTS`] current facts no pass has checked against
    /// the earlier current facts of their scope, held facts included, and
    /// records what it finds. Returns how many pairs it recorded.
    ///
    /// **One person's facts are also checked against that person's alone**,
    /// in calls of their own, and a pair found there lets the later replace
    /// the earlier, as the store allows. Every fact, a person's included, is
    /// checked against every earlier fact in a shared call, and a pair found
    /// there is only ever a contest a person settles: a source's text never
    /// decides a replacement.
    ///
    /// **The ledger carries the calls**, under a reservation of their own
    /// settled for the calls made, whatever goes wrong after them. Checks
    /// are recorded before any pair is written, so a failure later never
    /// pays for them again.
    async fn contests(
        &self,
        store: &Postgres,
        organization: Uuid,
        provider: &dyn Provider,
    ) -> Result<usize> {
        let held = self.stores.held(organization)?;
        let storage = |refusal: Refusal| Error::Storage(refusal.message);
        let claimed = crate::contests::claim(&held, CONTESTS)
            .await
            .map_err(storage)?;
        if claimed.is_empty() {
            return Ok(0);
        }
        let groups = self.contest_groups(store, &claimed).await?;
        let options = contest::Options::default();
        if !groups
            .iter()
            .any(|(_, facts, current)| contest::asks(facts, current, &options))
        {
            crate::contests::finish(&held, &claimed, &[])
                .await
                .map_err(storage)?;
            return Ok(0);
        }
        let most_calls = groups
            .iter()
            .map(|(_, facts, _)| facts.len().div_ceil(options.batch.max(1)))
            .sum();
        let Ok(reservation) = self.ledger.reserve(organization, most_calls).await else {
            // The claims lapse, and the next pass tries again.
            return Ok(0);
        };
        let mut checked = Vec::new();
        let mut failing = Vec::new();
        let mut found = Vec::new();
        let mut calls = 0;
        let mut failure = None;
        for (person, facts, current) in &groups {
            match contest::check(provider, facts, current, &options).await {
                Ok(done) => {
                    calls += done.calls;
                    checked.extend(done.checked.iter().map(|id| id.0));
                    failing.extend(done.failed.iter().map(|id| id.0));
                    found.extend(done.found.iter().map(|pair| (person.is_some(), *pair)));
                }
                Err(error) => {
                    failing.extend(facts.iter().map(|fact| fact.id.0));
                    failure.get_or_insert(error);
                }
            }
        }
        // A person's own pair is written first, so it replaces where it may
        // before the shared call's pair would contest.
        found.sort_by_key(|(one_persons, _)| !*one_persons);
        let mut recorded = 0;
        let mut applied = Ok(());
        for (one_persons, pair) in &found {
            match self.record_pair(store, &held, *one_persons, *pair).await {
                Ok(Recorded::New) => recorded += 1,
                Ok(Recorded::Already) => {}
                // A pair the store set aside is tried again on a later pass,
                // up to the fact's tries, rather than lost.
                Ok(Recorded::Dropped) => failing.push(pair.fact.0),
                Err(error) => {
                    failing.push(pair.fact.0);
                    applied = Err(error);
                }
            }
        }
        checked.retain(|fact| !failing.contains(fact));
        let finished = crate::contests::finish(&held, &checked, &failing).await;
        if calls == 0 {
            let _ = self.ledger.cancel(organization, &reservation).await;
        } else {
            self.pay(&held, organization, &reservation, calls).await;
        }
        finished.map_err(storage)?;
        applied?;
        if let Some(error) = failure {
            return Err(error);
        }
        Ok(recorded)
    }

    /// The facts `claimed` names, grouped for [`Worker::contests`]: each
    /// person's own facts with that person's current facts, and every claimed
    /// fact with every current fact of its scope, each list in the order
    /// written.
    async fn contest_groups(
        &self,
        store: &Postgres,
        claimed: &[Uuid],
    ) -> Result<Vec<(Option<String>, Vec<Fact>, Vec<Fact>)>> {
        let named: Vec<Id> = claimed.iter().copied().map(Id).collect();
        let current = store.current_beside(&named).await?;
        let ids: Vec<Id> = current.iter().map(|fact| fact.id).collect();
        let owners = store.owners(&ids).await?;
        // A source's fact, or one whose owner is not known, is no person's.
        // Nor is a deleted account's, a name every one of them shares.
        let person = |fact: &Fact| {
            owners
                .get(&fact.id)
                .filter(|owner| {
                    !fusion_cortex_engram::from_source(owner)
                        && owner.as_str() != crate::DELETED_ACCOUNT
                })
                .cloned()
        };
        let mut groups: Vec<(Option<String>, Vec<Fact>, Vec<Fact>)> = Vec::new();
        // Every claimed fact goes to the shared call, which only ever
        // contests, and a person's fact also to that person's own call.
        let mut shared: Vec<Fact> = Vec::new();
        for fact in current.iter().filter(|fact| claimed.contains(&fact.id.0)) {
            shared.push(fact.clone());
            let owner = person(fact);
            if owner.is_none() {
                continue;
            }
            if let Some((_, facts, _)) = groups.iter_mut().find(|(who, _, _)| *who == owner) {
                facts.push(fact.clone());
                continue;
            }
            let theirs: Vec<Fact> = current
                .iter()
                .filter(|other| person(other) == owner)
                .cloned()
                .collect();
            groups.push((owner, vec![fact.clone()], theirs));
        }
        if !shared.is_empty() {
            groups.push((None, shared, current));
        }
        Ok(groups)
    }

    /// Writes one pair a check found. From one person's own facts, or one
    /// source's resting on one principal's items (a newer statement of the
    /// same thing, such as each pin of a dependency), the later replaces the
    /// earlier unless the earlier is more trusted; any other pair is a
    /// contest, and a source's word never replaces a person's.
    async fn record_pair(
        &self,
        store: &Postgres,
        held: &fusion_cortex_core::postgres::Database,
        one_persons: bool,
        pair: contest::Found,
    ) -> Result<Recorded> {
        let later = store.fact(pair.fact).await?;
        let earlier = store.fact(pair.earlier).await?;
        let (Some(later), Some(earlier)) = (later, earlier) else {
            return Ok(Recorded::Already);
        };
        // One source's pair replaces only where both rest on one principal's
        // items, such as one account's pins: a source quotes many people,
        // and one person's later word on another's is a contest to review.
        let one_sources = !one_persons && {
            let owners = store.owners(&[pair.fact, pair.earlier]).await?;
            let same_source = matches!(
                (owners.get(&pair.fact), owners.get(&pair.earlier)),
                (Some(later), Some(earlier))
                    if later == earlier && fusion_cortex_engram::from_source(later)
            );
            same_source && {
                let of_later = crate::sources::principals_of(held, &later.derived_from).await;
                let of_earlier = crate::sources::principals_of(held, &earlier.derived_from).await;
                of_later.len() == 1
                    && of_later == of_earlier
                    && !of_later.iter().any(|one| one == crate::DELETED_ACCOUNT)
            }
        };
        let written = if (one_persons || one_sources) && earlier.trust <= later.trust {
            let replaced = store.supersede(pair.earlier, pair.fact).await?;
            if replaced {
                // A replacement a re-check caused is recorded against it, so
                // it can be found and undone; a failure to record it is not
                // a failure of the pair, which stands.
                let _ = crate::contests::trail(held, pair.fact.0, pair.earlier.0).await;
            }
            replaced
        } else {
            store.contest(pair.fact, pair.earlier).await?
        };
        if written {
            return Ok(Recorded::New);
        }
        // Not written: the pair stands already, in a column or a row, one
        // side is no longer current, or the store set it aside.
        let later = store.fact(pair.fact).await?;
        let earlier = store.fact(pair.earlier).await?;
        let current = matches!((&later, &earlier), (Some(later), Some(earlier))
            if later.superseded_by.is_none() && earlier.superseded_by.is_none());
        if !current || store.contested_pair(pair.fact, pair.earlier).await? {
            return Ok(Recorded::Already);
        }
        Ok(Recorded::Dropped)
    }

    /// Forgets each source item's old episode whose new text is now
    /// consolidated. Only after: the facts the new text restates keep their
    /// confirmations, where forgetting first would have dropped them with
    /// the old episode. A failure waits for the next pass.
    /// Re-embeds a step of facts under this pass's reservation, where it
    /// consolidated: a lapsed lease may no longer be this worker's to settle.
    async fn reembed_after(
        &self,
        store: &Postgres,
        embedder: Option<&dyn Embedder>,
        consolidated: bool,
    ) {
        if let Some(embedder) = embedder.filter(|_| consolidated) {
            self.reembed(store, embedder, REEMBED).await;
        }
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
    /// and what a trust policy that no longer stands raised is held again.
    async fn sweep(&self, store: &Postgres, organization: Uuid) -> Result<()> {
        let held = self.stores.held(organization)?;
        crate::requests::sweep(&held, chrono::Utc::now())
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

    async fn settle_replaced(
        &self,
        store: &Postgres,
        organization: Uuid,
        provider: &dyn Provider,
        consolidated: bool,
    ) {
        if !consolidated {
            return;
        }
        // The facts the pass drew are checked for a contest; a failure waits
        // for the next pass, which checks every fact not yet checked.
        self.checked(store, organization, provider).await;
        let Ok(held) = self.stores.held(organization) else {
            return;
        };
        let Ok(waiting) = crate::sources::settling(&held).await else {
            return;
        };
        let new: Vec<Id> = waiting
            .iter()
            .map(|(_, _, episode, _)| Id(*episode))
            .collect();
        let Ok(done) = store.consolidated(&new).await else {
            return;
        };
        for (source, key, episode, old) in waiting {
            if !done.contains(&Id(episode)) {
                continue;
            }
            // Facts the old text alone held, the new one not restating them,
            // go with it, confirmations or not: their text is no longer the
            // source's.
            if let Err(error) = Self::settle_item(store, &source, &key, episode, old).await {
                crate::logged::error(&error);
            }
        }
    }

    /// Forgets `old`, the text `episode` replaced under `key`, and marks the
    /// item settled, in one write. A source another call is writing waits
    /// for the next pass.
    async fn settle_item(
        store: &Postgres,
        source: &str,
        key: &str,
        episode: Uuid,
        old: Uuid,
    ) -> Result<()> {
        let mut write = store.together().await?;
        if crate::sources::take(&mut write, source).await.is_err() {
            return Ok(());
        }
        write.forget_quoted(&[Id(old)]).await?;
        crate::sources::settled(&mut write, source, key, episode)
            .await
            .map_err(|refusal| Error::Storage(refusal.message))?;
        write.finish().await
    }

    /// A pass with nothing to consolidate: now and then, where facts wait
    /// for the organization's embedding model, it re-embeds a step of them
    /// under a reservation of its own. The reservation goes back only where
    /// no call to the model succeeded, so a failed call costs nothing and a
    /// paid one is always settled.
    async fn embed_only(
        &self,
        store: &Postgres,
        organization: Uuid,
        embedder: Option<&dyn Embedder>,
    ) -> Result<Pass> {
        let Some(embedder) = embedder else {
            return Ok(Pass::Idle);
        };
        {
            let mut looked = self
                .looked
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            let now = Instant::now();
            if looked
                .get(&organization)
                .is_some_and(|at| now.duration_since(*at) < LOOK_EVERY)
            {
                return Ok(Pass::Idle);
            }
            looked.insert(organization, now);
        }
        if self.pending(store, embedder, 1).await?.is_empty() {
            return Ok(Pass::Idle);
        }
        let Ok(reservation) = self.ledger.reserve(organization, 0).await else {
            return Ok(Pass::Waiting("the organization's balance"));
        };
        let (called, facts) = self.reembed(store, embedder, REEMBED_IDLE).await;
        if called {
            let held = self.stores.held(organization)?;
            self.pay(&held, organization, &reservation, 0).await;
        } else {
            let _ = self.ledger.cancel(organization, &reservation).await;
        }
        Ok(Pass::Embedded { facts })
    }

    /// Settles a reservation the store does not keep, for `calls`. One the
    /// ledger does not take in [`SETTLE_TRIES`] is kept as owed, which a
    /// later pass adopts and charges, as it does an episode's.
    async fn pay(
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
    async fn pending(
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

    /// Gives at most `most` facts vectors from `embedder`, a batch at a
    /// time, and returns whether any call to the model succeeded and how
    /// many facts got a vector. A batch the model refuses is tried a fact at
    /// a time, and each fact it still refuses is skipped for
    /// [`FAILED_WAIT`]; the facts left are found by their words meanwhile.
    async fn reembed(
        &self,
        store: &Postgres,
        embedder: &dyn Embedder,
        most: usize,
    ) -> (bool, usize) {
        let Ok(pending) = self.pending(store, embedder, most).await else {
            return (false, 0);
        };
        let mut called = false;
        let mut done = 0;
        for chunk in pending.chunks(EMBED_BATCH) {
            let texts: Vec<&str> = chunk.iter().map(|fact| fact.content.as_str()).collect();
            let vectors = match embedder.embed(&texts, Purpose::Document).await {
                Ok(vectors) => {
                    called = true;
                    vectors.into_iter().map(Some).collect()
                }
                // An outage, a rate limit or a refused key ends the step
                // with nothing skipped: the same facts are tried next pass.
                Err(error) if !rejected(&error) => break,
                Err(_) => {
                    let mut one_by_one = Vec::with_capacity(chunk.len());
                    for fact in chunk {
                        match embedder
                            .embed(&[fact.content.as_str()], Purpose::Document)
                            .await
                        {
                            Ok(mut vector) => {
                                called = true;
                                one_by_one.push(vector.pop());
                            }
                            Err(error) if rejected(&error) => {
                                self.refused
                                    .lock()
                                    .unwrap_or_else(std::sync::PoisonError::into_inner)
                                    .insert(fact.id, Instant::now() + FAILED_WAIT);
                                one_by_one.push(None);
                            }
                            // Anything else stops trying for this pass.
                            Err(_) => break,
                        }
                    }
                    one_by_one
                }
            };
            for (fact, embedding) in chunk.iter().zip(vectors) {
                let Some(embedding) = embedding else { continue };
                if store
                    .set_embedding(fact.id, &embedding)
                    .await
                    .unwrap_or(false)
                {
                    done += 1;
                }
            }
        }
        (called, done)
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
mod tests {
    use super::*;

    #[test]
    fn the_wait_grows_once_it_has_passed_and_not_with_each_item() {
        let start = Instant::now();
        let first = longer(None, start);
        assert_eq!(first, (AWAY_WAIT, start + AWAY_WAIT));
        let soon = start + Duration::from_secs(5);
        assert_eq!(longer(Some(first), soon), first, "another item, meanwhile");
        let mut kept = first;
        for seconds in [120, 240, 480, 600, 600] {
            kept = longer(Some(kept), kept.1);
            assert_eq!(kept.0, Duration::from_secs(seconds));
        }
        let later = kept.1 + FAILED_WAIT;
        assert_eq!(longer(Some(kept), later).0, AWAY_WAIT, "a later outage");
    }
}
