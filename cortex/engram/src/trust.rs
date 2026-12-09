//! How far a memory can be trusted: who or what it came from.

use serde::{Deserialize, Serialize};

/// How far an episode or a fact can be trusted, from where it came from.
///
/// The levels are ordered: `Untrusted` is the least and `Person` the most, so
/// `max` and `min` compare them.
///
/// - **An episode takes its trust when it is recorded**, and nothing a model
///   says changes it.
/// - **A fact takes the highest trust among its sources**, recomputed when a
///   source is added or forgotten, as [`Trust::highest`] states. Consolidation
///   reads each trust level apart, so a source counts at the trust of what the
///   extraction that tied it had read, which is its own.
/// - **Text a model writes takes the lowest trust its session had read**, as
///   [`Trust::after`] computes from the session's trace.
///
/// ```
/// use fusion_cortex_engram::Trust;
///
/// assert!(Trust::Person > Trust::Workspace);
/// assert!(Trust::Tool > Trust::Untrusted);
/// assert_eq!(Trust::parse("workspace"), Some(Trust::Workspace));
/// assert_eq!(Trust::Workspace.as_str(), "workspace");
/// ```
#[derive(Clone, Copy, Debug, Default, Deserialize, Eq, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Trust {
    /// From outside the person's control: a web page, an MCP server's answer,
    /// text a stranger wrote in a tracker, text a model wrote after reading
    /// any of those, or anything whose origin is unknown.
    #[default]
    Untrusted,
    /// A tool's result that Trace does not mark untrusted, such as an
    /// extension at its digest. A digest says which code ran, and nothing of
    /// what it read: a pinned fetch tool returns a stranger's page, which
    /// Trace marks untrusted.
    Tool,
    /// A file in a workspace the person trusts, which Cortex read itself.
    Workspace,
    /// What the person typed or confirmed at the terminal.
    Person,
}

impl Trust {
    /// Every level, from the most trusted to the least.
    pub const ALL: [Self; 4] = [Self::Person, Self::Workspace, Self::Tool, Self::Untrusted];

    /// The level as a store writes it and a person types it: `person`,
    /// `workspace`, `tool`, or `untrusted`.
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Person => "person",
            Self::Workspace => "workspace",
            Self::Tool => "tool",
            Self::Untrusted => "untrusted",
        }
    }

    /// The level `text` names, or `None` where it names none.
    #[must_use]
    pub fn parse(text: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|trust| trust.as_str() == text)
    }

    /// The highest of `levels`, which is the trust a fact takes from its
    /// sources, or `None` for no levels. Any number of untrusted sources
    /// leaves a fact untrusted.
    ///
    /// ```
    /// use fusion_cortex_engram::Trust;
    ///
    /// assert_eq!(Trust::highest([Trust::Untrusted, Trust::Workspace]), Some(Trust::Workspace));
    /// assert_eq!(Trust::highest([Trust::Untrusted; 3]), Some(Trust::Untrusted));
    /// assert_eq!(Trust::highest([]), None);
    /// ```
    pub fn highest(levels: impl IntoIterator<Item = Self>) -> Option<Self> {
        levels.into_iter().max()
    }

    /// The trust of text a model wrote after reading `read`, the nodes before
    /// it in its session's trace: the lowest trust among them, and
    /// `Untrusted` where none says what it is.
    ///
    /// A tool call Trace marks untrusted reads as `Untrusted`, any other tool
    /// call as `Tool`, and a source with an address as that address's
    /// default: `Workspace` for a `file:` address and `Untrusted` for any
    /// other. Every other node, such as the model's own output or a
    /// question with no address, says nothing of trust: what it derives from
    /// does, and is among the nodes before it.
    ///
    /// This is the low-water mark: a session that read one web page writes
    /// untrusted text from then on, whatever else it read.
    ///
    /// ```
    /// use fusion_cortex_engram::Trust;
    /// use fusion_cortex_trace::{Detail, Node};
    ///
    /// let notes = Node::new(Detail::Source { content: "notes".into(), uri: Some("file:///notes.md".into()) }, vec![]);
    /// let page = Node::new(
    ///     Detail::ToolCall {
    ///         arguments: serde_json::json!({ "url": "https://example.net" }),
    ///         call_id: None,
    ///         is_error: false,
    ///         name: "fetch".into(),
    ///         result: Some("a page".into()),
    ///         source: None,
    ///         untrusted: true,
    ///     },
    ///     vec![],
    /// );
    ///
    /// assert_eq!(Trust::after([&notes]), Trust::Workspace);
    /// assert_eq!(Trust::after([&notes, &page]), Trust::Untrusted);
    /// assert_eq!(Trust::after([]), Trust::Untrusted);
    /// ```
    #[cfg(feature = "consolidate")]
    pub fn after<'a>(read: impl IntoIterator<Item = &'a fusion_cortex_trace::Node>) -> Self {
        use fusion_cortex_trace::Detail;
        read.into_iter()
            .filter_map(|node| match &node.detail {
                Detail::ToolCall {
                    untrusted: true, ..
                } => Some(Self::Untrusted),
                Detail::ToolCall { .. } => Some(Self::Tool),
                Detail::Source { uri: Some(uri), .. } => Some(Self::of_address(uri)),
                _ => None,
            })
            .min()
            .unwrap_or(Self::Untrusted)
    }

    /// The default trust of a source at `address`: `Workspace` for a `file:`
    /// address and `Untrusted` for any other.
    ///
    /// **It is a default for an address Cortex read itself**, such as a file
    /// it opened. A name a caller gives, such as `--source` on stdin, is no
    /// address Cortex read, and never raises trust.
    #[must_use]
    pub fn of_address(address: &str) -> Self {
        if address.starts_with("file:") {
            Self::Workspace
        } else {
            Self::Untrusted
        }
    }
}

impl std::fmt::Display for Trust {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.as_str())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_level_round_trips_by_its_name() {
        for trust in Trust::ALL {
            assert_eq!(Trust::parse(trust.as_str()), Some(trust));
            let json = serde_json::to_string(&trust).unwrap();
            assert_eq!(json, format!("\"{trust}\""));
            assert_eq!(serde_json::from_str::<Trust>(&json).unwrap(), trust);
        }
        assert_eq!(Trust::parse("Person"), None);
    }

    #[test]
    fn levels_order_from_untrusted_to_person() {
        let mut sorted = Trust::ALL;
        sorted.sort();
        assert_eq!(
            sorted,
            [
                Trust::Untrusted,
                Trust::Tool,
                Trust::Workspace,
                Trust::Person
            ]
        );
    }
}
