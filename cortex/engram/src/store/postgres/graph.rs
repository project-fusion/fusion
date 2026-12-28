//! The batched reads behind a graph, a page, and an answer.

use std::collections::HashMap;

use fusion_cortex_core::{Error, Id, Result};
use sqlx::{postgres::PgRow, Row};

use super::{
    rows::{episode, literal, readable_in, shown, storage_error},
    Postgres,
};
use crate::{
    graph::{Graph, Reading},
    Fact, Scope,
};

impl Postgres {
    /// The graph `reading` reads with only the newest `most` current
    /// facts, what they replaced, and the episodes those rest on or were
    /// said again in, read from the database alone; and how many current
    /// facts the reading holds in all. A map asks for this, so its read
    /// stays the same size however much memory holds.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn graph_newest(&self, reading: &Reading, most: usize) -> Result<(Graph, usize)> {
        let (graph, total, ..) = self.graph_read(reading, Some(most), None).await?;
        Ok((graph, total))
    }

    /// The graph `reading` reads, of every fact or of the newest `most`
    /// current ones as [`Postgres::graph_newest`] reads them, with how many
    /// current facts it holds in all, and the rows `extra` selects in the
    /// same batch and snapshot. `extra` is a `SELECT` that may name `shown`,
    /// a table of the ids of the episodes the graph holds, so a reader of
    /// its own tables beside the store's adds no round trip. With them
    /// comes how long each step of the read took.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails, `extra` among it.
    pub async fn graph_with(
        &self,
        reading: &Reading,
        most: Option<usize>,
        extra: &str,
    ) -> Result<(Graph, usize, Vec<PgRow>, ReadTimes)> {
        self.graph_read(reading, most, Some(extra)).await
    }

    /// How many facts, replaced ones among them, and episodes a graph of
    /// `reading` would hold, counted only as far as `most` of each, so a read
    /// too large to send is known without reading it.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store cannot be read.
    pub async fn graph_size(&self, reading: &Reading, most: usize) -> Result<usize> {
        let facts = readable_in(reading, "facts")?;
        let episodes = readable_in(reading, "episodes")?;
        let counted = format!(
            "SELECT (SELECT count(*) FROM (SELECT 1 FROM facts WHERE {facts} LIMIT {most}) f)
                  + (SELECT count(*) FROM (SELECT 1 FROM episodes WHERE {episodes} LIMIT {most}) e)
                 AS held"
        );
        let sets = self.answers(&[counted]).await?;
        let held: i64 = sets[0]
            .first()
            .map_or(Ok(0), |row| row.try_get("held").map_err(storage_error))?;
        Ok(usize::try_from(held).unwrap_or(usize::MAX))
    }

    /// The statements of [`Postgres::graph_read`]'s batch, in the order it
    /// reads their answers.
    fn graph_batch(
        &self,
        reading: &Reading,
        most: Option<usize>,
        extra: Option<&str>,
    ) -> Result<Vec<String>> {
        let readable = readable_in(reading, "facts")?;
        let readable_episodes = readable_in(reading, "episodes")?;
        // Where the read is capped, the newest current facts, by id, which
        // is the order they were made, and every fact each replaced, as far
        // back as it goes; and the facts and episodes those reach. A read of
        // every fact, or one with no more than `most`, reads them all.
        let readable_older = readable_in(reading, "older")?;
        let readable_rival = readable_in(reading, "rival")?;
        let (chain, capped, held, reached) = match most {
            // The facts that contest a kept one are read too, so a kept fact
            // is marked contested as it was when every fact was read; the
            // graph drops them after, as it drops every older current fact.
            Some(most) => (
                format!(
                    "WITH RECURSIVE kept AS (
                         SELECT id FROM facts WHERE superseded_by IS NULL AND {readable}
                         ORDER BY id DESC LIMIT {most}
                     ), chain AS (
                         SELECT id FROM kept
                         UNION SELECT older.id FROM facts older
                             JOIN chain ON older.superseded_by = chain.id
                             WHERE {readable_older}
                     ), rivals AS (
                         SELECT rival.id FROM facts rival
                         WHERE {readable_rival} AND (
                             rival.contests IN (SELECT id FROM chain)
                             OR rival.id IN (
                                 SELECT fact FROM fact_contests
                                 WHERE contested IN (SELECT id FROM chain)
                             )
                         )
                     )"
                ),
                format!(
                    "((SELECT count(*) FROM facts WHERE superseded_by IS NULL AND {readable}) > {most})"
                ),
                "(facts.id IN (SELECT id FROM chain) OR facts.id IN (SELECT id FROM rivals))"
                    .to_owned(),
                "id IN (
                     SELECT episode FROM sources WHERE fact IN (SELECT id FROM chain)
                     UNION SELECT episode FROM reinforcements WHERE fact IN (SELECT id FROM chain)
                 )"
                .to_owned(),
            ),
            None => (String::new(), "FALSE".to_owned(), "TRUE".to_owned(), "TRUE".to_owned()),
        };
        let held = format!("(NOT {capped} OR {held})");
        let owner = if self.shared { ", owner" } else { "" };
        let summary = crate::graph::SUMMARY;
        let mut batch = vec![
            format!(
                "{chain} SELECT seq, id, content, confidence, NULL::real[] AS embedding,
                     NULL::text AS embedding_model, superseded_by, updated_at, scope,
                     scope_name, node, trust, contests{owner}
                 FROM facts WHERE {readable} AND {held} ORDER BY seq"
            ),
            format!(
                "{chain} SELECT sources.fact, sources.episode
                 FROM sources JOIN facts ON facts.id = sources.fact
                 WHERE {readable} AND {held} ORDER BY sources.fact, sources.position"
            ),
            format!(
                "{chain} SELECT reinforcements.fact, reinforcements.episode
                 FROM reinforcements JOIN facts ON facts.id = reinforcements.fact
                 WHERE {readable} AND {held} ORDER BY reinforcements.seq"
            ),
            format!(
                "{chain} SELECT id, trace, node, occurred_at, left(content, {summary}) AS content,
                     scope, scope_name, trust, author
                 FROM episodes
                 WHERE {readable_episodes} AND (NOT {capped} OR {reached})
                 ORDER BY seq"
            ),
            // The episodes no pass has read yet, which a capped read leaves
            // out, as it leaves out every episode no kept fact reaches.
            format!(
                "SELECT id FROM episodes
                 WHERE NOT {capped} AND consolidated_at IS NULL AND {readable_episodes}
                   AND NOT EXISTS (SELECT 1 FROM sources WHERE sources.episode = episodes.id)
                   AND NOT EXISTS (
                       SELECT 1 FROM reinforcements WHERE reinforcements.episode = episodes.id
                   )"
            ),
            format!(
                "SELECT count(*) AS total FROM facts WHERE superseded_by IS NULL AND {readable}"
            ),
            "SELECT fact, contested FROM fact_contests".to_owned(),
        ];
        if self.shared {
            batch.push("SELECT COALESCE(max(seq), 0) AS newest FROM changes".to_owned());
            batch.push(format!(
                "{chain} SELECT changes.fact, max(changes.seq) AS seq FROM changes
                 JOIN facts ON facts.id = changes.fact
                 WHERE {readable} AND {held} GROUP BY changes.fact"
            ));
        }
        if let Some(extra) = extra {
            batch.push(shown(&chain, &readable_episodes, &capped, &reached, extra));
        }
        Ok(batch)
    }

    /// The rows each statement of `batch` answers, sent as one batch in one
    /// repeatable-read snapshot.
    pub(super) async fn answers(&self, batch: &[String]) -> Result<Vec<Vec<PgRow>>> {
        Ok(self.answers_timed(batch).await?.0)
    }

    /// [`Postgres::answers`], with how long the snapshot took to begin, the
    /// batch to answer, and the commit.
    async fn answers_timed(&self, batch: &[String]) -> Result<(Vec<Vec<PgRow>>, ReadTimes)> {
        use futures_util::TryStreamExt as _;

        let mut times = ReadTimes::default();
        let started = std::time::Instant::now();
        let mut transaction = self.database.snapshot().await?;
        times.begin = started.elapsed();
        let asked = std::time::Instant::now();
        let mut ended = asked;
        let mut sets: Vec<Vec<PgRow>> = vec![Vec::new()];
        {
            let mut answers =
                sqlx::raw_sql(sqlx::AssertSqlSafe(batch.join(";\n"))).fetch_many(&mut *transaction);
            while let Some(answer) = answers.try_next().await.map_err(storage_error)? {
                match answer {
                    sqlx::Either::Left(_) => {
                        let now = std::time::Instant::now();
                        times.statements.push(now - ended);
                        ended = now;
                        sets.push(Vec::new());
                    }
                    sqlx::Either::Right(row) => {
                        if let Some(set) = sets.last_mut() {
                            set.push(row);
                        }
                    }
                }
            }
        }
        times.batch = asked.elapsed();
        let committing = std::time::Instant::now();
        transaction.commit().await.map_err(storage_error)?;
        times.commit = committing.elapsed();
        if sets.len() < batch.len() {
            return Err(Error::Storage(
                "the graph's batch answered short".to_owned(),
            ));
        }
        // Each statement's rows end at its result; past the last there are
        // none.
        sets.truncate(batch.len());
        Ok((sets, times))
    }

    /// The graph `reading` reads, of every fact or of the newest `most`
    /// current ones, with how many current facts it holds in all.
    ///
    /// **Every read is sent as one batch**, in one repeatable-read snapshot:
    /// the database is a round trip away, and a batch pays one where a
    /// statement at a time paid eleven. A batch takes no parameters, so the
    /// scopes are written into it with [`literal`], and the count as a
    /// number.
    pub(super) async fn graph_read(
        &self,
        reading: &Reading,
        most: Option<usize>,
        extra: Option<&str>,
    ) -> Result<(Graph, usize, Vec<PgRow>, ReadTimes)> {
        let batch = self.graph_batch(reading, most, extra)?;
        let (mut sets, mut times) = self.answers_timed(&batch).await?;
        let building = std::time::Instant::now();
        let extra = if extra.is_some() {
            sets.pop().unwrap_or_default()
        } else {
            Vec::new()
        };
        let facts = Self::facts_of(&sets[0], &sets[1], &sets[2])?;
        let episodes = sets[3].iter().map(episode).collect::<Result<Vec<_>>>()?;
        let pending: Vec<Id> = sets[4]
            .iter()
            .map(|row| row.try_get("id").map(Id).map_err(storage_error))
            .collect::<Result<_>>()?;
        let total: i64 = sets[5]
            .first()
            .map_or(Ok(0), |row| row.try_get("total").map_err(storage_error))?;
        let further = sets[6]
            .iter()
            .map(|row| -> Result<(Id, Id)> {
                Ok((
                    Id(row.try_get("fact").map_err(storage_error)?),
                    Id(row.try_get("contested").map_err(storage_error)?),
                ))
            })
            .collect::<Result<Vec<_>>>()?;
        let mut owners = HashMap::new();
        if self.shared {
            for row in &sets[0] {
                let owner: Option<String> = row.try_get("owner").map_err(storage_error)?;
                if let Some(owner) = owner {
                    owners.insert(Id(row.try_get("id").map_err(storage_error)?), owner);
                }
            }
        }
        let (newest, touched) = if self.shared {
            let newest: i64 = sets[7]
                .first()
                .map_or(Ok(0), |row| row.try_get("newest").map_err(storage_error))?;
            let mut touched = HashMap::new();
            for row in &sets[8] {
                touched.insert(
                    Id(row.try_get("fact").map_err(storage_error)?),
                    row.try_get::<i64, _>("seq").map_err(storage_error)?,
                );
            }
            (Some(newest), touched)
        } else {
            (None, HashMap::new())
        };
        let mut graph = Graph::of(facts, episodes, &pending, reading);
        graph.add_contests(further);
        // The rivals read to mark what they contest go, with every fact
        // past the newest `most`, as `Graph::newest` drops them.
        if let Some(most) = most {
            graph.newest(most);
        }
        for node in graph.facts.iter_mut().chain(graph.superseded.iter_mut()) {
            node.seq = touched.get(&node.id).copied();
        }
        graph.seq = newest;
        graph.owners = owners;
        times.build = building.elapsed();
        Ok((
            graph,
            usize::try_from(total).unwrap_or_default(),
            extra,
            times,
        ))
    }
}

