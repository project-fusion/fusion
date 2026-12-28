//! Contests: which facts contradict which, and how each one ends.

use std::collections::HashMap;

use chrono::{DateTime, Utc};
use fusion_cortex_core::{Error, Id, Result};
use sqlx::{PgConnection, Row};

use super::{
    graph::{links_from, HEADS},
    rows::{scope, storage_error, trust, uuids},
    Postgres,
};
use crate::{Fact, Scope, Trust};

/// Every open contest of the current facts whose ids the SQL `asked`
/// selects, made by them or against them, as rows of `fact`, which contests,
/// and `contested`. A contest counts only where the fact that makes it is
/// current, and follows the contested fact's chain, as
/// [`Postgres::facts_in_contest`] reads it: one of a replaced fact is of the
/// fact that stands in its place. It is a `SELECT` over `facts` and
/// `fact_contests`, which readers of a shared store use too.
#[must_use]
pub fn open_contests(asked: &'static str) -> String {
    // Back from each fact to all it replaced, for the contests against it,
    // and on from each fact it contests to the one that stands. `UNION` ends
    // a cycle. One that ends nowhere keeps the fact it names, so what
    // contests it never reads as settled.
    format!(
        "WITH RECURSIVE mine AS (
             SELECT id, contests FROM facts WHERE superseded_by IS NULL AND id IN ({asked})
         ),
         back (start, id) AS (
             SELECT id, id FROM mine
             UNION SELECT back.start, older.id
                 FROM back JOIN facts older ON older.superseded_by = back.id
         ),
         made (fact, contested) AS (
             SELECT id, contests FROM mine WHERE contests IS NOT NULL
             UNION SELECT fc.fact, fc.contested FROM fact_contests fc JOIN mine ON mine.id = fc.fact
         ),
         walk (start, id, next) AS (
             SELECT id, id, superseded_by FROM facts WHERE id IN (SELECT contested FROM made)
             UNION SELECT walk.start, newer.id, newer.superseded_by
                 FROM walk JOIN facts newer ON newer.id = walk.next
         ),
         named (fact, contested) AS (
             SELECT made.fact, COALESCE(walk.id, made.contested)
                 FROM made LEFT JOIN walk ON walk.start = made.contested AND walk.next IS NULL
             UNION SELECT rival.id, back.start
                 FROM back JOIN facts rival ON rival.contests = back.id
                 WHERE rival.superseded_by IS NULL
             UNION SELECT rival.id, back.start
                 FROM back JOIN fact_contests fc ON fc.contested = back.id
                     JOIN facts rival ON rival.id = fc.fact
                 WHERE rival.superseded_by IS NULL
         )
         SELECT fact, contested FROM named WHERE fact <> contested"
    )
}

