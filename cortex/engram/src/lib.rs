//! Memory.
//!
//! Storage is not memory: a table of everything that ever happened is the raw
//! material it operates on. What makes this a memory system is
//! **consolidation**: episodic records accumulate and are distilled into
//! semantic facts that supersede and decay. `unconsolidated()` identifies the
//! episodes waiting for that, and a consolidation pass consumes them.
//!
//! **Deletion cascades.** [`Memory::forget`] removes a trace's episodes and
//! every fact that rests on them alone, so deleting a session deletes what it
//! taught. A fact another episode still supports stays, without the forgotten
//! source. A fact the removed one had superseded is current again.
//!
//! **Every episode and fact carries a [`Scope`].** An episode takes its scope
//! when it is recorded, and a fact takes the narrowest scope of its sources,
//! by the rule [`Scope::narrowest`] states.
//!
//! **Every episode and fact carries a [`Trust`].** An episode takes its trust
//! when it is recorded, and records who wrote it. A fact takes the highest
//! trust among its sources, by [`Trust::highest`], and three rules keep a
//! less trusted source from moving a more trusted fact:
//!
//! - **An untrusted source adds no confidence.** It is recorded, and leaves
//!   the fact's confidence and age as they were, so repeating a claim from
//!   untrusted pages neither raises it nor keeps it from decaying.
//! - **A less trusted fact never supersedes a more trusted one.** Both stay
//!   current, and the new one names the old in [`Fact::contests`].
//! - **Forgetting a source recomputes the fact's trust** from the sources
//!   left, so forgetting the one trusted file under a fact lowers it. A fact
//!   that falls below one it superseded gives it back: the older fact is
//!   current again, and the newer one contests it.
//!
//! [`Memory`] is the reference, and [`store`] holds the same behavior behind a
//! trait, in memory and in `SQLite`, held to one conformance suite.
//!
//! With the `consolidate` feature, [`consolidate`] is the pass that distills
//! episodes into facts with a model, and embeds each one where an embedder is
//! configured.
//!
//! **A fact's embedding names its model.** [`Memory::nearest`] and every
//! store's `nearest` compare a question's vector only with facts embedded by
//! the same model at the same length, so a change of model leaves the old
//! vectors unread until [`embed::backfill`] replaces them.
//!
//! v0 ships episodic and semantic. Procedural memory (distilling repeated
//! successful action sequences into reusable procedure) is deferred to v1
//! because it is a research problem.
//!
//! ```
//! use fusion_cortex_core::Id;
//! use fusion_cortex_engram::{Episode, Fact, Memory};
//!
//! let mut memory = Memory::new();
//! let trace = Id::new();
//!
//! let episode = memory.record(Episode::new("bills on a time-of-use plan", trace));
//! memory.assert_fact(Fact::new("on a time-of-use plan", vec![episode], 0.9), None);
//! ```

use std::collections::{HashMap, HashSet, VecDeque};

use chrono::{DateTime, SubsecRound as _, Utc};
use fusion_cortex_core::{embed::Embedding, Id};
use serde::{Deserialize, Serialize};

/// What every episode a source writes, rather than a person, is authored as:
/// `source:<name>`, such as `source:fusion-work`.
pub const SOURCE_AUTHOR: &str = "source:";

/// The author a deleted account's episodes, facts, and changes are left
/// under. Every deleted account has this one name, so it stands for no one
/// person: a fact under it contests another and never replaces it.
pub const DELETED_ACCOUNT: &str = "deleted account";

/// Whether `author` is a source, which writes quoted material: its facts
/// contest another's fact and never replace it, a newer one replaces one of
/// its own only where both rest on one principal's items, and a person's yes
/// keeps them below what people state ([`Trust::Workspace`] at most).
#[must_use]
pub fn from_source(author: &str) -> bool {
    author.starts_with(SOURCE_AUTHOR)
}

/// `trust` for a fact whose owner is `owner`: a source's fact is held to
/// [`Trust::Workspace`] at most, whatever confirms it.
#[must_use]
pub fn trust_for(owner: Option<&str>, trust: Trust) -> Trust {
    if owner.is_some_and(from_source) {
        trust.min(Trust::Workspace)
    } else {
        trust
    }
}

/// The time now, to the microsecond. Postgres keeps a `timestamptz` to the
/// microsecond, and Linux's clock reads to the nanosecond, so a time taken at
/// full precision would read back from Postgres as another time, and a record
/// would not read back as it was written. Every time Engram takes is this one.
#[must_use]
pub fn now() -> DateTime<Utc> {
    Utc::now().trunc_subsecs(6)
}

/// A raw, timestamped record of something that happened. Append-only.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Episode {
    pub content: String,
    pub id: Id,
    /// The node in the trace that showed it, such as the tool call a session
    /// made to remember it.
    #[serde(default)]
    pub node: Option<Id>,
    pub occurred_at: DateTime<Utc>,
    /// Who may read it, set when it is recorded. Personal where an earlier
    /// release recorded it without one.
    #[serde(default)]
    pub scope: Scope,
    /// The trace it came from, such as an agent session's. Forgetting the
    /// trace forgets the episode and what was derived from it.
    pub trace_id: Id,
    /// How far it can be trusted, set when it is recorded. Untrusted unless
    /// the caller says otherwise, and for an episode an earlier release
    /// recorded until its store assesses it.
    #[serde(default)]
    pub trust: Trust,
    /// Who wrote it: a person, a workspace, a tool's digest, a session, or
    /// the address it came from, such as `person:dana`, `tool:helix@sha256:…`,
    /// `session:<trace>`, or `https://example.net/page`. In a shared scope,
    /// a reader's settings say whose `Person` trust they accept. `None` where
    /// an earlier release recorded it.
    #[serde(default)]
    pub author: Option<String>,
}

