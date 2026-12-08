//! Private values and hooks: typed, ordered by what they read, and written
//! into the render's prelude.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;

use super::super::lower::{lower, Reads, Skip, Ty};
use super::{field, Build, Scope, When, Write, Writes};
use crate::family::ir::{Rule, Value};

impl<'a> Build<'a, '_> {
    /// Works out the types of the private values and the hooks the rules set,
    /// then writes each in the order they read one another.
    pub(super) fn variables_first(&mut self, rules: &[&'a Rule]) {
        let (own_writes, hook_writes) = self.collect_writes(rules);
        self.type_owns(&own_writes);
        self.type_hooks(rules, &own_writes);
        let Some(ordered) = self.order(&own_writes, &hook_writes) else {
            self.faults
                .push("its private values and hooks read one another in a loop".to_owned());
            return;
        };
        for (hook, name) in ordered {
            let line = if hook {
                self.hook_line(&name, hook_writes.get(&name).map(Vec::as_slice))
            } else {
                self.own_line(&name, own_writes.get(&name).map(Vec::as_slice))
            };
            self.prelude.push(line);
        }
    }

    /// Each private value's and each hook override's writes, in rule order.
    pub(super) fn collect_writes(&mut self, rules: &[&'a Rule]) -> (Writes<'a>, Writes<'a>) {
        let mut own_writes = Writes::new();
        let mut hook_writes = Writes::new();
        let prefix = format!("--{}-", self.family.name);
        for rule in rules {
            let slots = self.slots_of(rule);
            let Some(&slot) = slots.first() else { continue };
            for (name, value) in &rule.values {
                own_writes
                    .entry(name.clone())
                    .or_default()
                    .push((slot, rule, value));
            }
            for (property, value) in &rule.set {
                if let Some(hook) = property.strip_prefix(&prefix) {
                    hook_writes
                        .entry(hook.to_owned())
                        .or_default()
                        .push((slot, rule, value));
                } else if property.starts_with("--") {
                    self.note(format!(
                        "`{property}` sets another element's hook, which waits on the scope element"
                    ));
                }
            }
        }
        (own_writes, hook_writes)
    }

    /// Types each private value: the first type one of its values reads as,
    /// given the types known so far, until none moves.
    pub(super) fn type_owns(&mut self, own_writes: &Writes<'a>) {
        const ORDER: [Ty; 7] = [
            Ty::Color,
            Ty::Len,
            Ty::Time,
            Ty::Num,
            Ty::Shadows,
            Ty::Easing,
            Ty::Family,
        ];
        loop {
            let mut moved = false;
            for (name, writes) in own_writes {
                if self.owns.contains_key(name) {
                    continue;
                }
                'found: for (slot, _, value) in writes {
                    if !references_known(value, &self.owns) {
                        continue;
                    }
                    for ty in ORDER {
                        let mut hooks = self.hooks.clone();
                        let mut reads = self.reads(*slot, Scope::Root, &mut hooks);
                        if lower(value, ty, &mut reads).is_ok() {
                            self.owns.insert(name.clone(), ty);
                            moved = true;
                            break 'found;
                        }
                    }
                }
            }
            if !moved {
                break;
            }
        }
        for name in own_writes.keys() {
            if !self.owns.contains_key(name) {
                self.note(format!(
                    "the private value `{name}` takes no type the spike reads, so its fallbacks stand"
                ));
            }
        }
    }

    /// Types each hook by how the places and the private values read it,
    /// with a dry run of each, since a hook override is written before them.
    pub(super) fn type_hooks(&mut self, rules: &[&'a Rule], own_writes: &Writes<'a>) {
        for index in 0..self.slots.len() {
            let mut hooks = self.hooks.clone();
            let mut sink = Vec::new();
            self.dry_place(index, rules, &mut hooks, &mut sink);
            self.hooks = hooks;
        }
        for (name, writes) in own_writes {
            for (slot, _, value) in writes {
                let mut hooks = self.hooks.clone();
                if let Some(ty) = self.owns.get(name).copied() {
                    let mut reads = self.reads(*slot, Scope::Root, &mut hooks);
                    let _ = lower(value, ty, &mut reads);
                }
                self.hooks = hooks;
            }
        }
    }

    /// The private values and hooks, `(is a hook, name)`, each after every
    /// one it reads, or `None` where they read one another in a loop.
    pub(super) fn order(
        &self,
        own_writes: &Writes<'a>,
        hook_writes: &Writes<'a>,
    ) -> Option<Vec<(bool, String)>> {
        let mut names: Vec<(bool, String)> = own_writes
            .keys()
            .filter(|name| self.owns.contains_key(*name))
            .map(|name| (false, name.clone()))
            .collect();
        names.extend(self.hooks.keys().map(|name| (true, name.clone())));
        let reads_of = |hook: bool, name: &str| -> BTreeSet<(bool, String)> {
            let writes = if hook {
                hook_writes.get(name)
            } else {
                own_writes.get(name)
            };
            let mut out = BTreeSet::new();
            for (_, _, value) in writes.into_iter().flatten() {
                references(value, &mut out);
            }
            out
        };
        let mut done: BTreeSet<(bool, String)> = BTreeSet::new();
        let mut ordered = Vec::new();
        while ordered.len() < names.len() {
            let before = ordered.len();
            for entry in &names {
                if done.contains(entry) {
                    continue;
                }
                let needs = reads_of(entry.0, &entry.1);
                if needs
                    .iter()
                    .all(|need| done.contains(need) || !names.contains(need) || need == entry)
                {
                    done.insert(entry.clone());
                    ordered.push(entry.clone());
                }
            }
            if ordered.len() == before {
                return None;
            }
        }
        Some(ordered)
    }

    /// The line that resolves the hook `name`: the caller's value, or else
    /// the element's own rules that set it.
    pub(super) fn hook_line(
        &mut self,
        name: &str,
        writes: Option<&[(usize, &'a Rule, &'a Value)]>,
    ) -> String {
        let ty = self.hooks[name];
        let variable = format!("hook_{}", field(name));
        let mut line = format!(
            "let mut {variable}: Option<{}> = hooks.{}.clone();",
            ty.rust(),
            field(name)
        );
        let writes = self.writes(writes, ty);
        if !writes.is_empty() {
            let _ = write!(line, " if hooks.{}.is_none() {{", field(name));
            for one in writes {
                let _ = write!(line, " {}", assign(&variable, &one));
            }
            line.push_str(" }");
        }
        line
    }

    /// The line that resolves the private value `name`.
    pub(super) fn own_line(
        &mut self,
        name: &str,
        writes: Option<&[(usize, &'a Rule, &'a Value)]>,
    ) -> String {
        let ty = self.owns[name];
        let variable = format!("own_{}", field(name));
        let writes = self.writes(writes, ty);
        let mut line = format!(
            "let {variable}: Option<{}> = {{ let mut v: Option<{}> = None;",
            ty.rust(),
            ty.rust()
        );
        for one in writes {
            let _ = write!(line, " {}", assign("v", &one));
        }
        line.push_str(" v };");
        line
    }

    /// The writes of `writes`, lowered as `ty`.
    pub(super) fn writes(
        &mut self,
        writes: Option<&[(usize, &'a Rule, &'a Value)]>,
        ty: Ty,
    ) -> Vec<Write> {
        let mut out = Vec::new();
        for (slot, rule, value) in writes.unwrap_or_default() {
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
            let mut reads = self.reads(*slot, Scope::Root, &mut hooks);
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

    /// What lowering reads on `slot`.
    pub(super) fn reads<'r>(
        &'r self,
        slot: usize,
        scope: Scope,
        hooks: &'r mut BTreeMap<String, Ty>,
    ) -> Reads<'r> {
        let (em, current) = match scope {
            Scope::Root => (
                "crate::runtime::L::Px(rt.rem)".to_owned(),
                self.root_ink().to_owned(),
            ),
            Scope::Parent => (
                self.inherited(slot, "em", "crate::runtime::L::Px(rt.rem)"),
                self.inherited(slot, "current", self.root_ink()),
            ),
            Scope::Own => (
                format!("{}_em", self.slots[slot].key),
                format!("{}_current", self.slots[slot].key),
            ),
        };
        Reads {
            tokens: self.tokens,
            hooks,
            owns: &self.owns,
            em,
            current,
            derived: &self.derived,
            notes: Vec::new(),
        }
    }

    /// `slot`'s own `what`, which each place defines after its first
    /// properties, or the nearest parent's.
    pub(super) fn inherited(&self, slot: usize, what: &str, root: &str) -> String {
        match self.slots[slot].parent {
            Some(parent) => format!("{}_{what}", self.slots[parent].key),
            None => root.to_owned(),
        }
    }
}

/// `variable = value` under `write`'s condition.
pub(super) fn assign(variable: &str, write: &Write) -> String {
    let set = format!("{variable} = {};", write.value.some());
    match &write.holds {
        None => set,
        Some(holds) => format!("if {holds} {{ {set} }}"),
    }
}

/// Whether every private value `value` reads already has a type.
pub(super) fn references_known(value: &Value, owns: &BTreeMap<String, Ty>) -> bool {
    let mut read = BTreeSet::new();
    references(value, &mut read);
    read.iter()
        .all(|(hook, name)| *hook || owns.contains_key(name))
}

/// Every private value and hook `value` reads, as `(is a hook, name)`.
pub(super) fn references(value: &Value, out: &mut BTreeSet<(bool, String)>) {
    match value {
        Value::Own { name, fallback } => {
            out.insert((false, name.clone()));
            if let Some(fallback) = fallback {
                references(fallback, out);
            }
        }
        Value::Hook { name, fallback, of } => {
            if of.is_none() {
                out.insert((true, name.clone()));
            }
            if let Some(fallback) = fallback {
                references(fallback, out);
            }
        }
        Value::Calc { operands, .. } => operands.iter().for_each(|one| references(one, out)),
        Value::Function { arguments, .. } => arguments.iter().for_each(|one| references(one, out)),
        Value::List(all) | Value::Space(all) => all.iter().for_each(|one| references(one, out)),
        Value::Mix { first, second, .. } => {
            references(first, out);
            references(second, out);
        }
        Value::Scheme { light, dark } => {
            references(light, out);
            references(dark, out);
        }
        Value::Derived { fallback, .. }
        | Value::Inherited { fallback, .. }
        | Value::Measured { fallback, .. } => {
            if let Some(fallback) = fallback {
                references(fallback, out);
            }
        }
        Value::Web(inner) => references(inner, out),
        _ => {}
    }
}
