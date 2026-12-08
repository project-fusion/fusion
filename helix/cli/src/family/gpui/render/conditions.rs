//! A rule's conditions as Rust: props, states, interactions, where a part
//! stands, and the media a desktop window answers.

use super::{Build, Slot, When, Where};
use crate::family::api::{Attribute, Binding, Node, NodeKind};
use crate::family::ir::{Condition, Place, Rule};

impl Build<'_, '_> {
    /// When `rule` holds on `slot`.
    pub(super) fn condition(&self, rule: &Rule, slot: usize) -> Result<When, String> {
        let mut terms = Vec::new();
        for condition in &rule.when {
            match self.term(condition, slot)? {
                Some(term) => terms.push(term),
                None => return Ok(When::Never),
            }
        }
        Ok(if terms.is_empty() {
            When::Always
        } else {
            When::If(terms.join(" && "))
        })
    }

    /// One condition on `slot`, `None` where it never holds.
    pub(super) fn term(
        &self,
        condition: &Condition,
        slot: usize,
    ) -> Result<Option<String>, String> {
        let node = self.slots[slot].node;
        Ok(Some(match condition {
            Condition::Attribute { name, value } => self.prop_is(name, value.as_deref())?,
            Condition::Absent { name } => match self.truthy(name) {
                Some(holds) => format!("!({holds})"),
                None => return Err(format!("it reads `{name}`, which is no prop")),
            },
            Condition::OneOf { name, values } => {
                let mut any = Vec::new();
                for value in values {
                    any.push(self.prop_is(name, Some(value))?);
                }
                format!("({})", any.join(" || "))
            }
            Condition::Not { condition } => match self.term(condition, slot)? {
                Some(holds) => format!("!({holds})"),
                None => "true".to_owned(),
            },
            Condition::Disabled { value } => {
                let holds = self
                    .attribute_holds(node, "disabled")
                    .or_else(|| self.truthy("disabled"))
                    .unwrap_or_else(|| "false".to_owned());
                negated(holds, *value)
            }
            Condition::Part { name, value, is } => {
                let holds = match (is, self.attribute_holds(node, name)) {
                    (None, Some(holds)) => holds,
                    (None, None) => "false".to_owned(),
                    (Some(_), _) => return Err(format!("it compares `{name}` with a value")),
                };
                negated(holds, *value)
            }
            Condition::State { name } => match self.holds_name(name) {
                Some(holds) => holds,
                None => return Err(format!("it reads the state `{name}`")),
            },
            Condition::Filled { region } => self.filled(region),
            Condition::Pseudo { names } => {
                let any: Vec<String> = names
                    .iter()
                    .map(|name| self.interaction(slot, name))
                    .collect::<Result<_, _>>()?;
                format!("({})", any.join(" || "))
            }
            Condition::Within { part, on } => return self.within(slot, part, on.as_deref()),
            Condition::Holds { names, part } => return self.holds(names, part),
            Condition::Media { query } => return media(query),
            Condition::Dir { value } => match value {
                crate::family::ir::Direction::Ltr => "true".to_owned(),
                crate::family::ir::Direction::Rtl => return Ok(None),
            },
            Condition::Place { place } => self.place_holds(slot, *place)?,
            Condition::Defined => "true".to_owned(),
            Condition::Entering => return Ok(None),
            Condition::Also { value, .. } => {
                if *value {
                    return Ok(None);
                }
                "true".to_owned()
            }
            other => return Err(format!("its condition {other:?} is a later phase's")),
        }))
    }

    /// Whether `slot` is drawn inside the part `part`, with `on` holding of
    /// that part. Inside a wrap only while the wrap is drawn.
    pub(super) fn within(
        &self,
        slot: usize,
        part: &str,
        on: Option<&[Condition]>,
    ) -> Result<Option<String>, String> {
        let Some(around) = self.ancestor(slot, part) else {
            return Ok(None);
        };
        let mut all = vec!["true".to_owned()];
        if let Some(holds) = self.slots[around]
            .node
            .and_then(|node| self.wrap_holds(node))
        {
            all.push(holds);
        }
        for one in on.into_iter().flatten() {
            match self.term(one, around)? {
                Some(holds) => all.push(holds),
                None => return Ok(None),
            }
        }
        Ok(Some(format!("({})", all.join(" && "))))
    }

    /// Whether the part `part` holds one of the interactions `names`, or is
    /// drawn at all where `names` is empty.
    pub(super) fn holds(&self, names: &[String], part: &str) -> Result<Option<String>, String> {
        let Some(inside) = self
            .slots
            .iter()
            .position(|one| one.target == part && one.place == Where::Node)
        else {
            return Ok(None);
        };
        if names.is_empty() {
            return Ok(Some("true".to_owned()));
        }
        let any: Vec<String> = names
            .iter()
            .map(|name| self.interaction(inside, name))
            .collect::<Result<_, _>>()?;
        Ok(Some(format!("({})", any.join(" || "))))
    }

