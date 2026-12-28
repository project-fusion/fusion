//! One shared store for each organization, each in its own schema and role.

use std::{collections::HashMap, sync::Arc};

use fusion_cortex_core::{postgres::Database, Error, Result};
use fusion_cortex_engram::store::Postgres;
use tokio::sync::Mutex;
use uuid::Uuid;

/// The advisory lock every grant on, or revoke from, a schema organizations
/// share takes: Postgres refuses two changes to one schema's privileges at
/// once ("tuple concurrently updated"), as two organizations provisioned
/// together would make.
const GRANTS: i64 = 0x636f_7274_6578_6163;

pub use fusion_cortex_engram::DELETED_ACCOUNT;

/// The organizations' stores in one database, opened once each and kept.
///
/// **Each organization is a schema owned by a role of its own**, named from
/// its id: `org_<id>` and `org_<id>_rw`. Every transaction on its store takes
/// that role and that schema alone ([`Database::within`]), and the service's
/// login holds each role only to switch to it, so a transaction that misses
/// the switch reaches no organization.
///
/// **A store is kept, not opened per request**, so its turns to write are
/// the organization's, and one organization's queue of writers cannot take
/// the pool every organization shares.
pub struct Stores {
    database: Database,
    /// Each organization's store, in a cell of its own: opening, migrating
    /// or removing one organization's holds its cell and no other's. The
    /// map's lock is held to find a cell and never across a wait.
    open: std::sync::Mutex<HashMap<Uuid, Cell>>,
    /// Each organization's build of its change log's index by time, which
    /// runs apart from its open, so a removal ends it first.
    indexing: std::sync::Mutex<HashMap<Uuid, tokio::task::JoinHandle<()>>>,
}

/// Where one organization's store is kept once it is open. Its lock is held
/// while the store opens and while its schema is dropped, so a removal
/// cannot slip between the open and the keeping and leave a handle on a
/// schema that is gone.
type Cell = Arc<Mutex<Option<Postgres>>>;

/// The payload a dropped schema's last notification carries, so a service
/// that keeps its channel's name reads it again.
pub(crate) const DROPPED: &str = "dropped";

impl Stores {
    /// The stores in `database`, whose login provisions organizations and
    /// switches to their roles.
    #[must_use]
    pub fn new(database: Database) -> Self {
        Self {
            database,
            open: std::sync::Mutex::new(HashMap::new()),
            indexing: std::sync::Mutex::new(HashMap::new()),
        }
    }

    /// The schema `organization` is kept in.
    #[must_use]
    pub fn schema(organization: Uuid) -> String {
        format!("org_{}", organization.simple())
    }

    /// The role that owns `organization`'s schema.
    #[must_use]
    pub fn role(organization: Uuid) -> String {
        format!("org_{}_rw", organization.simple())
    }

    /// `organization`'s store, opened shared the first time it is asked for
    /// and kept after.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the organization was never provisioned, or its
    /// store cannot be opened.
    pub async fn store(&self, organization: Uuid) -> Result<Postgres> {
        let cell = self.cell(organization);
        let mut kept = cell.lock().await;
        if let Some(store) = kept.as_ref() {
            return Ok(store.clone());
        }
        let opened = self.opened(organization).await;
        if let Ok(store) = &opened {
            *kept = Some(store.clone());
        }
        drop(kept);
        if opened.is_err() {
            self.let_go(organization, &cell);
        }
        opened
    }

    /// `organization`'s store, opened shared, with the server's own tables
    /// brought up to this release.
    async fn opened(&self, organization: Uuid) -> Result<Postgres> {
        let held = self.held(organization)?;
        let opened = Postgres::over(held.clone()).await?.shared().await?;
        held.migrate(crate::requests::COMPONENT, crate::requests::STEPS)
            .await?;
        crate::trusted::prepare(&held).await?;
        crate::sources::prepare(&held).await?;
        crate::unread::prepare(&held).await?;
        crate::witness::prepare(&held).await?;
        if let Err(refusal) = crate::sources::mend(&held).await {
            // Tried again when the store is next opened.
            crate::logged::line(&refusal.message);
        }
        Ok(opened)
    }

    fn cells(&self) -> std::sync::MutexGuard<'_, HashMap<Uuid, Cell>> {
        self.open
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// The cell `organization`'s store is kept in, made where there is none.
    fn cell(&self, organization: Uuid) -> Cell {
        Arc::clone(self.cells().entry(organization).or_default())
    }

