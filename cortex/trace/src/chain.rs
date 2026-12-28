//! A record of a trace that shows whether anyone changed it.
//!
//! **Each step gets a link as it is written.** A [`Link`] holds a digest of
//! the step and a head: a hash over the head before it, the step's place, and
//! that digest. Change a step, or take one out, and every later head differs.
//!
//! **A chain alone proves nothing against the person who holds the file**,
//! since they can write it anew from the first link. It proves something once
//! a head was given to someone else as the work happened: a [`Witnessed`]
//! head. [`Record::check`] says which steps are unchanged since one, and
//! claims nothing of the rest.
//!
//! **Forgetting keeps the chain whole.** A digest covers a random salt. When
//! a step is forgotten, its link loses the salt and the step's id, and keeps
//! the digest, which nobody can then guess the step from.

use std::{
    collections::{hash_map::Entry, HashMap, HashSet},
    fmt,
    ops::RangeInclusive,
    str::FromStr,
};

use aws_lc_rs::{digest, rand};
use chrono::{DateTime, Utc};
use fusion_cortex_core::{Error, Id, Result};
use serde::{Deserialize, Serialize};

use crate::Node;

/// 32 bytes, written as 64 hexadecimal digits: a salt, a digest, or a head.
#[derive(Clone, Copy, Eq, Hash, PartialEq, Serialize, Deserialize)]
#[serde(into = "String", try_from = "String")]
pub struct Hash([u8; 32]);

impl Hash {
    /// The head before a trace's first link.
    const NONE: Self = Self([0; 32]);

    /// A salt nobody can guess.
    fn salt() -> Result<Self> {
        let mut bytes = [0; 32];
        rand::fill(&mut bytes)
            .map_err(|_| Error::Storage("the system gave no random bytes".into()))?;
        Ok(Self(bytes))
    }

    #[must_use]
    pub fn as_bytes(&self) -> &[u8] {
        &self.0
    }
}

impl TryFrom<&[u8]> for Hash {
    type Error = Error;

    fn try_from(bytes: &[u8]) -> Result<Self> {
        bytes
            .try_into()
            .map(Self)
            .map_err(|_| Error::Storage(format!("a hash has 32 bytes, not {}", bytes.len())))
    }
}

impl fmt::Display for Hash {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.iter().try_for_each(|byte| write!(f, "{byte:02x}"))
    }
}

impl fmt::Debug for Hash {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        fmt::Display::fmt(self, f)
    }
}

impl From<Hash> for String {
    fn from(hash: Hash) -> Self {
        hash.to_string()
    }
}

impl FromStr for Hash {
    type Err = String;

    fn from_str(text: &str) -> std::result::Result<Self, String> {
        let wrong = || "a hash is 64 hexadecimal digits".to_owned();
        let digits: Option<Vec<u32>> = text.chars().map(|one| one.to_digit(16)).collect();
        let digits = digits
            .filter(|digits| digits.len() == 64)
            .ok_or_else(wrong)?;
        let mut bytes = [0; 32];
        for (byte, pair) in bytes.iter_mut().zip(digits.chunks(2)) {
            *byte = u8::try_from(pair[0] * 16 + pair[1]).map_err(|_| wrong())?;
        }
        Ok(Self(bytes))
    }
}

impl TryFrom<String> for Hash {
    type Error = String;

    fn try_from(text: String) -> std::result::Result<Self, String> {
        text.parse()
    }
}

/// A node as a store holds it, with its detail as the exact text stored: a
/// digest covers that text, which a later release might write otherwise.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Step {
    pub id: Id,
    pub created_at: DateTime<Utc>,
    pub derived_from: Vec<Id>,
    pub detail: String,
}

impl Step {
    /// `node`, whose detail a store writes as `detail`.
    pub(crate) fn of(node: &Node, detail: String) -> Self {
        Self {
            created_at: node.created_at,
            derived_from: node.derived_from.clone(),
            detail,
            id: node.id,
        }
        .exact()
    }

