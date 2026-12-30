//! The nearest facts by meaning, through `pgvector` where the database has it.

use fusion_cortex_core::{embed::Embedding, postgres::Database, Error, Result};
use sqlx::{PgConnection, Row};

use super::{
    lock,
    rows::{identifier, literal, storage_error},
    Postgres, Vectors, INDEXED,
};
use crate::{Fact, Scope};

/// The name of the HNSW index for one model at one length: a 64-bit FNV-1a
/// hash of the two, so any model name makes a short identifier.
fn index_name(model: &str, dimensions: usize) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in model.bytes().chain(dimensions.to_le_bytes()) {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!("facts_embedding_{hash:016x}")
}

/// The name a `CREATE INDEX IF NOT EXISTS <name> ON ...` statement gives.
pub(super) fn created_index(sql: &str) -> &str {
    sql.split_whitespace().nth(5).unwrap_or_default()
}

/// Decides how the store at `database` scores vectors, under the write lock:
/// with `pgvector` where the schema has its column already, or where
/// `pgvector` is wanted and the extension is installed or can be created,
/// and in Rust otherwise. Also says whether the extension filters inside its
/// index scan.
///
/// **A store held to one schema never creates the extension.** Its
/// `search_path` names that schema alone, so the extension would land there,
/// and every other schema in the database would then depend on one
/// organization's schema, and lose its vectors when that schema is dropped.
/// It uses the extension where it is installed already, in a schema its role
/// may use, and says so where its role may not.
pub(super) async fn vectors(database: &Database, pgvector: bool) -> Result<(Vectors, bool)> {
    let mut transaction = database.begin().await?;
    lock(database, &mut transaction).await?;
    let column: bool = database
        .scalar(
            "SELECT EXISTS (
                 SELECT 1 FROM information_schema.columns
                 WHERE table_schema = current_schema()
                   AND table_name = 'facts' AND column_name = 'embedding_vector'
             )",
        )
        .fetch_one(&mut *transaction)
        .await
        .map_err(storage_error)?;
    let mut installed = extension(database, &mut transaction).await?;
    if !column && pgvector && installed.is_none() && database.schema().is_none() {
        let available: bool = database
            .scalar("SELECT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector')")
            .fetch_one(&mut *transaction)
            .await
            .map_err(storage_error)?;
        if available {
            // A role without the privilege to create it is refused, and the
            // savepoint keeps the refusal from ending the transaction.
            let mut attempt = sqlx::Connection::begin(&mut *transaction)
                .await
                .map_err(storage_error)?;
            match sqlx::raw_sql("CREATE EXTENSION IF NOT EXISTS vector")
                .execute(&mut *attempt)
                .await
            {
                Ok(_) => attempt.commit().await.map_err(storage_error)?,
                Err(_) => attempt.rollback().await.map_err(storage_error)?,
            }
            installed = extension(database, &mut transaction).await?;
        }
    }
    if let (Some((schema, _)), Some(within)) = (&installed, database.schema()) {
        if column || pgvector {
            let usable: bool = database
                .scalar("SELECT has_schema_privilege($1, 'USAGE')")
                .bind(schema)
                .fetch_one(&mut *transaction)
                .await
                .map_err(storage_error)?;
            if !usable {
                return Err(Error::Storage(format!(
                    "pgvector is installed in the schema {schema}, which the role for {within} \
                     may not use: grant it USAGE on {schema}"
                )));
            }
        }
    }
    let chosen = match installed {
        Some((schema, version)) if column || pgvector => {
            if !column {
                let quoted = identifier(&schema);
                sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
                    "ALTER TABLE facts ADD COLUMN IF NOT EXISTS embedding_vector {quoted}.vector
                     GENERATED ALWAYS AS (
                         CASE WHEN cardinality(embedding) > 0 THEN embedding::{quoted}.vector END
                     ) STORED"
                )))
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
            }
            (Vectors::Pgvector(schema), iterative(&version))
        }
        _ => (Vectors::Rust, false),
    };
    transaction.commit().await.map_err(storage_error)?;
    Ok(chosen)
}

/// The schema `pgvector` is installed in, and its version, where it is.
pub(super) async fn extension(
    database: &Database,
    connection: &mut PgConnection,
) -> Result<Option<(String, String)>> {
    let row = database
        .query(
            "SELECT namespace.nspname AS schema, extension.extversion AS version
             FROM pg_extension extension
             JOIN pg_namespace namespace ON namespace.oid = extension.extnamespace
             WHERE extension.extname = 'vector'",
        )
        .fetch_optional(&mut *connection)
        .await
        .map_err(storage_error)?;
    row.map(|row| {
        Ok((
            row.try_get("schema").map_err(storage_error)?,
            row.try_get("version").map_err(storage_error)?,
        ))
    })
    .transpose()
}

