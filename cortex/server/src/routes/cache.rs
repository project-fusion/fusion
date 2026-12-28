//! The answers kept in memory, and how each stays current.

use hyper::{body::Bytes, Method, Request, Response, StatusCode};
use uuid::Uuid;

use super::{
    query::{kept_key, query},
    Answered, Route,
};
use crate::{
    http::{Body, Server},
    tokens::Caller,
};

/// A header an answer carries, and loses before it is sent, where it left
/// something out and must not be kept.
pub(super) const UNKEPT: &str = "cortex-unkept";

/// A kept answer found in memory, sent again: it read nothing, and its
/// timing says so.
pub(super) fn from_memory(mut kept: crate::kept::Kept) -> Response<Body> {
    kept.headers.insert(
        "server-timing",
        hyper::header::HeaderValue::from_static("kept;dur=0"),
    );
    again(kept)
}

/// A kept answer, sent.
fn again(kept: crate::kept::Kept) -> Response<Body> {
    let mut response = Response::new(http_body_util::BodyExt::boxed_unsync(
        http_body_util::Full::new(kept.body),
    ));
    *response.status_mut() = kept.status;
    *response.headers_mut() = kept.headers;
    response
}

impl Server {
    /// Where answers are kept and `request` reads a route whose answer may
    /// be, the key it is kept at: [`kept_key`] of the caller and the path.
    pub(super) fn kept_key(
        &self,
        route: &Route,
        caller: &Caller,
        request: &Request<Bytes>,
    ) -> Option<String> {
        // While the listener has not heard its own heartbeat lately, a
        // change may go unheard: nothing is read from memory or kept.
        (self.kept().is_some()
            && *request.method() == Method::GET
            && route.kept()
            && self.notifier().healthy())
        .then(|| kept_key(caller, request.uri().path(), &query(request)))
    }

    /// `response`, kept for `organization` at `key` where it is an `OK`,
    /// read under `under`.
    pub(super) async fn kept_answer(
        &self,
        organization: Uuid,
        key: &str,
        under: crate::kept::Under,
        recipe: crate::kept::Recipe,
        response: Response<Body>,
    ) -> Answered {
        if response.status() != StatusCode::OK {
            return Ok(response);
        }
        let (mut parts, body) = response.into_parts();
        // An answer that left something out, such as a graph whose source
        // links could not be read, is sent and not kept.
        let whole = parts.headers.remove(UNKEPT).is_none();
        let body = http_body_util::BodyExt::collect(body)
            .await
            .map_or_else(|never| match never {}, http_body_util::Collected::to_bytes);
        let answer = again(crate::kept::Kept {
            status: parts.status,
            headers: parts.headers.clone(),
            body: body.clone(),
        });
        let Some(kept) = self.kept().filter(|_| whole) else {
            return Ok(answer);
        };
        let (wake, unsure) = (under.wake.clone(), under.unsure);
        kept.keep(
            organization,
            key,
            under,
            crate::kept::Kept {
                status: parts.status,
                headers: parts.headers,
                body,
            },
            self.notifier().unsure(),
        );
        kept.noted(organization, key, recipe);
        self.refresh_on_change(organization, wake, unsure);
        Ok(answer)
    }

    /// Follows `organization`'s changes on `wake`, in a task of its own
    /// where none does yet, and after each reads again the answers asked
    /// for lately: [`crate::kept`] says how. `unsure` is the listener's count
    /// of doubts as the read that got `wake` began. Only a service that was
    /// started with [`Server::refreshes`] refreshes.
    pub(super) fn refresh_on_change(
        &self,
        organization: Uuid,
        wake: tokio::sync::watch::Receiver<u64>,
        unsure: u64,
    ) {
        let (Some(me), Some(kept)) = (self.me(), self.kept()) else {
            return;
        };
        if !kept.follow(organization) {
            return;
        }
        tokio::spawn(refreshing(me, organization, wake, unsure));
    }
}

/// The most refresh reads running at once, across every organization, so
/// many changing together cannot crowd out readers.
const REFRESHES_AT_ONCE: usize = 4;

static REFRESHES: std::sync::LazyLock<tokio::sync::Semaphore> =
    std::sync::LazyLock::new(|| tokio::sync::Semaphore::new(REFRESHES_AT_ONCE));

/// Lets an organization go if its refresh task ends any way but by leaving
/// on purpose, a panic in a read included, so the next answer kept starts
/// another.
struct Following {
    me: std::sync::Weak<Server>,
    organization: Uuid,
    left: bool,
}

impl Drop for Following {
    fn drop(&mut self) {
        if self.left {
            return;
        }
        if let Some(kept) = self.me.upgrade().as_deref().and_then(Server::kept) {
            kept.unfollow(self.organization);
        }
    }
}

/// Reads again, after each change `wake` hears, the answers of
/// `organization` asked for lately, until none is or the service is gone;
/// then lets the organization go, for the next answer kept to start another.
/// Where the listener may have changed channels (`unsure` moved), it lets go
/// first and reads last, so what it reads starts the task that follows the
/// channel as it is now. Where `unsure` moved during the read that started
/// this task, `wake` may have been taken after its last change, so it waits
/// for none. A change during a refresh is read once more after it.
async fn refreshing(
    me: std::sync::Weak<Server>,
    organization: Uuid,
    mut wake: tokio::sync::watch::Receiver<u64>,
    unsure: u64,
) {
    let mut following = Following {
        me: me.clone(),
        organization,
        left: false,
    };
    loop {
        let doubted = me
            .upgrade()
            .is_none_or(|server| server.notifier().unsure() != unsure);
        if !doubted && wake.changed().await.is_err() {
            return;
        }
        tokio::time::sleep(crate::kept::SETTLE).await;
        wake.borrow_and_update();
        let Some(server) = me.upgrade() else { return };
        let Some(kept) = server.kept() else { return };
        if kept.leave_if_idle(organization) {
            following.left = true;
            return;
        }
        let moved = server.notifier().unsure() != unsure;
        if moved {
            kept.unfollow(organization);
            following.left = true;
        }
        for (_, recipe) in kept.recipes(organization) {
            let Ok(request) = Request::get(recipe.uri).body(Bytes::new()) else {
                continue;
            };
            let Ok(_turn) = REFRESHES.acquire().await else {
                return;
            };
            // What it reads is kept, or not, as any read's is.
            let _ = server
                .route_as(
                    recipe.route,
                    &recipe.caller,
                    &request,
                    Some(recipe.asked_at),
                )
                .await;
        }
        if moved {
            return;
        }
    }
}