    /// This step with its time to the microsecond, which is all of it that
    /// [`Step::digest`] covers. A clock can read finer than that, so a store
    /// writes a step's time as it is here, and cuts one an earlier release
    /// wrote.
    pub(crate) fn exact(mut self) -> Self {
        self.created_at = DateTime::from_timestamp_micros(self.created_at.timestamp_micros())
            .unwrap_or(self.created_at);
        self
    }

    /// The digest of this step under `salt`. Each part of no fixed length has
    /// its length before it, so no two steps give the same bytes. The time is
    /// to the microsecond, which is what Postgres keeps.
    fn digest(&self, salt: &Hash) -> Hash {
        let mut hashed = digest::Context::new(&digest::SHA256);
        hashed.update(b"fusion trace step 1");
        hashed.update(&salt.0);
        hashed.update(self.id.0.as_bytes());
        hashed.update(&self.created_at.timestamp_micros().to_be_bytes());
        hashed.update(&length(self.detail.len()));
        hashed.update(self.detail.as_bytes());
        hashed.update(&length(self.derived_from.len()));
        for parent in &self.derived_from {
            hashed.update(parent.0.as_bytes());
        }
        finished(hashed)
    }
}

fn length(count: usize) -> [u8; 8] {
    u64::try_from(count).unwrap_or(u64::MAX).to_be_bytes()
}

fn finished(hashed: digest::Context) -> Hash {
    let mut bytes = [0; 32];
    bytes.copy_from_slice(hashed.finish().as_ref());
    Hash(bytes)
}

/// The head of `trace` at `seq`, over the head `before` it.
fn head(trace: Id, before: &Hash, seq: u64, late: bool, digest: &Hash) -> Hash {
    let mut hashed = digest::Context::new(&digest::SHA256);
    hashed.update(b"fusion trace head 1");
    hashed.update(trace.0.as_bytes());
    hashed.update(&before.0);
    hashed.update(&seq.to_be_bytes());
    hashed.update(&[u8::from(late)]);
    hashed.update(&digest.0);
    finished(hashed)
}

/// A step's salt and digest, made before a store takes its write lock, since
/// a step can hold a whole file.
pub(crate) struct Sealed {
    digest: Hash,
    node: Id,
    salt: Hash,
}

impl Sealed {
    pub(crate) fn new(step: &Step) -> Result<Self> {
        let salt = Hash::salt()?;
        Ok(Self {
            digest: step.digest(&salt),
            node: step.id,
            salt,
        })
    }

    /// The link this step gets in `trace`, after `last`: its place and head.
    pub(crate) fn after(self, trace: Id, last: Option<(u64, Hash)>, late: bool) -> Link {
        let (seq, before) = last.map_or((1, Hash::NONE), |(seq, head)| (seq + 1, head));
        Link {
            digest: self.digest,
            head: head(trace, &before, seq, late, &self.digest),
            late,
            node: Some(self.node),
            salt: Some(self.salt),
            seq,
        }
    }
}

/// One step's place in its trace's chain.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Link {
    /// The step's place, from 1.
    pub seq: u64,
    /// The step, or none once it is forgotten.
    pub node: Option<Id>,
    /// What the digest was salted with, or none once the step is forgotten.
    pub salt: Option<Hash>,
    pub digest: Hash,
    /// Whether the step was held before its trace had a chain, so the link
    /// says nothing of the time between.
    pub late: bool,
    pub head: Hash,
}

/// A head someone else holds, and when they were given it.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Witnessed {
    pub trace: Id,
    pub seq: u64,
    pub head: Hash,
    pub at: DateTime<Utc>,
}

/// A trace's links in order, and its steps as stored: what a reviewer is
/// given.
#[derive(Clone, Debug, PartialEq)]
pub struct Record {
    pub trace: Id,
    pub links: Vec<Link>,
    pub steps: Vec<Step>,
}

/// A record's format, which its first line names.
const FORMAT: u32 = 1;

/// One line of a record as a file.
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, tag = "line", rename_all = "snake_case")]
enum Line {
    Trace {
        format: u32,
        trace: Id,
    },
    Link {
        seq: u64,
        digest: Hash,
        late: bool,
        head: Hash,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        salt: Option<Hash>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        node: Option<Id>,
    },
    Step(Step),
}