impl Postgres {
    /// Each contest past a fact's first: the fact, and the fact it
    /// contests.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn further_contests(&self) -> Result<Vec<(Id, Id)>> {
        let mut transaction = self.database.begin().await?;
        let pairs = self
            .database
            .query("SELECT fact, contested FROM fact_contests ORDER BY recorded_at, fact")
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?
            .iter()
            .map(|row| -> Result<(Id, Id)> {
                Ok((
                    Id(row.try_get("fact").map_err(storage_error)?),
                    Id(row.try_get("contested").map_err(storage_error)?),
                ))
            })
            .collect::<Result<Vec<_>>>()?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(pairs)
    }

    /// [`Postgres::facts_in_contest`], with the owner of each fact that has
    /// one, read in one batch.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn facts_in_contest_owned(&self) -> Result<(Vec<Fact>, HashMap<Id, String>)> {
        // The facts in contest, and the current head of each one's chain: a
        // contest of a replaced fact follows its chain to what stands.
        let chosen = "WITH RECURSIVE named AS (
            SELECT unnest(ARRAY[f.id, f.contests]) AS id FROM facts f
                WHERE f.contests IS NOT NULL AND f.superseded_by IS NULL
            UNION SELECT unnest(ARRAY[fc.fact, fc.contested]) FROM fact_contests fc
                JOIN facts f ON f.id = fc.fact WHERE f.superseded_by IS NULL
        ),
        walk (start, id, next, depth) AS (
            SELECT id, id, superseded_by, 0 FROM facts WHERE id IN (SELECT id FROM named)
            UNION ALL
            SELECT walk.start, f.id, f.superseded_by, walk.depth + 1
                FROM walk JOIN facts f ON f.id = walk.next WHERE walk.depth < 100
        ),
        chosen AS (SELECT id FROM named UNION SELECT id FROM walk WHERE next IS NULL)";
        let [facts, sources, reinforcements] = self.fact_statements(chosen, true);
        let heads = format!("{chosen} SELECT start, id FROM walk WHERE next IS NULL");
        let sets = self
            .answers(&[facts, sources, reinforcements, heads])
            .await?;
        let (mut facts, owners) = self.facts_answered(&sets)?;
        let mut head = HashMap::new();
        for row in &sets[3] {
            let start: uuid::Uuid = row.try_get("start").map_err(storage_error)?;
            let id: uuid::Uuid = row.try_get("id").map_err(storage_error)?;
            head.insert(start, id);
        }
        for fact in &mut facts {
            if let Some(contested) = fact.contests {
                if let Some(&current) = head.get(&contested.0) {
                    if current != fact.id.0 {
                        fact.contests = Some(Id(current));
                    }
                }
            }
        }
        Ok((facts, owners))
    }

    /// Every current fact in an open contest, as the one that contests or
    /// the one contested, read in one snapshot. A contest counts only where
    /// the fact that makes it is current: a replaced fact contests nothing.
    ///
    /// **A contest follows the contested fact's chain** (as the store keeps
    /// it: a third fact's contest of a replaced fact stays): the current
    /// version is read in its place, and the contesting fact's `contests`
    /// column names that version, so a reader pairs the two that stand. A
    /// contest kept as a row is shown when it takes the column.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn facts_in_contest(&self) -> Result<Vec<Fact>> {
        Ok(self.facts_in_contest_owned().await?.0)
    }

    /// For each of `facts`, the facts on the other side of its open
    /// contests: those it contests and those that contest it, in a column or
    /// a row. A contest counts only where the fact that makes it is current,
    /// and one of a replaced fact is of the fact that stands in its place, as
    /// [`Postgres::facts_in_contest`] reads it. A replaced fact, or one in no
    /// contest, is not in the map.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn contests_of(&self, facts: &[Id]) -> Result<HashMap<Id, Vec<Id>>> {
        let mut found: HashMap<Id, Vec<Id>> = HashMap::new();
        if facts.is_empty() {
            return Ok(found);
        }
        let ids: Vec<uuid::Uuid> = facts.iter().map(|fact| fact.0).collect();
        let mut transaction = self.database.begin().await?;
        let rows = self
            .database
            .query(sqlx::AssertSqlSafe(open_contests(
                "SELECT unnest($1::uuid[])",
            )))
            .bind(&ids)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        transaction.commit().await.map_err(storage_error)?;
        for row in rows {
            let fact = Id(row.try_get("fact").map_err(storage_error)?);
            let contested = Id(row.try_get("contested").map_err(storage_error)?);
            for (one, other) in [(fact, contested), (contested, fact)] {
                if facts.contains(&one) {
                    let others = found.entry(one).or_default();
                    if !others.contains(&other) {
                        others.push(other);
                    }
                }
            }
        }
        Ok(found)
    }

    /// Whether the facts `a` and `b` are in contest, either way, in a
    /// column or a row, as [`Postgres::contest`] asks before it records one:
    /// a contest made of an older version of either is the same contest.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn contested_pair(&self, a: Id, b: Id) -> Result<bool> {
        let mut transaction = self.database.begin().await?;
        let found = self.in_contest(&mut transaction, a.0, b.0).await?
            || self.in_contest_by_heads(&mut transaction, a.0, b.0).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(found)
    }

    /// Records a contest between the current facts `fact` and `earlier`, as
    /// `contest::check` found them, where both are of one scope and
    /// neither contests the other: the less trusted contests the more
    /// trusted, as consolidation points a contest, and at one trust the
    /// later written contests the earlier. A fact's first contest goes in
    /// its `contests` column and each further one in `fact_contests`. It
    /// replaces neither: a person settles it. Whether it recorded one.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn contest(&self, fact: Id, earlier: Id) -> Result<bool> {
        if fact == earlier {
            return Ok(false);
        }
        let mut transaction = self.write().await?;
        let rows = self
            .database
            .query(
                "SELECT id, seq, trust FROM facts
                     WHERE id = ANY($1::uuid[]) AND superseded_by IS NULL
                     ORDER BY id FOR UPDATE",
            )
            .bind(vec![fact.0, earlier.0])
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        if rows.len() != 2 {
            transaction.commit().await.map_err(storage_error)?;
            return Ok(false);
        }
        let standing = |row: &sqlx::postgres::PgRow| -> Result<(Trust, i64, uuid::Uuid)> {
            let trust: Option<String> = row.try_get("trust").map_err(storage_error)?;
            Ok((
                trust.as_deref().and_then(Trust::parse).unwrap_or_default(),
                row.try_get("seq").map_err(storage_error)?,
                row.try_get("id").map_err(storage_error)?,
            ))
        };
        let (a, b) = (standing(&rows[0])?, standing(&rows[1])?);
        // The less trusted contests; at one trust, the later written does.
        let (challenger, held) = if (a.0, std::cmp::Reverse(a.1)) < (b.0, std::cmp::Reverse(b.1)) {
            (a.2, b.2)
        } else {
            (b.2, a.2)
        };
        // A pair already in contest, either way, in a column or a row, stays
        // as it is.
        if self.in_contest(&mut transaction, challenger, held).await?
            || self
                .in_contest_by_heads(&mut transaction, challenger, held)
                .await?
        {
            transaction.commit().await.map_err(storage_error)?;
            return Ok(false);
        }
        // Its first contest goes in its column, which every reader reads;
        // each further one is a row, which the column takes when its own
        // contest ends.
        let contested = self
            .database
            .query(
                "UPDATE facts AS challenger SET contests = $2
                     FROM facts AS held
                     WHERE challenger.id = $1 AND held.id = $2
                       AND challenger.contests IS NULL
                       AND challenger.superseded_by IS NULL AND held.superseded_by IS NULL
                       AND challenger.scope IS NOT DISTINCT FROM held.scope
                       AND challenger.scope_name IS NOT DISTINCT FROM held.scope_name",
            )
            .bind(challenger)
            .bind(held)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?
            .rows_affected()
            == 1
            || self
                .database
                .query(
                    "INSERT INTO fact_contests (fact, contested)
                         SELECT challenger.id, held.id FROM facts AS challenger, facts AS held
                         WHERE challenger.id = $1 AND held.id = $2
                           AND challenger.contests IS NOT NULL
                           AND challenger.superseded_by IS NULL AND held.superseded_by IS NULL
                           AND challenger.scope IS NOT DISTINCT FROM held.scope
                           AND challenger.scope_name IS NOT DISTINCT FROM held.scope_name
                     ON CONFLICT DO NOTHING",
                )
                .bind(challenger)
                .bind(held)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?
                .rows_affected()
                == 1;
        if contested {
            self.log_facts(&mut transaction, "fact.contested", &[challenger])
                .await?;
        }
        transaction.commit().await.map_err(storage_error)?;
        Ok(contested)
    }

    /// What a new fact `fact` at `trust` does to the head of `old`'s
    /// lineage: supersedes it, where it is trusted as much and, in shared
    /// mode, has the same one author, or contests it otherwise. Returns the
    /// fact it contests, or the head it superseded.
    pub(super) async fn replacing(
        &self,
        connection: &mut PgConnection,
        fact: &Fact,
        scope: &Scope,
        trust: Trust,
        old: Id,
    ) -> Result<(Option<Id>, Option<uuid::Uuid>)> {
        let links = self.chain(connection, old).await?;
        let Some(head) = crate::store::head(&links, old) else {
            return Ok((fact.contests, None));
        };
        self.same_scope(connection, head, scope).await?;
        let standing = self.fact_trust(connection, head).await?.unwrap_or_default();
        let owner = self
            .owner_of_sources(connection, &uuids(&fact.derived_from))
            .await?;
        let allowed = self
            .may_supersede(connection, head, owner.as_deref())
            .await?;
        if standing > trust || !allowed {
            return Ok((Some(head), None));
        }
        self.database
            .query(self.replacement())
            .bind(fact.id.0)
            .bind(head.0)
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?;
        Ok((fact.contests, Some(head.0)))
    }

    /// Makes current again each fact the lineages of `facts` replaced with a
    /// less trusted one, and marks the newer fact as contesting each, as
    /// [`crate::given_back`] reads them.
    ///
    /// In shared mode a line behind a fact ends where a person settled a
    /// contest, so what they decided stays decided, between two facts of one
    /// owner too: where the fact that stood is no longer trusted, it is held
    /// and the other stays replaced. `settled` says so and the
    /// owners alone cannot: once both accounts are deleted, both facts have
    /// the one name [`crate::DELETED_ACCOUNT`]. Returns the facts made current
    /// again, and the ones that contest them.
    pub(super) async fn unsupersede(
        &self,
        connection: &mut PgConnection,
        facts: &[uuid::Uuid],
    ) -> Result<(Vec<uuid::Uuid>, Vec<uuid::Uuid>)> {
        if facts.is_empty() {
            return Ok((Vec::new(), Vec::new()));
        }
        let sql = if self.shared {
            "WITH RECURSIVE
             ahead (id, superseded_by) AS (
                 SELECT id, superseded_by FROM facts WHERE id = ANY($1::uuid[])
                 UNION
                 SELECT facts.id, facts.superseded_by
                 FROM facts JOIN ahead ON facts.id = ahead.superseded_by
             ),
             lineage (id, owner) AS (
                 SELECT facts.id, facts.owner FROM facts JOIN ahead ON ahead.id = facts.id
                 WHERE facts.superseded_by IS NULL
                 UNION
                 SELECT facts.id, facts.owner
                 FROM facts JOIN lineage ON facts.superseded_by = lineage.id
                 WHERE NOT facts.settled AND facts.owner IS NOT DISTINCT FROM lineage.owner
             )
             SELECT id, superseded_by, trust FROM facts
             WHERE id IN (SELECT id FROM lineage) ORDER BY seq"
        } else {
            "WITH RECURSIVE
             ahead (id, superseded_by) AS (
                 SELECT id, superseded_by FROM facts WHERE id = ANY($1::uuid[])
                 UNION
                 SELECT facts.id, facts.superseded_by
                 FROM facts JOIN ahead ON facts.id = ahead.superseded_by
             ),
             lineage (id) AS (
                 SELECT id FROM ahead WHERE superseded_by IS NULL
                 UNION
                 SELECT facts.id FROM facts JOIN lineage ON facts.superseded_by = lineage.id
             )
             SELECT id, superseded_by, trust FROM facts
             WHERE id IN (SELECT id FROM lineage) ORDER BY seq"
        };
        let rows = self
            .database
            .query(sql)
            .bind(facts)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        let held = rows
            .iter()
            .map(|row| {
                let next: Option<uuid::Uuid> =
                    row.try_get("superseded_by").map_err(storage_error)?;
                Ok(crate::Link {
                    id: Id(row.try_get("id").map_err(storage_error)?),
                    superseded_by: next.map(Id),
                    trust: trust(row)?.unwrap_or_default(),
                })
            })
            .collect::<Result<Vec<_>>>()?;
        let (mut revived, mut contesting) = (Vec::new(), Vec::new());
        for back in crate::given_back(&crate::store::heads(&held), &held) {
            let older = uuids(&back.older);
            self.database
                .query("UPDATE facts SET superseded_by = NULL WHERE id = ANY($1::uuid[])")
                .bind(&older)
                .execute(&mut *connection)
                .await
                .map_err(storage_error)?;
            // The most trusted first, which the column takes where it is empty.
            let others = back.older.iter().filter(|id| **id != back.contests);
            for contested in std::iter::once(&back.contests).chain(others) {
                self.add_contest(connection, back.newer.0, contested.0)
                    .await?;
            }
            revived.extend(older);
            contesting.push(back.newer.0);
        }
        Ok((revived, contesting))
    }

    /// The supersession links along the lineage from `from` on, by id: the
    /// fact itself and each fact after it, empty for an unknown id. `UNION`
    /// keeps each row once, so a cycle ends the walk.
    pub(super) async fn chain(
        &self,
        connection: &mut PgConnection,
        from: Id,
    ) -> Result<HashMap<Id, Option<Id>>> {
        let rows = self
            .database
            .query(
                "WITH RECURSIVE chain (id, superseded_by) AS (
                     SELECT id, superseded_by FROM facts WHERE id = $1
                     UNION
                     SELECT facts.id, facts.superseded_by
                     FROM facts JOIN chain ON facts.id = chain.superseded_by
                 )
                 SELECT id, superseded_by FROM chain",
            )
            .bind(from.0)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        links_from(&rows)
    }

    /// The supersession links of the facts `ids` names, or, with `successors`,
    /// of the facts whose successor `ids` names, by id.
    pub(super) async fn links_of(
        &self,
        connection: &mut PgConnection,
        ids: &[uuid::Uuid],
        successors: bool,
    ) -> Result<HashMap<Id, Option<Id>>> {
        let sql = if successors {
            "SELECT id, superseded_by FROM facts WHERE superseded_by = ANY($1::uuid[])"
        } else {
            "SELECT id, superseded_by FROM facts WHERE id = ANY($1::uuid[])"
        };
        let rows = self
            .database
            .query(sql)
            .bind(ids)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        links_from(&rows)
    }
}