/// Whether `pgvector` at `version` filters inside its index scan, which 0.8.0
/// added.
pub(super) fn iterative(version: &str) -> bool {
    let mut parts = version
        .split('.')
        .map(|part| part.parse::<u32>().unwrap_or(0));
    let major = parts.next().unwrap_or(0);
    let minor = parts.next().unwrap_or(0);
    (major, minor) >= (0, 8)
}

impl Postgres {
    /// How this store scores vectors.
    #[must_use]
    pub fn vectors(&self) -> &Vectors {
        &self.vectors
    }

    /// Creates the HNSW index for `embedding`'s model and length, where it
    /// is missing, so `nearest` for that model orders by the index. The
    /// index is partial, over that model's rows, and casts the column to the
    /// model's length, which an HNSW index needs.
    pub(super) async fn index(
        &self,
        connection: &mut PgConnection,
        embedding: &Embedding,
    ) -> Result<Option<String>> {
        let Vectors::Pgvector(schema) = &self.vectors else {
            return Ok(None);
        };
        let dimensions = embedding.values.len();
        if dimensions > INDEXED {
            return Ok(None);
        }
        let name = index_name(&embedding.model, dimensions);
        if self.held(&name)? {
            return Ok(None);
        }
        let schema = identifier(schema);
        sqlx::raw_sql(sqlx::AssertSqlSafe(format!(
            "CREATE INDEX IF NOT EXISTS {name} ON facts
             USING hnsw ((embedding_vector::{schema}.vector({dimensions})) {schema}.vector_cosine_ops)
             WHERE embedding_model = {model} AND {schema}.vector_dims(embedding_vector) = {dimensions}",
            model = literal(&embedding.model)?,
        )))
        .execute(&mut *connection)
        .await
        .map_err(storage_error)?;
        Ok(Some(name))
    }

    /// The facts embedded by `query`'s model, ordered by `<=>`.
    ///
    /// **An answer shorter than `most` is asked for again without the
    /// index.** The index holds every scope's facts, and its scan stops after
    /// so many (`hnsw.max_scan_tuples`, or `hnsw.ef_search` before pgvector
    /// 0.8), so the facts of a small scope may lie past where it stops. The
    /// second question scores each readable fact, which a small scope has few
    /// of.
    pub(super) async fn nearest_by_pgvector(
        &self,
        schema: &str,
        query: &Embedding,
        scopes: &[Scope],
        most: usize,
    ) -> Result<Vec<(Fact, f32)>> {
        let schema = identifier(schema);
        let dimensions = query.values.len();
        // The model and length are written into the statement, so the
        // planner matches it with the partial index for them.
        let distance = format!(
            "(embedding_vector::{schema}.vector({dimensions}))
                 OPERATOR({schema}.<=>) $1::real[]::{schema}.vector({dimensions})"
        );
        let model = literal(&query.model)?;
        let asking = |order: &str| {
            format!(
                concat!(
                    "SELECT ",
                    fact_columns!(),
                    ", {distance} AS distance
                 FROM facts
                 WHERE superseded_by IS NULL
                   AND embedding_model = {model}
                   AND {schema}.vector_dims(embedding_vector) = {dimensions}
                   AND EXISTS (
                       SELECT 1 FROM unnest($2::text[], $3::text[]) AS readable (kind, name)
                       WHERE readable.kind = facts.scope
                         AND readable.name IS NOT DISTINCT FROM facts.scope_name
                   )
                 ORDER BY {order}
                 LIMIT $4"
                ),
                distance = distance,
                dimensions = dimensions,
                model = model,
                schema = schema,
                order = order,
            )
        };
        // The index orders by the distance alone, never by a sum of it.
        let exact = format!("({distance}) + 0");
        let mut transaction = self.database.snapshot().await?;
        if self.iterative {
            sqlx::raw_sql("SET LOCAL hnsw.iterative_scan = strict_order")
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
        }
        let mut rows = Vec::new();
        for order in ["distance", exact.as_str()] {
            rows = self
                .database
                .query(sqlx::AssertSqlSafe(asking(order)))
                .bind(&query.values)
                .bind(scopes.iter().map(Scope::kind).collect::<Vec<_>>())
                .bind(scopes.iter().map(Scope::name).collect::<Vec<_>>())
                .bind(i64::try_from(most).unwrap_or(i64::MAX))
                .fetch_all(&mut *transaction)
                .await
                .map_err(storage_error)?;
            if rows.len() >= most {
                break;
            }
        }
        let distances: Vec<f64> = rows
            .iter()
            .map(|row| row.try_get("distance").map_err(storage_error))
            .collect::<Result<_>>()?;
        let facts = self.read(&mut transaction, rows).await?;
        transaction.commit().await.map_err(storage_error)?;
        #[expect(
            clippy::cast_possible_truncation,
            reason = "a cosine, from -1 to 1, which an f32 holds"
        )]
        let ranked = facts
            .into_iter()
            .zip(distances)
            .map(|(fact, distance)| (fact, (1.0 - distance) as f32))
            .collect();
        Ok(ranked)
    }
}