/// The supersession links `rows` hold, by id.
pub(super) fn links_from(rows: &[PgRow]) -> Result<HashMap<Id, Option<Id>>> {
    let mut links = HashMap::new();
    for row in rows {
        let next: Option<uuid::Uuid> = row.try_get("superseded_by").map_err(storage_error)?;
        links.insert(Id(row.try_get("id").map_err(storage_error)?), next.map(Id));
    }
    Ok(links)
}

/// How long each step of a batched read took: beginning its snapshot,
/// the batch's answer (one round trip, and the database's work), the
/// commit, and building what was read.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ReadTimes {
    pub begin: std::time::Duration,
    pub batch: std::time::Duration,
    pub commit: std::time::Duration,
    pub build: std::time::Duration,
    /// Each statement of the batch, in order: the time from the one before
    /// it ending (the first, from the batch being sent) to its own result.
    /// The database answers a batch's statements one after another, so this
    /// is each statement's own work, and the round trip is in the first.
    pub statements: Vec<std::time::Duration>,
}

/// A page of a shared store's current facts, and where the change log stood
/// when it was read.
#[derive(Clone, Debug, PartialEq)]
pub struct Page {
    pub facts: Vec<Fact>,
    /// The `seq` to ask for the next page after, where there is one.
    pub next: Option<i64>,
    /// The newest change in the log as the page was read: a view follows
    /// the stream from here.
    pub changes: i64,
    /// The owner of each fact on the page that has one, read with it.
    pub owners: HashMap<Id, String>,
}

