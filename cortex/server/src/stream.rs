//! The change stream: `GET /v1/{organization}/changes`, as Server-Sent
//! Events.
//!
//! **One connection listens for every organization.** Each write to a shared
//! store notifies its schema's own channel at commit; the service listens on
//! the channel of each organization a stream is open for, and wakes that
//! organization's streams, which read the log from where they are. A stream
//! also reads the log every [`KEEPALIVE`] whether or not it was woken, so a
//! notification lost while the listening connection reconnects delays a
//! change, and never drops it.
//!
//! **A stream ends** when its token runs out, or when the authorizer, asked
//! again at least every minute, says its person is no longer a member. The
//! client opens another with a new token, from the last event it had.

use std::{
    collections::{HashMap, VecDeque},
    convert::Infallible,
    sync::{Arc, Mutex, Weak},
    time::Duration,
};

use chrono::Utc;
use fusion_cortex_engram::store::{Change, Postgres};
use futures_util::stream;
use http_body_util::{BodyExt, StreamBody};
use hyper::{
    body::{Bytes, Frame},
    header::{HeaderValue, CACHE_CONTROL, CONTENT_TYPE},
    Response, StatusCode,
};
use serde_json::json;
use tokio::sync::{mpsc, watch};
use uuid::Uuid;

use crate::{http::Body, tokens::Caller, Authorizer, SCHEMA};

/// How long a quiet stream waits before it sends a comment, so proxies keep
/// it open, and reads the log anyway.
pub const KEEPALIVE: Duration = Duration::from_secs(15);

/// The most changes one read of the log takes.
const BATCH: usize = 100;

/// The one connection that listens, and the streams it wakes.
pub(crate) struct Notifier {
    listen: mpsc::UnboundedSender<String>,
    wakes: Mutex<HashMap<String, watch::Sender<u64>>>,
    /// How many times a schema was heard dropped, or notifications may have
    /// been lost: a channel's name learned before is read again after.
    unsure: std::sync::atomic::AtomicU64,
    /// The channels the listening connection has confirmed it listens on.
    listening: Mutex<std::collections::HashSet<String>>,
}

impl Notifier {
    /// Starts listening on `pool`'s connection, in a task of its own.
    pub(crate) fn start(pool: sqlx::PgPool) -> Arc<Self> {
        let (listen, asked) = mpsc::unbounded_channel();
        let notifier = Arc::new(Self {
            listen,
            wakes: Mutex::new(HashMap::new()),
            unsure: std::sync::atomic::AtomicU64::new(0),
            listening: Mutex::new(std::collections::HashSet::new()),
        });
        tokio::spawn(listening(pool, asked, Arc::downgrade(&notifier)));
        notifier
    }

    /// A receiver woken whenever `channel` is notified, listening on it
    /// first where nothing does yet.
    pub(crate) fn subscribe(&self, channel: &str) -> watch::Receiver<u64> {
        let mut wakes = self
            .wakes
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(sender) = wakes.get(channel) {
            return sender.subscribe();
        }
        let (sender, receiver) = watch::channel(0);
        wakes.insert(channel.to_owned(), sender);
        // The task listens; a task that has ended leaves the streams to read
        // the log on their own every KEEPALIVE.
        let _ = self.listen.send(channel.to_owned());
        receiver
    }

    /// Whether the listening connection has confirmed it listens on
    /// `channel`, so a change there is heard.
    pub(crate) fn listening(&self, channel: &str) -> bool {
        self.listening
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .contains(channel)
    }

    fn listened(&self, channel: String) {
        self.listening
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .insert(channel);
    }

    /// How many times a schema was heard dropped or notifications may have
    /// been lost, since this notifier started.
    pub(crate) fn unsure(&self) -> u64 {
        self.unsure.load(std::sync::atomic::Ordering::SeqCst)
    }

    /// Wakes every channel, and counts a time a channel's name may have
    /// changed: after notifications may have been lost, or a schema was
    /// dropped.
    fn wake_all(&self) {
        self.unsure
            .fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let wakes = self
            .wakes
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        for sender in wakes.values() {
            sender.send_modify(|count| *count = count.wrapping_add(1));
        }
    }

    fn wake(&self, channel: &str) {
        let wakes = self
            .wakes
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(sender) = wakes.get(channel) {
            sender.send_modify(|count| *count = count.wrapping_add(1));
        }
    }
}

/// Listens on each channel asked for, and wakes its streams on each
/// notification, until the notifier is dropped.
async fn listening(
    pool: sqlx::PgPool,
    mut asked: mpsc::UnboundedReceiver<String>,
    notifier: Weak<Notifier>,
) {
    // Until the database answers, streams read the log every KEEPALIVE.
    let mut wait = Duration::from_secs(1);
    let mut listener = loop {
        if let Ok(listener) = sqlx::postgres::PgListener::connect_with(&pool).await {
            break listener;
        }
        if notifier.strong_count() == 0 {
            return;
        }
        tokio::time::sleep(wait).await;
        wait = (wait * 2).min(Duration::from_secs(60));
    };
    loop {
        tokio::select! {
            channel = asked.recv() => {
                let Some(channel) = channel else { return };
                let listened = listener.listen(&channel).await;
                if listened.is_err() && !reconnected(&mut listener, &notifier).await {
                    return;
                }
                let Some(notifier) = notifier.upgrade() else { return };
                // Listening may reconnect without saying so, losing what was
                // notified meanwhile: every kept answer ends. A channel that
                // cannot be listened on is read every KEEPALIVE, and never
                // confirmed, so nothing is kept under it.
                notifier.wake_all();
                if listened.is_ok() {
                    notifier.listened(channel);
                }
            }
            note = listener.try_recv() => {
                let weak = notifier.clone();
                let Some(notifier) = notifier.upgrade() else { return };
                match note {
                    Ok(Some(note)) if note.payload() == crate::stores::DROPPED => {
                        notifier.wake_all();
                    }
                    Ok(Some(note)) => notifier.wake(note.channel()),
                    // The connection was lost and made again, and what was
                    // notified while it was gone went with it: every kept
                    // answer ends.
                    Ok(None) => notifier.wake_all(),
                    Err(_) => {
                        notifier.wake_all();
                        drop(notifier);
                        if !reconnected(&mut listener, &weak).await {
                            return;
                        }
                    }
                }
            }
        }
    }
}

