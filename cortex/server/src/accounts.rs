//! What one account may use of a service everyone shares: how many change
//! streams it holds open, and how many questions it asks in a minute.
//!
//! **Counted here, in this process**, so a service of several instances lets
//! an account have as many times more.

use std::{
    collections::HashMap,
    sync::{Arc, Mutex, MutexGuard, PoisonError},
    time::{Duration, Instant},
};

use uuid::Uuid;

use crate::{routes::QUESTIONS, Refusal};

/// The most change streams one account holds open in an organization: a tab
/// or a client each.
pub const STREAMS: usize = 20;

/// The span [`QUESTIONS`] are counted over.
const MINUTE: Duration = Duration::from_secs(60);

type Who = (Uuid, String);

#[derive(Default)]
pub(crate) struct Accounts {
    streams: Arc<Mutex<HashMap<Who, usize>>>,
    /// Each account's questions in the minute that began then.
    questions: Mutex<HashMap<Who, (Instant, usize)>>,
}

/// An open stream's place, given back when it is dropped.
pub(crate) struct Open {
    streams: Arc<Mutex<HashMap<Who, usize>>>,
    who: Who,
}

impl Drop for Open {
    fn drop(&mut self) {
        let mut streams = locked(&self.streams);
        if let Some(open) = streams.get_mut(&self.who) {
            *open -= 1;
            if *open == 0 {
                streams.remove(&self.who);
            }
        }
    }
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Accounts {
    /// A place for one more stream of `account`'s in `organization`.
    ///
    /// # Errors
    ///
    /// `429 too_many` past [`STREAMS`].
    pub(crate) fn opens(&self, organization: Uuid, account: &str) -> Result<Open, Refusal> {
        let who = (organization, account.to_owned());
        let mut streams = locked(&self.streams);
        let open = streams.entry(who.clone()).or_default();
        if *open >= STREAMS {
            return Err(Refusal::new(
                429,
                "too_many",
                "You have too many change streams open. Close one and try again.",
            ));
        }
        *open += 1;
        drop(streams);
        Ok(Open {
            streams: Arc::clone(&self.streams),
            who,
        })
    }

    /// Counts a question of `account`'s in `organization`.
    ///
    /// # Errors
    ///
    /// `429 too_many` past [`QUESTIONS`] in a minute.
    pub(crate) fn asks(&self, organization: Uuid, account: &str) -> Result<(), Refusal> {
        self.asks_at(organization, account, Instant::now())
    }

    fn asks_at(&self, organization: Uuid, account: &str, now: Instant) -> Result<(), Refusal> {
        let mut questions = locked(&self.questions);
        // Nothing older than a minute is kept, so the map stays small.
        questions.retain(|_, (began, _)| now.saturating_duration_since(*began) < MINUTE);
        let (_, asked) = questions
            .entry((organization, account.to_owned()))
            .or_insert((now, 0));
        if *asked >= QUESTIONS {
            return Err(Refusal::new(
                429,
                "too_many",
                "You asked too many questions in a minute. Try again in a moment.",
            ));
        }
        *asked += 1;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_account_holds_so_many_streams_and_a_closed_one_makes_room() {
        let accounts = Accounts::default();
        let (acme, other) = (Uuid::now_v7(), Uuid::now_v7());
        let mut open: Vec<Open> = (0..STREAMS)
            .map(|_| accounts.opens(acme, "alice").unwrap())
            .collect();
        let refused = accounts.opens(acme, "alice").err().unwrap();
        assert_eq!((refused.status, refused.code), (429, "too_many"));
        assert!(accounts.opens(acme, "bob").is_ok(), "another person");
        assert!(accounts.opens(other, "alice").is_ok(), "elsewhere");
        open.pop();
        assert!(accounts.opens(acme, "alice").is_ok());
        drop(open);
        assert!(locked(&accounts.streams).is_empty(), "nothing is kept");
    }

    #[test]
    fn an_account_asks_so_many_questions_a_minute() {
        let accounts = Accounts::default();
        let (acme, start) = (Uuid::now_v7(), Instant::now());
        for _ in 0..QUESTIONS {
            accounts.asks_at(acme, "alice", start).unwrap();
        }
        assert_eq!(
            accounts.asks_at(acme, "alice", start).unwrap_err().status,
            429
        );
        assert!(accounts.asks_at(acme, "bob", start).is_ok());
        assert!(accounts.asks_at(acme, "alice", start + MINUTE).is_ok());
    }
}