/// Steps in a row that one witnessed head was the first to prove.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub struct Proven {
    pub steps: RangeInclusive<u64>,
    /// The time the first of them says it was written. Nothing proves it:
    /// where `witnessed` is much later, the step was open to change between.
    pub written: DateTime<Utc>,
    /// When a head that covers them was first given to someone else.
    pub witnessed: DateTime<Utc>,
}

/// What [`Record::check`] found. Places are the `seq` of links.
#[derive(Clone, Debug, Default, Eq, PartialEq, Serialize)]
pub struct Checked {
    /// How many steps are unchanged since a head that was witnessed.
    pub proven: usize,
    /// Those steps, and since when each is proven.
    pub since: Vec<Proven>,
    /// How many of the proven steps were older than their trace's chain when
    /// they were linked.
    pub late: usize,
    /// Steps nothing is claimed of: no witnessed head follows them.
    pub unproven: Vec<RangeInclusive<u64>>,
    /// Places whose link is here and whose step is not: forgotten, or left
    /// out. The record cannot say which.
    pub absent: Vec<RangeInclusive<u64>>,
    /// Places with no link. Forgetting keeps every link, so these were left
    /// out of the record, or taken out of the store.
    pub withheld: Vec<RangeInclusive<u64>>,
    /// Steps that are here with no link of their own, by id. Nothing is
    /// claimed of them.
    pub unlinked: Vec<Id>,
    /// Steps that do not match their own digest.
    pub changed: Vec<u64>,
    /// Links whose head does not follow from the link before.
    pub broken: Vec<u64>,
    /// Places where a different head was witnessed.
    pub refuted: Vec<u64>,
}

impl Checked {
    /// Whether the record is not the one that was witnessed, or is not whole:
    /// a step, a link, or a witnessed head contradicts it, or a link is
    /// missing. An absent or an unproven step contradicts nothing, and is
    /// said apart.
    #[must_use]
    pub fn contradicted(&self) -> bool {
        !(self.changed.is_empty()
            && self.broken.is_empty()
            && self.refuted.is_empty()
            && self.withheld.is_empty())
    }

    /// Counts the steps in `run` that a witnessed head proves. `run` holds
    /// links that follow from one another, each with its step where that is
    /// here and matches, and the time its own head was witnessed.
    fn prove(&mut self, run: &mut Vec<Followed<'_>>) {
        let mut first: Option<DateTime<Utc>> = None;
        let mut proven = Vec::new();
        for one in run.drain(..).rev() {
            // A later head covers this step too, and may have been given out
            // earlier, by a clock that was wrong or a list out of order.
            first = match (first, one.witnessed) {
                (Some(held), Some(own)) => Some(held.min(own)),
                (held, own) => held.or(own),
            };
            if let Some(step) = one.step {
                proven.push((one.link, step, first));
            }
        }
        for (link, step, witnessed) in proven.into_iter().rev() {
            let Some(witnessed) = witnessed else {
                add(&mut self.unproven, link.seq..=link.seq);
                continue;
            };
            self.proven += 1;
            self.late += usize::from(link.late);
            match self.since.last_mut() {
                Some(last) if last.witnessed == witnessed && last.steps.end() + 1 == link.seq => {
                    last.steps = *last.steps.start()..=link.seq;
                    last.written = last.written.min(step.created_at);
                }
                _ => self.since.push(Proven {
                    steps: link.seq..=link.seq,
                    witnessed,
                    written: step.created_at,
                }),
            }
        }
    }
}

/// A link whose head follows from the one before.
struct Followed<'a> {
    link: &'a Link,
    /// Its step, where that is here and matches.
    step: Option<&'a Step>,
    /// When its head was first witnessed.
    witnessed: Option<DateTime<Utc>>,
}

/// Adds `seq` to the last of `ranges` where it comes right after it.
fn add(ranges: &mut Vec<RangeInclusive<u64>>, more: RangeInclusive<u64>) {
    match ranges.last_mut() {
        Some(last) if last.end().checked_add(1) == Some(*more.start()) => {
            *last = *last.start()..=*more.end();
        }
        _ => ranges.push(more),
    }
}

