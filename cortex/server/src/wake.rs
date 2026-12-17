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
    /// Each organization waiting to be due: when it was first heard and
    /// when last.
    pending: HashMap<Uuid, (Instant, Instant)>,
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
        }
    }

    /// Watches `organization`'s recorded episodes, where nothing does yet.
    pub fn watch(&self, organization: Uuid) {
        // A listener that has ended leaves the worker to its timer.
        let _ = self.watch.send(organization);
    }

    /// Records that `organization` was heard at `now`.
    fn heard(&mut self, organization: Uuid, now: Instant) {
        self.pending
            .entry(organization)
            .and_modify(|(_, last)| *last = now)
            .or_insert((now, now));
    }

    /// The organization due soonest, and when.
    fn next(&self) -> Option<(Uuid, Instant)> {
        self.pending
            .iter()
            .map(|(organization, (first, last))| {
                (*organization, (*last + QUIET).min(*first + MOST))
            })
            .min_by_key(|(_, at)| *at)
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
    loop {
        tokio::select! {
            organization = asked.recv() => {
                let Some(organization) = organization else { return };
                if !watched.insert(organization) {
                    continue;
                }
                // An organization whose channel cannot be read is left to the timer.
                let Ok(store) = stores.store(organization).await else { continue };
                let Ok(channel) = store.episodes_channel().await else { continue };
                if listener.listen(&channel).await.is_ok() {
                    channels.insert(channel, organization);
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
        heard.send(first).unwrap();
        tokio::time::sleep(Duration::from_millis(300)).await;
        heard.send(second).unwrap();
        assert_eq!(wakes.due().await, first);
        assert_eq!(wakes.due().await, second);
    }
}