impl Episode {
    #[must_use]
    pub fn new(content: impl Into<String>, trace_id: Id) -> Self {
        Self {
            content: content.into(),
            id: Id::new(),
            node: None,
            occurred_at: now(),
            scope: Scope::Personal,
            trace_id,
            trust: Trust::Untrusted,
            author: None,
        }
    }

    /// The episode, trusted as far as `trust`.
    #[must_use]
    pub fn trusted(mut self, trust: Trust) -> Self {
        self.trust = trust;
        self
    }

    /// The episode, written by `author`.
    #[must_use]
    pub fn by(mut self, author: impl Into<String>) -> Self {
        self.author = Some(author.into());
        self
    }

    /// The episode, readable within `scope`.
    #[must_use]
    pub fn within(mut self, scope: Scope) -> Self {
        self.scope = scope;
        self
    }

    /// The episode, naming the node in its trace that showed it.
    #[must_use]
    pub fn at(mut self, node: Id) -> Self {
        self.node = Some(node);
        self
    }
}

/// A distilled claim, derived from one or more episodes.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Fact {
    /// 0.0 to 1.0. Decays with age unless reinforced by new episodes.
    pub confidence: f32,
    pub content: String,
    /// The more trusted fact this one contradicts and could not supersede,
    /// because a less trusted fact never supersedes a more trusted one. Both
    /// stay current.
    #[serde(default)]
    pub contests: Option<Id>,
    /// The episodes it rests on. Forgetting one removes it from the list, and
    /// forgetting the last one forgets the fact.
    pub derived_from: Vec<Id>,
    /// The fact's content as a vector, with the model that made it, for
    /// scoring by meaning. Consolidation sets it where an embedder is
    /// configured, and [`embed::backfill`] sets it for a fact without one or
    /// with another model's. A vector is compared only with one from its own
    /// model.
    #[serde(default)]
    pub embedding: Option<Embedding>,
    pub id: Id,
    /// The node in a trace that records it, such as the memory node a
    /// consolidation pass wrote. `why()` on the node reaches the episodes it
    /// rests on.
    #[serde(default)]
    pub node: Option<Id>,
    /// Episodes that said it again after it was distilled. They refresh its
    /// age and nothing else, so forgetting one leaves the fact to the
    /// episodes it came from.
    #[serde(default)]
    pub reinforced_by: Vec<Id>,
    /// Who may read it: the narrowest scope of its sources, or the one it was
    /// given where a store holds none of them.
    #[serde(default)]
    pub scope: Scope,
    /// Set when a newer fact contradicts or refines this one. Superseded facts
    /// are retained rather than deleted: provenance needs them to explain past
    /// outputs.
    pub superseded_by: Option<Id>,
    /// How far it can be trusted: the highest trust among its sources, or the
    /// one it was given where a store holds none of them.
    #[serde(default)]
    pub trust: Trust,
    pub updated_at: DateTime<Utc>,
}

impl Fact {
    #[must_use]
    pub fn new(content: impl Into<String>, derived_from: Vec<Id>, confidence: f32) -> Self {
        // Not a number is no confidence, and a negative zero is zero, so a
        // store's order agrees with a comparison of the values.
        let confidence = if confidence.is_nan() || confidence <= 0.0 {
            0.0
        } else {
            confidence.min(1.0)
        };
        Self {
            confidence,
            content: content.into(),
            contests: None,
            derived_from,
            embedding: None,
            id: Id::new(),
            node: None,
            reinforced_by: Vec::new(),
            scope: Scope::Personal,
            superseded_by: None,
            trust: Trust::Untrusted,
            updated_at: now(),
        }
    }

    /// The fact, readable within `scope` where a store holds none of its
    /// sources. A store gives a fact with held sources the narrowest of
    /// theirs.
    #[must_use]
    pub fn within(mut self, scope: Scope) -> Self {
        self.scope = scope;
        self
    }

    /// The fact, trusted as far as `trust` where a store holds none of its
    /// sources. A store gives a fact with held sources the highest of theirs.
    #[must_use]
    pub fn trusted(mut self, trust: Trust) -> Self {
        self.trust = trust;
        self
    }

    /// Whether this fact is still the current view.
    #[must_use]
    pub fn is_current(&self) -> bool {
        self.superseded_by.is_none()
    }

    /// Confidence after exponential decay over `days` with the given half-life.
    ///
    /// Elapsed time is clamped at zero: a negative age would *raise* confidence
    /// above what was recorded, which is clock skew or an unset timestamp
    /// manufacturing belief rather than decay running backwards.
    ///
    /// ```
    /// # use fusion_cortex_engram::Fact;
    /// let fact = Fact::new("x", vec![], 1.0);
    ///
    /// assert_eq!(fact.decayed_confidence(30.0, 30.0), 0.5);  // one half-life
    /// assert!(fact.decayed_confidence(300.0, 30.0) < 0.01);  // ten half-lives
    /// ```
    #[must_use]
    pub fn decayed_confidence(&self, days: f32, half_life_days: f32) -> f32 {
        if half_life_days <= 0.0 || !days.is_finite() {
            return self.confidence;
        }
        let elapsed = days.max(0.0);
        (self.confidence * 0.5_f32.powf(elapsed / half_life_days)).clamp(0.0, self.confidence)
    }
}