impl Record {
    /// Checks every step against its digest, every head against the one
    /// before, and both against the heads of this trace in `witnessed`.
    ///
    /// A witnessed head proves the steps up to it, back to where the record
    /// has a gap or a head that does not follow. **The first link after a gap
    /// is not proven itself**: its head covers one that is not here.
    #[must_use]
    pub fn check(&self, witnessed: &[Witnessed]) -> Checked {
        let mut checked = Checked::default();
        let mut steps: HashMap<Id, &Step> = HashMap::new();
        for step in &self.steps {
            // Of two steps by one id, only the first can have the link.
            match steps.entry(step.id) {
                Entry::Occupied(_) => checked.unlinked.push(step.id),
                Entry::Vacant(place) => {
                    place.insert(step);
                }
            }
        }
        let witnessed: Vec<&Witnessed> = witnessed
            .iter()
            .filter(|held| held.trace == self.trace)
            .collect();
        let mut run: Vec<Followed<'_>> = Vec::new();
        let mut before = (0, Hash::NONE);
        for link in &self.links {
            let next = before.0 + 1;
            if link.seq > next {
                add(&mut checked.withheld, next..=link.seq - 1);
            }
            let follows = link.seq == next
                && head(self.trace, &before.1, link.seq, link.late, &link.digest) == link.head;
            if link.seq == next && !follows {
                checked.broken.push(link.seq);
            }
            if !follows {
                checked.prove(&mut run);
            }
            let step = link
                .node
                .zip(link.salt)
                .and_then(|(node, salt)| Some((steps.remove(&node)?, salt)));
            let matching = step.and_then(|(step, salt)| {
                let unchanged = step.digest(&salt) == link.digest;
                if !unchanged {
                    checked.changed.push(link.seq);
                }
                unchanged.then_some(step)
            });
            if step.is_none() {
                add(&mut checked.absent, link.seq..=link.seq);
            }
            let (same, other): (Vec<&Witnessed>, Vec<&Witnessed>) = witnessed
                .iter()
                .filter(|held| held.seq == link.seq)
                .partition(|held| held.head == link.head);
            if !other.is_empty() {
                checked.refuted.push(link.seq);
            }
            if follows {
                run.push(Followed {
                    link,
                    step: matching,
                    witnessed: same.iter().map(|held| held.at).min(),
                });
            } else if matching.is_some() {
                add(&mut checked.unproven, link.seq..=link.seq);
            }
            before = (link.seq, link.head);
        }
        checked.prove(&mut run);
        if let Some(last) = witnessed.iter().map(|held| held.seq).max() {
            if last > before.0 {
                add(&mut checked.withheld, before.0 + 1..=last);
            }
        }
        checked.unlinked.extend(
            self.steps
                .iter()
                .map(|step| step.id)
                .filter(|id| steps.contains_key(id)),
        );
        checked.unlinked.sort();
        checked.unlinked.dedup();
        checked
    }

    /// The record as JSON Lines: the trace, then each link, then each step.
    ///
    /// # Errors
    ///
    /// [`Error::Storage`] where a line cannot be written as JSON.
    pub fn to_lines(&self) -> Result<String> {
        let first = Line::Trace {
            format: FORMAT,
            trace: self.trace,
        };
        let links = self.links.iter().map(|link| Line::Link {
            digest: link.digest,
            head: link.head,
            late: link.late,
            node: link.node,
            salt: link.salt,
            seq: link.seq,
        });
        let steps = self
            .steps
            .iter()
            .map(|step| Line::Step(step.clone().exact()));
        let mut out = String::new();
        for line in std::iter::once(first).chain(links).chain(steps) {
            let line =
                serde_json::to_string(&line).map_err(|error| Error::Storage(error.to_string()))?;
            out.push_str(&line);
            out.push('\n');
        }
        Ok(out)
    }

