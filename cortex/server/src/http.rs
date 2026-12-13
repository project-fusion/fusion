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

use chrono::Utc;
use serde::Deserialize;
use uuid::Uuid;

use crate::{
    tokens::{Caller, Claims, Keys, Kind, LIFETIME},
    Authorizer, Refusal, Stores, SCHEMA,
};

/// The largest request body the service reads: an episode is short, and a
/// pending request holds at most a few of them.
const LARGEST_BODY: usize = 256 * 1024;

/// The service: an authorizer the host supplies, and the organizations'
/// stores.
pub struct Server {
    authorizer: Arc<dyn Authorizer>,
    stores: Arc<Stores>,
    keys: Keys,
}

/// What `POST /v1/token` and `POST /v1/view-token` read: the organization
/// the token is for.
#[derive(Deserialize)]
struct Exchange {
    organization: Uuid,
}

/// The token in `request`'s `Authorization: Bearer` header, where it has one.
fn bearer(request: &Request<Bytes>) -> Option<&str> {
    let value = request
        .headers()
        .get(hyper::header::AUTHORIZATION)?
        .to_str()
        .ok()?;
    let token = value
        .strip_prefix("Bearer ")
        .or_else(|| value.strip_prefix("bearer "))?
        .trim();
    (!token.is_empty()).then_some(token)
}

impl Server {
    /// The service: `authorizer` says who is asking, `stores` holds the
    /// organizations' memory, and `keys` sign and check its own tokens.
    #[must_use]
    pub fn new(authorizer: Arc<dyn Authorizer>, stores: Arc<Stores>, keys: Keys) -> Self {
        Self {
            authorizer,
            stores,
            keys,
        }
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
    pub async fn respond(&self, request: Request<Bytes>) -> Response<Full<Bytes>> {
        let path: Vec<&str> = request.uri().path().trim_matches('/').split('/').collect();
        let answered = match (request.method(), path.as_slice()) {
            (&Method::GET, ["health"]) => Ok(answer(StatusCode::OK, json!({ "ok": true }))),
            (&Method::POST, ["v1", "token"]) => self.exchange(&request, Kind::Member).await,
            (&Method::POST, ["v1", "view-token"]) => self.exchange(&request, Kind::View).await,
            (&Method::GET, ["v1", organization, "me"]) => match organization.parse() {
                Ok(organization) => self.me(&request, organization).await,
                Err(_) => Err(Refusal::not_found("No such organization.")),
            },
            _ => Err(Refusal::not_found("No such route.")),
        };
        answered.unwrap_or_else(|refusal| refused(&refusal))
    }

    /// `POST /v1/token` and `POST /v1/view-token`: a platform sign-in, in
    /// the `Authorization` header, exchanged for the service's own token for
    /// one organization. A member token comes from a Cortex client's
    /// sign-in, a view token only from a person's own session.
    async fn exchange(
        &self,
        request: &Request<Bytes>,
        kind: Kind,
    ) -> Result<Response<Full<Bytes>>, Refusal> {
        let token =
            bearer(request).ok_or_else(|| Refusal::signed_out("Sign in to Fusion first."))?;
        let wanted: Exchange = serde_json::from_slice(request.body()).map_err(|_| {
            Refusal::new(
                400,
                "bad_request",
                "Name the organization the token is for.",
            )
        })?;
        let member = match kind {
            Kind::Member => self.authorizer.member(token, wanted.organization).await?,
            Kind::View => self.authorizer.viewer(token, wanted.organization).await?,
        };
        if member.organization != wanted.organization {
            return Err(Refusal::forbidden(
                "The sign-in is for another organization.",
            ));
        }
        let now = Utc::now();
        let claims = Claims {
            kind,
            organization: member.organization,
            account: member.account,
            signed_in_at: member.signed_in_at,
            issued_at: now,
            expires_at: now + LIFETIME,
        };
        Ok(answer(
            StatusCode::OK,
            json!({
                "token": self.keys.sign(&claims),
                "kind": claims.kind,
                "organization": claims.organization,
                "account": claims.account,
                "expires_at": claims.expires_at,
            }),
        ))
    }

    /// `GET /v1/{organization}/me`: who the token says is asking, as the
    /// authorizer says they are now.
    async fn me(
        &self,
        request: &Request<Bytes>,
        organization: Uuid,
    ) -> Result<Response<Full<Bytes>>, Refusal> {
        let caller = self.caller(request, organization).await?;
        Ok(answer(
            StatusCode::OK,
            json!({
                "kind": caller.kind,
                "organization": caller.organization,
                "account": caller.account,
                "role": format!("{:?}", caller.role).to_lowercase(),
                "signed_in_at": caller.signed_in_at,
            }),
        ))
    }

    /// Who is asking at `organization`'s routes: a token the service signed,
    /// in date, for this organization and no other, from a person the
    /// authorizer says is a member now.
    ///
    /// # Errors
    ///
    /// `401` for no token or one that does not hold, `403` for a token for
    /// another organization or a person no longer a member.
    pub(crate) async fn caller(
        &self,
        request: &Request<Bytes>,
        organization: Uuid,
    ) -> Result<Caller, Refusal> {
        let token =
            bearer(request).ok_or_else(|| Refusal::signed_out("Sign in to Fusion first."))?;
        let claims = self.keys.check(token, Utc::now())?;
        if claims.organization != organization {
            return Err(Refusal::forbidden("The token is for another organization."));
        }
        let role = self.authorizer.still(&claims.account, organization).await?;
        Ok(Caller {
            kind: claims.kind,
            organization,
            account: claims.account,
            role,
            signed_in_at: claims.signed_in_at,
        })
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