/// The in-memory reference store, and the shape the `SQLite` and `Postgres`
/// backends must match behind a trait. Both are required from the start: an
/// abstraction with one implementation is a guess, and `SQLite` assumptions
/// otherwise leak into the domain model.
#[derive(Clone, Debug, Default)]
pub struct Memory {
    /// Episodes a consolidation pass has read, whether or not it found a fact
    /// in them.
    consolidated: HashSet<Id>,
    episodes: Vec<Episode>,
    facts: Vec<Fact>,
}

impl Memory {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn record(&mut self, episode: Episode) -> Id {
        let id = episode.id;
        self.episodes.push(episode);
        id
    }

    /// Adds a distilled fact, superseding the lineage that `supersedes` belongs
    /// to. The fact takes the narrowest scope of the sources this memory
    /// holds, and keeps its own where it holds none.
    ///
    /// The id may point anywhere in a chain, not only at its head. Callers hold
    /// whichever id they happened to read, and pointing at an already-superseded
    /// fact would otherwise overwrite that link: the lineage forks, the earlier
    /// replacement stays current, and the store reports two current facts that
    /// were meant to be one.
    /// ```
    /// # use fusion_cortex_core::Id;
    /// # use fusion_cortex_engram::{Episode, Fact, Memory};
    /// # let mut memory = Memory::new();
    /// # let episode = memory.record(Episode::new("bills", Id::new()));
    /// let old = memory.assert_fact(Fact::new("on a flat rate plan", vec![episode], 0.6), None);
    /// let new = memory.assert_fact(Fact::new("on a time-of-use plan", vec![episode], 0.9), Some(old));
    ///
    /// assert_eq!(memory.current_facts().len(), 1); // only the newer one is current
    /// # assert_eq!(memory.current_facts()[0].id, new);
    /// ```
    ///
    /// **A less trusted fact never supersedes a more trusted one.** Where the
    /// lineage's head is more trusted than the new fact, both stay current and
    /// the new fact names the head in [`Fact::contests`].
    ///
    /// **A fact none of whose sources this memory holds** keeps the scope and
    /// trust it was given. No forgetting reaches it: only
    /// [`Memory::delete_fact`] removes it.
    pub fn assert_fact(&mut self, mut fact: Fact, supersedes: Option<Id>) -> Id {
        let id = fact.id;
        if let Some(scope) = self.scope_of(&fact.derived_from) {
            fact.scope = scope;
        }
        if let Some(trust) = self.trust_of(&fact.derived_from) {
            fact.trust = trust;
        }
        if let Some(old) = supersedes {
            if let Some(head) = self.lineage_head(old) {
                if let Some(previous) = self.facts.iter_mut().find(|f| f.id == head) {
                    if previous.trust > fact.trust {
                        fact.contests = Some(head);
                    } else {
                        previous.superseded_by = Some(id);
                    }
                }
            }
        }
        self.facts.push(fact);
        id
    }

    /// Whether this memory holds every episode in `episodes`.
    #[must_use]
    pub fn holds_all(&self, episodes: &[Id]) -> bool {
        episodes
            .iter()
            .all(|id| self.episodes.iter().any(|episode| episode.id == *id))
    }

    /// The highest trust of the episodes in `sources` this memory holds.
    fn trust_of(&self, sources: &[Id]) -> Option<Trust> {
        Trust::highest(
            self.episodes
                .iter()
                .filter(|episode| sources.contains(&episode.id))
                .map(|episode| episode.trust),
        )
    }

    /// The trust of the episode `id`, or `Untrusted` where this memory does
    /// not hold it.
    fn trust_of_episode(&self, id: Id) -> Trust {
        self.episodes
            .iter()
            .find(|episode| episode.id == id)
            .map_or(Trust::Untrusted, |episode| episode.trust)
    }

    /// The narrowest scope of the episodes in `sources` this memory holds.
    fn scope_of(&self, sources: &[Id]) -> Option<Scope> {
        Scope::narrowest(
            self.episodes
                .iter()
                .filter(|episode| sources.contains(&episode.id))
                .map(|episode| &episode.scope),
        )
    }

    /// Adds `episode` to the sources of the lineage `fact` belongs to, so the
    /// fact rests on it too, and makes its age count from now. The fact's
    /// scope narrows to take the episode's in, and never widens, and its
    /// trust rises to the episode's where that is higher. `node`, where
    /// given, becomes the fact's node: the trace node that records the new
    /// source.
    ///
    /// **An untrusted episode leaves the fact's age as it was**, as one this
    /// memory does not hold does, so untrusted pages that repeat a claim do
    /// not keep it from decaying.
    ///
    /// **A fact that had no source this memory holds** rests on `episode`
    /// from then on, and goes when it is forgotten, since the memory cannot
    /// tell what the fact's text came from.
    ///
    /// Returns `false` where no fact has the id.
    ///
    /// ```
    /// # use fusion_cortex_core::Id;
    /// # use fusion_cortex_engram::{Episode, Fact, Memory};
    /// # let mut memory = Memory::new();
    /// let monday = memory.record(Episode::new("tests run with bun", Id::new()));
    /// let fact = memory.assert_fact(Fact::new("tests run with bun", vec![monday], 0.8), None);
    /// let tuesday = memory.record(Episode::new("bun runs the tests", Id::new()));
    ///
    /// assert!(memory.add_source(fact, tuesday, None));
    /// assert_eq!(memory.current_facts()[0].derived_from, [monday, tuesday]);
    /// ```
    pub fn add_source(&mut self, fact: Id, episode: Id, node: Option<Id>) -> bool {
        let Some(head) = self.lineage_head(fact) else {
            return false;
        };
        let scope = self
            .episodes
            .iter()
            .find(|held| held.id == episode)
            .map(|held| held.scope.clone());
        let trust = self.trust_of_episode(episode);
        let Some(current) = self.facts.iter_mut().find(|f| f.id == head) else {
            return false;
        };
        if !current.derived_from.contains(&episode) {
            current.derived_from.push(episode);
        }
        current.reinforced_by.retain(|id| *id != episode);
        if let Some(narrower) = scope.and_then(|scope| Scope::narrowest([&current.scope, &scope])) {
            current.scope = narrower;
        }
        current.trust = current.trust.max(trust);
        if node.is_some() {
            current.node = node;
        }
        if trust > Trust::Untrusted {
            current.updated_at = now();
        }
        true
    }