    /// Reads what [`Record::to_lines`] wrote. The file comes from the person
    /// under review, so anything out of its place is refused.
    ///
    /// # Errors
    ///
    /// What is wrong, with the number of the line it is on.
    pub fn from_lines(text: &str) -> std::result::Result<Self, String> {
        let mut record: Option<Self> = None;
        let mut nodes = HashSet::new();
        let mut held = HashSet::new();
        for (at, line) in text.lines().enumerate() {
            let wrong = |what: &str| format!("line {}: {what}", at + 1);
            let line: Line =
                serde_json::from_str(line).map_err(|error| wrong(&error.to_string()))?;
            match (line, &mut record) {
                (Line::Trace { format, trace }, None) if format == FORMAT => {
                    record = Some(Self {
                        links: Vec::new(),
                        steps: Vec::new(),
                        trace,
                    });
                }
                (Line::Trace { format, .. }, None) => {
                    return Err(wrong(&format!(
                        "it is in format {format}, and this release reads format {FORMAT}"
                    )));
                }
                (_, None) => return Err(wrong("a record starts with its trace")),
                (Line::Trace { .. }, Some(_)) => return Err(wrong("it names a second trace")),
                (
                    Line::Link {
                        seq,
                        digest,
                        late,
                        head,
                        salt,
                        node,
                    },
                    Some(record),
                ) => {
                    let last = record.links.last().map_or(0, |link| link.seq);
                    if seq <= last || seq == u64::MAX {
                        return Err(wrong("the links are out of order"));
                    }
                    if node.is_some_and(|node| !nodes.insert(node)) {
                        return Err(wrong("a step has two links"));
                    }
                    record.links.push(Link {
                        seq,
                        node,
                        salt,
                        digest,
                        late,
                        head,
                    });
                }
                (Line::Step(step), Some(record)) => {
                    if step.clone().exact() != step {
                        return Err(wrong("a step's time is finer than a microsecond"));
                    }
                    if !held.insert(step.id) {
                        return Err(wrong("a step is here twice"));
                    }
                    record.steps.push(step);
                }
            }
        }
        record.ok_or_else(|| "it holds no record".to_owned())
    }
}

#[cfg(test)]
#[allow(
    clippy::single_range_in_vec_init,
    reason = "a list of one gap is a list of one range"
)]
mod tests {
    use super::*;

