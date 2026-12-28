//! Several writes that all happen or none do.

use fusion_cortex_core::{Id, Result};
use sqlx::PgConnection;

use super::{
    rows::{storage_error, uuids},
    Postgres, Writing,
};
use crate::{Episode, Trust};

/// Several changes to a store that all happen or none do, from
/// [`Postgres::together`]: a host that keeps rows of its own beside the
/// store's, in the same schema, changes both here. It lends the transaction
/// for the host's own statements, and dropped before
/// [`Together::finish`] it leaves everything as it was.
pub struct Together {
    pub(super) store: Postgres,
    pub(super) writing: Writing,
}

impl Together {
    /// Records `episodes`, in their order, as [`Store::record`] records one.
    ///
    /// # Errors
    ///
    /// As [`Store::record`]. Nothing written here can be finished after an
    /// error from the database.
    pub async fn record(&mut self, episodes: &[Episode]) -> Result<()> {
        if episodes.is_empty() {
            return Ok(());
        }
        for episode in episodes {
            self.store.recordable(episode)?;
        }
        self.store.record_in(&mut self.writing, episodes).await
    }

    /// Those of `episodes` the store holds, in the order they were recorded.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn holds(&mut self, episodes: &[Id]) -> Result<Vec<Id>> {
        let store = self.store.clone();
        let held: Vec<uuid::Uuid> = store
            .database
            .scalar("SELECT id FROM episodes WHERE id = ANY($1::uuid[]) ORDER BY seq")
            .bind(uuids(episodes))
            .fetch_all(&mut **self)
            .await
            .map_err(storage_error)?;
        Ok(held.into_iter().map(Id).collect())
    }

    /// Forgets each of `episodes`, and every fact that rests on them alone,
    /// as [`Store::forget_episode`] forgets one. Returns the ids removed. An
    /// episode the store does not hold is passed over.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn forget(&mut self, episodes: &[Id]) -> Result<Vec<Id>> {
        let held = uuids(&self.holds(episodes).await?);
        if held.is_empty() {
            return Ok(Vec::new());
        }
        let store = self.store.clone();
        store.forget_in(&mut *self, held).await
    }

    /// As [`Together::forget`], and forgets every fact a source wrote that
    /// no source's text supports after, whatever confirmations it kept, as
    /// [`Postgres::drop_quoted`] does.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn forget_quoted(&mut self, episodes: &[Id]) -> Result<Vec<Id>> {
        let store = self.store.clone();
        let held = uuids(&self.holds(episodes).await?);
        if held.is_empty() {
            return Ok(Vec::new());
        }
        let resting: Vec<uuid::Uuid> = store
            .database
            .scalar("SELECT DISTINCT fact FROM sources WHERE episode = ANY($1::uuid[])")
            .bind(&held)
            .fetch_all(&mut **self)
            .await
            .map_err(storage_error)?;
        let mut gone = store.forget_in(&mut *self, held).await?;
        if store.shared {
            for fact in store.orphans(&mut *self, &resting).await? {
                if store.delete_in(&mut *self, Id(fact)).await? {
                    gone.push(Id(fact));
                }
            }
        }
        Ok(gone)
    }

    /// Sets an episode's trust, as [`Store::set_trust`] does. Returns whether
    /// the store holds the episode.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn set_trust(&mut self, episode: Id, trust: Trust) -> Result<bool> {
        let store = self.store.clone();
        store.set_trust_in(&mut *self, episode, trust).await
    }

    /// Makes every change here at once.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] if the database fails.
    pub async fn finish(self) -> Result<()> {
        self.writing.commit().await.map_err(storage_error)
    }
}

impl std::ops::Deref for Together {
    type Target = PgConnection;

    fn deref(&self) -> &PgConnection {
        &self.writing
    }
}

impl std::ops::DerefMut for Together {
    fn deref_mut(&mut self) -> &mut PgConnection {
        &mut self.writing
    }
}

impl Postgres {
    /// Starts a write of several changes that all happen or none do, with the
    /// caller's own statements among them: see [`Together`]. It holds one
    /// connection and the store's write lock until it is finished or dropped.
    ///
    /// # Errors
    ///
    /// [`Error::Busy`] where the store's turn to write did not come in time,
    /// or [`Error::Storage`] if the database fails.
    pub async fn together(&self) -> Result<Together> {
        Ok(Together {
            writing: self.write().await?,
            store: self.clone(),
        })
    }
}
