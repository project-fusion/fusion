//! A styled place's variables: each longhand written in rule order, the
//! `em` and `currentColor` the places inside read, and the eased colors.

use std::collections::BTreeMap;
use std::fmt::Write as _;

use super::super::lower::{expand, lower, setter, Property, Skip, Ty};
use super::{assign, field, Build, Longhands, Scope, When, Write, FIRST};
use crate::family::ir::{Rule, Value};

impl<'a> Build<'a, '_> {
    /// Each longhand `slot` sets, with its writes, in the order its rules
    /// set them, without writing anything: a dry run that types the hooks.
    pub(super) fn dry_place(
        &mut self,
        slot: usize,
        rules: &[&'a Rule],
        hooks: &mut BTreeMap<String, Ty>,
        sink: &mut Vec<String>,
    ) {
        for rule in rules {
            if !self.slots_of(rule).contains(&slot) {
                continue;
            }
            for (property, value) in &rule.set {
                if property.starts_with("--") {
                    continue;
                }
                if let Property::Longhands(longhands) = expand(property, value) {
                    for (longhand, value) in longhands {
                        if let Some((ty, _)) = setter(longhand) {
                            let ty = if longhand == "line-height" {
                                line_height_ty(&value)
                            } else {
                                ty
                            };
                            let mut reads = self.reads(slot, Scope::Root, hooks);
                            let _ = lower(&value, ty, &mut reads);
                            sink.append(&mut reads.notes);
                        }
                    }
                }
            }
        }
    }

    /// Writes `slot`'s variables into the prelude.
    pub(super) fn place(&mut self, slot: usize, rules: &[&'a Rule]) {
        let key = self.slots[slot].key.clone();
        let target = self.slots[slot].target.clone();
        /* Each longhand's writes, in order, with the transitions declared. */
        let mut longhands: Longhands<'a> = Vec::new();
        let mut transitions: Vec<(&'a Rule, &'a Value)> = Vec::new();
        for rule in rules {
            if !self.slots_of(rule).contains(&slot) {
                continue;
            }
            if rule.slotted.as_deref().is_some_and(|tag| tag != "*") {
                self.note(format!(
                    "a rule on children passed in that are `{}` is left out: GPUI cannot tell one child from another",
                    rule.slotted.as_deref().unwrap_or_default()
                ));
                continue;
            }
            for (property, value) in &rule.set {
                if property.starts_with("--") {
                    continue;
                }
                if property == "transition" {
                    transitions.push((rule, value));
                    continue;
                }
                match expand(property, value) {
                    Property::Longhands(expanded) => {
                        for (longhand, value) in expanded {
                            let Some((mut ty, _)) = setter(longhand) else {
                                self.note(format!("`{target}`: `{longhand}` is not drawn"));
                                continue;
                            };
                            if longhand == "line-height" {
                                ty = line_height_ty(&value);
                            }
                            match longhands.iter_mut().find(|(name, ..)| name == longhand) {
                                Some((_, _, writes)) => writes.push((slot, rule, value)),
                                None => longhands.push((
                                    longhand.to_owned(),
                                    ty,
                                    vec![(slot, rule, value)],
                                )),
                            }
                        }
                    }
                    Property::Dropped(why) => {
                        self.note(format!("`{target}`: `{property}`: {why}"));
                    }
                    Property::Unknown => {
                        self.note(format!(
                            "`{target}`: `{property}` has no GPUI form in the spike"
                        ));
                    }
                }
            }
        }
        longhands.sort_by_key(|(name, ..)| {
            FIRST
                .iter()
                .position(|first| first == name)
                .unwrap_or(FIRST.len())
        });
        let mut variables = BTreeMap::new();
        let mut defined_inherits = false;
        for (longhand, ty, writes) in &longhands {
            if !defined_inherits && !FIRST.contains(&longhand.as_str()) {
                self.inherits(slot, &variables);
                defined_inherits = true;
            }
            let variable = format!("{key}_{}", field(longhand));
            let scope = if FIRST.contains(&longhand.as_str()) {
                Scope::Parent
            } else {
                Scope::Own
            };
            let lowered = self.writes_owned(writes, *ty, scope);
            let mut line = format!(
                "let {variable}: Option<{}> = {{ let mut v: Option<{}> = None;",
                ty.rust(),
                ty.rust()
            );
            for one in &lowered {
                let _ = write!(line, " {}", assign("v", one));
            }
            line.push_str(" v };");
            self.prelude.push(line);
            variables.insert(longhand.clone(), *ty);
        }
        if !defined_inherits {
            self.inherits(slot, &variables);
        }
        self.transitions(slot, &transitions, &mut variables);
        self.variables.push(variables);
    }

    /// Defines `slot`'s `em` and `current`, which the places inside read.
    pub(super) fn inherits(&mut self, slot: usize, variables: &BTreeMap<String, Ty>) {
        let key = self.slots[slot].key.clone();
        let em = self.inherited(slot, "em", "crate::runtime::L::Px(rt.rem)");
        let current = self.inherited(slot, "current", self.root_ink());
        self.prelude.push(if variables.contains_key("font-size") {
            format!("let {key}_em = {key}_font_size.unwrap_or({em});")
        } else {
            format!("let {key}_em = {em};")
        });
        self.prelude.push(if variables.contains_key("color") {
            format!("let {key}_current = {key}_color.unwrap_or({current});")
        } else {
            format!("let {key}_current = {current};")
        });
    }

    pub(super) fn writes_owned(
        &mut self,
        writes: &[(usize, &'a Rule, Value)],
        ty: Ty,
        scope: Scope,
    ) -> Vec<Write> {
        let mut out = Vec::new();
        for (slot, rule, value) in writes {
            let holds = match self.condition(rule, *slot) {
                Ok(When::Always) => None,
                Ok(When::If(holds)) => Some(holds),
                Ok(When::Never) => continue,
                Err(why) => {
                    self.note(format!("a rule on `{}` is left out: {why}", rule.target));
                    continue;
                }
            };
            let mut hooks = self.hooks.clone();
            let mut reads = self.reads(*slot, scope, &mut hooks);
            let lowered = lower(value, ty, &mut reads);
            let notes = std::mem::take(&mut reads.notes);
            self.hooks = hooks;
            for note in notes {
                self.note(note);
            }
            match lowered {
                Ok(value) => out.push(Write { holds, value }),
                Err(Skip::Quiet) => {}
                Err(Skip::Fault(why)) => {
                    self.note(format!("a value on `{}` is left out: {why}", rule.target));
                }
            }
        }
        out
    }

    /// Eases each color an unconditional `transition` on `slot` moves.
    pub(super) fn transitions(
        &mut self,
        slot: usize,
        declared: &[(&'a Rule, &'a Value)],
        variables: &mut BTreeMap<String, Ty>,
    ) {
        let unconditional: Vec<&Value> = declared
            .iter()
            .filter(|(rule, _)| rule.when.is_empty())
            .map(|(_, value)| *value)
            .collect();
        let Some(value) = unconditional.last() else {
            if !declared.is_empty() {
                self.note(format!(
                    "`{}`: a transition under a condition is not eased",
                    self.slots[slot].target
                ));
            }
            return;
        };
        let moves = match value {
            Value::List(moves) => moves.iter().collect(),
            one => vec![*one],
        };
        let key = self.slots[slot].key.clone();
        let target = self.slots[slot].target.clone();
        for one in moves {
            let Value::Space(parts) = one else { continue };
            let [Value::Text(property), Value::Token(duration), Value::Token(curve)] =
                parts.as_slice()
            else {
                self.note(format!("`{target}`: a transition the spike does not read"));
                continue;
            };
            let longhands: Vec<&str> = match property.as_str() {
                "background-color" => vec!["background-color"],
                "color" => vec!["color"],
                "border-color" => vec!["border-top-color"],
                other => {
                    self.note(format!(
                        "`{target}`: the transition of `{other}` is not eased: the driver eases colors"
                    ));
                    continue;
                }
            };
            for longhand in longhands {
                if variables.get(longhand) != Some(&Ty::Color) {
                    continue;
                }
                let variable = format!("{key}_{}", field(longhand));
                let name = format!("{target}-{slot}-{longhand}");
                self.prelude.push(format!(
                    "let {variable} = {variable}.map(|c| crate::runtime::eased_color(window, cx, &id, {name:?}, c, theme.{}, theme.{}));",
                    field(duration),
                    field(curve)
                ));
            }
        }
    }
}

/// The type a `line-height` value is read as: a multiple, or a length.
pub(super) fn line_height_ty(_value: &Value) -> Ty {
    Ty::Num
}
