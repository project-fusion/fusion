//! The facts that hold a question's words, through the word index.

use fusion_cortex_core::Result;

use super::{rows::storage_error, Postgres};
use crate::{Fact, Scope};

/// The most facts [`Postgres::by_words`] ranks, and the most any one word
/// gives it, so a word most facts hold costs no more than this many.
pub const MATCHED: i64 = 1_000;

impl Postgres {
    /// The current facts in `scopes` that hold any of `words`, at most
    /// `most`, the facts that hold the most of them, and the rarest, first.
    ///
    /// **The words are matched whole, in any case, through the word index**,
    /// and at most [`MATCHED`] facts are ranked, so the read's cost stays
    /// bounded however large memory grows. **The rarest word's facts are
    /// taken first**, then the next rarest's, each word's newest first: the
    /// newest facts that hold any word would leave out an old answer
    /// wherever a common word is asked with a rare one. Where at most
    /// [`MATCHED`] facts hold a word, every one is ranked. Each word must be
    /// letters and digits alone, as Recall's word ranking splits a question:
    /// anything else is left out, so no word is read as an operator. A caller
    /// ranks what this returns by its own measure.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn by_words(
        &self,
        words: &[String],
        scopes: &[Scope],
        most: usize,
    ) -> Result<Vec<Fact>> {
        self.matching(words, false, scopes, most).await
    }

    /// The current facts in `scopes` holding a word that starts with one of
    /// `stems`, as [`Postgres::by_words`] finds whole words: so `merg` finds
    /// a fact that says `merged`. A stem of fewer than four letters is
    /// matched whole. A caller ranks what this returns.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn by_stems(
        &self,
        stems: &[String],
        scopes: &[Scope],
        most: usize,
    ) -> Result<Vec<Fact>> {
        self.matching(stems, true, scopes, most).await
    }

    async fn matching(
        &self,
        words: &[String],
        prefix: bool,
        scopes: &[Scope],
        most: usize,
    ) -> Result<Vec<Fact>> {
        let words = words
            .iter()
            .filter(|word| !word.is_empty() && word.chars().all(char::is_alphanumeric))
            // A stem shorter than four letters is matched whole: as a
            // prefix it would find almost every word.
            .map(|word| {
                let prefixed = prefix && word.chars().count() >= 4;
                format!(
                    "'{}'{}",
                    word.to_lowercase(),
                    if prefixed { ":*" } else { "" }
                )
            })
            .collect::<Vec<_>>();
        if words.is_empty() || most == 0 || scopes.is_empty() {
            return Ok(Vec::new());
        }
        let mut transaction = self.database.snapshot().await?;
        let rows = self
            .database
            .query(concat!(
                "SELECT ",
                fact_columns!(),
                // A word gives at most `MATCHED` facts, so two that reach it
                // look as rare as each other: the one whose facts reach
                // further back is the rarer.
                " FROM facts, to_tsquery('simple', array_to_string($1::text[], ' | ')) AS asked
                 WHERE seq IN (
                     WITH holding AS MATERIALIZED (
                         SELECT word, held.seq
                         FROM (SELECT DISTINCT unnest($1::text[]) AS word) AS words,
                         LATERAL (
                             SELECT seq FROM facts
                             WHERE superseded_by IS NULL
                               AND to_tsvector('simple', content) @@ to_tsquery('simple', word)
                               AND EXISTS (
                                   SELECT 1 FROM unnest($2::text[], $3::text[]) AS readable (kind, name)
                                   WHERE readable.kind = facts.scope
                                     AND readable.name IS NOT DISTINCT FROM facts.scope_name
                               )
                             ORDER BY seq DESC
                             LIMIT $5
                         ) AS held
                     ), rarity AS (
                         SELECT word, row_number() OVER (ORDER BY count(*), min(seq), word) AS place
                         FROM holding GROUP BY word
                     )
                     SELECT seq FROM holding JOIN rarity USING (word)
                     GROUP BY seq
                     ORDER BY min(place), seq DESC
                     LIMIT $5
                 )
                 ORDER BY ts_rank_cd(to_tsvector('simple', content), asked) DESC, seq DESC
                 LIMIT $4"
            ))
            .bind(&words)
            .bind(scopes.iter().map(Scope::kind).collect::<Vec<_>>())
            .bind(scopes.iter().map(Scope::name).collect::<Vec<_>>())
            .bind(i64::try_from(most).unwrap_or(i64::MAX))
            .bind(MATCHED)
            .fetch_all(&mut *transaction)
            .await
            .map_err(storage_error)?;
        let facts = self.read(&mut transaction, rows).await?;
        transaction.commit().await.map_err(storage_error)?;
        Ok(facts)
    }
}
