//! Embeddings: new facts, and every fact again when the model changes.

use std::time::Instant;

use fusion_cortex_core::{
    embed::{Embedder, Purpose},
    Result,
};
use fusion_cortex_engram::store::{Postgres, Store};
use uuid::Uuid;

use super::{rejected, Pass, Worker, EMBED_BATCH, FAILED_WAIT, LOOK_EVERY, REEMBED, REEMBED_IDLE};

impl Worker {
    /// Forgets each source item's old episode whose new text is now
    /// consolidated. Only after: the facts the new text restates keep their
    /// confirmations, where forgetting first would have dropped them with
    /// the old episode. A failure waits for the next pass.
    /// Re-embeds a step of facts under this pass's reservation, where it
    /// consolidated: a lapsed lease may no longer be this worker's to settle.
    pub(super) async fn reembed_after(
        &self,
        store: &Postgres,
        embedder: Option<&dyn Embedder>,
        consolidated: bool,
    ) {
        if let Some(embedder) = embedder.filter(|_| consolidated) {
            self.reembed(store, embedder, REEMBED).await;
        }
    }

    /// A pass with nothing to consolidate: now and then, where facts wait
    /// for the organization's embedding model, it re-embeds a step of them
    /// under a reservation of its own. The reservation goes back only where
    /// no call to the model succeeded, so a failed call costs nothing and a
    /// paid one is always settled.
    pub(super) async fn embed_only(
        &self,
        store: &Postgres,
        organization: Uuid,
        embedder: Option<&dyn Embedder>,
    ) -> Result<Pass> {
        let Some(embedder) = embedder else {
            return Ok(Pass::Idle);
        };
        {
            let mut looked = self
                .looked
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            let now = Instant::now();
            if looked
                .get(&organization)
                .is_some_and(|at| now.duration_since(*at) < LOOK_EVERY)
            {
                return Ok(Pass::Idle);
            }
            looked.insert(organization, now);
        }
        if self.pending(store, embedder, 1).await?.is_empty() {
            return Ok(Pass::Idle);
        }
        let Ok(reservation) = self.ledger.reserve(organization, 0).await else {
            return Ok(Pass::Waiting("the organization's balance"));
        };
        let (called, facts) = self.reembed(store, embedder, REEMBED_IDLE).await;
        if called {
            let held = self.stores.held(organization)?;
            self.pay(&held, organization, &reservation, 0).await;
        } else {
            let _ = self.ledger.cancel(organization, &reservation).await;
        }
        Ok(Pass::Embedded { facts })
    }

    /// Gives at most `most` facts vectors from `embedder`, a batch at a
    /// time, and returns whether any call to the model succeeded and how
    /// many facts got a vector. A batch the model refuses is tried a fact at
    /// a time, and each fact it still refuses is skipped for
    /// [`FAILED_WAIT`]; the facts left are found by their words meanwhile.
    async fn reembed(
        &self,
        store: &Postgres,
        embedder: &dyn Embedder,
        most: usize,
    ) -> (bool, usize) {
        let Ok(pending) = self.pending(store, embedder, most).await else {
            return (false, 0);
        };
        let mut called = false;
        let mut done = 0;
        for chunk in pending.chunks(EMBED_BATCH) {
            let texts: Vec<&str> = chunk.iter().map(|fact| fact.content.as_str()).collect();
            let vectors = match embedder.embed(&texts, Purpose::Document).await {
                Ok(vectors) => {
                    called = true;
                    vectors.into_iter().map(Some).collect()
                }
                // An outage, a rate limit or a refused key ends the step
                // with nothing skipped: the same facts are tried next pass.
                Err(error) if !rejected(&error) => break,
                Err(_) => {
                    let mut one_by_one = Vec::with_capacity(chunk.len());
                    for fact in chunk {
                        match embedder
                            .embed(&[fact.content.as_str()], Purpose::Document)
                            .await
                        {
                            Ok(mut vector) => {
                                called = true;
                                one_by_one.push(vector.pop());
                            }
                            Err(error) if rejected(&error) => {
                                self.refused
                                    .lock()
                                    .unwrap_or_else(std::sync::PoisonError::into_inner)
                                    .insert(fact.id, Instant::now() + FAILED_WAIT);
                                one_by_one.push(None);
                            }
                            // Anything else stops trying for this pass.
                            Err(_) => break,
                        }
                    }
                    one_by_one
                }
            };
            for (fact, embedding) in chunk.iter().zip(vectors) {
                let Some(embedding) = embedding else { continue };
                if store
                    .set_embedding(fact.id, &embedding)
                    .await
                    .unwrap_or(false)
                {
                    done += 1;
                }
            }
        }
        (called, done)
    }
}
