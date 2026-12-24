//! Reads kept in memory: the answer to a read every member of an
//! organization is given alike, kept until the organization next changes.
//!
//! **A Memory page's reads cost database round trips, not work.** The
//! service runs about 27 ms from its database, so the map's graph pays about
//! 13 round trips and a page of facts about 10, and no region sits nearer.
//! A kept answer pays none.
//!
//! **A change ends what is kept.** Each write to an organization's store
//! notifies its channel at commit, and the one listening connection the
//! change stream uses counts the notifications. An answer is kept with the
//! count it was read under, read before the answer is, so a change that
//! lands during the read ends it too. A write this service answers ends
//! the organization's kept answers at once, before its own notification
//! arrives, and any read begun before it keeps nothing, so a page that
//! writes and then reads sees its write. Dropping an organization's schema
//! and relabeling a deleted account notify the channel too.
//!
//! **What is kept is bounded:** at most [`MOST`] answers and [`BYTES`]
//! together, the oldest going first, and no answer over [`LARGEST`]. One
//! organization keeps at most [`EACH`] of them, so a member paging through
//! many facts ends that organization's answers and no other's.
//!
//! **An organization's change channel is kept [`CHANNEL_FRESH`]**, since
//! reading it costs a transaction. Its name holds the schema's oid, which
//! changes only when the schema is dropped and made again; a drop notifies
//! the old channel with `stores::DROPPED`, and every name kept is read
//! again after that, or after the listener may have lost a notification,
//! so a schema made again is never followed on the old name.
//!
//! **Nothing is read from memory or kept while the listener has not heard
//! its own heartbeat lately** (`stream::LATE`): a listening connection that
//! died with no word from either end would hear no change, so a dead one is
//! found within seconds and made again.
//!
//! **A change refreshes what was kept.** After an organization's change is
//! heard, one task for that organization waits [`SETTLE`], so a burst is
//! read once, then reads again the answers asked for within [`RECENT`], at
//! most [`REFRESH_MOST`]. Until it has, a reader finds nothing kept and
//! reads afresh: a refresh only puts back what a change ended, and never
//! serves what was there before. Where the channel's name may have changed,
//! the task lets the organization go before it reads, and the first answer
//! kept, or found kept by a reader meanwhile, starts another on the channel
//! as it is now.
//!
//! **Nothing is kept longer than [`FRESH`]**, so a notification lost while
//! the listening connection reconnects, or one sent before this instance
//! listened, delays a change by at most that long. Only answers that hold
//! nothing of the caller's own are kept (the routes `Route::kept` names),
//! and still each is kept for one caller alone: keyed by the organization,
//! the token's kind, the caller's role and account, and the path and query.

use std::{
    collections::{HashMap, HashSet},
    sync::Mutex,
    time::{Duration, Instant},
};

use hyper::{body::Bytes, HeaderMap, StatusCode, Uri};
use tokio::sync::watch;
use uuid::Uuid;

/// The longest an answer is kept.
pub const FRESH: Duration = Duration::from_secs(15);

/// The most answers kept at once; the oldest go first.
pub const MOST: usize = 256;

/// The most of those one organization keeps.
pub const EACH: usize = 16;

/// The most bytes all kept answers hold together; the oldest go first.
pub const BYTES: usize = 32 * 1024 * 1024;

/// The largest answer kept: a larger one, such as a whole graph near
/// `GRAPH_MOST`, is sent and not kept.
pub const LARGEST: usize = 8 * 1024 * 1024;

/// One kept answer, and the change count it was read under.
struct Answer {
    wake: watch::Receiver<u64>,
    seen: u64,
    unsure: u64,
    at: Instant,
    status: StatusCode,
    headers: HeaderMap,
    body: Bytes,
}

/// A kept answer, as it is sent again.
pub(crate) struct Kept {
    pub status: StatusCode,
    pub headers: HeaderMap,
    pub body: Bytes,
}

