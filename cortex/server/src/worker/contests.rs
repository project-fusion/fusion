//! The check of each new fact against what is already known.

use fusion_cortex_core::{provider::Provider, Error, Id, Result};
use fusion_cortex_engram::{
    contest,
    store::{Postgres, Store},
    Fact,
};
use uuid::Uuid;

use super::{Recorded, Worker, CONTESTS};
use crate::Refusal;

impl Worker {
    /// [`Worker::contests`], for a caller that goes on whatever it comes to:
    /// a failure is logged, and a new contest holds again at once what a
    /// trust policy raised and a more trusted fact contradicts.
    pub(super) async fn checked(
        &self,
        store: &Postgres,
        organization: Uuid,
        provider: &dyn Provider,
    ) {
        match self.contests(store, organization, provider).await {
            Ok(0) => {}
            Ok(_) => {
                if let Ok(held) = self.stores.held(organization) {
                    let authorizer = Some(self.authorizer.as_ref());
                    crate::trusted::rehold(&held, store, authorizer, organization).await;
                }
            }
            Err(error) => crate::logged::error(&error),
        }
    }

    /// Checks up to [`CONTESTS`] current facts no pass has checked against
    /// the earlier current facts of their scope, held facts included, and
    /// records what it finds. Returns how many pairs it recorded.
    ///
    /// **One person's facts are also checked against that person's alone**,
    /// in calls of their own, and a pair found there lets the later replace
    /// the earlier, as the store allows. Every fact, a person's included, is
    /// checked against every earlier fact in a shared call, and a pair found
    /// there is only ever a contest a person settles: a source's text never
    /// decides a replacement.
    ///
    /// **The ledger carries the calls**, under a reservation of their own
    /// settled for the calls made, whatever goes wrong after them. Checks
    /// are recorded before any pair is written, so a failure later never
    /// pays for them again.
    async fn contests(
        &self,
        store: &Postgres,
        organization: Uuid,
        provider: &dyn Provider,
    ) -> Result<usize> {
        let held = self.stores.held(organization)?;
        let storage = |refusal: Refusal| Error::Storage(refusal.message);
        let claimed = crate::contests::claim(&held, CONTESTS)
            .await
            .map_err(storage)?;
        if claimed.is_empty() {
            return Ok(0);
        }
        let groups = self.contest_groups(store, &claimed).await?;
        let options = contest::Options::default();
        if !groups
            .iter()
            .any(|(_, facts, current)| contest::asks(facts, current, &options))
        {
            crate::contests::finish(&held, &claimed, &[])
                .await
                .map_err(storage)?;
            return Ok(0);
        }
        let most_calls = groups
            .iter()
            .map(|(_, facts, _)| facts.len().div_ceil(options.batch.max(1)))
            .sum();
        let Ok(reservation) = self.ledger.reserve(organization, most_calls).await else {
            // The claims lapse, and the next pass tries again.
            return Ok(0);
        };
        let mut checked = Vec::new();
        let mut failing = Vec::new();
        let mut found = Vec::new();
        let mut calls = 0;
        let mut failure = None;
        for (person, facts, current) in &groups {
            match contest::check(provider, facts, current, &options).await {
                Ok(done) => {
                    calls += done.calls;
                    checked.extend(done.checked.iter().map(|id| id.0));
                    failing.extend(done.failed.iter().map(|id| id.0));
                    found.extend(done.found.iter().map(|pair| (person.is_some(), *pair)));
                }
                Err(error) => {
                    failing.extend(facts.iter().map(|fact| fact.id.0));
                    failure.get_or_insert(error);
                }
            }
        }
        // A person's own pair is written first, so it replaces where it may
        // before the shared call's pair would contest.
        found.sort_by_key(|(one_persons, _)| !*one_persons);
        let mut recorded = 0;
        let mut applied = Ok(());
        for (one_persons, pair) in &found {
            match self.record_pair(store, &held, *one_persons, *pair).await {
                Ok(Recorded::New) => recorded += 1,
                Ok(Recorded::Already) => {}
                // A pair the store set aside is tried again on a later pass,
                // up to the fact's tries, rather than lost.
                Ok(Recorded::Dropped) => failing.push(pair.fact.0),
                Err(error) => {
                    failing.push(pair.fact.0);
                    applied = Err(error);
                }
            }
        }
        checked.retain(|fact| !failing.contains(fact));
        let finished = crate::contests::finish(&held, &checked, &failing).await;
        if calls == 0 {
            let _ = self.ledger.cancel(organization, &reservation).await;
        } else {
            self.pay(&held, organization, &reservation, calls).await;
        }
        finished.map_err(storage)?;
        applied?;
        if let Some(error) = failure {
            return Err(error);
        }
        Ok(recorded)
    }

