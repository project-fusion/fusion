//! A model client that asks again where a provider was busy.
//!
//! **Only before the first word of an answer**, so nothing is printed or paid
//! for twice, and only for a provider elsewhere: a local one that refuses the
//! connection is not running, and waiting does not start it.

use std::time::Duration;

use async_trait::async_trait;
use fusion_cortex_core::{
    provider::{Events, Provider, Request},
    Error, Result,
};
use futures_util::{stream, StreamExt as _};

/// How many times a call is made again.
const AGAIN: u32 = 3;

/// The wait before the first of them, doubled for each after it, where the
/// provider names none.
const FIRST: Duration = Duration::from_secs(1);

/// The longest wait a provider may ask for. A call told to wait longer fails
/// at once, and says so.
const LONGEST: Duration = Duration::from_secs(60);

/// `provider`, asked again up to [`AGAIN`] times where it was busy.
pub struct Patient {
    provider: Box<dyn Provider>,
}

impl Patient {
    pub fn new(provider: Box<dyn Provider>) -> Self {
        Self { provider }
    }
}

/// How long to wait before the try after `tries` failed, or `None` where
/// `error` is the answer.
fn wait(error: &Error, tries: u32) -> Option<Duration> {
    if tries > AGAIN || !error.is_retryable() || error.is_interrupted() {
        return None;
    }
    let asked = match error {
        Error::Status { retry_after, .. } => *retry_after,
        _ => None,
    };
    let wait = asked.unwrap_or(FIRST * 2_u32.pow(tries - 1));
    (wait <= LONGEST).then_some(wait)
}

/// The stream `provider` begins for `request`, with its first event read, so
/// an error in place of one can still be tried again.
async fn begun(provider: &dyn Provider, request: &Request) -> Result<Events> {
    let mut events = provider.stream(request).await?;
    match events.next().await {
        Some(Err(error)) => Err(error),
        first => Ok(Box::pin(stream::iter(first).chain(events))),
    }
}

#[async_trait]
impl Provider for Patient {
    fn id(&self) -> &str {
        self.provider.id()
    }

    fn is_local(&self) -> bool {
        self.provider.is_local()
    }

    async fn stream(&self, request: &Request) -> Result<Events> {
        if self.is_local() {
            return self.provider.stream(request).await;
        }
        let mut tries = 1;
        loop {
            let error = match begun(self.provider.as_ref(), request).await {
                Ok(events) => return Ok(events),
                Err(error) => error,
            };
            let Some(wait) = wait(&error, tries) else {
                return Err(error);
            };
            eprintln!(
                "{} is busy. Trying again in {} seconds.",
                crate::render::line(self.id()),
                wait.as_secs().max(1)
            );
            tokio::time::sleep(wait).await;
            tries += 1;
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    };

    use fusion_cortex_core::provider::MockProvider;

    use super::*;

    /// A provider elsewhere that is busy for its `first` calls.
    struct Busy {
        first: usize,
        calls: Arc<AtomicUsize>,
        status: u16,
    }

    #[async_trait]
    impl Provider for Busy {
        fn id(&self) -> &'static str {
            "far/busy"
        }

        fn is_local(&self) -> bool {
            false
        }

        async fn stream(&self, request: &Request) -> Result<Events> {
            if self.calls.fetch_add(1, Ordering::SeqCst) < self.first {
                return Err(status(self.status, Some(Duration::ZERO)));
            }
            MockProvider {
                reply: "hello".into(),
            }
            .stream(request)
            .await
        }
    }

    fn status(status: u16, retry_after: Option<Duration>) -> Error {
        Error::Status {
            message: String::new(),
            retry_after,
            status,
        }
    }

    async fn asked(busy: usize, status: u16) -> (Result<String>, usize) {
        let calls = Arc::new(AtomicUsize::new(0));
        let patient = Patient::new(Box::new(Busy {
            first: busy,
            calls: Arc::clone(&calls),
            status,
        }));
        let answer = patient
            .complete(&Request::default())
            .await
            .map(|response| response.joined());
        (answer, calls.load(Ordering::SeqCst))
    }

    #[tokio::test]
    async fn a_busy_provider_is_asked_again_and_a_refusal_is_final() {
        let (answer, calls) = asked(2, 429).await;
        assert_eq!((answer.unwrap().as_str(), calls), ("hello", 3));
        let (answer, calls) = asked(9, 529).await;
        assert!(answer.is_err());
        assert_eq!(calls, 4, "one call and three more");
        let (answer, calls) = asked(1, 401).await;
        assert!(answer.is_err());
        assert_eq!(calls, 1);
    }

    #[test]
    fn a_wait_is_the_provider_s_own_unless_it_is_too_long() {
        assert_eq!(wait(&status(429, None), 1), Some(FIRST));
        assert_eq!(wait(&status(429, None), 3), Some(FIRST * 4));
        let named = Some(Duration::from_secs(7));
        assert_eq!(wait(&status(429, named), 1), named);
        assert_eq!(wait(&status(429, Some(LONGEST * 2)), 1), None);
        let cut = Error::Interrupted(Box::new(Error::Transport("reset".into())));
        assert_eq!(wait(&cut, 1), None, "words already came");
    }
}
