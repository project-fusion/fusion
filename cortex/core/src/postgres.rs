//! The Postgres connection and schema migrations every Cortex store shares.
//!
//! **A store's schema is a list of steps, and the database records how many
//! have run.** The table `cortex_migrations` holds one row per store, such as
//! `trace` or `engram`, with its version: the count of its steps applied. A
//! store opening a database runs the steps past that count and records the new
//! one, in one transaction, under an advisory lock, so two stores opening one
//! database at once migrate it once and a step that fails leaves nothing
//! behind. Each step's DDL is idempotent as well (`IF NOT EXISTS`), so a step
//! also runs cleanly over tables an operator made by hand from the same SQL.
//! The record decides what runs, and idempotence makes running it safe.
//!
//! The tables go in the first schema of the connection's `search_path`, which
//! `options[search_path]=…` in the URL sets.
//!
//! **A database can be held to one schema, and one role, for each
//! transaction.** [`Database::within`] gives a handle whose
//! [`Database::begin`] sets the role and the `search_path` with `SET LOCAL`
//! before anything else runs, so they hold through a transaction-mode pooler,
//! which passes no startup options on, and they end with the transaction. A
//! service keeping many organizations in one database opens each through its
//! own handle; where the login role holds nothing of its own and an empty
//! `search_path`, a transaction begun without the switch finds no tables.
//!
//! **Behind a transaction-mode pooler, every statement is unnamed.**
//! [`Database::query`] and [`Database::scalar`] mark a statement as one to
//! prepare without a name when [`Database::prepared`] is off, and a store runs
//! each of them inside a transaction, so the statement is parsed and run on the
//! one server connection the pooler gave the transaction.

use sqlx::{
    postgres::{PgArguments, PgConnectOptions, PgPoolOptions},
    query::{Query, QueryScalar},
    PgPool, SqlSafeStr,
};

use crate::{storage, Error, Result};

/// The advisory lock a migration holds, the same for every store and schema
/// in a database, so migrations run one at a time.
const MIGRATION_LOCK: i64 = 0x636f_7274_6578;

/// `error` as Cortex's: [`Error::Busy`] where Postgres stopped waiting for a
/// lock (SQLSTATE `55P03`, `lock_not_available`), [`Error::Storage`]
/// otherwise. The code is read from the database's own error, never from
/// its text.
#[doc(hidden)]
pub fn storage_error<E: std::fmt::Display + 'static>(error: E) -> Error {
    let waited = (&error as &dyn std::any::Any)
        .downcast_ref::<sqlx::Error>()
        .and_then(sqlx::Error::as_database_error)
        .and_then(sqlx::error::DatabaseError::code)
        .is_some_and(|code| code == "55P03");
    if waited {
        Error::Busy(error.to_string())
    } else {
        Error::Storage(error.to_string())
    }
}

/// A pool of connections to a Postgres database, and whether a statement may
/// be prepared by name on them.
#[derive(Clone, Debug)]
pub struct Database {
    pool: PgPool,
    prepared: bool,
    within: Option<Within>,
}

/// The schema, and the role, a [`Database::within`] handle switches to at
/// the start of each transaction.
#[derive(Clone, Debug, Eq, PartialEq)]
struct Within {
    schema: String,
    role: String,
    /// The longest a statement waits for a lock, as `lock_timeout`.
    lock_wait: std::time::Duration,
}

/// The longest a switched transaction waits for any lock, unless
/// [`Database::waiting`] sets another: long enough for a write to finish,
/// short enough that writers queued behind a slow one give their
/// connections back.
pub const LOCK_WAIT: std::time::Duration = std::time::Duration::from_secs(5);

/// Whether `name` may be switched to: a plain lowercase identifier (a letter
/// or underscore, then letters, digits and underscores, 63 bytes at most, as
/// Postgres keeps a name) that names nothing of the server's own, so no
/// `pg_` name, `public`, `information_schema` or `postgres`. Only such a name
/// is put in a statement, since neither a role nor a `search_path` can be a
/// bound parameter of `SET`.
fn plain(name: &str) -> bool {
    let mut bytes = name.bytes();
    name.len() <= 63
        && !name.starts_with("pg_")
        && !["public", "information_schema", "postgres"].contains(&name)
        && bytes
            .next()
            .is_some_and(|first| first.is_ascii_lowercase() || first == b'_')
        && bytes.all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'_')
}