/// Makes the listening connection again after an error, and only then ends
/// every kept answer: after a failed reconnect, the next use of `listener`
/// would reconnect without saying so, and what was notified until then
/// would be lost with nothing ending the answers read meanwhile. Waits a
/// second between tries, longer after each up to a minute; false once the
/// notifier is gone.
async fn reconnected(listener: &mut sqlx::postgres::PgListener, notifier: &Weak<Notifier>) -> bool {
    let mut wait = Duration::from_secs(1);
    loop {
        tokio::time::sleep(wait).await;
        if notifier.strong_count() == 0 {
            return false;
        }
        // A query reconnects the listener where it must, and listens on
        // every channel again.
        if sqlx::query("SELECT 1")
            .execute(&mut *listener)
            .await
            .is_ok()
        {
            if let Some(notifier) = notifier.upgrade() {
                notifier.wake_all();
            }
            return true;
        }
        wait = (wait * 2).min(Duration::from_secs(60));
    }
}

/// `change` as one event: its `seq` as the id a client resumes from.
fn event(change: &Change) -> Bytes {
    let data = json!({
        "schema": SCHEMA,
        "seq": change.seq,
        "at": change.at,
        "kind": change.kind,
        "fact": change.fact.map(|id| id.0),
        "episode": change.episode.map(|id| id.0),
        "author": change.author,
        "summary": change.summary,
        "scope": change.scope,
        "trust": change.trust,
        "state": change.state,
    });
    Bytes::from(format!(
        "id: {}\nevent: change\ndata: {data}\n\n",
        change.seq
    ))
}

fn closing(why: &str) -> Bytes {
    Bytes::from(format!(
        "event: closed\ndata: {}\n\n",
        json!({ "schema": SCHEMA, "why": why })
    ))
}

/// What a stream holds between the events it sends.
struct Following {
    store: Postgres,
    authorizer: Arc<dyn Authorizer>,
    account: String,
    organization: Uuid,
    expires_at: chrono::DateTime<Utc>,
    after: i64,
    wake: watch::Receiver<u64>,
    recheck: Duration,
    checked: tokio::time::Instant,
    ready: VecDeque<Bytes>,
    ended: bool,
}

impl Following {
    /// The next bytes to send, or `None` once the stream has ended.
    async fn next(&mut self) -> Option<Bytes> {
        loop {
            if let Some(ready) = self.ready.pop_front() {
                return Some(ready);
            }
            if self.ended {
                return None;
            }
            if Utc::now() >= self.expires_at {
                self.ended = true;
                return Some(closing("expired"));
            }
            if self.checked.elapsed() >= self.recheck {
                self.checked = tokio::time::Instant::now();
                if self
                    .authorizer
                    .still(&self.account, self.organization)
                    .await
                    .is_err()
                {
                    self.ended = true;
                    return Some(closing("removed"));
                }
            }
            match self.store.changes(self.after, BATCH).await {
                Ok(changes) if !changes.is_empty() => {
                    for change in &changes {
                        self.after = change.seq;
                        self.ready.push_back(event(change));
                    }
                    continue;
                }
                Ok(_) => {}
                Err(_) => {
                    self.ended = true;
                    return Some(closing("unavailable"));
                }
            }
            let wait = KEEPALIVE.min(self.recheck);
            tokio::select! {
                woken = self.wake.changed() => {
                    if woken.is_err() {
                        tokio::time::sleep(wait).await;
                    }
                }
                () = tokio::time::sleep(wait) => {
                    return Some(Bytes::from_static(b": keepalive\n\n"));
                }
            }
        }
    }
}

/// The stream of `store`'s changes after `after`, for `caller`, woken by
/// `wake`, asking `authorizer` again every `recheck`.
pub(crate) fn follow(
    store: Postgres,
    authorizer: Arc<dyn Authorizer>,
    caller: &Caller,
    after: i64,
    wake: watch::Receiver<u64>,
    recheck: Duration,
) -> Response<Body> {
    let following = Following {
        store,
        authorizer,
        account: caller.account.clone(),
        organization: caller.organization,
        expires_at: caller.expires_at,
        after,
        wake,
        recheck,
        checked: tokio::time::Instant::now(),
        ready: VecDeque::new(),
        ended: false,
    };
    let frames = stream::unfold(following, |mut following| async move {
        let bytes = following.next().await?;
        Some((Ok::<_, Infallible>(Frame::data(bytes)), following))
    });
    let mut response = Response::new(StreamBody::new(frames).boxed_unsync());
    *response.status_mut() = StatusCode::OK;
    let headers = response.headers_mut();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("text/event-stream"));
    headers.insert(CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    headers.insert("cortex-schema", HeaderValue::from(SCHEMA));
    response
}
