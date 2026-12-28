//! Which facts a call may use, and which are held back.

use fusion_cortex_engram::{Fact, Scope, Trust};

use super::score::Scorer;

/// How [`relevant`] chooses facts.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Selection {
    /// The most facts to place.
    pub most: usize,
    /// The least score a fact needs from the scorer to be placed, from zero
    /// to one. At zero, a fact that shares nothing with the query still
    /// ranks, at half its confidence.
    pub floor: f32,
    /// How many days a fact's confidence takes to halve.
    pub half_life_days: f32,
    /// The least trust a fact needs to be placed. A fact below it is held:
    /// [`Selection::holds`] says so, and [`relevant`] leaves it out.
    pub least: Trust,
    /// The least trust a fact in a team or organization scope needs, which
    /// is `Tool` from the start: in a shared scope, the reader did not choose
    /// the source.
    pub shared: Trust,
}

impl Selection {
    /// At most `most` facts, with no floor, confidence that halves in 30
    /// days, every trust level placed in a personal or project scope, and
    /// untrusted facts held in a team or organization scope.
    #[must_use]
    pub fn top(most: usize) -> Self {
        Self {
            most,
            floor: 0.0,
            half_life_days: 30.0,
            least: Trust::Untrusted,
            shared: Trust::Tool,
        }
    }

    /// The same selection, placing only facts that score `floor` or more.
    #[must_use]
    pub fn floor(self, floor: f32) -> Self {
        Self { floor, ..self }
    }

    /// The same selection, with quarantine on in every scope: an untrusted
    /// fact is held until the person confirms it.
    #[must_use]
    pub fn quarantine(self) -> Self {
        Self {
            least: self.least.max(Trust::Tool),
            ..self
        }
    }

    /// The same selection, holding nothing, which is how a caller finds the
    /// facts a selection would hold.
    #[must_use]
    pub fn open(self) -> Self {
        Self {
            least: Trust::Untrusted,
            shared: Trust::Untrusted,
            ..self
        }
    }

    /// Whether this selection holds `fact` back for its trust.
    ///
    /// ```
    /// use fusion_cortex_engram::{Fact, Scope, Trust};
    /// use fusion_cortex_recall::Selection;
    ///
    /// let page = Fact::new("Deploys are on Fridays.", vec![], 1.0);
    /// let team = page.clone().within(Scope::Team("core".into()));
    /// let notes = Fact::new("Deploys are on Tuesdays.", vec![], 0.9).trusted(Trust::Workspace);
    ///
    /// assert!(!Selection::top(8).holds(&page), "personal memory places it, labeled");
    /// assert!(Selection::top(8).holds(&team), "a shared scope holds it");
    /// assert!(Selection::top(8).quarantine().holds(&page));
    /// assert!(!Selection::top(8).quarantine().holds(&notes));
    /// ```
    #[must_use]
    pub fn holds(&self, fact: &Fact) -> bool {
        let least = match fact.scope {
            Scope::Team(_) | Scope::Organization => self.least.max(self.shared),
            Scope::Personal | Scope::Project(_) => self.least,
        };
        fact.trust < least
    }
}