/// The options `location` connects with, and whether they check the
/// certificate because Cortex chose to: a database off this computer whose
/// URL names no `sslmode` (or `ssl-mode`) gets `verify-full`.
fn options(location: &storage::Postgres) -> Result<(PgConnectOptions, bool)> {
    let mut options: PgConnectOptions = location.url.parse().map_err(storage_error)?;
    let checked = !names_ssl_mode(&location.url) && !loopback(options.get_host());
    if checked {
        options = options.ssl_mode(sqlx::postgres::PgSslMode::VerifyFull);
    }
    if location.pooled {
        // A pooler passes on only the settings it keeps for each client,
        // and PgBouncer refuses a connection that sends any other.
        options = options.extra_float_digits(None).statement_cache_capacity(0);
    }
    Ok((options, checked))
}

/// Whether `url`'s query names an SSL mode, as `sslmode` or `ssl-mode`.
fn names_ssl_mode(url: &str) -> bool {
    url.split_once('?').is_some_and(|(_, query)| {
        query
            .split('&')
            .any(|pair| matches!(pair.split('=').next(), Some("sslmode" | "ssl-mode")))
    })
}

/// Whether `host` is this computer: a loopback name or address, or a socket
/// directory.
fn loopback(host: &str) -> bool {
    let bare = host.trim_start_matches('[').trim_end_matches(']');
    bare == "localhost"
        || bare.starts_with('/')
        || bare
            .parse::<std::net::IpAddr>()
            .is_ok_and(|address| address.is_loopback())
}

/// How long a pooled connection may sit idle and still be used without a
/// ping first.
pub const PING_AFTER_IDLE: std::time::Duration = std::time::Duration::from_secs(5);

impl Database {
    /// Connects to the database `location` names.
    ///
    /// **A database off this computer has its certificate checked**
    /// (`sslmode=verify-full`) unless the URL names an `sslmode` of its own.
    /// A provider whose certificate is signed by its own authority, as
    /// Supabase's and Amazon RDS's are, needs `sslrootcert` set to that
    /// authority's certificate, or `sslmode=require` to encrypt without the
    /// check.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the URL cannot be read or the database refuses
    /// the connection.
    pub async fn connect(location: &storage::Postgres) -> Result<Self> {
        let (options, checked) = options(location)?;
        let pool = PgPoolOptions::new()
            // A connection used a moment ago is sent its next query at
            // once; one idle longer is pinged first, as every one was, so a
            // connection a pooler or a network dropped is caught before use.
            // A hosted database is a round trip away, and the ping on every
            // acquire was one more on every read.
            .test_before_acquire(false)
            .before_acquire(|connection, held| {
                Box::pin(async move {
                    if held.idle_for >= PING_AFTER_IDLE {
                        sqlx::Connection::ping(connection).await?;
                    }
                    Ok(true)
                })
            })
            .connect_with(options)
            .await
            .map_err(|error| {
                let tls = matches!(error, sqlx::Error::Tls(_))
                    || error.to_string().to_lowercase().contains("certificate");
                if checked && tls {
                    Error::Storage(format!(
                        "{error}. Cortex checks a hosted database's certificate: set \
                         sslrootcert to your provider's certificate, or sslmode=require to \
                         encrypt without the check"
                    ))
                } else {
                    storage_error(error)
                }
            })?;
        Ok(Self::new(pool, location.pooled))
    }

    /// A database over `pool`, whose connections go through a
    /// transaction-mode pooler when `pooled` is set.
    #[must_use]
    pub fn new(pool: PgPool, pooled: bool) -> Self {
        Self {
            pool,
            prepared: !pooled,
            within: None,
        }
    }