    /// Takes `organization`'s empty cell out of the map where no one else
    /// holds it, so an id asked for with no store there, which a stranger may
    /// send, leaves nothing behind.
    fn let_go(&self, organization: Uuid, cell: &Cell) {
        let mut cells = self.cells();
        let ours = cells
            .get(&organization)
            .is_some_and(|kept| Arc::ptr_eq(kept, cell));
        // The map's own and this one: a cell is only ever handed out under
        // the lock held here.
        let unused = Arc::strong_count(cell) == 2;
        let empty = cell.try_lock().is_ok_and(|kept| kept.is_none());
        if ours && unused && empty {
            cells.remove(&organization);
        }
    }

    /// Starts building `organization`'s change log index by time, once for
    /// each time its store is opened, where `GET activity` first reads it:
    /// the only read the index serves. It is built without locking writes
    /// and apart from the read, which goes on without it; a build that fails
    /// is said on the service's log and tried again once the store is opened
    /// again, after the service restarts or the store is forgotten. A store
    /// no one reads activity from never builds one, so opening a store never
    /// waits on it or races it.
    pub(crate) fn index_by_time(&self, organization: Uuid, store: &Postgres) {
        let Ok(mut builds) = self.indexing.lock() else {
            return;
        };
        if builds.contains_key(&organization) {
            return;
        }
        let indexing = store.clone();
        let build = tokio::spawn(crate::logged::doing(
            organization,
            "the change log's index by time was not built",
            async move {
                if let Err(error) = indexing.index_changes_by_time().await {
                    crate::logged::error(&error);
                }
            },
        ));
        builds.insert(organization, build);
    }

    /// Forgets the handle kept for `organization`, so the next request opens
    /// it again: after an error that says its schema is gone, which another
    /// instance's removal leaves behind.
    pub async fn forget(&self, organization: Uuid) {
        let cell = self.cells().get(&organization).cloned();
        if let Some(cell) = cell {
            *cell.lock().await = None;
            self.let_go(organization, &cell);
        }
        if let Ok(mut builds) = self.indexing.lock() {
            builds.remove(&organization);
        }
    }

    /// The login's own pool, for the one connection that listens for every
    /// organization's changes.
    pub(crate) fn pool(&self) -> sqlx::PgPool {
        self.database.pool().clone()
    }

    /// A handle on the database held to `organization`'s schema and role,
    /// for the server's own tables there.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] for a name that cannot be switched to, which an
    /// id's hex digits never make.
    pub fn held(&self, organization: Uuid) -> Result<Database> {
        self.database
            .within(&Self::schema(organization), &Self::role(organization))
    }

    /// Makes `organization`'s role and schema where they are missing, and
    /// lets this login switch to the role, and nothing more:
    ///
    /// - the role cannot log in, and owns only its schema;
    /// - the login is granted it `WITH INHERIT FALSE, SET TRUE`, so it holds
    ///   none of the role's rights until a transaction switches (Postgres 16
    ///   and later);
    /// - the role may use the schema pgvector is installed in, where it is.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the login may not make roles or schemas.
    pub async fn provision(&self, organization: Uuid) -> Result<()> {
        let schema = Self::schema(organization);
        let role = Self::role(organization);
        // Both names are made from a UUID's hex digits, so they need no
        // quoting and can carry nothing else.
        // One statement batch, so one implicit transaction: the lock is held
        // until it ends.
        let sql = format!(
            "SELECT pg_advisory_xact_lock({GRANTS});
             DO $$ BEGIN
                 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{role}') THEN
                     CREATE ROLE {role} NOLOGIN;
                 END IF;
             END $$;
             GRANT {role} TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
             CREATE SCHEMA IF NOT EXISTS {schema} AUTHORIZATION {role};
             DO $$ DECLARE home TEXT; BEGIN
                 SELECT namespace.nspname INTO home
                 FROM pg_extension extension
                 JOIN pg_namespace namespace ON namespace.oid = extension.extnamespace
                 WHERE extension.extname = 'vector';
                 IF home IS NOT NULL THEN
                     EXECUTE format('GRANT USAGE ON SCHEMA %I TO {role}', home);
                 END IF;
             END $$;"
        );
        sqlx::raw_sql(sqlx::AssertSqlSafe(sql))
            .execute(self.database.pool())
            .await
            .map_err(|error| Error::Storage(error.to_string()))?;
        Ok(())
    }

    /// The organizations this database holds memory for: each schema
    /// [`Stores::provision`] made, by its organization's id.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the read fails.
    pub async fn organizations(&self) -> Result<Vec<Uuid>> {
        let schemas: Vec<String> = sqlx::query_scalar(
            "SELECT nspname FROM pg_namespace WHERE nspname ~ '^org_[0-9a-f]{32}$' ORDER BY nspname",
        )
        .fetch_all(self.database.pool())
        .await
        .map_err(|error| Error::Storage(error.to_string()))?;
        Ok(schemas
            .iter()
            .filter_map(|schema| Uuid::parse_str(schema.trim_start_matches("org_")).ok())
            .collect())
    }