impl Postgres {
    pub(super) async fn pairs(
        &self,
        connection: &mut PgConnection,
        sql: &'static str,
        ids: &[uuid::Uuid],
    ) -> Result<Vec<(uuid::Uuid, uuid::Uuid)>> {
        if ids.is_empty() {
            return Ok(Vec::new());
        }
        self.database
            .query(sql)
            .bind(ids)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?
            .iter()
            .map(|row| -> Result<(uuid::Uuid, uuid::Uuid)> {
                Ok((
                    row.try_get("fact").map_err(storage_error)?,
                    row.try_get("contested").map_err(storage_error)?,
                ))
            })
            .collect()
    }

    /// Ends exactly the contests `pairs` names, each a fact and the fact it
    /// contests, in its column or its row, and then promotes the oldest
    /// remaining row of each fact whose column it emptied, so a fact's
    /// column is set whenever any contest of its is open. Every way a
    /// contest ends goes through here. Returns the facts left contesting
    /// nothing, for the caller to log as `fact.uncontested`.
    pub(super) async fn settle_pairs(
        &self,
        connection: &mut PgConnection,
        pairs: &[(uuid::Uuid, uuid::Uuid)],
    ) -> Result<Vec<uuid::Uuid>> {
        if pairs.is_empty() {
            return Ok(Vec::new());
        }
        let (fact, contested): (Vec<uuid::Uuid>, Vec<uuid::Uuid>) = pairs.iter().copied().unzip();
        let cleared: Vec<uuid::Uuid> = self
            .database
            .scalar(
                "UPDATE facts SET contests = NULL
                     FROM unnest($1::uuid[], $2::uuid[]) AS ended (fact, contested)
                     WHERE facts.id = ended.fact AND facts.contests = ended.contested
                 RETURNING facts.id",
            )
            .bind(&fact)
            .bind(&contested)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        self.database
            .query(
                "DELETE FROM fact_contests fc
                     USING unnest($1::uuid[], $2::uuid[]) AS ended (fact, contested)
                     WHERE fc.fact = ended.fact AND fc.contested = ended.contested",
            )
            .bind(&fact)
            .bind(&contested)
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?;
        let promoted = self.promote(connection, &cleared).await?;
        Ok(cleared
            .into_iter()
            .filter(|id| !promoted.contains(id))
            .collect())
    }