/// What an answer's changes are followed on: the wake of the channel it was
/// read under, and the listener's count of doubts as that read began.
pub(crate) type Follow = (watch::Receiver<u64>, u64);

/// The answers kept, and each organization's count of writes.
#[derive(Default)]
pub(crate) struct Answers {
    /// The answers, by organization and key.
    held: Mutex<HashMap<(Uuid, String), Answer>>,
    /// Each organization's count of writes this service answered, so a read
    /// that began before one keeps nothing.
    generations: Mutex<HashMap<Uuid, u64>>,
    /// Each organization's change channel, and when it was read: it names
    /// the schema's oid, which changes only when the schema is made again,
    /// so it is read again after [`CHANNEL_FRESH`] and kept no longer.
    channels: Mutex<HashMap<Uuid, (String, Instant, u64)>>,
    /// How to read each kept answer again, kept past its answer's end so a
    /// change can refresh it.
    recipes: Mutex<HashMap<(Uuid, String), Recipe>>,
    /// The organizations a refresh task follows now: one each.
    refreshing: Mutex<HashSet<Uuid>>,
}

/// How long after a change a refresh waits, so a burst of changes is read
/// again once.
pub const SETTLE: Duration = Duration::from_millis(250);

/// How long after its last reader an answer is still read again on a
/// change: an answer nobody asks for is left to go.
pub const RECENT: Duration = Duration::from_secs(60);

/// The most answers of one organization read again on a change, the most
/// recently asked for first.
pub const REFRESH_MOST: usize = 8;

/// What it takes to read a kept answer again: the route, who asked, and
/// what they asked, and when it was last asked for.
#[derive(Clone, Debug)]
pub(crate) struct Recipe {
    pub route: crate::routes::Route,
    pub caller: crate::tokens::Caller,
    pub uri: Uri,
    pub asked_at: Instant,
}

/// The longest an organization's change channel is kept before it is read
/// again, so a schema dropped and made again is followed within it.
pub const CHANNEL_FRESH: Duration = Duration::from_secs(60);

/// What a read was begun under: the change channel's count, and the
/// organization's count of writes this service answered.
pub(crate) struct Under {
    pub wake: watch::Receiver<u64>,
    pub seen: u64,
    pub generation: u64,
    /// The listener's count of drops heard and notifications maybe lost,
    /// as the read began: an answer read across one is not kept.
    pub unsure: u64,
    /// Whether the listening connection had confirmed it listens on the
    /// channel: an answer read before is not kept, since a change during
    /// the read may have gone unheard.
    pub listening: bool,
}

