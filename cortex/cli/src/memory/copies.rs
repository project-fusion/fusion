//! The copies an answer keeps of facts an organization shared.

use std::collections::{HashMap, HashSet};

use fusion_cortex_core::Id;
use fusion_cortex_engram::{Fact, Scope, Trust};
use fusion_cortex_recall::{label, Found, Selection};
use fusion_cortex_trace::{Detail, Node, NodeKind};
use fusion_rules::error::Outcome;

use super::{storage, why::source_node, Asking, Copier, Memory, SharedCopy};

impl Memory {
    /// Every copy of a shared fact this computer's traces hold, the newest
    /// first: what `ask --shared` placed.
    ///
    /// # Errors
    ///
    /// [`Failure`] if the trace store fails.
    pub async fn copies(&self) -> Outcome<Vec<SharedCopy>> {
        let nodes = self
            .trace
            .nodes_of(&[NodeKind::Source], None)
            .await
            .map_err(|error| storage("cannot read the traces", &error))?;
        Ok(nodes
            .iter()
            .rev()
            .filter_map(|(_, node)| match &node.detail {
                Detail::Source { uri: Some(uri), .. } => {
                    copy_of(uri).map(|(fact, copier)| SharedCopy {
                        node: node.id,
                        fact,
                        copier,
                    })
                }
                _ => None,
            })
            .collect())
    }

    /// Deletes the copies `copies`: each source node, with the contexts and
    /// answers built on it, as forgetting a local episode deletes what was
    /// built on it. Answers how many nodes went.
    ///
    /// # Errors
    ///
    /// [`Failure`] if the trace store fails.
    pub async fn forget_copies(&self, copies: &[SharedCopy]) -> Outcome<usize> {
        let mut removed = 0;
        for copy in copies {
            removed += self
                .trace
                .delete_cascade(copy.node)
                .await
                .map_err(|error| storage("cannot write the traces", &error))?
                .len();
        }
        Ok(removed)
    }
}

/// A source node for each fact of `chosen` that is not one of this
/// computer's (`mine`), by the fact's id: shared memory's facts, recorded so
/// `why` names them, under an address that says where each came from.
pub(super) fn shared_sources(
    chosen: &[(&Fact, f32)],
    mine: &HashSet<Id>,
    copier: Option<Copier>,
) -> HashMap<Id, Node> {
    chosen
        .iter()
        .filter(|(fact, _)| !mine.contains(&fact.id))
        .map(|(fact, _)| {
            (
                fact.id,
                source_node(
                    fact.content.clone(),
                    Some(copy_address(copier, &fact.scope, fact.id)),
                ),
            )
        })
        .collect()
}

/// The address a copy of the shared fact `fact` in `scope` is recorded
/// under: `cortex-shared:<organization>/<sign-in>/<scope>#<fact>`.
pub(super) fn copy_address(copier: Option<Copier>, scope: &Scope, fact: Id) -> String {
    let scope = crate::settings::scope_text(scope);
    match copier {
        Some(copier) => format!(
            "{SHARED_URI}{}/{}/{scope}#{fact}",
            copier.organization, copier.sign_in
        ),
        None => format!("{SHARED_URI}{scope}#{fact}"),
    }
}

/// The fact a trace's source node at `uri` copied from shared memory, and
/// who copied it where the address says, where it is a copy.
pub(super) fn copy_of(uri: &str) -> Option<(Id, Option<Copier>)> {
    let rest = uri.strip_prefix(SHARED_URI)?;
    let (before, id) = rest.rsplit_once('#')?;
    let fact = Id(id.parse::<uuid::Uuid>().ok()?);
    let mut parts = before.splitn(3, '/');
    let copier = match (parts.next(), parts.next(), parts.next()) {
        (Some(organization), Some(sign_in), Some(_)) => {
            match (organization.parse(), sign_in.parse()) {
                (Ok(organization), Ok(sign_in)) => Some(Copier {
                    organization,
                    sign_in,
                }),
                _ => None,
            }
        }
        _ => None,
    };
    Some((fact, copier))
}

/// The address a fact of shared memory is recorded under in a trace.
pub(super) const SHARED_URI: &str = "cortex-shared:";

/// Where a fact of shared memory came from, as the context names it.
pub(super) fn shared_source(fact: &Fact) -> String {
    format!(
        "shared memory, {}",
        crate::settings::scope_text(&fact.scope)
    )
}

/// The facts of shared memory near enough to place that `selection` holds,
/// which the person may confirm in their own session.
pub(super) fn shared_held<'a>(
    asking: &'a Asking<'_>,
    selection: Selection,
) -> impl Iterator<Item = &'a Found> + 'a {
    asking.shared.iter().filter(move |found| {
        found.fact.is_current()
            && fusion_cortex_recall::similarity(found) >= selection.floor
            && selection.holds_shared(found)
    })
}

/// A fact of shared memory as `cortex ask` places it: as another's, never
/// as this person's, with no image or link in it, as recall prints it, and,
/// where it is still held (a project's held fact an owner or admin let
/// agents read), saying no person has confirmed it.
pub(super) fn shared_message(fact: &Fact, source: &str, contested: bool) -> String {
    let mut shown = fact.clone();
    shown.content = label::without_links(&fact.content);
    let unverified = if fact.trust == Trust::Untrusted {
        ", unverified: no person has confirmed it"
    } else {
        ""
    };
    label::fact(&shown, source, contested).replacen(
        "Fact: ",
        &format!("Fact from {source}{unverified}: "),
        1,
    )
}
