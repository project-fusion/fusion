//! The HTTP service: requests in, JSON answers out.

use std::{convert::Infallible, sync::Arc};

use http_body_util::{BodyExt, Full, Limited};
use hyper::{
    body::{Bytes, Incoming},
    header::{HeaderValue, CONTENT_TYPE},
    Method, Request, Response, StatusCode,
};
use hyper_util::rt::TokioIo;
use serde_json::{json, Value};
use tokio::net::TcpListener;

use crate::{Authorizer, Refusal, Stores, SCHEMA};

/// The largest request body the service reads: an episode is short, and a
/// pending request holds at most a few of them.
const LARGEST_BODY: usize = 256 * 1024;

/// The service: an authorizer the host supplies, and the organizations'
/// stores.
pub struct Server {
    authorizer: Arc<dyn Authorizer>,
    stores: Arc<Stores>,
}

impl Server {
    #[must_use]
    pub fn new(authorizer: Arc<dyn Authorizer>, stores: Arc<Stores>) -> Self {
        Self { authorizer, stores }
    }

    /// The organizations' stores this service writes in.
    #[must_use]
    pub fn stores(&self) -> &Stores {
        &self.stores
    }

    /// The authorizer this service asks.
    #[must_use]
    pub fn authorizer(&self) -> &dyn Authorizer {
        self.authorizer.as_ref()
    }

    /// The answer to `request`, whose body has been read whole.
    #[allow(
        clippy::unused_async,
        reason = "the organization's routes, which ask the authorizer and the store, await"
    )]
    pub async fn respond(&self, request: Request<Bytes>) -> Response<Full<Bytes>> {
        let path: Vec<&str> = request.uri().path().trim_matches('/').split('/').collect();
        match (request.method(), path.as_slice()) {
            (&Method::GET, ["health"]) => answer(StatusCode::OK, json!({ "ok": true })),
            _ => refused(&Refusal::not_found("No such route.")),
        }
    }
}

/// `body` as a JSON answer with `status`, carrying the schema version.
pub(crate) fn answer(status: StatusCode, mut body: Value) -> Response<Full<Bytes>> {
    if let Value::Object(fields) = &mut body {
        fields.insert("schema".to_owned(), json!(SCHEMA));
    }
    let mut response = Response::new(Full::new(Bytes::from(body.to_string())));
    *response.status_mut() = status;
    let headers = response.headers_mut();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    headers.insert("cortex-schema", HeaderValue::from(SCHEMA));
    response
}

/// `refusal` as an answer: its status, and its code and message.
pub(crate) fn refused(refusal: &Refusal) -> Response<Full<Bytes>> {
    answer(
        StatusCode::from_u16(refusal.status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR),
        json!({ "error": { "code": refusal.code, "message": refusal.message } }),
    )
}

/// Serves `server` on `listener` until the process ends, one task for each
/// connection.
///
/// # Errors
///
/// The listener's own error, where accepting a connection fails.
pub async fn serve(listener: TcpListener, server: Arc<Server>) -> std::io::Result<()> {
    loop {
        let (stream, _) = listener.accept().await?;
        let server = Arc::clone(&server);
        tokio::spawn(async move {
            let service = hyper::service::service_fn(move |request: Request<Incoming>| {
                let server = Arc::clone(&server);
                async move { Ok::<_, Infallible>(read_then_respond(&server, request).await) }
            });
            // A connection that fails is the client's to retry.
            let _ = hyper::server::conn::http1::Builder::new()
                .serve_connection(TokioIo::new(stream), service)
                .await;
        });
    }
}

/// Reads `request`'s body, at most [`LARGEST_BODY`], then answers it.
async fn read_then_respond(server: &Server, request: Request<Incoming>) -> Response<Full<Bytes>> {
    let (parts, body) = request.into_parts();
    match Limited::new(body, LARGEST_BODY).collect().await {
        Ok(read) => {
            server
                .respond(Request::from_parts(parts, read.to_bytes()))
                .await
        }
        Err(_) => refused(&Refusal::new(
            413,
            "too_large",
            format!("A request body holds at most {LARGEST_BODY} bytes."),
        )),
    }
}