    /// Relabels the account `account` as [`DELETED_ACCOUNT`] in
    /// `organization`'s memory, once the platform deleted it: its requests
    /// are withdrawn and lose their text, and what it shared stays the
    /// organization's under that name, as does each record of what it read,
    /// approved, or set. The heads of its traces go, since they say when the
    /// person worked. A trust policy it turned on ends, as one does whose
    /// person left. An account that never wrote here
    /// changes nothing, and so does relabeling again.
    ///
    /// **Run it again once the person can no longer write.** The service
    /// asks the authorizer whether a person is still a member at most every
    /// [`crate::RECHECK`], so a request, a confirmation or an approval may
    /// still land under their name just after a relabel. A host runs it a
    /// second time after that window has passed, which catches what landed.
    ///
    /// Every deleted account takes the same name, so their words are no
    /// longer told apart: an owner forgets them episode by episode.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] for an account that cannot be one, or where a
    /// write fails. Each step matches on the account, so a failed relabel
    /// is safe to run again.
    pub async fn relabel(&self, organization: Uuid, account: &str) -> Result<()> {
        if !crate::http::plain_account(account) {
            return Err(Error::Storage(format!("`{account}` is not an account")));
        }
        let author = format!("account:{account}");
        // Opening the store migrates the service's own tables, which an
        // organization provisioned and never used does not have yet.
        let store = self.store(organization).await?;
        crate::requests::relabel(&self.held(organization)?, &author, DELETED_ACCOUNT)
            .await
            .map_err(|refusal| Error::Storage(refusal.message))?;
        relabel_records(&self.held(organization)?, &author, DELETED_ACCOUNT).await?;
        crate::witness::forget(&self.held(organization)?, &author)
            .await
            .map_err(|refusal| Error::Storage(refusal.message))?;
        store.relabel(&author, DELETED_ACCOUNT).await?;
        // A relabel writes outside the store's change log, so its readers
        // are told here: a service keeping the graph lets it go.
        let held = self.held(organization)?;
        let mut transaction = held.begin().await?;
        sqlx::query(
            "SELECT pg_notify('cortex_changes_' || oid::text, '')
                 FROM pg_namespace WHERE nspname = current_schema()",
        )
        .execute(&mut *transaction)
        .await
        .map_err(|error| Error::Storage(error.to_string()))?;
        transaction
            .commit()
            .await
            .map_err(|error| Error::Storage(error.to_string()))
    }

    /// Deletes the requests in `organization` that nothing needs any more,
    /// with any words they still hold, returning how many, and each note of
    /// a forget that no token can count against: what a worker's
    /// pass does first. For a host that keeps an organization's memory for a
    /// while after it leaves and runs no pass over it, so a request still
    /// goes once it expires.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store cannot be opened or the write
    /// fails.
    pub async fn clear_requests(&self, organization: Uuid) -> Result<u64> {
        // Opening the store makes the requests' table where it is missing.
        self.store(organization).await?;
        let (held, now) = (self.held(organization)?, chrono::Utc::now());
        crate::witness::sweep(&held, now)
            .await
            .map_err(|refusal| Error::Storage(refusal.message))?;
        crate::requests::sweep(&held, now)
            .await
            .map_err(|refusal| Error::Storage(refusal.message))
    }

    /// Drops `organization`'s schema, with everything its store held, and
    /// its role. The schema is dropped as its role, which owns it, since the
    /// login holds no rights of its own there.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the drop fails.
    ///
    /// Another instance of the service keeps its handle until a request
    /// there fails on the missing schema, and opens it again after; so
    /// provisioning an organization again needs no restart. The drop
    /// notifies the schema's change channel as it commits, so no instance
    /// keeps an answer from the dropped schema.
    pub async fn remove(&self, organization: Uuid) -> Result<()> {
        let cell = self.cell(organization);
        let mut kept = cell.lock().await;
        *kept = None;
        let removed = self.dropped(organization).await;
        drop(kept);
        self.let_go(organization, &cell);
        removed
    }