    /// Whether `slot` stands at `place` among its siblings, which the tree
    /// says at build time.
    pub(super) fn place_holds(&self, slot: usize, place: Place) -> Result<String, String> {
        let (index, count) = (self.slots[slot].index, self.slots[slot].siblings);
        let holds = match place {
            Place::First => index == 0,
            Place::Last => index + 1 == count,
            Place::Only => count == 1,
            Place::Even => index % 2 == 1,
            Place::Odd => index % 2 == 0,
            Place::Nth { .. } => return Err("an `nth` place".to_owned()),
        };
        Ok(holds.to_string())
    }

    /// The interaction `name` on `slot`.
    pub(super) fn interaction(&self, slot: usize, name: &str) -> Result<String, String> {
        let key = &self.slots[slot].key;
        let tracked = self.tracked.contains(&slot);
        let focused = self
            .press
            .as_ref()
            .is_some_and(|(part, _)| *part == self.slots[slot].target);
        Ok(match name {
            "hover" if tracked => format!("{key}_ix.hovered"),
            "active" if tracked => format!("{key}_ix.active"),
            "focus-visible" if focused => format!("{key}_fv"),
            "focus-visible" | "focus-within" | "focus" => {
                /* The host holds what its pressable part holds. */
                match self
                    .press
                    .as_ref()
                    .and_then(|(part, _)| self.slots.iter().position(|one| &one.target == part))
                {
                    Some(at) if self.slots[slot].place == Where::Host => {
                        format!("{}_fv", self.slots[at].key)
                    }
                    _ => "false".to_owned(),
                }
            }
            "hover" | "active" => "false".to_owned(),
            other => return Err(format!("the interaction `{other}`")),
        })
    }

    /// Whether the wrap `node` is drawn, where it says when.
    pub(super) fn wrap_holds(&self, node: &Node) -> Option<String> {
        if node.kind != NodeKind::Wrap {
            return None;
        }
        match node.attributes.get("while") {
            Some(Attribute::Bound(Binding::Bind(name))) => self.holds_name(name),
            Some(Attribute::Bound(Binding::Not(name))) => {
                self.holds_name(name).map(|holds| format!("!({holds})"))
            }
            _ => None,
        }
    }

    /// The nearest slot around `slot` that is the part `part`.
    pub(super) fn ancestor(&self, slot: usize, part: &str) -> Option<usize> {
        let mut at = self.slots[slot].parent;
        while let Some(index) = at {
            if self.slots[index].target == part && self.slots[index].place == Where::Node {
                return Some(index);
            }
            at = self.slots[index].parent;
        }
        None
    }
}

/// `holds`, or its negation where `value` is false.
pub(super) fn negated(holds: String, value: bool) -> String {
    if value {
        holds
    } else {
        format!("!({holds})")
    }
}

/// A media query on a desktop window: `None` where it never holds.
pub(super) fn media(query: &str) -> Result<Option<String>, String> {
    Ok(Some(match query {
        "print" | "(forced-colors: active)" | "(pointer: coarse)" | "(hover: none)" => {
            return Ok(None)
        }
        "(prefers-reduced-motion: reduce)" => "rt.reduced".to_owned(),
        "(prefers-reduced-motion: no-preference)" => "!rt.reduced".to_owned(),
        "(pointer: fine)" | "(hover: hover)" | "(any-hover: hover)" => "true".to_owned(),
        other => return Err(format!("the media query `{other}`")),
    }))
}

/// The slots whose interaction `condition` on `slot` reads.
pub(super) fn pseudo_targets(
    condition: &Condition,
    slot: usize,
    slots: &[Slot],
    out: &mut Vec<usize>,
) {
    match condition {
        Condition::Pseudo { names } => {
            if names.iter().any(|name| name == "hover" || name == "active") {
                out.push(slot);
            }
        }
        Condition::Not { condition } => pseudo_targets(condition, slot, slots, out),
        Condition::Within { part, on } => {
            let mut at = slots[slot].parent;
            while let Some(index) = at {
                if slots[index].target == *part {
                    for one in on.iter().flatten() {
                        pseudo_targets(one, index, slots, out);
                    }
                    break;
                }
                at = slots[index].parent;
            }
        }
        Condition::Holds { names, part }
            if names.iter().any(|name| name == "hover" || name == "active") =>
        {
            if let Some(index) = slots.iter().position(|one| one.target == *part) {
                out.push(index);
            }
        }
        _ => {}
    }
}
