//! Wakes the consolidation worker when an organization records an episode,
//! so a pass starts within about a second of a write, not on the next turn
//! of a timer.
//!
//! **One connection listens** on each watched organization's episodes
//! channel (`Postgres::episodes_channel`), which only a recorded episode
//! notifies, so a pass is never woken by the facts it writes itself.
//!
//! **A burst is one pass.** An organization is due [`QUIET`] after its last
//! episode, and never more than [`MOST`] after its first, so a run that
//! writes a hundred items is read in batches, not item by item, and a steady
//! trickle still waits no more than [`MOST`].
//!
//! **The timer stays.** A notification lost while the connection reconnects
//! delays a pass to the worker's own fallback timer, and never drops one.

use std::{
    collections::{HashMap, HashSet},
    sync::Arc,
    time::Duration,
};

use tokio::{
    sync::mpsc,
    time::{sleep_until, Instant},
};
use uuid::Uuid;

use crate::Stores;

/// How long an organization waits after its last recorded episode before
/// it is due.
pub const QUIET: Duration = Duration::from_secs(1);

/// The longest an organization waits after its first recorded episode,
/// however many more arrive.
pub const MOST: Duration = Duration::from_secs(5);

/// The organizations whose recorded episodes wake the worker, and when each
/// is next due.
pub struct Wakes {
    watch: mpsc::UnboundedSender<Uuid>,
    heard: mpsc::UnboundedReceiver<Uuid>,
    /// Each organization waiting to be due: when it was first heard, when
    /// last, and the order it was first heard in, which breaks a tie.
    pending: HashMap<Uuid, (Instant, Instant, u64)>,
    /// How many organizations have been heard first, for that order.
    heard_first: u64,
}

impl Wakes {
    /// Starts listening on `stores`' connection, in a task of its own,
    /// watching nothing yet.
    #[must_use]
    pub fn start(stores: Arc<Stores>) -> Self {
        let (watch, asked) = mpsc::unbounded_channel();
        let (heard_tx, heard) = mpsc::unbounded_channel();
        tokio::spawn(listening(stores, asked, heard_tx));
        Self {
            watch,
            heard,
            pending: HashMap::new(),
            heard_first: 0,
        }
    }

    /// Watches `organization`'s recorded episodes, where nothing does yet.
    pub fn watch(&self, organization: Uuid) {
        // A listener that has ended leaves the worker to its timer.
        let _ = self.watch.send(organization);
    }

    /// Records that `organization` was heard at `now`.
    fn heard(&mut self, organization: Uuid, now: Instant) {
        let order = self.heard_first;
        let pending = self
            .pending
            .entry(organization)
            .and_modify(|(_, last, _)| *last = now)
            .or_insert((now, now, order));
        if pending.2 == order {
            self.heard_first += 1;
        }
    }

    /// The organization due soonest, and when: of two due at once, the one
    /// heard first.
    fn next(&self) -> Option<(Uuid, Instant)> {
        self.pending
            .iter()
            .map(|(organization, (first, last, order))| {
                (*organization, (*last + QUIET).min(*first + MOST), *order)
            })
            .min_by_key(|(_, at, order)| (*at, *order))
            .map(|(organization, at, _)| (organization, at))
    }

    /// The next organization due a pass, waiting until one is. Pending
    /// forever where the listener has ended and nothing is pending.
    pub async fn due(&mut self) -> Uuid {
        loop {
            match self.next() {
                Some((organization, at)) if at <= Instant::now() => {
                    self.pending.remove(&organization);
                    return organization;
                }
                Some((_, at)) => tokio::select! {
                    heard = self.heard.recv() => match heard {
                        Some(organization) => self.heard(organization, Instant::now()),
                        None => sleep_until(at).await,
                    },
                    () = sleep_until(at) => {}
                },
                None => match self.heard.recv().await {
                    Some(organization) => self.heard(organization, Instant::now()),
                    None => std::future::pending::<()>().await,
                },
            }
        }
    }
}

/// How often a channel that could not be listened on is tried again.
const AGAIN: Duration = Duration::from_secs(30);

/// Listens on `organization`'s episodes channel, and returns its name.
async fn listened(
    stores: &Stores,
    listener: &mut sqlx::postgres::PgListener,
    organization: Uuid,
) -> Option<String> {
    let store = stores.store(organization).await.ok()?;
    let channel = store.episodes_channel().await.ok()?;
    listener.listen(&channel).await.ok()?;
    Some(channel)
}

