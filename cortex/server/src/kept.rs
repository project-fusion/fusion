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
//! arrives, so a page that writes and then reads sees its write.
//!
//! **Nothing is kept longer than [`FRESH`]**, so a notification lost while
//! the listening connection reconnects, or one sent before this instance
//! listened, delays a change by at most that long. Only answers that hold
//! nothing of the caller's own are kept (the routes `Route::kept` names),
//! and still each is kept for one caller alone: keyed by the organization,
//! the token's kind, the caller's role and account, and the path and query.

use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};

use hyper::{body::Bytes, HeaderMap, StatusCode};
use tokio::sync::watch;
use uuid::Uuid;

/// The longest an answer is kept.
pub const FRESH: Duration = Duration::from_secs(15);

/// The most answers kept at once; the oldest go first.
pub const MOST: usize = 64;

/// One kept answer, and the change count it was read under.
struct Answer {
    wake: watch::Receiver<u64>,
    seen: u64,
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

/// The answers kept, and each organization's change channel, which costs a
/// read to learn.
#[derive(Default)]
pub(crate) struct Answers {
    answers: Mutex<HashMap<(Uuid, String), Answer>>,
    channels: Mutex<HashMap<Uuid, String>>,
}

impl Answers {
    /// The answer kept for `organization` at `key`, while no change has
    /// landed since it was read and it is younger than [`FRESH`].
    pub(crate) fn get(&self, organization: Uuid, key: &str) -> Option<Kept> {
        let mut answers = self
            .answers
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let wanted = (organization, key.to_owned());
        let answer = answers.get(&wanted)?;
        if answer.at.elapsed() < FRESH && *answer.wake.borrow() == answer.seen {
            return Some(Kept {
                status: answer.status,
                headers: answer.headers.clone(),
                body: answer.body.clone(),
            });
        }
        answers.remove(&wanted);
        None
    }

    /// Keeps `answer` for `organization` at `key`, read under change count
    /// `seen` on `wake`.
    pub(crate) fn keep(
        &self,
        organization: Uuid,
        key: &str,
        (wake, seen): (watch::Receiver<u64>, u64),
        answer: Kept,
    ) {
        let mut answers = self
            .answers
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if answers.len() >= MOST {
            if let Some(oldest) = answers
                .iter()
                .min_by_key(|(_, answer)| answer.at)
                .map(|(key, _)| key.clone())
            {
                answers.remove(&oldest);
            }
        }
        answers.insert(
            (organization, key.to_owned()),
            Answer {
                wake,
                seen,
                at: Instant::now(),
                status: answer.status,
                headers: answer.headers,
                body: answer.body,
            },
        );
    }

    /// Ends every answer kept for `organization`, after a write to it.
    pub(crate) fn forget(&self, organization: Uuid) {
        self.answers
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .retain(|(kept, _), _| *kept != organization);
    }

    /// `organization`'s change channel, where it was learned before.
    pub(crate) fn channel(&self, organization: Uuid) -> Option<String> {
        self.channels
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .get(&organization)
            .cloned()
    }

    /// Notes `organization`'s change channel.
    pub(crate) fn learned(&self, organization: Uuid, channel: String) {
        self.channels
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .insert(organization, channel);
    }

    /// Lets go of what is kept for `organization`: its answers and its
    /// channel, after its store was opened again.
    pub(crate) fn drop_organization(&self, organization: Uuid) {
        self.forget(organization);
        self.channels
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .remove(&organization);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kept_with(answers: &Answers, organization: Uuid, wake: &watch::Sender<u64>) {
        answers.keep(
            organization,
            "graph?most=1",
            (wake.subscribe(), *wake.borrow()),
            Kept {
                status: StatusCode::OK,
                headers: HeaderMap::new(),
                body: Bytes::from_static(b"{}"),
            },
        );
    }

    #[test]
    fn a_change_or_a_write_ends_what_is_kept() {
        let answers = Answers::default();
        let (one, other) = (Uuid::now_v7(), Uuid::now_v7());
        let (wake, _) = watch::channel(0_u64);
        kept_with(&answers, one, &wake);
        kept_with(&answers, other, &wake);
        assert!(answers.get(one, "graph?most=1").is_some());
        assert!(
            answers.get(one, "graph?most=2").is_none(),
            "keyed by the query"
        );

        answers.forget(one);
        assert!(answers.get(one, "graph?most=1").is_none(), "a write");
        assert!(
            answers.get(other, "graph?most=1").is_some(),
            "another organization's stays"
        );

        wake.send_modify(|count| *count += 1);
        assert!(answers.get(other, "graph?most=1").is_none(), "a change");
    }

    #[test]
    fn at_most_some_answers_are_kept() {
        let answers = Answers::default();
        let (wake, _) = watch::channel(0_u64);
        for _ in 0..=MOST {
            kept_with(&answers, Uuid::now_v7(), &wake);
        }
        assert_eq!(answers.answers.lock().unwrap().len(), MOST);
    }
}