    /// The same pool, held to `schema` and `role`: each transaction
    /// [`Database::begin`] starts takes `role` and sets `search_path` to
    /// `schema`, then `pg_temp`, for that transaction only, and refuses to go
    /// on unless `schema` is then the one it writes in. `pg_temp` comes last
    /// so a temporary table, which a pooled connection can carry from one
    /// transaction to the next, never hides one of the schema's tables.
    ///
    /// **What the connecting role needs.** The right to set `role`, which
    /// from Postgres 16 a role that is not a superuser holds only through
    /// `GRANT <role> TO <login> WITH SET TRUE`. Granted `WITH INHERIT FALSE`,
    /// with an empty `search_path` of its own, the login reaches no
    /// organization's tables without the switch.
    ///
    /// **How long it waits.** Every handle shares one pool, and a statement
    /// waiting on a lock holds its connection while it waits. So a switched
    /// transaction sets `lock_timeout` ([`LOCK_WAIT`] unless
    /// [`Database::waiting`] says otherwise), and a statement that would
    /// wait longer fails and gives its connection back. Engram's store also
    /// queues its own writers before they take a connection. Migrations take
    /// one lock for the whole database, so schemas opening after a release
    /// migrate one at a time.
    ///
    /// ```
    /// # async fn run(database: fusion_cortex_core::postgres::Database) -> fusion_cortex_core::Result<()> {
    /// let acme = database.within("org_0193a4", "org_0193a4_rw")?;
    /// assert_eq!(acme.schema(), Some("org_0193a4"));
    /// # Ok(())
    /// # }
    /// ```
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where `schema` or `role` is not a plain lowercase
    /// identifier, or names one of the server's own.
    pub fn within(&self, schema: &str, role: &str) -> Result<Self> {
        for name in [schema, role] {
            if !plain(name) {
                return Err(Error::Storage(format!(
                    "`{name}` is not a plain lowercase name, so it cannot be switched to"
                )));
            }
        }
        Ok(Self {
            within: Some(Within {
                schema: schema.to_owned(),
                role: role.to_owned(),
                lock_wait: LOCK_WAIT,
            }),
            ..self.clone()
        })
    }

    /// The same handle, waiting at most `wait` for a lock in each switched
    /// transaction. A handle not held to a schema waits as long as the
    /// server's own `lock_timeout` says, and this changes nothing.
    #[must_use]
    pub fn waiting(&self, wait: std::time::Duration) -> Self {
        let mut held = self.clone();
        if let Some(within) = &mut held.within {
            within.lock_wait = wait;
        }
        held
    }

    /// How long a switched transaction waits for a lock, where this handle
    /// is held to a schema.
    #[must_use]
    pub fn lock_wait(&self) -> Option<std::time::Duration> {
        self.within.as_ref().map(|within| within.lock_wait)
    }

    /// The schema this handle switches to, where it is held to one.
    #[must_use]
    pub fn schema(&self) -> Option<&str> {
        self.within.as_ref().map(|within| within.schema.as_str())
    }

    /// The role this handle switches to, where it is held to one.
    #[must_use]
    pub fn role(&self) -> Option<&str> {
        self.within.as_ref().map(|within| within.role.as_str())
    }

    /// The pool itself, for setting a database up and for tests. A statement
    /// run on it directly skips the switch a [`Database::within`] handle
    /// makes, so a store never uses it.
    #[doc(hidden)]
    #[must_use]
    pub fn pool(&self) -> &PgPool {
        &self.pool
    }

    /// Whether a statement may be prepared by name and kept for its next use.
    #[must_use]
    pub fn prepared(&self) -> bool {
        self.prepared
    }

    /// `sql` as a statement, prepared by name only where that is safe.
    pub fn query<'q>(&self, sql: impl SqlSafeStr) -> Query<'q, sqlx::Postgres, PgArguments> {
        sqlx::query(sql).persistent(self.prepared)
    }