/// The facts worth placing for `query`, most worth first, from the current
/// facts in `scopes`, the scopes the caller may read. A fact in any other
/// scope is never placed, and neither is one the selection holds for its
/// trust. [`Selection`] says how many, the least score, and the least trust.
///
/// Each is ranked by its confidence after decay, weighed by its score. With
/// no floor, a fact that shares no word with the query still ranks, at half
/// its confidence, because what a project's sessions learned is often about
/// the project and not the task. A floor leaves out every fact that scores
/// below it. A fact whose decayed confidence is below a tenth is left out.
///
/// ```
/// use fusion_cortex_engram::{Fact, Scope};
/// use fusion_cortex_recall::{relevant, Overlap, Selection};
///
/// let core = Scope::Team("core".into());
/// let facts = vec![
///     Fact::new("the clock helper fixes the flaky checkout test", vec![], 0.8),
///     Fact::new("the docs build with bun", vec![], 0.8),
///     Fact::new("the core team fixes flaky tests on Fridays", vec![], 0.9).within(core),
/// ];
/// let question = "fix the flaky checkout test";
///
/// let placed = relevant(&facts, &[Scope::Personal], question, &Overlap, Selection::top(2), |_| 0.0);
/// let above = relevant(&facts, &[Scope::Personal], question, &Overlap, Selection::top(2).floor(0.3), |_| 0.0);
///
/// assert_eq!(placed[0].0.content, "the clock helper fixes the flaky checkout test");
/// assert_eq!(placed.len(), 2, "the docs fact fills the last place");
/// assert!(placed.iter().all(|(fact, _)| fact.scope == Scope::Personal));
/// assert_eq!(above.len(), 1, "the docs fact shares only `the`, which Overlap leaves out");
/// ```
#[must_use]
pub fn relevant<'a>(
    facts: &'a [Fact],
    scopes: &[Scope],
    query: &str,
    scorer: &dyn Scorer,
    selection: Selection,
    age_days: impl Fn(&Fact) -> f32,
) -> Vec<(&'a Fact, f32)> {
    let mut ranked: Vec<(&Fact, f32)> = facts
        .iter()
        .filter(|fact| fact.is_current() && scopes.contains(&fact.scope) && !selection.holds(fact))
        .filter_map(|fact| {
            let confidence = fact.decayed_confidence(age_days(fact), selection.half_life_days);
            if confidence < 0.1 {
                return None;
            }
            let score = scorer.score(query, fact);
            (score >= selection.floor).then_some((fact, confidence * (0.5 + 0.5 * score)))
        })
        .collect();
    ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
    ranked.truncate(selection.most);
    ranked
}

/// A fact a shared store found near the question, as its service gives it.
#[derive(Clone, Debug, PartialEq)]
pub struct Found {
    /// The fact, in the shared store's scope and trust.
    pub fact: Fact,
    /// Whether the service holds it for a person to confirm.
    pub held: bool,
    /// Whether the organization lets its agents read it before anyone
    /// confirms it: a held fact in a project scope, contesting nothing,
    /// where an owner turned that on. It is placed between `<untrusted>`
    /// tags, unless the reader's own quarantine holds it.
    pub unverified: bool,
    /// Whether it is in an open contest, or no check for one has read it:
    /// memory disagrees about it, or does not know yet, so no reader is
    /// given it as fact, whatever its trust.
    pub unsettled: bool,
    /// Its cosine similarity to the question, from -1 to 1.
    pub similarity: f32,
}

/// Where a placed fact came from.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Origin {
    /// This computer's own memory.
    Local,
    /// The organization's shared memory.
    Shared,
}

impl Selection {
    /// Whether this selection holds `found`, a fact from a shared store.
    ///
    /// Shared memory has no personal scope a reader chose the sources of:
    /// every fact in it, in a project scope too, needs [`Selection::shared`]
    /// trust, and a fact its service holds stays held. The one exception is
    /// a fact the service marks [`Found::unverified`]: a project's held fact
    /// its organization lets agents read, placed labeled untrusted, unless
    /// this reader's quarantine is on.
    ///
    /// ```
    /// use fusion_cortex_engram::{Fact, Scope, Trust};
    /// use fusion_cortex_recall::{Found, Selection};
    ///
    /// let found = |trust, held, unverified| Found {
    ///     fact: Fact::new("Deploys are on Fridays.", vec![], 1.0)
    ///         .within(Scope::Project("site".into()))
    ///         .trusted(trust),
    ///     held,
    ///     unverified,
    ///     unsettled: false,
    ///     similarity: 0.8,
    /// };
    ///
    /// assert!(Selection::top(8).holds_shared(&found(Trust::Untrusted, false, false)), "a project scope too");
    /// assert!(!Selection::top(8).holds_shared(&found(Trust::Tool, false, false)));
    /// assert!(Selection::top(8).holds_shared(&found(Trust::Person, true, false)), "the service held it");
    /// assert!(!Selection::top(8).holds_shared(&found(Trust::Untrusted, true, true)), "its organization lets agents read it");
    /// assert!(Selection::top(8).quarantine().holds_shared(&found(Trust::Untrusted, true, true)), "this reader's quarantine holds it");
    /// let contested = Found { unsettled: true, ..found(Trust::Person, false, false) };
    /// assert!(Selection::top(8).holds_shared(&contested), "memory disagrees about it");
    /// ```
    #[must_use]
    pub fn holds_shared(&self, found: &Found) -> bool {
        if found.unsettled {
            return true;
        }
        // Only a fact the service holds as untrusted: one it marks with any
        // other trust still needs the shared bar, so it is never placed
        // unlabeled on the mark alone.
        let readable = found.unverified
            && found.held
            && found.fact.trust == Trust::Untrusted
            && matches!(found.fact.scope, Scope::Project(_))
            && found.fact.contests.is_none()
            && self.least < Trust::Tool;
        if readable {
            return false;
        }
        found.held || found.fact.trust < self.least.max(self.shared)
    }
}

