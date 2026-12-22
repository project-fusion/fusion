//! One shared store for each organization, each in its own schema and role.

use std::collections::HashMap;

use fusion_cortex_core::{postgres::Database, Error, Result};
use fusion_cortex_engram::store::Postgres;
use tokio::sync::Mutex;
use uuid::Uuid;

/// The advisory lock every grant on, or revoke from, a schema organizations
/// share takes: Postgres refuses two changes to one schema's privileges at
/// once ("tuple concurrently updated"), as two organizations provisioned
/// together would make.
const GRANTS: i64 = 0x636f_7274_6578_6163;

/// The author a deleted account's episodes, facts and changes are left
/// under.
pub const DELETED_ACCOUNT: &str = "deleted account";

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
    open: Mutex<HashMap<Uuid, Postgres>>,
    /// Each organization's build of its change log's index by time, which
    /// runs apart from its open, so a removal ends it first.
    indexing: std::sync::Mutex<HashMap<Uuid, tokio::task::JoinHandle<()>>>,
}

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
            open: Mutex::new(HashMap::new()),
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
        // Held while opening, so a removal cannot slip between the open and
        // the keeping and leave a handle on a schema that is gone.
        let mut open = self.open.lock().await;
        if let Some(store) = open.get(&organization) {
            return Ok(store.clone());
        }
        let held = self.held(organization)?;
        let opened = Postgres::over(held.clone()).await?.shared().await?;
        held.migrate(crate::requests::COMPONENT, crate::requests::STEPS)
            .await?;
        open.insert(organization, opened.clone());
        Ok(opened)
    }

    /// Starts building `organization`'s change log index by time, once for
    /// each time its store is opened, where `GET activity` first reads it:
    /// the only read the index serves. It is built without locking writes
    /// and apart from the read, which goes on without it; a build that fails
    /// is said on the service's log and tried again once the store is opened
    /// again, after the service restarts or the store is forgotten. A store no one reads activity from never builds one, so
    /// opening a store, which holds every organization's opens, never waits
    /// on it or races it.
    pub(crate) fn index_by_time(&self, organization: Uuid, store: &Postgres) {
        let Ok(mut builds) = self.indexing.lock() else {
            return;
        };
        if builds.contains_key(&organization) {
            return;
        }
        let indexing = store.clone();
        let build = tokio::spawn(async move {
            if let Err(error) = indexing.index_changes_by_time().await {
                eprintln!(
                    "cortex: {organization}: the change log's index by time was not built: {error}"
                );
            }
        });
        builds.insert(organization, build);
    }

    /// Forgets the handle kept for `organization`, so the next request opens
    /// it again: after an error that says its schema is gone, which another
    /// instance's removal leaves behind.
    pub async fn forget(&self, organization: Uuid) {
        self.open.lock().await.remove(&organization);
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
    /// organization's under that name. An account that never wrote here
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
        let mut open = self.open.lock().await;
        open.remove(&organization);
        // A build still running holds the change log; ended here, its
        // connection closes and Postgres stops the build.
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