    /// `sql` as a statement that reads one value, prepared by name only where
    /// that is safe.
    pub fn scalar<'q, O>(
        &self,
        sql: impl SqlSafeStr,
    ) -> QueryScalar<'q, sqlx::Postgres, O, PgArguments>
    where
        (O,): for<'r> sqlx::FromRow<'r, sqlx::postgres::PgRow>,
    {
        sqlx::query_scalar(sql).persistent(self.prepared)
    }

    /// Starts a transaction, switched to this handle's role and schema where
    /// it is held to them.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if no connection can be had, the role cannot be
    /// taken, or the schema does not exist or the role may not use it.
    pub async fn begin(&self) -> Result<sqlx::Transaction<'static, sqlx::Postgres>> {
        self.begin_with("BEGIN").await
    }

    /// Starts a read-only transaction that reads one snapshot from its first
    /// query to its end, switched as [`Database::begin`] switches it.
    /// Postgres's default isolation takes a new snapshot for each statement,
    /// so a read of several tables could see a write commit between two of
    /// them. The level is set by the `BEGIN`, because the role and schema
    /// are set by statements, and none may come before `SET TRANSACTION`.
    ///
    /// # Errors
    ///
    /// As [`Database::begin`].
    pub async fn snapshot(&self) -> Result<sqlx::Transaction<'static, sqlx::Postgres>> {
        self.begin_with("BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY")
            .await
    }

    async fn begin_with(
        &self,
        statement: &'static str,
    ) -> Result<sqlx::Transaction<'static, sqlx::Postgres>> {
        let Some(Within {
            schema,
            role,
            lock_wait,
        }) = &self.within
        else {
            return self.pool.begin_with(statement).await.map_err(storage_error);
        };
        // One round trip: the BEGIN, the switch, and the check that the
        // schema is the one the role reaches, as one simple query. A
        // schema the role may not use is left out of the path, as one that
        // does not exist is, and the next would be written in, so the check
        // fails the begin there, by dividing by the comparison, which is zero
        // where it fails (a constant `1 / 0` would be folded and fail every
        // time), and the connection is
        // rolled back before it goes back to the pool. `plain` admits no
        // quote, so quoting a name cannot be escaped, and the wait is a
        // number of milliseconds.
        let switched = format!(
            "{statement}; SET LOCAL ROLE \"{role}\"; SET LOCAL search_path = \"{schema}\", pg_temp; \
             SET LOCAL lock_timeout = {}; \
             SELECT 1 / (current_schema() IS NOT DISTINCT FROM '{schema}')::int",
            lock_wait.as_millis().max(1)
        );
        self.pool
            .begin_with(sqlx::AssertSqlSafe(switched))
            .await
            .map_err(|error| match &error {
                sqlx::Error::Database(database) if database.code().as_deref() == Some("22012") => {
                    Error::Storage(format!(
                        "the schema {schema} does not exist or the role {role} may not use it"
                    ))
                }
                _ => storage_error(error),
            })
    }

    /// Brings the schema of `component` up to date: runs each of `steps` past
    /// the version the database records, and records the new one.
    ///
    /// A step is never edited once released. A change to the schema is a new
    /// step at the end.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if a step fails, which leaves the schema as it was,
    /// or the database records a version past the steps given, as a newer
    /// release leaves it.
    pub async fn migrate(&self, component: &str, steps: &[&str]) -> Result<()> {
        // A schema already at this release's version opens without waiting on
        // the database-wide lock, so many schemas opening at once after a
        // restart do not queue behind each other.
        let mut transaction = self.begin().await?;
        let recorded: bool = self
            .scalar("SELECT to_regclass('cortex_migrations') IS NOT NULL")
            .fetch_one(&mut *transaction)
            .await
            .map_err(storage_error)?;
        if recorded {
            let held: Option<i32> = self
                .scalar("SELECT version FROM cortex_migrations WHERE component = $1")
                .bind(component)
                .fetch_optional(&mut *transaction)
                .await
                .map_err(storage_error)?;
            if held.and_then(|held| usize::try_from(held).ok()) == Some(steps.len()) {
                return transaction.commit().await.map_err(storage_error);
            }
        }
        transaction.commit().await.map_err(storage_error)?;
        let mut transaction = self.begin().await?;
        // A migration waits its turn however long it takes: a switched
        // transaction's lock_timeout bounds a write, not a release's steps.
        sqlx::raw_sql("SET LOCAL lock_timeout = 0")
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        self.query("SELECT pg_advisory_xact_lock($1)")
            .bind(MIGRATION_LOCK)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        sqlx::raw_sql(
            "CREATE TABLE IF NOT EXISTS cortex_migrations (
                 component TEXT PRIMARY KEY,
                 version INTEGER NOT NULL,
                 migrated_at TIMESTAMPTZ NOT NULL DEFAULT now()
             )",
        )
        .execute(&mut *transaction)
        .await
        .map_err(storage_error)?;
        let held: Option<i32> = self
            .scalar("SELECT version FROM cortex_migrations WHERE component = $1")
            .bind(component)
            .fetch_optional(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let held = usize::try_from(held.unwrap_or(0)).map_err(storage_error)?;
        if held > steps.len() {
            return Err(Error::Storage(format!(
                "the {component} schema is at version {held}, past the {} this release knows",
                steps.len()
            )));
        }
        if held == steps.len() {
            return transaction.commit().await.map_err(storage_error);
        }
        for step in &steps[held..] {
            sqlx::raw_sql(sqlx::AssertSqlSafe(*step))
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        self.query(
            "INSERT INTO cortex_migrations (component, version) VALUES ($1, $2)
             ON CONFLICT (component) DO UPDATE SET version = $2, migrated_at = now()",
        )
        .bind(component)
        .bind(i32::try_from(steps.len()).map_err(storage_error)?)
        .execute(&mut *transaction)
        .await
        .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)
    }
}