    /// Adds `episode` to what reinforced the lineage `fact` belongs to, which
    /// makes its age count from now: a fact seen again is not decaying. A
    /// reinforcement is no source, so forgetting it leaves the fact to its
    /// sources and its trust as it was; [`Memory::add_source`] makes the fact
    /// rest on the episode. An untrusted episode, or one this memory does not
    /// hold, is recorded and leaves the fact's age as it was.
    ///
    /// Returns `false` where no fact has the id.
    ///
    /// ```
    /// # use fusion_cortex_core::Id;
    /// # use fusion_cortex_engram::{Episode, Fact, Memory};
    /// # let mut memory = Memory::new();
    /// let first = memory.record(Episode::new("the clock helper fixes the flaky test", Id::new()));
    /// let fact = memory.assert_fact(Fact::new("the clock helper fixes the flaky test", vec![first], 0.8), None);
    /// let again = memory.record(Episode::new("the clock helper fixed it again", Id::new()));
    ///
    /// assert!(memory.reinforce(fact, again));
    /// assert!(memory.unconsolidated().is_empty());
    /// ```
    pub fn reinforce(&mut self, fact: Id, episode: Id) -> bool {
        let Some(head) = self.lineage_head(fact) else {
            return false;
        };
        let trust = self.trust_of_episode(episode);
        let Some(current) = self.facts.iter_mut().find(|f| f.id == head) else {
            return false;
        };
        if !current.derived_from.contains(&episode) && !current.reinforced_by.contains(&episode) {
            current.reinforced_by.push(episode);
        }
        if trust > Trust::Untrusted {
            current.updated_at = now();
        }
        true
    }

    /// Marks the lineage `old` belongs to as superseded by the fact `new`,
    /// which is already held, such as when a correction says what another
    /// current fact says. Returns `false` where either id is unknown, or
    /// where both are in one lineage. Where `new`'s lineage is less trusted
    /// than `old`'s, it names `old`'s head in [`Fact::contests`] instead,
    /// both stay current, and this returns `false`. Where it contests a
    /// current fact already, that stays the one it names.
    ///
    /// Superseding what `new` contested ends that contest.
    ///
    /// ```
    /// # use fusion_cortex_core::Id;
    /// # use fusion_cortex_engram::{Episode, Fact, Memory};
    /// # let mut memory = Memory::new();
    /// # let seen = memory.record(Episode::new("x", Id::new()));
    /// let wrong = memory.assert_fact(Fact::new("tests run with jest", vec![seen], 0.6), None);
    /// let right = memory.assert_fact(Fact::new("tests run with bun", vec![seen], 0.8), None);
    ///
    /// assert!(memory.supersede(wrong, right));
    /// assert_eq!(memory.current_facts().len(), 1);
    /// ```
    pub fn supersede(&mut self, old: Id, new: Id) -> bool {
        let (Some(head), Some(target)) = (self.lineage_head(old), self.lineage_head(new)) else {
            return false;
        };
        if head == target {
            return false;
        }
        let trust = |id: Id| self.facts.iter().find(|f| f.id == id).map(|f| f.trust);
        if let (Some(old), Some(new)) = (trust(head), trust(target)) {
            if old > new {
                self.open_contest(target, head);
                return false;
            }
        }
        let Some(previous) = self.facts.iter_mut().find(|f| f.id == head) else {
            return false;
        };
        previous.superseded_by = Some(target);
        // The contest may name an older version of what it now replaces.
        let contested = self
            .facts
            .iter()
            .find(|f| f.id == target)
            .and_then(|f| f.contests)
            .and_then(|id| self.lineage_head(id));
        if contested == Some(target) {
            if let Some(standing) = self.facts.iter_mut().find(|f| f.id == target) {
                standing.contests = None;
            }
        }
        true
    }