impl Answers {
    /// The answer kept for `organization` at `key`, while no change has
    /// landed since it was read and it is younger than [`FRESH`], and what
    /// its changes are followed on.
    pub(crate) fn get(&self, organization: Uuid, key: &str, asked: bool) -> Option<(Kept, Follow)> {
        let mut answers = self
            .held
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let wanted = (organization, key.to_owned());
        let answer = answers.get(&wanted)?;
        if answer.at.elapsed() < FRESH && *answer.wake.borrow() == answer.seen {
            // Only a reader's ask keeps an answer recent; a refresh's never.
            if asked {
                if let Some(recipe) = self
                    .recipes
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner)
                    .get_mut(&wanted)
                {
                    recipe.asked_at = Instant::now();
                }
            }
            return Some((
                Kept {
                    status: answer.status,
                    headers: answer.headers.clone(),
                    body: answer.body.clone(),
                },
                (answer.wake.clone(), answer.unsure),
            ));
        }
        answers.remove(&wanted);
        None
    }

    /// Keeps `answer` for `organization` at `key`, read `under` a change
    /// count; nothing where a write this service answered came since, where
    /// the channel was not yet listened on, or where the listener's count
    /// `unsure` moved during the read.
    pub(crate) fn keep(
        &self,
        organization: Uuid,
        key: &str,
        under: Under,
        answer: Kept,
        unsure: u64,
    ) {
        if answer.body.len() > LARGEST || !under.listening || under.unsure != unsure {
            return;
        }
        let mut answers = self
            .held
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        // Checked under the lock `forget` takes to end the answers, after it
        // raises the count: a write that comes after this check finds the
        // answer and ends it, and one that came before is seen here. Checked
        // before the lock, a write could do both in between, and the answer
        // from before it would be kept.
        if self.generation(organization) != under.generation {
            return;
        }
        let Under { wake, seen, .. } = under;
        let wanted = (organization, key.to_owned());
        answers.remove(&wanted);
        while answers
            .keys()
            .filter(|(kept, _)| *kept == organization)
            .count()
            >= EACH
        {
            let oldest = answers
                .iter()
                .filter(|((kept, _), _)| *kept == organization)
                .min_by_key(|(_, answer)| answer.at)
                .map(|(key, _)| key.clone());
            match oldest {
                Some(oldest) => answers.remove(&oldest),
                None => break,
            };
        }
        let mut held: usize = answers.values().map(|kept| kept.body.len()).sum();
        while !answers.is_empty() && (answers.len() >= MOST || held + answer.body.len() > BYTES) {
            let Some(oldest) = answers
                .iter()
                .min_by_key(|(_, answer)| answer.at)
                .map(|(key, _)| key.clone())
            else {
                break;
            };
            if let Some(gone) = answers.remove(&oldest) {
                held -= gone.body.len();
            }
        }
        answers.insert(
            wanted,
            Answer {
                wake,
                seen,
                unsure,
                at: Instant::now(),
                status: answer.status,
                headers: answer.headers,
                body: answer.body,
            },
        );
    }

    /// Ends every answer kept for `organization`, after a write to it, and
    /// any read begun before it.
    pub(crate) fn forget(&self, organization: Uuid) {
        // The count goes up before the answers go, so a read that finishes
        // in between keeps nothing.
        *self
            .generations
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .entry(organization)
            .or_default() += 1;
        self.held
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .retain(|(kept, _), _| *kept != organization);
    }

    /// How many answers are kept for `organization` that no change has ended.
    pub(crate) fn count(&self, organization: Uuid) -> usize {
        self.held
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .iter()
            .filter(|((kept, _), answer)| {
                *kept == organization && *answer.wake.borrow() == answer.seen
            })
            .count()
    }

    /// Notes how to read the answer for `organization` at `key` again.
    /// At most [`MOST`] are noted, the least recently asked for going
    /// first.
    pub(crate) fn noted(&self, organization: Uuid, key: &str, recipe: Recipe) {
        let mut recipes = self
            .recipes
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        recipes.insert((organization, key.to_owned()), recipe);
        if recipes
            .keys()
            .filter(|(kept, _)| *kept == organization)
            .count()
            > EACH
        {
            let oldest = recipes
                .iter()
                .filter(|((kept, _), _)| *kept == organization)
                .min_by_key(|(_, recipe)| recipe.asked_at)
                .map(|(key, _)| key.clone());
            if let Some(oldest) = oldest {
                recipes.remove(&oldest);
            }
        }
        while recipes.len() > MOST {
            let Some(oldest) = recipes
                .iter()
                .min_by_key(|(_, recipe)| recipe.asked_at)
                .map(|(key, _)| key.clone())
            else {
                break;
            };
            recipes.remove(&oldest);
        }
    }

    /// The answers of `organization` asked for within [`RECENT`], at most
    /// [`REFRESH_MOST`], the most recently asked for first, with their keys;
    /// older ones are let go.
    pub(crate) fn recipes(&self, organization: Uuid) -> Vec<(String, Recipe)> {
        let mut recipes = self
            .recipes
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        // Nobody asked lately, or the token that asked has run out.
        let now = chrono::Utc::now();
        recipes.retain(|_, recipe| {
            recipe.asked_at.elapsed() < RECENT && recipe.caller.expires_at > now
        });
        let mut found: Vec<(String, Recipe)> = recipes
            .iter()
            .filter(|((kept, _), _)| *kept == organization)
            .map(|((_, key), recipe)| (key.clone(), recipe.clone()))
            .collect();
        found.sort_by_key(|(_, recipe)| std::cmp::Reverse(recipe.asked_at));
        found.truncate(REFRESH_MOST);
        found
    }

    /// Notes a refresh task following `organization`, and whether none
    /// did before.
    pub(crate) fn follow(&self, organization: Uuid) -> bool {
        self.refreshing
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .insert(organization)
    }

    /// Lets `organization` go where nothing of it was asked for lately,
    /// and says whether it did. It checks and lets go in one step, under
    /// the lock [`Answers::follow`] takes, so an answer kept as the task
    /// leaves is followed by it or by a new one, never by none.
    pub(crate) fn leave_if_idle(&self, organization: Uuid) -> bool {
        let mut refreshing = self
            .refreshing
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if !self.recipes(organization).is_empty() {
            return false;
        }
        refreshing.remove(&organization);
        true
    }

    /// Notes that no refresh task follows `organization` now.
    pub(crate) fn unfollow(&self, organization: Uuid) {
        self.refreshing
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .remove(&organization);
    }

    /// `organization`'s change channel, where it was read within
    /// [`CHANNEL_FRESH`] and no schema has been heard dropped, nor any
    /// notification lost, since: `unsure` is the listener's count of those.
    pub(crate) fn channel(&self, organization: Uuid, unsure: u64) -> Option<String> {
        self.channels
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .get(&organization)
            .filter(|(_, at, learned)| at.elapsed() < CHANNEL_FRESH && *learned == unsure)
            .map(|(channel, ..)| channel.clone())
    }

    /// Notes `organization`'s change channel, as just read, with the
    /// listener's count `unsure` read before it.
    pub(crate) fn learned(&self, organization: Uuid, channel: String, unsure: u64) {
        self.channels
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .insert(organization, (channel, Instant::now(), unsure));
    }

    /// Lets go of `organization`'s channel, after its store failed and is
    /// opened again.
    pub(crate) fn forget_channel(&self, organization: Uuid) {
        self.channels
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .remove(&organization);
    }

    /// `organization`'s count of writes this service answered.
    pub(crate) fn generation(&self, organization: Uuid) -> u64 {
        self.generations
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .get(&organization)
            .copied()
            .unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kept_with(answers: &Answers, organization: Uuid, wake: &watch::Sender<u64>) {
        answers.keep(
            organization,
            "graph?most=1",
            Under {
                wake: wake.subscribe(),
                seen: *wake.borrow(),
                generation: answers.generation(organization),
                unsure: 0,
                listening: true,
            },
            Kept {
                status: StatusCode::OK,
                headers: HeaderMap::new(),
                body: Bytes::from_static(b"{}"),
            },
            0,
        );
    }

    #[test]
    fn a_change_or_a_write_ends_what_is_kept() {
        let answers = Answers::default();
        let (one, other) = (Uuid::now_v7(), Uuid::now_v7());
        let (wake, _) = watch::channel(0_u64);
        kept_with(&answers, one, &wake);
        kept_with(&answers, other, &wake);
        assert!(answers.get(one, "graph?most=1", true).is_some());
        assert!(
            answers.get(one, "graph?most=2", true).is_none(),
            "keyed by the query"
        );

        answers.forget(one);
        assert!(answers.get(one, "graph?most=1", true).is_none(), "a write");
        assert!(
            answers.get(other, "graph?most=1", true).is_some(),
            "another organization's stays"
        );

        wake.send_modify(|count| *count += 1);
        assert!(
            answers.get(other, "graph?most=1", true).is_none(),
            "a change"
        );
    }

    #[test]
    fn kept_answers_stay_within_their_bytes_and_a_huge_one_is_not_kept() {
        let answers = Answers::default();
        let (wake, _) = watch::channel(0_u64);
        let quarter = Bytes::from(vec![b' '; BYTES / 4]);
        let organizations: Vec<Uuid> = (0..6).map(|_| Uuid::now_v7()).collect();
        for organization in &organizations {
            answers.keep(
                *organization,
                "graph",
                Under {
                    wake: wake.subscribe(),
                    seen: 0,
                    generation: 0,
                    unsure: 0,
                    listening: true,
                },
                Kept {
                    status: StatusCode::OK,
                    headers: HeaderMap::new(),
                    body: quarter.clone(),
                },
                0,
            );
        }
        let held: usize = answers
            .held
            .lock()
            .unwrap()
            .values()
            .map(|kept| kept.body.len())
            .sum();
        assert!(held <= BYTES, "{held}");
        assert!(
            answers.get(organizations[0], "graph", true).is_none(),
            "the oldest went"
        );
        assert!(
            answers.get(organizations[5], "graph", true).is_some(),
            "the newest stays"
        );

        let huge = Uuid::now_v7();
        answers.keep(
            huge,
            "graph",
            Under {
                wake: wake.subscribe(),
                seen: 0,
                generation: 0,
                unsure: 0,
                listening: true,
            },
            Kept {
                status: StatusCode::OK,
                headers: HeaderMap::new(),
                body: Bytes::from(vec![b' '; LARGEST + 1]),
            },
            0,
        );
        assert!(answers.get(huge, "graph", true).is_none());
    }

    #[test]
    fn a_read_begun_before_a_write_keeps_nothing() {
        let answers = Answers::default();
        let organization = Uuid::now_v7();
        let (wake, _) = watch::channel(0_u64);
        let under = Under {
            wake: wake.subscribe(),
            seen: 0,
            generation: answers.generation(organization),
            unsure: 0,
            listening: true,
        };
        answers.forget(organization);
        answers.keep(
            organization,
            "facts",
            under,
            Kept {
                status: StatusCode::OK,
                headers: HeaderMap::new(),
                body: Bytes::from_static(b"{}"),
            },
            0,
        );
        assert!(answers.get(organization, "facts", true).is_none());
    }

    #[test]
    fn a_read_kept_as_a_write_ends_what_is_kept_is_gone_after_it() {
        use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};

        // Each round, a read begun before a write is kept on one thread
        // while the write ends what is kept on another: whichever comes
        // first, nothing from before the write is left. The two meet within
        // nanoseconds, so the threads spin to start together, each a little
        // later in some rounds than in others; a barrier wakes them too far
        // apart to meet.
        const ROUNDS: usize = 200_000;
        let until = |count: &AtomicUsize, round: usize| {
            let mut spun = 0_u32;
            while count.load(SeqCst) < round {
                spun = spun.wrapping_add(1);
                if spun.is_multiple_of(4096) {
                    std::thread::yield_now();
                } else {
                    std::hint::spin_loop();
                }
            }
        };
        let answers = Answers::default();
        let organization = Uuid::now_v7();
        let (wake, _) = watch::channel(0_u64);
        let (begun, ended) = (AtomicUsize::new(0), AtomicUsize::new(0));
        let stale = std::thread::scope(|threads| {
            threads.spawn(|| {
                for round in 1..=ROUNDS {
                    until(&begun, round);
                    for _ in 0..round % 64 {
                        std::hint::spin_loop();
                    }
                    answers.forget(organization);
                    ended.store(round, SeqCst);
                }
            });
            let mut stale = 0;
            for round in 1..=ROUNDS {
                let under = Under {
                    wake: wake.subscribe(),
                    seen: 0,
                    generation: answers.generation(organization),
                    unsure: 0,
                    listening: true,
                };
                let answer = Kept {
                    status: StatusCode::OK,
                    headers: HeaderMap::new(),
                    body: Bytes::from_static(b"{}"),
                };
                begun.store(round, SeqCst);
                for _ in 0..(round / 64) % 64 {
                    std::hint::spin_loop();
                }
                answers.keep(organization, "facts", under, answer, 0);
                until(&ended, round);
                stale += answers.count(organization);
            }
            stale
        });
        // Counted, and judged once both threads are done: a panic between
        // rounds would leave the other waiting.
        assert_eq!(stale, 0, "answers from before a write, kept after it");
    }

    #[test]
    fn a_channel_is_kept_until_its_store_fails() {
        let answers = Answers::default();
        let organization = Uuid::now_v7();
        assert_eq!(answers.channel(organization, 0), None);
        answers.learned(organization, "cortex_changes_1".to_owned(), 0);
        assert_eq!(
            answers.channel(organization, 0).as_deref(),
            Some("cortex_changes_1")
        );
        assert_eq!(
            answers.channel(organization, 1),
            None,
            "a schema was heard dropped since"
        );
        answers.forget_channel(organization);
        assert_eq!(answers.channel(organization, 0), None);
    }

    #[test]
    fn a_refresh_reads_again_only_what_was_asked_for_lately_and_at_most_some() {
        let answers = Answers::default();
        let organization = Uuid::now_v7();
        let caller = crate::tokens::Caller {
            kind: crate::tokens::Kind::View,
            organization,
            account: "alice".to_owned(),
            role: crate::authorize::Role::Member,
            signed_in_at: chrono::Utc::now(),
            issued_at: chrono::Utc::now(),
            expires_at: chrono::Utc::now() + chrono::Duration::hours(1),
            source: None,
        };
        for at in 0..=REFRESH_MOST {
            answers.noted(
                organization,
                &format!("facts?after={at}"),
                Recipe {
                    route: crate::routes::Route::Facts,
                    caller: caller.clone(),
                    uri: Uri::from_static("/v1/o/facts"),
                    asked_at: Instant::now(),
                },
            );
        }
        answers.noted(
            organization,
            "graph",
            Recipe {
                route: crate::routes::Route::Graph,
                caller,
                uri: Uri::from_static("/v1/o/graph"),
                asked_at: Instant::now()
                    .checked_sub(RECENT)
                    .unwrap_or_else(Instant::now),
            },
        );
        let found = answers.recipes(organization);
        assert_eq!(found.len(), REFRESH_MOST, "at most");
        assert!(
            found.iter().all(|(key, _)| key != "graph"),
            "nobody asked lately"
        );
        assert!(
            answers.recipes(Uuid::now_v7()).is_empty(),
            "one organization's"
        );
        assert!(answers.follow(organization));
        assert!(!answers.follow(organization), "one task each");
        answers.unfollow(organization);
        assert!(answers.follow(organization));
    }

    #[test]
    fn at_most_some_answers_are_kept() {
        let answers = Answers::default();
        let (wake, _) = watch::channel(0_u64);
        for _ in 0..=MOST {
            kept_with(&answers, Uuid::now_v7(), &wake);
        }
        assert_eq!(answers.held.lock().unwrap().len(), MOST);
    }

    #[test]
    fn one_organization_pages_out_its_own_answers_and_no_other_s() {
        let answers = Answers::default();
        let (wake, _) = watch::channel(0_u64);
        let (quiet, paging) = (Uuid::now_v7(), Uuid::now_v7());
        let keep = |organization, key: &str| {
            answers.keep(
                organization,
                key,
                Under {
                    wake: wake.subscribe(),
                    seen: 0,
                    generation: 0,
                    unsure: 0,
                    listening: true,
                },
                Kept {
                    status: StatusCode::OK,
                    headers: HeaderMap::new(),
                    body: Bytes::from_static(b"{}"),
                },
                0,
            );
        };
        keep(quiet, "graph");
        for page in 0..MOST {
            keep(paging, &format!("facts?after={page}"));
        }
        assert_eq!(answers.count(paging), EACH);
        assert!(answers.get(quiet, "graph", true).is_some());
    }
}