/// Listens on each organization's episodes channel as it is watched, and
/// sends the organization on each notification, until `Wakes` is dropped.
async fn listening(
    stores: Arc<Stores>,
    mut asked: mpsc::UnboundedReceiver<Uuid>,
    heard: mpsc::UnboundedSender<Uuid>,
) {
    let mut wait = Duration::from_secs(1);
    let mut listener = loop {
        if let Ok(listener) = sqlx::postgres::PgListener::connect_with(&stores.pool()).await {
            break listener;
        }
        if heard.is_closed() {
            return;
        }
        tokio::time::sleep(wait).await;
        wait = (wait * 2).min(Duration::from_secs(60));
    };
    let mut watched: HashSet<Uuid> = HashSet::new();
    let mut channels: HashMap<String, Uuid> = HashMap::new();
    // Organizations whose channel could not be listened on, left to the timer
    // until it can be.
    let mut failed: Vec<Uuid> = Vec::new();
    let mut again = tokio::time::interval(AGAIN);
    again.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        tokio::select! {
            organization = asked.recv() => {
                let Some(organization) = organization else { return };
                if !watched.insert(organization) {
                    continue;
                }
                match listened(&stores, &mut listener, organization).await {
                    Some(channel) => { channels.insert(channel, organization); }
                    None => failed.push(organization),
                }
            }
            _ = again.tick(), if !failed.is_empty() => {
                for organization in std::mem::take(&mut failed) {
                    match listened(&stores, &mut listener, organization).await {
                        Some(channel) => {
                            channels.insert(channel, organization);
                            // One recorded meanwhile was not heard.
                            if heard.send(organization).is_err() {
                                return;
                            }
                        }
                        None => failed.push(organization),
                    }
                }
            }
            note = listener.recv() => match note {
                Ok(note) => {
                    if let Some(organization) = channels.get(note.channel()) {
                        if heard.send(*organization).is_err() {
                            return;
                        }
                    }
                }
                Err(_) => tokio::time::sleep(Duration::from_secs(1)).await,
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use tokio::{sync::mpsc, time::Instant};
    use uuid::Uuid;

    use super::{Wakes, MOST, QUIET};

    fn wakes() -> (Wakes, mpsc::UnboundedSender<Uuid>) {
        let (watch, _) = mpsc::unbounded_channel();
        let (heard, rx) = mpsc::unbounded_channel();
        (
            Wakes {
                watch,
                heard: rx,
                pending: std::collections::HashMap::new(),
                heard_first: 0,
            },
            heard,
        )
    }

    #[tokio::test(start_paused = true)]
    async fn an_organization_is_due_a_second_after_its_last_episode() {
        let (mut wakes, heard) = wakes();
        let organization = Uuid::now_v7();
        let start = Instant::now();
        heard.send(organization).unwrap();
        assert_eq!(wakes.due().await, organization);
        assert_eq!(Instant::now() - start, QUIET);
    }

    #[tokio::test(start_paused = true)]
    async fn a_steady_trickle_waits_no_more_than_five_seconds() {
        let (mut wakes, heard) = wakes();
        let organization = Uuid::now_v7();
        let start = Instant::now();
        let sending = tokio::spawn(async move {
            for _ in 0..20 {
                let _ = heard.send(organization);
                tokio::time::sleep(Duration::from_millis(500)).await;
            }
        });
        assert_eq!(wakes.due().await, organization);
        assert_eq!(Instant::now() - start, MOST);
        sending.abort();
    }

    #[tokio::test(start_paused = true)]
    async fn the_organization_heard_first_is_due_first() {
        let (mut wakes, heard) = wakes();
        let (first, second) = (Uuid::now_v7(), Uuid::now_v7());
        // Heard while the worker waits, a moment apart.
        let sending = tokio::spawn(async move {
            heard.send(first).unwrap();
            tokio::time::sleep(Duration::from_millis(300)).await;
            heard.send(second).unwrap();
            heard
        });
        assert_eq!(wakes.due().await, first);
        assert_eq!(wakes.due().await, second);
        drop(sending.await);
    }

    #[tokio::test(start_paused = true)]
    async fn of_two_heard_at_once_the_one_heard_first_is_due_first() {
        let (mut wakes, heard) = wakes();
        let ids: Vec<Uuid> = (0..8).map(|_| Uuid::now_v7()).collect();
        for id in &ids {
            heard.send(*id).unwrap();
        }
        for id in &ids {
            assert_eq!(wakes.due().await, *id);
        }
    }
}