/// The variable that names a database for the Postgres conformance suites.
pub const TEST_DATABASE: &str = "CORTEX_POSTGRES_URL";

/// Runs `run` against a schema of its own in the database [`TEST_DATABASE`]
/// names, and drops the schema after, whether `run` passed or panicked.
/// Returns false, and runs nothing, when the variable is not set.
///
/// # Panics
///
/// If the variable is not a `postgres://` URL, the schema cannot be created
/// or dropped, or `run` panics.
#[doc(hidden)]
pub async fn in_scratch_schema<F, Run>(run: F) -> bool
where
    F: FnOnce(storage::Postgres) -> Run,
    Run: std::future::Future<Output = ()> + Send + 'static,
{
    let Ok(url) = std::env::var(TEST_DATABASE) else {
        eprintln!("skipped: set {TEST_DATABASE} to a Postgres database to run the Postgres suite");
        return false;
    };
    let Ok(storage::Location::Postgres(location)) = storage::Location::parse(&url) else {
        panic!("{TEST_DATABASE} is not a postgres:// URL");
    };
    let schema = format!("cortex_test_{}", crate::Id::new().0.simple());
    let admin = Database::connect(&location)
        .await
        .expect("the test database");
    // **`pgvector` goes in the database's default schema first**, where the
    // server has it. A store that finds the extension missing creates it in
    // the first schema of its search path, which here is the scratch schema,
    // and dropping that schema drops the extension under every suite running
    // beside it: "referenced function was concurrently dropped", as fusion#660's
    // first CI run showed. Two suites may race to create it, and the one that
    // loses finds it made, so the result is not read.
    let _ = sqlx::raw_sql(
        "DO $$ BEGIN
             IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector')
                AND NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
                 CREATE EXTENSION IF NOT EXISTS vector;
             END IF;
         END $$",
    )
    .execute(admin.pool())
    .await;
    sqlx::raw_sql(sqlx::AssertSqlSafe(format!("CREATE SCHEMA {schema}")))
        .execute(admin.pool())
        .await
        .expect("a scratch schema");
    let separator = if location.url.contains('?') { '&' } else { '?' };
    let scoped = storage::Postgres {
        pooled: location.pooled,
        url: format!("{}{separator}options[search_path]={schema}", location.url),
    };
    let outcome = tokio::spawn(run(scoped)).await;
    sqlx::raw_sql(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(admin.pool())
        .await
        .expect("the scratch schema dropped");
    admin.pool().close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error.into_panic());
    }
    true
}

