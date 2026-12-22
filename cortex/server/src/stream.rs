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
    time::{Duration, Instant},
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

/// How often the listener sends itself a heartbeat through the database.
pub const BEAT: Duration = Duration::from_secs(1);

/// How long a heartbeat may take to come back before the listening
/// connection counts as dead: a connection that dies with no word from
/// either end loses every notification, and nothing else would tell.
pub const LATE: Duration = Duration::from_secs(3);

/// The listener's heartbeats: when one was sent and not yet heard, and when
/// one was last heard.
#[derive(Debug, Default)]
pub(crate) struct Beats {
    sent: Option<Instant>,
    heard: Option<Instant>,
}

/// What the listener does at a tick of its heartbeat.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Tick {
    /// Send a heartbeat.
    Send,
    /// Wait: one is on its way.
    Wait,
    /// The last one is [`LATE`]: the connection is dead.
    Lost,
}

impl Beats {
    /// What to do at `now`.
    pub(crate) fn tick(&self, now: Instant) -> Tick {
        match self.sent {
            Some(sent) if now.saturating_duration_since(sent) >= LATE => Tick::Lost,
            Some(_) => Tick::Wait,
            None => Tick::Send,
        }
    }

    /// A heartbeat was sent, its notification committed, at `now`: its
    /// lateness counts from here, so a slow send is no dead connection.
    pub(crate) fn sent(&mut self, now: Instant) {
        self.sent = Some(now);
    }

    /// A heartbeat came back at `now`.
    pub(crate) fn heard(&mut self, now: Instant) {
        self.sent = None;
        self.heard = Some(now);
    }

    /// The connection was made again: no heartbeat is on its way, and none
    /// counts as heard until the next comes back.
    pub(crate) fn restarted(&mut self) {
        self.sent = None;
        self.heard = None;
    }

    /// Whether a heartbeat came back within [`LATE`] of `now`, so the
    /// connection was hearing notifications then.
    pub(crate) fn healthy(&self, now: Instant) -> bool {
        self.heard
            .is_some_and(|heard| now.saturating_duration_since(heard) < LATE)
    }
}

/// The one connection that listens, and the streams it wakes.
pub(crate) struct Notifier {
    listen: mpsc::UnboundedSender<String>,
    wakes: Mutex<HashMap<String, watch::Sender<u64>>>,
    /// How many times a schema was heard dropped, or notifications may have
    /// been lost: a channel's name learned before is read again after.
    unsure: std::sync::atomic::AtomicU64,
    /// The channels the listening connection has confirmed it listens on.
    listening: Mutex<std::collections::HashSet<String>>,
    /// The heartbeats that tell a live listening connection from a dead one.
    beats: Mutex<Beats>,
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
            beats: Mutex::new(Beats::default()),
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

    /// Whether the listening connection heard its own heartbeat within
    /// [`LATE`]: a read may be kept only while it is.
    pub(crate) fn healthy(&self) -> bool {
        self.beats().healthy(Instant::now())
    }