impl Postgres {
    /// A page of the current facts, in the order they were asserted, after
    /// `after` (a fact's `seq`, 0 for the first page): `held` alone, or none
    /// held, and in `scope` where one is named. With the page comes the
    /// newest change in the log, read just before it, so a view that draws
    /// the page and follows the stream from there misses nothing.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where the store is not shared, or the read fails.
    pub async fn page(
        &self,
        after: i64,
        most: usize,
        held: bool,
        scope: Option<&Scope>,
    ) -> Result<Page> {
        if !self.shared {
            return Err(Error::Storage(
                "only a shared store pages its facts".to_owned(),
            ));
        }
        // A batch takes no parameters: each value is written into it, the
        // numbers as numbers and the scope with `literal`.
        let within = match scope {
            Some(scope) => format!(
                "(scope = {} AND scope_name IS NOT DISTINCT FROM {})",
                literal(scope.kind())?,
                scope.name().map_or(Ok("NULL".to_owned()), literal)?
            ),
            None => "TRUE".to_owned(),
        };
        let limit = i64::try_from(most).unwrap_or(i64::MAX - 1) + 1;
        let page = format!(
            "WITH chosen AS (
                 SELECT id FROM facts
                 WHERE superseded_by IS NULL AND seq > {after}
                   AND (trust = 'untrusted') = {held} AND {within}
                 ORDER BY seq LIMIT {limit}
             )"
        );
        // The log is read before the facts: a change committed between the
        // two is then both in the page and after `changes`, and a view
        // applies it twice, which is harmless, rather than never.
        let mut batch = vec!["SELECT COALESCE(max(seq), 0) AS newest FROM changes".to_owned()];
        batch.extend(self.fact_statements(&page, false));
        let sets = self.answers(&batch).await?;
        let newest: i64 = sets[0]
            .first()
            .map_or(Ok(0), |row| row.try_get("newest").map_err(storage_error))?;
        let (mut facts, mut owners) = self.facts_answered(&sets[1..4])?;
        let more = facts.len() > most;
        facts.truncate(most);
        owners.retain(|id, _| facts.iter().any(|fact| fact.id == *id));
        let next = if more {
            most.checked_sub(1)
                .and_then(|last| sets[1].get(last))
                .map(|row| row.try_get("seq").map_err(storage_error))
                .transpose()?
        } else {
            None
        };
        Ok(Page {
            next,
            facts,
            changes: newest,
            owners,
        })
    }

    /// The three statements that read the facts `chosen` names, a `WITH`
    /// clause naming a table `chosen` of ids, only the current ones where
    /// `current`: the facts, with their owners
    /// where the store is shared; the episodes each rests on; and those that
    /// said each again.
    pub(super) fn fact_statements(&self, chosen: &str, current: bool) -> [String; 3] {
        let owner = if self.shared { ", owner" } else { "" };
        let current = if current {
            " AND superseded_by IS NULL"
        } else {
            ""
        };
        [
            format!(
                "{chosen} SELECT {}{owner} FROM facts
                 WHERE id IN (SELECT id FROM chosen){current} ORDER BY seq",
                fact_columns!()
            ),
            format!(
                "{chosen} SELECT fact, episode FROM sources
                 WHERE fact IN (SELECT id FROM chosen) ORDER BY fact, position"
            ),
            format!(
                "{chosen} SELECT fact, episode FROM reinforcements
                 WHERE fact IN (SELECT id FROM chosen) ORDER BY seq"
            ),
        ]
    }

    /// The facts the answers to [`Postgres::fact_statements`] hold, and the
    /// owner of each that has one.
    pub(super) fn facts_answered(
        &self,
        sets: &[Vec<PgRow>],
    ) -> Result<(Vec<Fact>, HashMap<Id, String>)> {
        let facts = Self::facts_of(&sets[0], &sets[1], &sets[2])?;
        let mut owners = HashMap::new();
        if self.shared {
            for row in &sets[0] {
                let owner: Option<String> = row.try_get("owner").map_err(storage_error)?;
                if let Some(owner) = owner {
                    owners.insert(Id(row.try_get("id").map_err(storage_error)?), owner);
                }
            }
        }
        Ok((facts, owners))
    }
}

/// Each fact `$1` names, and the current head of its chain: the fact itself
/// where nothing replaced it, and none where a cycle or a missing link leaves
/// no head within a hundred steps.
pub(super) const HEADS: &str = "
    WITH RECURSIVE walk (start, id, next, depth) AS (
        SELECT id, id, superseded_by, 0 FROM facts WHERE id = ANY($1::uuid[])
        UNION ALL
        SELECT walk.start, f.id, f.superseded_by, walk.depth + 1
            FROM walk JOIN facts f ON f.id = walk.next
            WHERE walk.depth < 100
    )
    SELECT start, id FROM walk WHERE next IS NULL";