    /// The facts `claimed` names, grouped for [`Worker::contests`]: each
    /// person's own facts with that person's current facts, and every claimed
    /// fact with every current fact of its scope, each list in the order
    /// written.
    async fn contest_groups(
        &self,
        store: &Postgres,
        claimed: &[Uuid],
    ) -> Result<Vec<(Option<String>, Vec<Fact>, Vec<Fact>)>> {
        let named: Vec<Id> = claimed.iter().copied().map(Id).collect();
        let current = store.current_beside(&named).await?;
        let ids: Vec<Id> = current.iter().map(|fact| fact.id).collect();
        let owners = store.owners(&ids).await?;
        // A source's fact, or one whose owner is not known, is no person's.
        // Nor is a deleted account's, a name every one of them shares.
        let person = |fact: &Fact| {
            owners
                .get(&fact.id)
                .filter(|owner| {
                    !fusion_cortex_engram::from_source(owner)
                        && owner.as_str() != crate::DELETED_ACCOUNT
                })
                .cloned()
        };
        let mut groups: Vec<(Option<String>, Vec<Fact>, Vec<Fact>)> = Vec::new();
        // Every claimed fact goes to the shared call, which only ever
        // contests, and a person's fact also to that person's own call.
        let mut shared: Vec<Fact> = Vec::new();
        for fact in current.iter().filter(|fact| claimed.contains(&fact.id.0)) {
            shared.push(fact.clone());
            let owner = person(fact);
            if owner.is_none() {
                continue;
            }
            if let Some((_, facts, _)) = groups.iter_mut().find(|(who, _, _)| *who == owner) {
                facts.push(fact.clone());
                continue;
            }
            let theirs: Vec<Fact> = current
                .iter()
                .filter(|other| person(other) == owner)
                .cloned()
                .collect();
            groups.push((owner, vec![fact.clone()], theirs));
        }
        if !shared.is_empty() {
            groups.push((None, shared, current));
        }
        Ok(groups)
    }

    /// Writes one pair a check found. From one person's own facts, or one
    /// source's resting on one principal's items (a newer statement of the
    /// same thing, such as each pin of a dependency), the later replaces the
    /// earlier unless the earlier is more trusted; any other pair is a
    /// contest, and a source's word never replaces a person's.
    async fn record_pair(
        &self,
        store: &Postgres,
        held: &fusion_cortex_core::postgres::Database,
        one_persons: bool,
        pair: contest::Found,
    ) -> Result<Recorded> {
        let later = store.fact(pair.fact).await?;
        let earlier = store.fact(pair.earlier).await?;
        let (Some(later), Some(earlier)) = (later, earlier) else {
            return Ok(Recorded::Already);
        };
        // One source's pair replaces only where both rest on one principal's
        // items, such as one account's pins: a source quotes many people,
        // and one person's later word on another's is a contest to review.
        let one_sources = !one_persons && {
            let owners = store.owners(&[pair.fact, pair.earlier]).await?;
            let same_source = matches!(
                (owners.get(&pair.fact), owners.get(&pair.earlier)),
                (Some(later), Some(earlier))
                    if later == earlier && fusion_cortex_engram::from_source(later)
            );
            same_source && {
                let of_later = crate::sources::principals_of(held, &later.derived_from).await;
                let of_earlier = crate::sources::principals_of(held, &earlier.derived_from).await;
                of_later.len() == 1
                    && of_later == of_earlier
                    && !of_later.iter().any(|one| one == crate::DELETED_ACCOUNT)
            }
        };
        let written = if (one_persons || one_sources) && earlier.trust <= later.trust {
            let replaced = store.supersede(pair.earlier, pair.fact).await?;
            if replaced {
                // A replacement a re-check caused is recorded against it, so
                // it can be found and undone; a failure to record it is not
                // a failure of the pair, which stands.
                let _ = crate::contests::trail(held, pair.fact.0, pair.earlier.0).await;
            }
            replaced
        } else {
            store.contest(pair.fact, pair.earlier).await?
        };
        if written {
            return Ok(Recorded::New);
        }
        // Not written: the pair stands already, in a column or a row, one
        // side is no longer current, or the store set it aside.
        let later = store.fact(pair.fact).await?;
        let earlier = store.fact(pair.earlier).await?;
        let current = matches!((&later, &earlier), (Some(later), Some(earlier))
            if later.superseded_by.is_none() && earlier.superseded_by.is_none());
        if !current || store.contested_pair(pair.fact, pair.earlier).await? {
            return Ok(Recorded::Already);
        }
        Ok(Recorded::Dropped)
    }

    pub(super) async fn settle_replaced(
        &self,
        store: &Postgres,
        organization: Uuid,
        provider: &dyn Provider,
        consolidated: bool,
    ) {
        if !consolidated {
            return;
        }
        // The facts the pass drew are checked for a contest; a failure waits
        // for the next pass, which checks every fact not yet checked.
        self.checked(store, organization, provider).await;
        let Ok(held) = self.stores.held(organization) else {
            return;
        };
        let Ok(waiting) = crate::sources::settling(&held).await else {
            return;
        };
        let new: Vec<Id> = waiting
            .iter()
            .map(|(_, _, episode, _)| Id(*episode))
            .collect();
        let Ok(done) = store.consolidated(&new).await else {
            return;
        };
        for (source, key, episode, old) in waiting {
            if !done.contains(&Id(episode)) {
                continue;
            }
            // Facts the old text alone held, the new one not restating them,
            // go with it, confirmations or not: their text is no longer the
            // source's.
            if let Err(error) = Self::settle_item(store, &source, &key, episode, old).await {
                crate::logged::error(&error);
            }
        }
    }

    /// Forgets `old`, the text `episode` replaced under `key`, and marks the
    /// item settled, in one write. A source another call is writing waits
    /// for the next pass.
    pub(super) async fn settle_item(
        store: &Postgres,
        source: &str,
        key: &str,
        episode: Uuid,
        old: Uuid,
    ) -> Result<()> {
        let mut write = store.together().await?;
        if crate::sources::take(&mut write, source).await.is_err() {
            return Ok(());
        }
        let storage = |refusal: crate::Refusal| Error::Storage(refusal.message);
        crate::trusted::edited(&mut write, old, episode)
            .await
            .map_err(storage)?;
        write.forget_quoted(&[Id(old)]).await?;
        crate::sources::settled(&mut write, source, key, episode)
            .await
            .map_err(storage)?;
        write.finish().await
    }
}
