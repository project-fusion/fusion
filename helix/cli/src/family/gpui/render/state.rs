//! What the render reads besides the rules: derived values, custom states,
//! regions that hold something, props, and the hover and focus it tracks.

use super::super::lower::Ty;
use super::{field, pascal, pseudo_targets, Build, Kind, Where};
use crate::family::api::{Attribute, Binding, Node, NodeKind, Prop};
use crate::family::ir::Rule;

impl<'a> Build<'a, '_> {
    /// The derived values the element's tree and rules read, each worked out
    /// by a Rust copy of core's derivation.
    pub(super) fn derivations(&mut self) {
        for (name, attribute) in &self.family.api.derived {
            let (code, ty) = match attribute {
                Attribute::Bound(Binding::Bind(prop)) => match self.truthy(prop) {
                    Some(holds) => (holds, Ty::Word),
                    None => continue,
                },
                Attribute::Derived { derive } => {
                    let Some(found) = derivation(derive, self.props) else {
                        self.note(format!(
                            "`{name}`: core's `{derive}` has no Rust copy in the spike"
                        ));
                        continue;
                    };
                    found
                }
                _ => continue,
            };
            let variable = format!("derived_{}", field(name));
            self.prelude.push(format!("let {variable} = {code};"));
            self.derived.insert(name.clone(), (variable, ty));
        }
    }

    /// Each custom state the element sets, as a Rust condition.
    pub(super) fn state_values(&mut self) {
        for state in &self.family.api.states {
            let holds = if state == "settled" {
                /* The web sets it once the element has drawn, to start its
                transitions; a GPUI component has drawn by its first frame. */
                Some("true".to_owned())
            } else if let Some(region) = state.strip_prefix("has-") {
                Some(self.filled(region))
            } else if let Some((variable, _)) = self.derived.get(state) {
                Some(variable.clone())
            } else if let Some(holds) = self.truthy(state) {
                Some(holds)
            } else if state == "vertical" {
                self.prop_is("orientation", Some("vertical")).ok()
            } else if state == "focus-visible" {
                Some("false".to_owned())
            } else {
                None
            };
            match holds {
                Some(holds) => {
                    let variable = format!("state_{}", field(state));
                    self.prelude.push(format!("let {variable} = {holds};"));
                    self.states.insert(state.clone(), variable);
                }
                None => self.note(format!(
                    "the state `{state}` has no Rust form in the spike and never holds"
                )),
            }
        }
    }

    /// Whether the region `name` holds anything.
    pub(super) fn filled(&self, name: &str) -> String {
        if name == "default" {
            "!children.is_empty()".to_owned()
        } else if self.has_region(name) {
            format!("{}.is_some()", super::region_field(self.props, name))
        } else {
            "false".to_owned()
        }
    }

    pub(super) fn has_region(&self, name: &str) -> bool {
        let mut found = false;
        super::walk(&self.family.tree, &mut |node| {
            if node.kind == NodeKind::Region && node.name == name {
                found = true;
            }
        });
        found
    }

    /// Marks each slot whose hover or press a rule reads.
    pub(super) fn track(&mut self, rules: &[&'a Rule]) {
        for rule in rules {
            for slot in self.slots_of(rule) {
                let mut asks = Vec::new();
                for condition in &rule.when {
                    pseudo_targets(condition, slot, &self.slots, &mut asks);
                }
                for one in asks {
                    if self.slots[one].place == Where::Node {
                        self.tracked.insert(one);
                    }
                }
            }
        }
        if let Some((part, _)) = &self.press {
            if let Some(at) = self.slots.iter().position(|slot| &slot.target == part) {
                self.tracked.insert(at);
            }
        }
    }

    /// The interaction state and focus of each tracked slot.
    pub(super) fn interactions(&mut self) {
        for at in self.tracked.clone() {
            let key = self.slots[at].key.clone();
            let name = format!("{}-{}", self.slots[at].target, at);
            self.prelude.push(format!(
                "let ({key}_ix, {key}_ix_state) = crate::runtime::Interaction::of(window, cx, &id, {name:?});"
            ));
            if self
                .press
                .as_ref()
                .is_some_and(|(part, _)| *part == self.slots[at].target)
            {
                /* The handle carries the tab order: GPUI reads `tab_index`
                and `tab_stop` from a tracked handle, never from the div. */
                let disabled = self
                    .attribute_holds(self.slots[at].node, "disabled")
                    .unwrap_or_else(|| "false".to_owned());
                self.prelude.push(format!(
                    "let {key}_focus = window.with_element_namespace(id.clone(), |window| window.use_keyed_state({:?}, cx, |_, cx| cx.focus_handle())).read(cx).clone().tab_index(0).tab_stop(!({disabled}));",
                    format!("{name}-focus")
                ));
                self.prelude.push(format!(
                    "let {key}_fv = crate::runtime::focus_visible(&{key}_focus, window);"
                ));
            }
        }
    }

    /// Whether the prop `name` holds, as a Rust expression.
    pub fn truthy(&self, name: &str) -> Option<String> {
        if let Some((variable, ty)) = self.derived.get(name) {
            /* Words hold where they say something; a flag is itself. */
            return Some(if *ty == Ty::Family {
                format!("!{variable}.is_empty()")
            } else {
                variable.clone()
            });
        }
        let (prop, kind) = self.props.iter().find(|(prop, _)| prop.name == name)?;
        let name = field(&prop.name);
        Some(match kind {
            Kind::Flag => name,
            Kind::Words { optional: false } => format!("!{name}.is_empty()"),
            Kind::Words { optional: true } | Kind::Choice { optional: true, .. } | Kind::Number => {
                format!("{name}.is_some()")
            }
            Kind::Choice {
                optional: false, ..
            } => "true".to_owned(),
        })
    }

    /// Whether `node`'s attribute `name` holds, as a Rust expression.
    pub(super) fn attribute_holds(&self, node: Option<&Node>, name: &str) -> Option<String> {
        match node?.attributes.get(name)? {
            Attribute::Flag(flag) => Some(flag.to_string()),
            Attribute::Bound(Binding::Bind(prop)) => self.holds_name(prop),
            Attribute::Bound(Binding::Not(prop)) => {
                self.holds_name(prop).map(|holds| format!("!({holds})"))
            }
            _ => None,
        }
    }

    /// A prop, a derived value, a state, or a region, as a condition.
    pub(super) fn holds_name(&self, name: &str) -> Option<String> {
        if let Some(variable) = self.states.get(name) {
            return Some(variable.clone());
        }
        if name == "default" || self.has_region(name) {
            return Some(self.filled(name));
        }
        self.truthy(name)
    }

    /// Whether the prop `name` is `value`, or holds where `value` is `None`.
    pub fn prop_is(&self, name: &str, value: Option<&str>) -> Result<String, String> {
        let Some((prop, kind)) = self.props.iter().find(|(prop, _)| prop.name == name) else {
            return match (self.derived.get(name), value) {
                (Some((variable, _)), None) => Ok(variable.clone()),
                _ => Err(format!(
                    "it reads `{name}`, which is no prop the spike draws"
                )),
            };
        };
        let field = field(&prop.name);
        match (kind, value) {
            (Kind::Flag, None | Some("" | "true")) => Ok(field),
            (Kind::Choice { optional, of }, Some(value)) => Ok(if *optional {
                format!("{field} == Some({of}::{})", pascal(value))
            } else {
                format!("{field} == {of}::{}", pascal(value))
            }),
            (Kind::Choice { optional: true, .. }, None) => Ok(format!("{field}.is_some()")),
            (Kind::Words { optional: true } | Kind::Number, None) => {
                Ok(format!("{field}.is_some()"))
            }
            (Kind::Words { optional: false }, None) => Ok(format!("!{field}.is_empty()")),
            (Kind::Words { optional: false }, Some(value)) => Ok(format!("{field} == {value:?}")),
            _ => Err(format!(
                "it asks `{name}` for a value the spike does not compare"
            )),
        }
    }
}

/// A Rust copy of one of core's derivations, as its expression and type,
/// where the spike has one.
pub(super) fn derivation(name: &str, props: &[(&Prop, Kind)]) -> Option<(String, Ty)> {
    let has = |prop: &str| props.iter().any(|(one, _)| one.name == prop);
    let badge = || -> Option<String> {
        if !(has("value") && has("label")) {
            return None;
        }
        let max = if has("max") { "max" } else { "None" };
        Some(format!(
            "crate::derive::badge_mark(&value, {max}, &label, icon.is_some())"
        ))
    };
    Some(match name {
        "badgeIsBlank" => (format!("{}.blank", badge()?), Ty::Word),
        "badgeIsCapped" => (format!("{}.capped", badge()?), Ty::Word),
        "badgeIsDot" => (format!("{}.dot", badge()?), Ty::Word),
        "badgeIsSingle" => (format!("{}.single", badge()?), Ty::Word),
        "badgeIsUnset" => (format!("{}.unset", badge()?), Ty::Word),
        "badgeShows" => (format!("SharedString::from({}.text)", badge()?), Ty::Family),
        "badgeSays" => (
            format!("SharedString::from({}.words)", badge()?),
            Ty::Family,
        ),
        _ => return None,
    })
}