    /// Drops what `organization` holds in the database, while its cell is
    /// held.
    async fn dropped(&self, organization: Uuid) -> Result<()> {
        // A build still running holds the change log. Ending its task closes
        // its connection, and Postgres runs the build on all the same, until
        // the drop below ends it.
        let build = self
            .indexing
            .lock()
            .ok()
            .and_then(|mut builds| builds.remove(&organization));
        if let Some(build) = build {
            build.abort();
            let _ = build.await;
        }
        let schema = Self::schema(organization);
        let role = Self::role(organization);
        let held: bool =
            sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $1)")
                .bind(&role)
                .fetch_one(self.database.pool())
                .await
                .map_err(|error| Error::Storage(error.to_string()))?;
        if !held {
            return Ok(());
        }
        let failed = |error: sqlx::Error| Error::Storage(error.to_string());
        // The role is taken for this transaction only, so a pooled connection
        // never goes back to the pool as an organization's role.
        let mut transaction = self.database.pool().begin().await.map_err(failed)?;
        // Aborting the task above ends only this service's side of a build:
        // Postgres goes on with it, and with another instance's, until here.
        Postgres::end_index_build(&mut transaction, &schema).await?;
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
            "SET LOCAL ROLE {role};
             SELECT pg_notify('cortex_changes_' || oid::text, '{DROPPED}')
                 FROM pg_namespace WHERE nspname = '{schema}';
             DROP SCHEMA IF EXISTS {schema} CASCADE"
        )))
        .execute(&mut *transaction)
        .await
        .map_err(failed)?;
        transaction.commit().await.map_err(failed)?;
        // The grant on pgvector's schema, which provisioning made, would
        // keep the role from being dropped.
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
            "SELECT pg_advisory_xact_lock({GRANTS});
             DO $$ DECLARE home TEXT; BEGIN
                 SELECT namespace.nspname INTO home
                 FROM pg_extension extension
                 JOIN pg_namespace namespace ON namespace.oid = extension.extnamespace
                 WHERE extension.extname = 'vector';
                 IF home IS NOT NULL THEN
                     EXECUTE format('REVOKE USAGE ON SCHEMA %I FROM {role}', home);
                 END IF;
             END $$"
        )))
        .execute(self.database.pool())
        .await
        .map_err(failed)?;
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!("DROP ROLE {role}")))
            .execute(self.database.pool())
            .await
            .map_err(failed)?;
        Ok(())
    }
}

/// Puts `to` in place of `author` in every record the server's own tables
/// keep of who did what, in one write: a policy and what it raised name the
/// same person, so neither is seen without the other.
///
/// Their open requests to approve a source close first. Two people deleted
/// take one name, and an asker has one open for a source.
async fn relabel_records(held: &Database, author: &str, to: &str) -> Result<()> {
    let failed = |error: sqlx::Error| Error::Storage(error.to_string());
    let mut transaction = held.begin().await?;
    // What a source's trust raised, then its grant, then its requests: the
    // order raising, forgetting, and approving lock them in, so none of them
    // and this wait on each other.
    for sql in [
        "UPDATE policy_trusted SET enabled_by = $2 WHERE enabled_by = $1",
        "UPDATE source_grants SET approved_by = $2 WHERE approved_by = $1",
        "UPDATE source_grants SET trusted_by = $2 WHERE trusted_by = $1",
        // Again: an item raised as this waited for the grant is written now.
        "UPDATE policy_trusted SET enabled_by = $2 WHERE enabled_by = $1",
        "UPDATE reads SET author = $2 WHERE author = $1",
        "UPDATE contest_rechecks SET author = $2 WHERE author = $1",
        "UPDATE organization_settings SET set_by = $2 WHERE set_by = $1",
        "UPDATE source_requests SET asked_by = $2,
             state = CASE WHEN state = 'open' THEN 'expired' ELSE state END
         WHERE asked_by = $1",
        "UPDATE source_requests SET decided_by = $2 WHERE decided_by = $1",
        "UPDATE source_items SET principal = $2 WHERE principal = $1",
        "UPDATE source_items SET replaced_principal = $2 WHERE replaced_principal = $1",
    ] {
        sqlx::query(sql)
            .bind(author)
            .bind(to)
            .execute(&mut *transaction)
            .await
            .map_err(failed)?;
    }
    transaction.commit().await.map_err(failed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn one_organizations_slow_open_holds_no_other() {
        let pool = sqlx::postgres::PgPoolOptions::new()
            .acquire_timeout(std::time::Duration::from_millis(50))
            .connect_lazy("postgres://nobody@127.0.0.1:1/nothing")
            .unwrap();
        let stores = Stores::new(Database::new(pool, false));
        let (slow, other) = (Uuid::now_v7(), Uuid::now_v7());
        let cell = stores.cell(slow);
        let opening = cell.lock().await;
        let wait = std::time::Duration::from_secs(5);
        let opened = tokio::time::timeout(wait, stores.store(other)).await;
        assert!(
            opened.expect("the other is not waited for").is_err(),
            "no database is there"
        );
        tokio::time::timeout(wait, stores.forget(other))
            .await
            .expect("nor is it to forget another");
        drop(opening);
        drop(cell);
        assert!(stores.store(slow).await.is_err());
        assert!(
            stores.cells().is_empty(),
            "an id with no store leaves nothing behind"
        );
    }
}