    /// Ends each contest `fact` makes of a fact it has replaced, which it may
    /// name by an older version. Returns what [`Postgres::settle_pairs`] does.
    pub(super) async fn end_replaced(
        &self,
        connection: &mut PgConnection,
        fact: Id,
    ) -> Result<Vec<uuid::Uuid>> {
        let mut ending = Vec::new();
        for (challenger, contested) in self.outgoing(connection, &[fact.0]).await? {
            let links = self.chain(connection, Id(contested)).await?;
            if crate::store::head(&links, Id(contested)) == Some(fact) {
                ending.push((challenger, contested));
            }
        }
        self.settle_pairs(connection, &ending).await
    }

    /// Moves the oldest row of each of `facts` whose column is empty into
    /// the column, whether or not the fact is current, so one revived later
    /// reads as contesting what it does. Returns the facts it promoted a row
    /// for.
    async fn promote(
        &self,
        connection: &mut PgConnection,
        facts: &[uuid::Uuid],
    ) -> Result<Vec<uuid::Uuid>> {
        if facts.is_empty() {
            return Ok(Vec::new());
        }
        let promoted: Vec<uuid::Uuid> = self
            .database
            .scalar(
                "WITH oldest AS (
                     SELECT DISTINCT ON (fc.fact) fc.fact, fc.contested
                         FROM fact_contests fc JOIN facts f ON f.id = fc.fact
                         WHERE fc.fact = ANY($1::uuid[]) AND f.contests IS NULL
                         ORDER BY fc.fact, fc.recorded_at, fc.contested
                 ),
                 moved AS (
                     DELETE FROM fact_contests fc USING oldest
                         WHERE fc.fact = oldest.fact AND fc.contested = oldest.contested
                         RETURNING fc.fact, fc.contested
                 )
                 UPDATE facts SET contests = moved.contested
                     FROM moved WHERE facts.id = moved.fact
                 RETURNING facts.id",
            )
            .bind(facts)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        Ok(promoted)
    }

    /// Records that `fact` contests `held`, for a write that has decided it:
    /// in `fact`'s column where it is empty, else as a row, so a contest
    /// already open is never overwritten, and nothing where the two are in
    /// contest already, either way.
    pub(super) async fn add_contest(
        &self,
        connection: &mut PgConnection,
        fact: uuid::Uuid,
        held: uuid::Uuid,
    ) -> Result<()> {
        if fact == held || self.in_contest(connection, fact, held).await? {
            return Ok(());
        }
        // A contest of an older version of either is the same contest: what
        // each already contests is compared by the heads of their chains.
        if self.in_contest_by_heads(connection, fact, held).await? {
            return Ok(());
        }
        let set = self
            .database
            .query("UPDATE facts SET contests = $2 WHERE id = $1 AND contests IS NULL")
            .bind(fact)
            .bind(held)
            .execute(&mut *connection)
            .await
            .map_err(storage_error)?
            .rows_affected()
            == 1;
        if !set {
            self.database
                .query(
                    "INSERT INTO fact_contests (fact, contested) VALUES ($1, $2)
                     ON CONFLICT DO NOTHING",
                )
                .bind(fact)
                .bind(held)
                .execute(&mut *connection)
                .await
                .map_err(storage_error)?;
        }
        Ok(())
    }

    /// Whether `a` or `b` already contests a fact whose chain leads to the
    /// other's head, in the column or a row: the same contest, made of an
    /// older version.
    async fn in_contest_by_heads(
        &self,
        connection: &mut PgConnection,
        a: uuid::Uuid,
        b: uuid::Uuid,
    ) -> Result<bool> {
        let made = self
            .pairs(
                connection,
                "SELECT id AS fact, contests AS contested FROM facts
                     WHERE contests IS NOT NULL AND id = ANY($1::uuid[])
                 UNION SELECT fact, contested FROM fact_contests WHERE fact = ANY($1::uuid[])",
                &[a, b],
            )
            .await?;
        if made.is_empty() {
            return Ok(false);
        }
        let mut named: Vec<uuid::Uuid> = made.iter().map(|(_, contested)| *contested).collect();
        named.extend([a, b]);
        let walked = self
            .database
            .query(HEADS)
            .bind(&named)
            .fetch_all(&mut *connection)
            .await
            .map_err(storage_error)?;
        let mut heads: HashMap<uuid::Uuid, uuid::Uuid> = HashMap::new();
        for row in &walked {
            let start: uuid::Uuid = row.try_get("start").map_err(storage_error)?;
            let head: uuid::Uuid = row.try_get("id").map_err(storage_error)?;
            heads.insert(start, head);
        }
        let head = |id: uuid::Uuid| heads.get(&id).copied().unwrap_or(id);
        Ok(made.iter().any(|&(fact, contested)| {
            let other = if fact == a { b } else { a };
            head(contested) == head(other)
        }))
    }

    /// Whether `a` and `b` are in contest either way, in the column or a row.
    async fn in_contest(
        &self,
        connection: &mut PgConnection,
        a: uuid::Uuid,
        b: uuid::Uuid,
    ) -> Result<bool> {
        self.database
            .scalar(
                "SELECT EXISTS (
                     SELECT 1 FROM facts
                         WHERE (id = $1 AND contests = $2) OR (id = $2 AND contests = $1)
                     UNION ALL
                     SELECT 1 FROM fact_contests
                         WHERE (fact = $1 AND contested = $2) OR (fact = $2 AND contested = $1)
                 )",
            )
            .bind(a)
            .bind(b)
            .fetch_one(&mut *connection)
            .await
            .map_err(storage_error)
    }

    /// The write that supersedes the fact `$2` with `$1`, where no person
    /// settled it. It says so, since a server from before `settled` that ran
    /// on this store may have made the fact current again and left the mark.
    /// Where that server also made the next replacement, the mark is wrong and
    /// stays: the fact is not given back when its successor's trust falls.
    pub(super) const fn replacement(&self) -> &'static str {
        if self.shared {
            "UPDATE facts SET superseded_by = $1, settled = false WHERE id = $2"
        } else {
            "UPDATE facts SET superseded_by = $1 WHERE id = $2"
        }
    }

    /// A person's confirmation of the fact `fact`: an episode of `Person`
    /// trust by `author`, in the fact's scope, holding its text, made one of
    /// its sources in the same transaction, so the fact is as trusted as a
    /// person's word. The episode is marked consolidated, since it is already
    /// a source. The service decides who may confirm and how recently they
    /// signed in; this is the one path that writes a person-trust episode in
    /// shared mode.
    ///
    /// **Someone else confirming one side of a contest ends it**, as an
    /// owner's or admin's [`Postgres::resolve`] would: the confirmed fact
    /// stands, and the fact it contested and every fact contesting it are
    /// superseded by it. A person confirming their own fact only raises its
    /// trust.
    ///
    /// # Errors
    ///
    /// - [`Error::NotFound`] where no fact has the id;
    /// - [`Error::Conflict`] where the fact is no longer current (another
    ///   replaced it, and its text is not what the person saw), or `author`
    ///   already confirmed it;
    /// - [`Error::Storage`] where the store is not shared, or a write fails.
    pub async fn confirm(&self, fact: Id, author: &str) -> Result<Id> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store confirms through this path".to_owned(),
            ));
        }
        let mut transaction = self.write().await?;
        let row = self
            .database
            .query("SELECT content, scope, scope_name, superseded_by FROM facts WHERE id = $1")
            .bind(fact.0)
            .fetch_optional(&mut *transaction)
            .await
            .map_err(storage_error)?
            .ok_or(Error::NotFound(fact))?;
        let replaced: Option<uuid::Uuid> = row.try_get("superseded_by").map_err(storage_error)?;
        if replaced.is_some() {
            return Err(Error::Conflict(
                "another fact replaced this one, so it is no longer the one to confirm".to_owned(),
            ));
        }
        let already: bool = self
            .database
            .scalar(
                "SELECT EXISTS (
                     SELECT 1 FROM sources JOIN episodes ON episodes.id = sources.episode
                     WHERE sources.fact = $1 AND episodes.author = $2
                       AND episodes.trust = 'person'
                 )",
            )
            .bind(fact.0)
            .bind(author)
            .fetch_one(&mut *transaction)
            .await
            .map_err(storage_error)?;
        if already {
            return Err(Error::Conflict(format!(
                "{author} already confirmed this fact"
            )));
        }
        let content: String = row.try_get("content").map_err(storage_error)?;
        let within = scope(&row)?;
        let episode = Id::new();
        let now = crate::now();
        self.database
            .query(
                "INSERT INTO episodes
                     (id, trace, occurred_at, content, scope, scope_name, trust, author,
                      consolidated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, 'person', $7, $3)",
            )
            .bind(episode.0)
            .bind(Id::new().0)
            .bind(now)
            .bind(&content)
            .bind(within.kind())
            .bind(within.name())
            .bind(author)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        self.database
            .query(
                "INSERT INTO sources (fact, position, episode)
                 SELECT $1, COALESCE(MAX(position) + 1, 0), $2 FROM sources WHERE fact = $1",
            )
            .bind(fact.0)
            .bind(episode.0)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let rivals = self.raised(&mut transaction, fact, author, now).await?;
        self.log_episodes(&mut transaction, &[episode.0]).await?;
        self.log_facts(&mut transaction, "fact.superseded", &rivals)
            .await?;
        self.log_facts(&mut transaction, "fact.confirmed", &[fact.0])
            .await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(episode)
    }

    /// Raises `fact`, which `author` just confirmed, and returns the facts
    /// its contests ended. A person confirming their own fact raises its
    /// trust; only someone else's yes, or an owner's or admin's resolve, ends
    /// its contest. A source's fact is quoted material: a yes lifts it to
    /// `workspace` at most and ends no contest, so only a resolve, or the
    /// contested fact's own author, settles one.
    async fn raised(
        &self,
        transaction: &mut PgConnection,
        fact: Id,
        author: &str,
        now: DateTime<Utc>,
    ) -> Result<Vec<uuid::Uuid>> {
        let owner: Option<String> = self
            .database
            .scalar("SELECT owner FROM facts WHERE id = $1")
            .bind(fact.0)
            .fetch_one(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let trust = crate::trust_for(owner.as_deref(), Trust::Person);
        self.database
            .query("UPDATE facts SET trust = $3, updated_at = $2 WHERE id = $1")
            .bind(fact.0)
            .bind(now)
            .bind(trust.as_str())
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        if owner.as_deref() == Some(author) || owner.as_deref().is_some_and(crate::from_source) {
            Ok(Vec::new())
        } else {
            self.end_contests(transaction, fact).await
        }
    }

    /// Ends every contest `fact` is in: the fact it contests and each fact
    /// contesting it are superseded by it, and none of them contests after.
    /// Returns the facts superseded.
    async fn end_contests(
        &self,
        transaction: &mut PgConnection,
        fact: Id,
    ) -> Result<Vec<uuid::Uuid>> {
        // Confirming one side of a contest ends it: the confirmed fact stands,
        // and the one it contested, and every one that contested it, are
        // superseded by it.
        // What it contests, in its column and its rows.
        let contested: Vec<uuid::Uuid> = self
            .database
            .scalar(
                "SELECT contests FROM facts WHERE id = $1 AND contests IS NOT NULL
                 UNION SELECT contested FROM fact_contests WHERE fact = $1",
            )
            .bind(fact.0)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        // And what contests it, in their columns and their rows.
        let mut rivals: Vec<uuid::Uuid> = self
            .database
            .scalar(
                "SELECT id FROM facts WHERE contests = $1 AND superseded_by IS NULL
                 UNION SELECT fc.fact FROM fact_contests fc JOIN facts f ON f.id = fc.fact
                     WHERE fc.contested = $1 AND f.superseded_by IS NULL",
            )
            .bind(fact.0)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        for older in &contested {
            let links = self.chain(&mut *transaction, Id(*older)).await?;
            if let Some(head) = crate::store::head(&links, Id(*older)) {
                if head != fact && !rivals.contains(&head.0) {
                    rivals.push(head.0);
                }
            }
        }
        if !rivals.is_empty() || !contested.is_empty() {
            self.database
                .query(
                    "UPDATE facts SET superseded_by = $1, settled = true
                     WHERE id = ANY($2::uuid[]) AND superseded_by IS NULL",
                )
                .bind(fact.0)
                .bind(&rivals)
                .execute(&mut *transaction)
                .await
                .map_err(storage_error)?;
            // The contests that end: the confirmed fact's own, and those its
            // rivals made, which a replaced fact no longer makes. A third
            // fact's contest of a rival stays, and follows the rival's chain
            // to the confirmed fact.
            let challengers: Vec<uuid::Uuid> = std::iter::once(fact.0)
                .chain(rivals.iter().copied())
                .collect();
            let ending = self.outgoing(&mut *transaction, &challengers).await?;
            let uncontested: Vec<uuid::Uuid> = self
                .settle_pairs(&mut *transaction, &ending)
                .await?
                .into_iter()
                .filter(|id| !challengers.contains(id))
                .collect();
            self.log_facts(&mut *transaction, "fact.uncontested", &uncontested)
                .await?;
        }
        Ok(rivals)
    }

    /// Ends a contest: `standing` stays, and `other`, which contested it or
    /// which it contested (or a later fact in that one's lineage), is
    /// superseded by it, whoever owns either, and neither contests anything
    /// after. An owner or admin of the organization decides; the store does
    /// not check who. Returns false where the store is not shared, either
    /// fact is not current, the two are in different scopes, or they are not
    /// in contest.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the write fails.
    pub async fn resolve(&self, standing: Id, other: Id) -> Result<bool> {
        if !self.shared || standing == other {
            return Ok(false);
        }
        let mut transaction = self.write().await?;
        let rows = self
            .database
            .query(
                "SELECT id, contests, scope, scope_name FROM facts
                 WHERE id = ANY($1::uuid[]) AND superseded_by IS NULL",
            )
            .bind(vec![standing.0, other.0])
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        if rows.len() != 2 || scope(&rows[0])? != scope(&rows[1])? {
            return Ok(false);
        }
        // A contest between the two, in a column or a row, either way, where
        // what one contests leads by its successors to the other. `ended`
        // gathers each fact a contest between them names.
        let mut ending: Vec<(uuid::Uuid, uuid::Uuid)> = Vec::new();
        let mut in_contest = false;
        for (id, rival) in [(standing, other), (other, standing)] {
            let contested: Vec<uuid::Uuid> = self
                .database
                .scalar(
                    "SELECT contests FROM facts WHERE id = $1 AND contests IS NOT NULL
                     UNION SELECT contested FROM fact_contests WHERE fact = $1",
                )
                .bind(id.0)
                .fetch_all(&mut *transaction)
                .await
                .map_err(storage_error)?;
            for older in contested {
                let links = self.chain(&mut transaction, Id(older)).await?;
                if crate::store::head(&links, Id(older)) == Some(rival) {
                    in_contest = true;
                    ending.push((id.0, older));
                }
            }
        }
        if !in_contest {
            return Ok(false);
        }
        self.database
            .query("UPDATE facts SET superseded_by = $1, settled = true WHERE id = $2")
            .bind(standing.0)
            .bind(other.0)
            .execute(&mut *transaction)
            .await
            .map_err(storage_error)?;
        // The pairs between the two end, and what the replaced one contested;
        // a third fact's contest of either stays.
        ending.extend(self.outgoing(&mut transaction, &[other.0]).await?);
        let uncontested: Vec<uuid::Uuid> = self
            .settle_pairs(&mut transaction, &ending)
            .await?
            .into_iter()
            .filter(|id| *id != other.0)
            .collect();
        self.log_facts(&mut transaction, "fact.uncontested", &uncontested)
            .await?;
        self.log_facts(&mut transaction, "fact.superseded", &[other.0])
            .await?;
        self.log_facts(&mut transaction, "fact.resolved", &[standing.0])
            .await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(true)
    }
}