    /// Sets the trust of the episode `episode`, and recomputes the trust of
    /// every fact that rests on it from its sources, and returns whether this
    /// memory held the episode. This is how a store assesses an episode an
    /// earlier release recorded, and how a source found compromised is
    /// distrusted.
    ///
    /// ```
    /// # use fusion_cortex_core::Id;
    /// # use fusion_cortex_engram::{Episode, Fact, Memory, Trust};
    /// # let mut memory = Memory::new();
    /// let file = memory.record(Episode::new("backups run at 02:00", Id::new()).trusted(Trust::Workspace));
    /// memory.assert_fact(Fact::new("backups run at 02:00", vec![file], 0.9), None);
    ///
    /// assert!(memory.set_trust(file, Trust::Untrusted));
    /// assert_eq!(memory.current_facts()[0].trust, Trust::Untrusted);
    /// ```
    pub fn set_trust(&mut self, episode: Id, trust: Trust) -> bool {
        let Some(held) = self.episodes.iter_mut().find(|held| held.id == episode) else {
            return false;
        };
        let raised = trust > held.trust;
        held.trust = trust;
        let touched: HashSet<Id> = self
            .facts
            .iter()
            .filter(|fact| fact.derived_from.contains(&episode))
            .map(|fact| fact.id)
            .collect();
        self.retrust(&touched);
        // Trust rising supersedes nothing and brings nothing back.
        if !raised {
            self.unsupersede(&touched);
        }
        true
    }

    /// Recomputes the trust of each fact in `facts` from the sources this
    /// memory holds, leaving a fact with none as it was.
    fn retrust(&mut self, facts: &HashSet<Id>) {
        let trusts: HashMap<Id, Trust> = self
            .episodes
            .iter()
            .map(|episode| (episode.id, episode.trust))
            .collect();
        for fact in &mut self.facts {
            if !facts.contains(&fact.id) {
                continue;
            }
            if let Some(trust) = Trust::highest(
                fact.derived_from
                    .iter()
                    .filter_map(|id| trusts.get(id).copied()),
            ) {
                fact.trust = trust;
            }
        }
    }

    /// Makes current again each fact the lineages of `facts` replaced with a
    /// less trusted one, and marks the newer fact as contesting it, as
    /// [`given_back`] reads them.
    fn unsupersede(&mut self, facts: &HashSet<Id>) {
        let heads: Vec<Id> = self
            .facts
            .iter()
            .filter(|fact| facts.contains(&fact.id))
            .filter_map(|fact| self.lineage_head(fact.id))
            .collect();
        let held: Vec<Link> = self
            .facts
            .iter()
            .map(|fact| Link {
                id: fact.id,
                superseded_by: fact.superseded_by,
                trust: fact.trust,
            })
            .collect();
        for back in given_back(&heads, &held) {
            for fact in &mut self.facts {
                if back.older.contains(&fact.id) {
                    fact.superseded_by = None;
                }
            }
            self.open_contest(back.newer, back.contests);
        }
    }

    /// Names `contested` as what `fact` contests, unless it contests another
    /// current fact already. A fact here names one contest, so this one then
    /// goes unnamed, where Postgres keeps both.
    fn open_contest(&mut self, fact: Id, contested: Id) {
        let current: HashSet<Id> = self.current_facts().iter().map(|fact| fact.id).collect();
        if let Some(fact) = self.facts.iter_mut().find(|held| held.id == fact) {
            if fact.contests.is_none_or(|id| !current.contains(&id)) {
                fact.contests = Some(contested);
            }
        }
    }

    /// Marks `episodes` as read by a consolidation pass, so
    /// [`Memory::unconsolidated`] leaves them out whether or not the pass
    /// found a fact in them. Ids this memory does not hold are ignored.
    pub fn mark_consolidated(&mut self, episodes: &[Id]) {
        for id in episodes {
            if self.episodes.iter().any(|episode| episode.id == *id) {
                self.consolidated.insert(*id);
            }
        }
    }

    /// Forgets every episode from `trace`, and every fact that rests on them
    /// alone, and returns the ids removed, episodes first.
    ///
    /// A fact another episode still supports stays, without the forgotten
    /// sources. A fact the removed one had superseded is current again: what
    /// replaced it came from the forgotten trace, and what it says came from
    /// elsewhere. A fact the trace only reinforced stays, without that
    /// reinforcement.
    ///
    /// ```
    /// # use fusion_cortex_core::Id;
    /// # use fusion_cortex_engram::{Episode, Fact, Memory};
    /// # let mut memory = Memory::new();
    /// let (monday, tuesday) = (Id::new(), Id::new());
    /// let seen = memory.record(Episode::new("tests run with bun", monday));
    /// let old = memory.assert_fact(Fact::new("tests run with bun", vec![seen], 0.8), None);
    /// let wrong = memory.record(Episode::new("tests run with jest", tuesday));
    /// memory.assert_fact(Fact::new("tests run with jest", vec![wrong], 0.9), Some(old));
    ///
    /// memory.forget(tuesday);
    ///
    /// assert_eq!(memory.current_facts()[0].content, "tests run with bun");
    /// ```
    pub fn forget(&mut self, trace: Id) -> Vec<Id> {
        let episodes: HashSet<Id> = self
            .episodes
            .iter()
            .filter(|episode| episode.trace_id == trace)
            .map(|episode| episode.id)
            .collect();
        self.forget_episodes(&episodes)
    }

    /// Forgets one episode, and every fact that rests on it alone, as
    /// [`Memory::forget`] does for a trace, and returns the ids removed, the
    /// episode first. An episode this memory does not hold removes nothing.
    ///
    /// ```
    /// # use fusion_cortex_core::Id;
    /// # use fusion_cortex_engram::{Episode, Fact, Memory};
    /// # let mut memory = Memory::new();
    /// let monday = memory.record(Episode::new("tests run with bun", Id::new()));
    /// let tuesday = memory.record(Episode::new("bun runs the tests", Id::new()));
    /// let fact = memory.assert_fact(Fact::new("tests run with bun", vec![monday, tuesday], 0.8), None);
    ///
    /// assert_eq!(memory.forget_episode(monday), [monday]);  // tuesday still supports it
    /// assert_eq!(memory.forget_episode(tuesday), [tuesday, fact]);
    /// ```
    pub fn forget_episode(&mut self, episode: Id) -> Vec<Id> {
        if !self.episodes.iter().any(|held| held.id == episode) {
            return Vec::new();
        }
        self.forget_episodes(&HashSet::from([episode]))
    }