/// `found`'s similarity as a score from zero to one: below zero is zero, and
/// anything not a number, or above one, is held to the range, so a service
/// cannot rank its facts above every other.
#[must_use]
pub fn similarity(found: &Found) -> f32 {
    if found.similarity.is_finite() {
        found.similarity.clamp(0.0, 1.0)
    } else {
        0.0
    }
}

/// The facts of a shared store that `selection` places, best first.
///
/// A fact's score is its confidence, decayed by its age as [`relevant`]
/// decays it, times half again its [`similarity`], as [`relevant`] scores a
/// fact by [`Vector`] alone; the floor applies to that similarity. Held
/// facts, and facts no longer current, are left out.
#[must_use]
pub fn shared(
    found: &[Found],
    selection: Selection,
    age_days: impl Fn(&Fact) -> f32,
) -> Vec<(&Fact, f32)> {
    let mut ranked: Vec<(&Fact, f32)> = found
        .iter()
        .filter(|found| found.fact.is_current() && !selection.holds_shared(found))
        .filter_map(|found| {
            let similarity = similarity(found);
            let confidence = found
                .fact
                .decayed_confidence(age_days(&found.fact), selection.half_life_days);
            (similarity >= selection.floor && confidence >= 0.1)
                .then_some((&found.fact, confidence * (0.5 + 0.5 * similarity)))
        })
        .collect();
    ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
    ranked.truncate(selection.most);
    ranked
}

/// The facts of two stores together, best first and at most `most`, each
/// with its score and where it came from.
///
/// Each list is ranked on its own first, by [`relevant`] and [`shared`]; a
/// fact both hold, by id, is placed once, from this computer, and a shared
/// fact listed twice is placed once.
///
/// ```
/// use fusion_cortex_engram::{Fact, Scope, Trust};
/// use fusion_cortex_recall::{alongside, Origin};
///
/// let mine = Fact::new("I run the docs with bun.", vec![], 0.6);
/// let ours = Fact::new("The site deploys on Fridays.", vec![], 0.9)
///     .within(Scope::Organization)
///     .trusted(Trust::Person);
///
/// let placed = alongside(vec![(&mine, 0.5)], vec![(&ours, 0.8)], 1);
///
/// assert_eq!(placed.len(), 1);
/// assert_eq!(placed[0].2, Origin::Shared);
/// ```
#[must_use]
pub fn alongside<'a>(
    local: Vec<(&'a Fact, f32)>,
    shared: Vec<(&'a Fact, f32)>,
    most: usize,
) -> Vec<(&'a Fact, f32, Origin)> {
    let mut placed: Vec<(&Fact, f32, Origin)> = local
        .into_iter()
        .map(|(fact, score)| (fact, score, Origin::Local))
        .collect();
    for (fact, score) in shared {
        if !placed.iter().any(|(placed, _, _)| placed.id == fact.id) {
            placed.push((fact, score, Origin::Shared));
        }
    }
    placed.sort_by(|a, b| b.1.total_cmp(&a.1));
    placed.truncate(most);
    placed
}