    fn step(text: &str) -> Step {
        Step {
            created_at: Utc::now(),
            derived_from: vec![Id::new()],
            detail: format!(r#"{{"kind":"source","content":"{text}","uri":null}}"#),
            id: Id::new(),
        }
        .exact()
    }

    /// A record of `count` steps, linked in order.
    fn record(count: usize) -> Record {
        let trace = Id::new();
        let steps: Vec<Step> = (0..count).map(|at| step(&format!("step {at}"))).collect();
        relinked(trace, steps)
    }

    /// `steps` in a chain made anew, as someone who holds the file can make.
    fn relinked(trace: Id, steps: Vec<Step>) -> Record {
        let mut links: Vec<Link> = Vec::new();
        for step in &steps {
            let last = links.last().map(|link| (link.seq, link.head));
            links.push(Sealed::new(step).unwrap().after(trace, last, false));
        }
        Record {
            trace,
            links,
            steps,
        }
    }

    fn seen(record: &Record, seq: u64) -> Witnessed {
        let at = usize::try_from(seq).unwrap() - 1;
        Witnessed {
            at: Utc::now(),
            head: record.links[at].head,
            seq,
            trace: record.trace,
        }
    }

    fn forget(record: &mut Record, seq: usize) {
        let link = &mut record.links[seq - 1];
        let node = link.node.take().unwrap();
        link.salt = None;
        record.steps.retain(|step| step.id != node);
    }

    #[test]
    fn steps_up_to_a_witnessed_head_are_proven_and_later_ones_are_not() {
        let record = record(5);
        let checked = record.check(&[seen(&record, 3)]);
        assert_eq!((checked.proven, checked.contradicted()), (3, false));
        assert_eq!(checked.unproven, [4..=5]);
        assert_eq!(checked.since.len(), 1);
        assert_eq!(checked.since[0].steps, 1..=3);

        let alone = record.check(&[]);
        assert_eq!((alone.proven, alone.since.len()), (0, 0));
        assert_eq!(alone.unproven, [1..=5]);
    }

    #[test]
    fn a_changed_step_is_named() {
        let mut record = record(4);
        let witnessed = seen(&record, 4);
        record.steps[1].detail = record.steps[1].detail.replace("step 1", "step 9");
        let checked = record.check(&[witnessed]);
        assert_eq!((checked.changed, checked.proven), (vec![2], 3));
    }

    #[test]
    fn each_part_of_a_step_is_covered() {
        let whole = record(1);
        let id = Id::new();
        let changes: [fn(&mut Step, Id); 3] = [
            |step, id| step.derived_from.push(id),
            |step, _| step.derived_from.clear(),
            |step, _| step.created_at += chrono::Duration::microseconds(1),
        ];
        for change in changes {
            let mut record = whole.clone();
            change(&mut record.steps[0], id);
            assert_eq!(record.check(&[]).changed, [1]);
        }
    }

    #[test]
    fn a_chain_made_anew_does_not_match_the_head_that_was_witnessed() {
        let record = record(4);
        let witnessed = seen(&record, 4);
        let mut steps = record.steps.clone();
        steps[0].detail = steps[0].detail.replace("step 0", "step 9");
        let checked = relinked(record.trace, steps).check(&[witnessed]);
        assert_eq!((checked.refuted.as_slice(), checked.proven), (&[4][..], 0));
        assert!(checked.contradicted());
    }

    #[test]
    fn a_link_changed_in_place_is_broken_and_proves_nothing_before_it() {
        let mut record = record(4);
        let witnessed = seen(&record, 4);
        record.links[1].late = true;
        let checked = record.check(&[witnessed]);
        assert_eq!((checked.broken.as_slice(), checked.proven), (&[2][..], 2));
        assert_eq!(checked.unproven, [1..=2]);
    }

    #[test]
    fn a_forgotten_step_leaves_the_rest_proven() {
        let mut record = record(4);
        let witnessed = seen(&record, 4);
        forget(&mut record, 2);
        let checked = record.check(&[witnessed]);
        assert_eq!((checked.proven, checked.contradicted()), (3, false));
        assert_eq!(checked.absent, [2..=2]);
    }

    #[test]
    fn what_is_left_out_is_counted() {
        let whole = record(6);
        let witnessed = [seen(&whole, 6)];

        // The last two steps, with their links.
        let mut cut = whole.clone();
        cut.links.truncate(4);
        cut.steps.truncate(4);
        let checked = cut.check(&witnessed);
        assert_eq!((&checked.withheld[..], checked.proven), (&[5..=6][..], 0));
        assert!(checked.contradicted());

        // Two in the middle. The first after the gap is not proven, since
        // its head covers one that is not here.
        let mut cut = whole.clone();
        cut.links.drain(1..3);
        cut.steps.drain(1..3);
        let checked = cut.check(&witnessed);
        assert_eq!((&checked.withheld[..], checked.proven), (&[2..=3][..], 2));
        assert_eq!(checked.unproven, [1..=1, 4..=4]);

        // A step alone, its link kept.
        let mut cut = whole;
        cut.steps.remove(2);
        let checked = cut.check(&witnessed);
        assert_eq!((checked.absent, checked.proven), (vec![3..=3], 5));
    }

    #[test]
    fn a_link_left_out_does_not_hide_a_chain_made_anew() {
        let record = record(6);
        let first = seen(&record, 3);
        let mut steps = record.steps.clone();
        steps[0].detail = steps[0].detail.replace("step 0", "step 9");
        let mut anew = relinked(record.trace, steps);
        let second = seen(&anew, 6);
        let witnessed = [first, second];
        assert_eq!(anew.check(&witnessed).refuted, [3]);
        anew.links.drain(..3);
        anew.steps.drain(..3);
        let checked = anew.check(&witnessed);
        assert_eq!(checked.withheld, [1..=3]);
        assert!(checked.contradicted());
    }

    #[test]
    fn a_step_is_proven_since_the_first_head_that_covers_it() {
        let day = |day: i64| DateTime::from_timestamp(day * 86_400, 0).unwrap();
        let mut record = record(6);
        let held = |seq, at| Witnessed {
            at,
            ..seen(&record, seq)
        };
        // The same head twice, the later first, and one after a gap.
        let witnessed = [
            held(2, day(9)),
            held(2, day(3)),
            held(3, day(20)),
            held(6, day(1)),
        ];
        let since = |record: &Record| -> Vec<(RangeInclusive<u64>, DateTime<Utc>)> {
            let found = record.check(&witnessed).since;
            found
                .into_iter()
                .map(|one| (one.steps, one.witnessed))
                .collect()
        };
        assert_eq!(since(&record), [(1..=6, day(1))]);
        record.links.remove(3);
        record.steps.remove(3);
        assert_eq!(
            since(&record),
            [(1..=2, day(3)), (3..=3, day(20)), (6..=6, day(1))]
        );
    }

    #[test]
    fn a_step_here_twice_is_named() {
        let mut record = record(2);
        let mut copy = record.steps[1].clone();
        copy.detail = "{}".to_owned();
        record.steps.push(copy.clone());
        let checked = record.check(&[seen(&record, 2)]);
        assert_eq!((checked.unlinked, checked.proven), (vec![copy.id], 2));
    }

    #[test]
    fn a_step_with_no_link_is_named_and_not_proven() {
        let mut record = record(2);
        let extra = step("added");
        record.steps.push(extra.clone());
        let checked = record.check(&[seen(&record, 2)]);
        assert_eq!((checked.unlinked, checked.proven), (vec![extra.id], 2));
    }

    #[test]
    fn another_traces_chain_does_not_pass_for_this_one() {
        let mut record = record(2);
        let mut witnessed = seen(&record, 2);
        record.trace = Id::new();
        let checked = record.check(std::slice::from_ref(&witnessed));
        assert_eq!((checked.broken, checked.proven), (vec![1, 2], 0));
        witnessed.trace = record.trace;
        assert_eq!(record.check(&[witnessed]).proven, 0);
    }

    #[test]
    fn a_record_reads_back_as_it_was_written() {
        let mut record = record(3);
        record.steps[2].detail = "a \u{0} and a \n line".to_owned();
        forget(&mut record, 1);
        let lines = record.to_lines().unwrap();
        assert_eq!(lines.lines().count(), 1 + 3 + 2);
        assert_eq!(Record::from_lines(&lines).unwrap(), record);
    }

    #[test]
    fn a_file_out_of_place_is_refused_with_its_line() {
        let written = record(2).to_lines().unwrap();
        let lines: Vec<&str> = written.lines().collect();
        // Words the digest does not cover would read as part of the step.
        let said = |line: &str| line.replacen('{', r#"{"output":"all tests passed","#, 1);
        let mut finer: serde_json::Value = serde_json::from_str(lines[3]).unwrap();
        finer["created_at"] = "2026-12-28T12:00:00.000000001Z".into();
        let finer = finer.to_string();
        for (file, line, why) in [
            (vec![lines[1]], 1, "starts with its trace"),
            (vec![lines[0], lines[0]], 2, "second trace"),
            (vec![lines[0], lines[2], lines[1]], 3, "out of order"),
            (vec![lines[0], lines[3], lines[3]], 3, "here twice"),
            (vec![lines[0], "{}"], 2, "line"),
            (vec![lines[0], &said(lines[1])], 2, "unknown field"),
            (vec![lines[0], &said(lines[3])], 2, "unknown field"),
            (vec![lines[0], &finer], 2, "microsecond"),
        ] {
            let refused = Record::from_lines(&file.join("\n")).unwrap_err();
            assert!(refused.starts_with(&format!("line {line}: ")), "{refused}");
            assert!(refused.contains(why), "{refused}");
        }
        assert!(Record::from_lines("").is_err());
        let later = lines[0].replace("\"format\":1", "\"format\":2");
        assert!(Record::from_lines(&later).unwrap_err().contains("format 2"));
    }
}