    fn beats(&self) -> std::sync::MutexGuard<'_, Beats> {
        self.beats
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    fn channels(&self) -> Vec<String> {
        self.listening
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .iter()
            .cloned()
            .collect()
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
    // This process's own heartbeat channel: what it sends there comes back
    // through the database only while the connection hears.
    let heartbeat = format!("cortex_heartbeat_{}", Uuid::now_v7().simple());
    let Some(mut listener) = connected(&pool, std::slice::from_ref(&heartbeat), &notifier).await
    else {
        return;
    };
    // The server's end of the listening connection, as last seen: another one
    // means the listener reconnected without saying so.
    let mut end = None;
    // Channels that could not be listened on, tried again on each beat.
    let mut failed: Vec<String> = Vec::new();
    let mut ticks = tokio::time::interval(BEAT);
    ticks.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        tokio::select! {
            _ = ticks.tick() => {
                let Some(alive) = notifier.upgrade() else { return };
                for channel in std::mem::take(&mut failed) {
                    if listener.listen(&channel).await.is_ok() {
                        // What was said there before this was not heard.
                        alive.wake(&channel);
                        alive.listened(channel);
                    } else {
                        failed.push(channel);
                    }
                }
                let tick = alive.beats().tick(Instant::now());
                match tick {
                    Tick::Send => {
                        // Through the pool, so it travels to the listener as
                        // any write's notification does, and no longer than
                        // LATE: a send that cannot finish leaves the
                        // connection counted unhealthy, never the loop stuck.
                        let send = sqlx::query("SELECT pg_notify($1, '')")
                            .bind(&heartbeat)
                            .execute(&pool);
                        match tokio::time::timeout(LATE, send).await {
                            Ok(Ok(_)) => alive.beats().sent(Instant::now()),
                            _ => alive.beats().restarted(),
                        }
                    }
                    Tick::Wait => {}
                    Tick::Lost => {
                        // The connection is dead with no word from either
                        // end: make a new one, listening on every channel,
                        // and only then end every kept answer.
                        alive.wake_all();
                        let mut channels = alive.channels();
                        channels.push(heartbeat.clone());
                        drop(alive);
                        let Some(fresh) = connected(&pool, &channels, &notifier).await else {
                            return;
                        };
                        listener = fresh;
                        let Some(alive) = notifier.upgrade() else { return };
                        alive.beats().restarted();
                        alive.wake_all();
                    }
                }
            }
            channel = asked.recv() => {
                let Some(channel) = channel else { return };
                let heard = listener.listen(&channel).await;
                if heard.is_err() {
                    if let Some(alive) = notifier.upgrade() {
                        alive.beats().restarted();
                    }
                    if !reconnected(&mut listener, &notifier).await {
                        return;
                    }
                }
                let Some(notifier) = notifier.upgrade() else { return };
                // Listening may reconnect without saying so, losing what was
                // notified meanwhile: then every kept answer ends, and
                // otherwise this channel's alone. A channel that cannot be
                // listened on is read every KEEPALIVE until it is, and not
                // confirmed, so nothing is kept under it.
                let now = sqlx::query_scalar::<_, i32>("SELECT pg_backend_pid()")
                    .fetch_one(&mut listener)
                    .await
                    .ok();
                if heard.is_err() || now.is_none() || now != end {
                    end = now;
                    notifier.wake_all();
                } else {
                    notifier.wake(&channel);
                }
                if heard.is_ok() {
                    notifier.listened(channel);
                } else {
                    failed.push(channel);
                }
            }
            note = listener.try_recv() => {
                let weak = notifier.clone();
                let Some(notifier) = notifier.upgrade() else { return };
                match note {
                    Ok(Some(note)) if note.channel() == heartbeat => {
                        notifier.beats().heard(Instant::now());
                    }
                    Ok(Some(note)) if note.payload() == crate::stores::DROPPED => {
                        notifier.wake_all();
                    }
                    Ok(Some(note)) => notifier.wake(note.channel()),
                    // The connection was lost and made again, and what was
                    // notified while it was gone went with it: every kept
                    // answer ends.
                    Ok(None) => {
                        notifier.beats().restarted();
                        notifier.wake_all();
                    }
                    Err(_) => {
                        notifier.beats().restarted();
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

/// A new listening connection, listening on `channels`, tried again with a
/// wait that doubles up to a minute; none once the notifier is gone.
async fn connected(
    pool: &sqlx::PgPool,
    channels: &[String],
    notifier: &Weak<Notifier>,
) -> Option<sqlx::postgres::PgListener> {
    let mut wait = Duration::from_secs(1);
    loop {
        // Each listening connection comes from a pool of its own, so one
        // left hanging on a dead socket as it is dropped holds none of the
        // service's connections.
        let own = sqlx::postgres::PgPoolOptions::new()
            .max_connections(1)
            .connect_lazy_with((*pool.connect_options()).clone());
        if let Ok(mut listener) = sqlx::postgres::PgListener::connect_with(&own).await {
            let names: Vec<&str> = channels.iter().map(String::as_str).collect();
            if listener.listen_all(names).await.is_ok() {
                return Some(listener);
            }
        }
        if notifier.strong_count() == 0 {
            return None;
        }
        tokio::time::sleep(wait).await;
        wait = (wait * 2).min(Duration::from_secs(60));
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
    /// Its account's place, given back as the stream ends.
    _open: crate::accounts::Open,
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
                if let Err(refusal) = self
                    .authorizer
                    .still(&self.account, self.organization)
                    .await
                {
                    // Only an answer about the person removes them. A
                    // platform that did not answer closes the stream all the
                    // same, for the client to connect again and be asked.
                    self.ended = true;
                    return Some(closing(if matches!(refusal.status, 401 | 403 | 404) {
                        "removed"
                    } else {
                        "unavailable"
                    }));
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
                Err(error) => {
                    let store = &error;
                    crate::logged::doing(self.organization, "Changes", async {
                        crate::logged::error(store);
                    })
                    .await;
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
    open: crate::accounts::Open,
    store: Postgres,
    authorizer: Arc<dyn Authorizer>,
    caller: &Caller,
    after: i64,
    wake: watch::Receiver<u64>,
    recheck: Duration,
) -> Response<Body> {
    let following = Following {
        _open: open,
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_heartbeat_late_counts_the_connection_dead_and_none_heard_is_unhealthy() {
        let start = Instant::now();
        let mut beats = Beats::default();
        assert!(!beats.healthy(start), "nothing heard yet");
        assert_eq!(beats.tick(start), Tick::Send);
        beats.sent(start);
        assert_eq!(beats.tick(start + BEAT), Tick::Wait, "one is on its way");
        beats.heard(start + BEAT);
        assert!(beats.healthy(start + BEAT));
        assert_eq!(beats.tick(start + BEAT * 2), Tick::Send);
        beats.sent(start + BEAT * 2);
        assert!(
            beats.healthy(start + BEAT * 2),
            "the last came back within LATE"
        );
        assert_eq!(
            beats.tick(start + BEAT * 2 + LATE),
            Tick::Lost,
            "never came back"
        );
        assert!(
            !beats.healthy(start + BEAT * 2 + LATE),
            "a lost heartbeat is never a healthy connection"
        );
        assert!(
            !beats.healthy(start + BEAT + LATE),
            "and nothing heard within LATE"
        );
        beats.restarted();
        assert!(!beats.healthy(start + BEAT * 2 + LATE));
        assert_eq!(beats.tick(start + BEAT * 3 + LATE), Tick::Send);
    }
}