#[cfg(test)]
mod tests {
    use super::{loopback, names_ssl_mode, options, plain};
    use crate::storage;

    #[test]
    fn a_remote_url_without_an_ssl_mode_connects_checking_the_certificate() {
        let mode = |url: &str| {
            let location = storage::Postgres {
                url: url.to_owned(),
                pooled: false,
            };
            let (options, checked) = options(&location).unwrap();
            (format!("{:?}", options.get_ssl_mode()), checked)
        };
        assert_eq!(
            mode("postgres://u@db.example.com/cortex"),
            ("VerifyFull".to_owned(), true)
        );
        assert_eq!(
            mode("postgres://u@db.example.com/cortex?sslmode=require"),
            ("Require".to_owned(), false)
        );
        assert_eq!(
            mode("postgres://u@db.example.com/cortex?ssl-mode=disable"),
            ("Disable".to_owned(), false)
        );
        assert_eq!(
            mode("postgres://u@localhost/cortex"),
            ("Prefer".to_owned(), false)
        );
    }

    #[test]
    fn only_a_database_off_this_computer_is_checked_by_default() {
        for host in [
            "localhost",
            "127.0.0.1",
            "127.8.0.1",
            "::1",
            "[::1]",
            "/tmp",
        ] {
            assert!(loopback(host), "{host}");
        }
        for host in [
            "db.example.supabase.co",
            "10.0.0.4",
            "localhost.example.com",
        ] {
            assert!(!loopback(host), "{host}");
        }
        assert!(names_ssl_mode("postgres://h/d?sslmode=require"));
        assert!(names_ssl_mode(
            "postgres://h/d?pooler=transaction&sslmode=disable"
        ));
        assert!(names_ssl_mode("postgres://h/d?ssl-mode=require"));
        assert!(!names_ssl_mode("postgres://h/d?sslrootcert=/ca.pem"));
        assert!(!names_ssl_mode("postgres://h/sslmode"));
    }

    #[tokio::test]
    async fn a_snapshot_reads_none_of_what_commits_after_its_first_query() {
        super::in_scratch_schema(|location| async move {
            let database = super::Database::connect(&location).await.unwrap();
            let count = "SELECT count(*) FROM notes";
            let mut setup = database.begin().await.unwrap();
            sqlx::raw_sql("CREATE TABLE notes (body text)")
                .execute(&mut *setup)
                .await
                .unwrap();
            setup.commit().await.unwrap();

            let mut snapshot = database.snapshot().await.unwrap();
            let before: i64 = database
                .scalar(count)
                .fetch_one(&mut *snapshot)
                .await
                .unwrap();
            let mut write = database.begin().await.unwrap();
            sqlx::raw_sql("INSERT INTO notes VALUES ('later')")
                .execute(&mut *write)
                .await
                .unwrap();
            write.commit().await.unwrap();
            let after: i64 = database
                .scalar(count)
                .fetch_one(&mut *snapshot)
                .await
                .unwrap();
            assert_eq!(before, after, "one snapshot from the first query");
            let refused = sqlx::raw_sql("INSERT INTO notes VALUES ('no')")
                .execute(&mut *snapshot)
                .await;
            assert!(refused.is_err(), "a snapshot is read-only");
            drop(snapshot);

            let mut fresh = database.begin().await.unwrap();
            let now: i64 = database.scalar(count).fetch_one(&mut *fresh).await.unwrap();
            assert_eq!(now, before + 1);
        })
        .await;
    }

    #[test]
    fn only_a_plain_lowercase_name_is_switched_to() {
        for name in ["org_0193a4", "_held", "org_0193a4_rw", "publicity"] {
            assert!(plain(name), "{name}");
        }
        let long = "a".repeat(64);
        for name in [
            "",
            "Org",
            "9org",
            "org-x",
            "org\"; DROP",
            "org x",
            "public",
            "pg_catalog",
            "pg_write_server_files",
            "information_schema",
            "postgres",
            long.as_str(),
        ] {
            assert!(!plain(name), "{name}");
        }
    }
}