    fn forget_episodes(&mut self, episodes: &HashSet<Id>) -> Vec<Id> {
        // A source this memory does not hold supports nothing.
        let left: HashSet<Id> = self
            .episodes
            .iter()
            .map(|episode| episode.id)
            .filter(|id| !episodes.contains(id))
            .collect();
        let doomed: HashMap<Id, Option<Id>> = self
            .facts
            .iter()
            .filter(|fact| {
                fact.derived_from.iter().any(|id| episodes.contains(id))
                    && !fact.derived_from.iter().any(|id| left.contains(id))
            })
            .map(|fact| (fact.id, fact.superseded_by))
            .collect();
        let lost: HashSet<Id> = self
            .facts
            .iter()
            .filter(|fact| fact.derived_from.iter().any(|id| episodes.contains(id)))
            .map(|fact| fact.id)
            .collect();
        let mut lost = lost;
        for fact in &mut self.facts {
            let after = past(fact.superseded_by, &doomed);
            if after != fact.superseded_by {
                lost.insert(fact.id);
            }
            fact.superseded_by = after;
            fact.contests = fact.contests.filter(|id| !doomed.contains_key(id));
            fact.derived_from.retain(|id| !episodes.contains(id));
            fact.reinforced_by.retain(|id| !episodes.contains(id));
        }
        let mut removed: Vec<Id> = self
            .episodes
            .iter()
            .filter(|episode| episodes.contains(&episode.id))
            .map(|episode| episode.id)
            .collect();
        removed.extend(
            self.facts
                .iter()
                .filter(|fact| doomed.contains_key(&fact.id))
                .map(|fact| fact.id),
        );
        self.episodes
            .retain(|episode| !episodes.contains(&episode.id));
        self.consolidated.retain(|id| !episodes.contains(id));
        self.facts.retain(|fact| !doomed.contains_key(&fact.id));
        self.retrust(&lost);
        self.unsupersede(&lost);
        removed
    }

    /// Deletes one fact and returns whether this memory held it. A fact it
    /// superseded is current again, and the episodes it rested on stay, marked
    /// as consolidated, so the next pass does not distill it again.
    ///
    /// ```
    /// # use fusion_cortex_core::Id;
    /// # use fusion_cortex_engram::{Episode, Fact, Memory};
    /// # let mut memory = Memory::new();
    /// let seen = memory.record(Episode::new("tests run with jest", Id::new()));
    /// let wrong = memory.assert_fact(Fact::new("tests run with jest", vec![seen], 0.8), None);
    ///
    /// assert!(memory.delete_fact(wrong));
    /// assert!(memory.current_facts().is_empty());
    /// assert!(memory.unconsolidated().is_empty());
    /// ```
    pub fn delete_fact(&mut self, fact: Id) -> bool {
        let Some(held) = self.facts.iter().find(|held| held.id == fact) else {
            return false;
        };
        let sources = held.derived_from.clone();
        let doomed = HashMap::from([(fact, held.superseded_by)]);
        let mut moved = HashSet::new();
        for other in &mut self.facts {
            let after = past(other.superseded_by, &doomed);
            if after != other.superseded_by {
                moved.insert(other.id);
            }
            other.superseded_by = after;
            other.contests = other.contests.filter(|id| *id != fact);
        }
        self.facts.retain(|held| held.id != fact);
        self.unsupersede(&moved);
        self.mark_consolidated(&sources);
        true
    }

    /// Sets the embedding of the fact `fact`, replacing any it had, and
    /// returns whether this memory held the fact. The embedding belongs to
    /// that fact's words, so it is set on the fact itself and never moves
    /// along its lineage.
    pub fn set_embedding(&mut self, fact: Id, embedding: Embedding) -> bool {
        match self.facts.iter_mut().find(|held| held.id == fact) {
            Some(held) => {
                held.embedding = Some(embedding);
                true
            }
            None => false,
        }
    }

    /// The current facts in `scopes` nearest `query`, most similar first,
    /// and at most `most`, each with its cosine similarity. A fact embedded
    /// by another model, or at another length, is never compared, and a fact
    /// with no embedding is left out. Two as similar keep the order they were
    /// asserted in.
    ///
    /// ```
    /// # use fusion_cortex_core::{embed::Embedding, Id};
    /// # use fusion_cortex_engram::{Episode, Fact, Memory, Scope};
    /// # let mut memory = Memory::new();
    /// # let seen = memory.record(Episode::new("x", Id::new()));
    /// let mut owner = Fact::new("Dana owns the release notes", vec![seen], 0.8);
    /// owner.embedding = Some(Embedding::new("scripted/1", vec![0.9, 0.1]));
    /// let mut docs = Fact::new("the docs build with bun", vec![seen], 0.8);
    /// docs.embedding = Some(Embedding::new("scripted/1", vec![0.1, 0.9]));
    /// memory.assert_fact(owner, None);
    /// memory.assert_fact(docs, None);
    ///
    /// let question = Embedding::new("scripted/1", vec![0.8, 0.2]);
    /// let near = memory.nearest(&question, &[Scope::Personal], 1);
    ///
    /// assert_eq!(near[0].0.content, "Dana owns the release notes");
    /// ```
    #[must_use]
    pub fn nearest(&self, query: &Embedding, scopes: &[Scope], most: usize) -> Vec<(&Fact, f32)> {
        nearest(self.facts.iter(), query, scopes, most)
    }

