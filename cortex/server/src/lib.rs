//! Hosted team memory: an HTTP service over shared Postgres stores, one
//! schema per organization.
//!
//! **The service is the only writer.** No client holds a database credential:
//! Hartley and `cortex` reach an organization's memory through this service,
//! which checks who is asking, keeps each organization in its own schema and
//! role ([`Stores`]), and opens every store in Engram's shared mode, so
//! nothing personal is kept, a fact's trust comes from its sources, and every
//! change is logged.
//!
//! **Who may ask is the host's to say.** An [`Authorizer`] turns a platform's
//! sign-in into a member of an organization and names the organization's
//! settings. This crate is public and runs with any authorizer; Fusion's own,
//! over its control plane, lives with Fusion's platform.
//!
//! **`/v1` only gains fields.** Every response carries the schema version it
//! was written to, in its body and in the `cortex-schema` header, and a client
//! draws a field or a kind it does not know as nothing new.

mod accounts;
pub mod activity;
mod authorize;
pub mod contests;
mod front;
mod http;
pub mod items;
mod kept;
mod logged;
mod reads;
mod requests;
mod routes;
pub mod settings;
pub mod source_requests;
pub mod sources;
mod stores;
mod stream;
mod tokens;
pub mod trusted;
pub mod unread;
mod wake;
pub mod witness;
mod worker;

pub use accounts::STREAMS;
pub use authorize::{
    Authorizer, Member, Membership, Memberships, Organization, Refusal, Role, VercelRun, Workflow,
    CONFIRM_WITHIN,
};
pub use front::{Front, CONNECTIONS_EACH, REQUESTS_EACH, REQUESTS_UNKNOWN, TAKEN_WITHIN};
pub use http::{
    largest_body, serve, Body, Server, BODY_WITHIN, CONNECTIONS, HEADERS_WITHIN, RECHECK,
};
pub use requests::{marks, Purpose, APPROVALS, DECIDED_KEPT, EXPIRY, ITEMS, OPEN, TEXT};
pub use routes::{GRAPH_ASKED, GRAPH_MOST, GRAPH_SCOPES, KNOWN, MANY, QUESTIONS, REINFORCEMENTS};
pub use stores::{Stores, DELETED_ACCOUNT};
pub use stream::KEEPALIVE;
pub use tokens::{Caller, Claims, Keys, Kind, LIFETIME, SKEW};
pub use wake::{Wakes, MOST as WAKE_MOST, QUIET as WAKE_QUIET};
pub use worker::{Ledger, Models, Pass, Unmetered, Worker, REEMBED, REEMBED_IDLE};

/// The version of `/v1` responses this release writes. It rises when a
/// response gains a field a client may want to know is there.
pub const SCHEMA: u32 = 1;