    /// Every fact, superseded ones included, in the order they were asserted.
    #[must_use]
    pub fn facts(&self) -> &[Fact] {
        &self.facts
    }

    /// Walks a supersession chain to the fact that is still current.
    ///
    /// Returns `None` if the id is unknown. Terminates on a cycle, which a
    /// corrupted store could contain.
    fn lineage_head(&self, from: Id) -> Option<Id> {
        let mut seen = HashSet::new();
        let mut current = self.facts.iter().find(|f| f.id == from)?;

        while let Some(next) = current.superseded_by {
            if !seen.insert(current.id) {
                break;
            }
            match self.facts.iter().find(|f| f.id == next) {
                Some(fact) => current = fact,
                None => break,
            }
        }

        Some(current.id)
    }

    /// Current facts only, most confident first.
    #[must_use]
    pub fn current_facts(&self) -> Vec<&Fact> {
        let mut out: Vec<&Fact> = self.facts.iter().filter(|f| f.is_current()).collect();
        out.sort_by(|a, b| b.confidence.total_cmp(&a.confidence));
        out
    }

    #[must_use]
    pub fn episodes(&self) -> &[Episode] {
        &self.episodes
    }

    /// Episodes no consolidation pass has read and no fact rests on or was
    /// reinforced by. The input to consolidation.
    #[must_use]
    /// ```
    /// # use fusion_cortex_core::Id;
    /// # use fusion_cortex_engram::{Episode, Memory};
    /// # let mut memory = Memory::new();
    /// # memory.record(Episode::new("bills on a time-of-use plan", Id::new()));
    /// let pending = memory.unconsolidated();
    /// # assert_eq!(pending.len(), 1);
    /// ```
    pub fn unconsolidated(&self) -> Vec<&Episode> {
        let consumed: HashSet<Id> = self
            .facts
            .iter()
            .flat_map(|f| f.derived_from.iter().chain(&f.reinforced_by).copied())
            .collect();
        self.episodes
            .iter()
            .filter(|e| !consumed.contains(&e.id) && !self.consolidated.contains(&e.id))
            .collect()
    }
}

/// The facts of `facts` that are current, in `scopes`, and embedded
/// comparably with `query`, most similar first and at most `most`. Two as
/// similar keep the order `facts` gave them, which every store gives in the
/// order they were asserted.
pub(crate) fn nearest<T: std::borrow::Borrow<Fact>>(
    facts: impl IntoIterator<Item = T>,
    query: &Embedding,
    scopes: &[Scope],
    most: usize,
) -> Vec<(T, f32)> {
    let mut ranked: Vec<(T, f32)> = facts
        .into_iter()
        .filter_map(|held| {
            let fact = held.borrow();
            if !fact.is_current() || !scopes.contains(&fact.scope) {
                return None;
            }
            let similarity = query.cosine(fact.embedding.as_ref()?)?;
            Some((held, similarity))
        })
        .collect();
    ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
    ranked.truncate(most);
    ranked
}

/// A fact as [`given_back`] reads it.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Link {
    pub id: Id,
    pub superseded_by: Option<Id>,
    pub trust: Trust,
}

/// What a current fact gives back: the facts behind it that are current
/// again, and the most trusted of them, which it contests from now on.
#[derive(Debug, Eq, PartialEq)]
pub(crate) struct GivenBack {
    pub newer: Id,
    pub older: Vec<Id>,
    pub contests: Id,
}

/// The facts each of `heads`, current facts among `held`, replaced and is
/// less trusted than: on each line behind it, the nearest one.
///
/// **It looks past the facts between.** Where two facts replaced a sound one
/// in turn and both came from a source found compromised, the last is no less
/// trusted than the one it replaced, and only the first of the three says
/// that the lineage fell. What comes back is a head of its own and is read
/// the same way, and what lies between stays behind the newer fact, so a
/// lineage never forks. In whatever order the trusts fell, the sound fact is
/// current again.
///
/// Every store asks this, so the three cannot come to differ.
pub(crate) fn given_back(heads: &[Id], held: &[Link]) -> Vec<GivenBack> {
    let trusts: HashMap<Id, Trust> = held.iter().map(|link| (link.id, link.trust)).collect();
    let mut behind: HashMap<Id, Vec<Id>> = HashMap::new();
    for link in held {
        if let Some(newer) = link.superseded_by {
            behind.entry(newer).or_default().push(link.id);
        }
    }
    let replaced = |id: Id| behind.get(&id).into_iter().flatten().copied();
    let mut found = Vec::new();
    let mut read = HashSet::new();
    let mut heads: VecDeque<Id> = heads.iter().copied().collect();
    while let Some(newer) = heads.pop_front() {
        let Some(&trust) = trusts.get(&newer).filter(|_| read.insert(newer)) else {
            continue;
        };
        let mut older = Vec::new();
        let mut best: Option<(Trust, Id)> = None;
        // A corrupted store can hold a cycle, which `walked` ends.
        let mut walked = HashSet::from([newer]);
        let mut line: VecDeque<Id> = replaced(newer).collect();
        while let Some(id) = line.pop_front() {
            if !walked.insert(id) {
                continue;
            }
            let stood = trusts.get(&id).copied().unwrap_or_default();
            if stood <= trust {
                line.extend(replaced(id));
                continue;
            }
            older.push(id);
            if best.is_none_or(|(most, _)| stood > most) {
                best = Some((stood, id));
            }
        }
        if let Some((_, contests)) = best {
            heads.extend(&older);
            found.push(GivenBack {
                newer,
                older,
                contests,
            });
        }
    }
    found
}

/// The fact a supersession link leads to once the facts in `doomed` are gone:
/// the first one along the chain that stays, or none. Stops on a cycle.
pub(crate) fn past(mut next: Option<Id>, doomed: &HashMap<Id, Option<Id>>) -> Option<Id> {
    let mut seen = HashSet::new();
    while let Some(id) = next {
        match doomed.get(&id) {
            Some(after) if seen.insert(id) => next = *after,
            Some(_) => return None,
            None => return Some(id),
        }
    }
    None
}

#[cfg(feature = "consolidate")]
pub mod consolidate;
#[cfg(feature = "consolidate")]
pub mod contest;
pub mod embed;
pub mod graph;
mod nearby;
mod scope;
#[cfg(feature = "shared")]
pub mod shared;
pub mod store;
mod trust;

pub use scope::Scope;
pub use trust::Trust;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_time_engram_takes_is_whole_microseconds() {
        use chrono::Timelike as _;
        for _ in 0..1000 {
            let episode = Episode::new("x", Id::new());
            let fact = Fact::new("x", vec![episode.id], 0.5);
            assert_eq!(episode.occurred_at.nanosecond() % 1000, 0);
            assert_eq!(fact.updated_at.nanosecond() % 1000, 0);
        }
    }

    #[test]
    fn superseded_facts_are_retained_but_not_current() {
        let mut memory = Memory::new();
        let trace = Id::new();
        let episode = memory.record(Episode::new("bills on a time-of-use plan", trace));

        let old = memory.assert_fact(Fact::new("on a flat rate plan", vec![episode], 0.6), None);
        let new = memory.assert_fact(
            Fact::new("on a time-of-use plan", vec![episode], 0.9),
            Some(old),
        );

        let current = memory.current_facts();
        assert_eq!(current.len(), 1);
        assert_eq!(current[0].id, new);
        // The old fact survives so provenance can still explain past outputs.
        assert_eq!(memory.facts.len(), 2);
    }

    #[test]
    fn superseding_mid_chain_does_not_fork_the_lineage() {
        let mut memory = Memory::new();
        let trace = Id::new();
        let episode = memory.record(Episode::new("x", trace));

        let first = memory.assert_fact(Fact::new("a", vec![episode], 0.5), None);
        memory.assert_fact(Fact::new("b", vec![episode], 0.6), Some(first));
        // A caller holding the original id supersedes again.
        let third = memory.assert_fact(Fact::new("c", vec![episode], 0.7), Some(first));

        let current = memory.current_facts();
        assert_eq!(current.len(), 1, "a lineage has exactly one current fact");
        assert_eq!(current[0].id, third);
    }

    #[test]
    fn decay_never_exceeds_the_recorded_confidence() {
        let fact = Fact::new("x", vec![], 0.8);
        // Clock skew or an unset timestamp must not manufacture confidence.
        assert!(fact.decayed_confidence(-30.0, 30.0) <= 0.8);
        assert!(fact.decayed_confidence(f32::NAN, 30.0) <= 0.8);
        assert!(fact.decayed_confidence(f32::INFINITY, 30.0) <= 0.8);
    }

    #[test]
    fn confidence_decays_toward_zero() {
        let fact = Fact::new("x", vec![], 1.0);
        assert!((fact.decayed_confidence(0.0, 30.0) - 1.0).abs() < f32::EPSILON);
        assert!((fact.decayed_confidence(30.0, 30.0) - 0.5).abs() < 1e-6);
        assert!(fact.decayed_confidence(300.0, 30.0) < 0.01);
    }

    #[test]
    fn unconsolidated_excludes_distilled_episodes() {
        let mut memory = Memory::new();
        let trace = Id::new();
        let first = memory.record(Episode::new("a", trace));
        memory.record(Episode::new("b", trace));
        memory.assert_fact(Fact::new("distilled", vec![first], 0.8), None);

        let pending = memory.unconsolidated();
        assert_eq!(pending.len(), 1);
        assert_eq!(pending[0].content, "b");
    }

    #[test]
    fn forgetting_a_trace_that_only_reinforced_a_fact_keeps_the_fact() {
        let mut memory = Memory::new();
        let (taught, repeated) = (Id::new(), Id::new());
        let first = memory.record(Episode::new("tests run with bun", taught));
        let again = memory.record(Episode::new("tests run with bun", repeated));
        let fact = memory.assert_fact(Fact::new("tests run with bun", vec![first], 0.8), None);
        memory.reinforce(fact, again);

        let removed = memory.forget(repeated);

        assert_eq!(removed, [again]);
        assert_eq!(memory.current_facts()[0].reinforced_by, Vec::<Id>::new());
    }

    #[test]
    fn confidence_is_clamped() {
        assert!((Fact::new("x", vec![], 5.0).confidence - 1.0).abs() < f32::EPSILON);
        assert!((Fact::new("x", vec![], -3.0).confidence).abs() < f32::EPSILON);
        assert_eq!(Fact::new("x", vec![], f32::NAN).confidence.to_bits(), 0);
        assert!(
            Fact::new("x", vec![], -0.0).confidence.to_bits() == 0,
            "no negative zero"
        );
    }
}
