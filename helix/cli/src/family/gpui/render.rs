//! An element's render function: what it works out before it draws, and the
//! tree it draws.
//!
//! **Every rule becomes conditional writes to variables.** A styled place —
//! the host, a part, a region's wrapper, or the box around each child passed
//! into a region — gets one variable for each property its rules set,
//! written in rule order, each write under its rule's conditions, so the
//! last rule that holds wins, as on the web, where every rule on one target
//! ranks the same. The tree then sets each variable once.
//!
//! **An interaction is a condition like any other.** Hover and press on a
//! part are kept in keyed state by `runtime::track`, and focus-visible is
//! read from the part's focus handle, so a rule under `:hover` is an `if`,
//! a transition sees what hover changes, and GPUI's one hover style per
//! element never comes into it.
//!
//! **Private values and hooks are worked out first**, in the order they read
//! one another, as the web resolves a `var()` once every rule has set it.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;

use super::lower::{expand, lower, setter, Expr, Property, Reads, Skip, Ty};
use super::theme::Tokens;
use super::{field, pascal, Kind};
use crate::family::api::{Attribute, Binding, Node, NodeKind, Prop};
use crate::family::ir::{Condition, Family, Item, Place, Rule, Value};

/// The properties a place sets before the rest, since the rest read them:
/// `currentColor` reads `color`, and an `em` the font size.
const FIRST: [&str; 2] = ["color", "font-size"];

/// Whose `em` and `currentColor` a value reads.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Scope {
    /// The root's: a private value or a hook, worked out before any place.
    Root,
    /// The parent's: a place's own color and font size.
    Parent,
    /// The place's own.
    Own,
}

/// What kind of place a slot is.
#[derive(Clone, Debug, PartialEq, Eq)]
enum Where {
    Host,
    Node,
    /// The box around a region's content.
    Region(String),
    /// The box around each child passed into a region.
    Slotted(String),
}

/// A styled place.
struct Slot<'a> {
    /// The prefix of its variables.
    key: String,
    /// The rule target that styles it: `host`, or a part's name.
    target: String,
    place: Where,
    node: Option<&'a Node>,
    parent: Option<usize>,
    /// Where it stands among its parent's children, and how many there are.
    index: usize,
    siblings: usize,
}

/// Each private value's or hook's writes, by its name: the place, the rule,
/// and the value.
type Writes<'a> = BTreeMap<String, Vec<(usize, &'a Rule, &'a Value)>>;

/// Each longhand a place sets, with its type and its writes.
type Longhands<'a> = Vec<(String, Ty, Vec<(usize, &'a Rule, Value)>)>;

/// When a rule holds on a place.
enum When {
    /// Always.
    Always,
    /// Never on a desktop window: print, forced colors, right to left.
    Never,
    /// While this Rust condition holds.
    If(String),
}

/// One write to a variable: under what condition, with what value.
struct Write {
    holds: Option<String>,
    value: Expr,
}

/// What the render needs from the element.
pub struct Build<'a, 'b> {
    pub family: &'a Family,
    pub tokens: &'a Tokens,
    pub props: &'b [(&'a Prop, Kind)],
    pub ty: &'b str,
    /// The part the press machine binds, with the event it sends.
    pub press: Option<(String, String)>,
    pub hooks: BTreeMap<String, Ty>,
    pub left: Vec<String>,
    pub faults: Vec<String>,
    slots: Vec<Slot<'a>>,
    prelude: Vec<String>,
    owns: BTreeMap<String, Ty>,
    derived: BTreeMap<String, (String, Ty)>,
    states: BTreeMap<String, String>,
    /// The slots whose hover or press a rule reads.
    tracked: BTreeSet<usize>,
    /// Each slot's variables, by property, with their types.
    variables: Vec<BTreeMap<String, Ty>>,
}

impl<'a, 'b> Build<'a, 'b> {
    pub fn new(
        family: &'a Family,
        tokens: &'a Tokens,
        props: &'b [(&'a Prop, Kind)],
        ty: &'b str,
        press: Option<(String, String)>,
    ) -> Self {
        Self {
            family,
            tokens,
            props,
            ty,
            press,
            hooks: BTreeMap::new(),
            left: Vec::new(),
            faults: Vec::new(),
            slots: Vec::new(),
            prelude: Vec::new(),
            owns: BTreeMap::new(),
            derived: BTreeMap::new(),
            states: BTreeMap::new(),
            tracked: BTreeSet::new(),
            variables: Vec::new(),
        }
    }

    fn note(&mut self, note: String) {
        if !self.left.contains(&note) {
            self.left.push(note);
        }
    }

    /// What `currentColor` is at the root: the design system's foreground
    /// token, where it has one by that name.
    fn root_ink(&self) -> &'static str {
        if self.tokens.kind("color-foreground").is_some() {
            "theme.color_foreground"
        } else {
            "gpui::black()"
        }
    }

    /// The render's body: the lines before the tree, and the tree.
    pub fn body(&mut self) -> (Vec<String>, String) {
        self.slots.push(Slot {
            key: "host".to_owned(),
            target: "host".to_owned(),
            place: Where::Host,
            node: None,
            parent: None,
            index: 0,
            siblings: 1,
        });
        let tree = &self.family.tree;
        self.collect(tree, 0);
        self.derivations();
        self.state_values();
        let rules = self.rules();
        self.track(&rules);
        self.prelude
            .push("let rt = crate::runtime::Rt::new(window, cx, theme.dark);".to_owned());
        self.interactions();
        self.variables_first(&rules);
        for index in 0..self.slots.len() {
            self.place(index, &rules);
        }
        let mut out = "div()\n            .id(id.clone())".to_owned();
        self.apply(0, &mut out, 3);
        let nodes = &self.family.tree;
        for node in nodes {
            self.node(node, &mut out, 3);
        }
        (std::mem::take(&mut self.prelude), out)
    }

    /// Adds a slot for each styled place under `nodes`, inside `parent`.
    fn collect(&mut self, nodes: &'a [Node], parent: usize) {
        let count = nodes.len();
        for (index, node) in nodes.iter().enumerate() {
            match node.kind {
                NodeKind::Box | NodeKind::Pressable | NodeKind::Text | NodeKind::Wrap => {
                    let at = self.slots.len();
                    self.slots.push(Slot {
                        key: format!("n{at}"),
                        target: node.name.clone(),
                        place: Where::Node,
                        node: Some(node),
                        parent: Some(parent),
                        index,
                        siblings: count,
                    });
                    self.collect(&node.children, at);
                }
                NodeKind::Region => {
                    let at = self.slots.len();
                    let part = match node.attributes.get("part") {
                        Some(Attribute::Text(part)) => part.clone(),
                        _ => format!("region-{}", node.name),
                    };
                    self.slots.push(Slot {
                        key: format!("n{at}"),
                        target: part,
                        place: Where::Region(node.name.clone()),
                        node: Some(node),
                        parent: Some(parent),
                        index,
                        siblings: count,
                    });
                    let inner = self.slots.len();
                    self.slots.push(Slot {
                        key: format!("n{inner}"),
                        target: "host".to_owned(),
                        place: Where::Slotted(node.name.clone()),
                        node: Some(node),
                        parent: Some(at),
                        index: 0,
                        siblings: 1,
                    });
                    self.collect(&node.children, at);
                }
                NodeKind::When => self.collect(&node.children, parent),
                _ => {}
            }
        }
    }

    /// The derived values the element's tree and rules read, each worked out
    /// by a Rust copy of core's derivation.
    fn derivations(&mut self) {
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
    fn state_values(&mut self) {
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
    fn filled(&self, name: &str) -> String {
        if name == "default" {
            "!children.is_empty()".to_owned()
        } else if self.has_region(name) {
            format!("{}.is_some()", super::region_field(self.props, name))
        } else {
            "false".to_owned()
        }
    }

    fn has_region(&self, name: &str) -> bool {
        let mut found = false;
        super::walk(&self.family.tree, &mut |node| {
            if node.kind == NodeKind::Region && node.name == name {
                found = true;
            }
        });
        found
    }

    /// The rules a desktop window reads.
    fn rules(&mut self) -> Vec<&'a Rule> {
        let mut out = Vec::new();
        for item in &self.family.rules {
            let Item::Rule(rule) = item else { continue };
            if rule.web_only || rule.web_selector() {
                continue;
            }
            out.push(rule.as_ref());
        }
        out
    }

    /// The slots `rule` styles.
    fn slots_of(&self, rule: &Rule) -> Vec<usize> {
        self.slots
            .iter()
            .enumerate()
            .filter(
                |(_, slot)| match (&rule.region, &rule.slotted, &slot.place) {
                    (None, None, Where::Host | Where::Node) => slot.target == rule.target,
                    (Some(region), None, Where::Region(name)) => {
                        rule.target == "host" && (region == "*" || region == name)
                    }
                    (Some(region), Some(tag), Where::Slotted(name)) => {
                        tag == "*" && rule.target == "host" && (region == "*" || region == name)
                    }
                    _ => false,
                },
            )
            .map(|(index, _)| index)
            .collect()
    }

    /// Marks each slot whose hover or press a rule reads.
    fn track(&mut self, rules: &[&'a Rule]) {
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
    fn interactions(&mut self) {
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

    /// Works out the types of the private values and the hooks the rules set,
    /// then writes each in the order they read one another.
    fn variables_first(&mut self, rules: &[&'a Rule]) {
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
    fn collect_writes(&mut self, rules: &[&'a Rule]) -> (Writes<'a>, Writes<'a>) {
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
    fn type_owns(&mut self, own_writes: &Writes<'a>) {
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
    fn type_hooks(&mut self, rules: &[&'a Rule], own_writes: &Writes<'a>) {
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
    fn order(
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
    fn hook_line(&mut self, name: &str, writes: Option<&[(usize, &'a Rule, &'a Value)]>) -> String {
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
    fn own_line(&mut self, name: &str, writes: Option<&[(usize, &'a Rule, &'a Value)]>) -> String {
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
    fn writes(&mut self, writes: Option<&[(usize, &'a Rule, &'a Value)]>, ty: Ty) -> Vec<Write> {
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
    fn reads<'r>(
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
    fn inherited(&self, slot: usize, what: &str, root: &str) -> String {
        match self.slots[slot].parent {
            Some(parent) => format!("{}_{what}", self.slots[parent].key),
            None => root.to_owned(),
        }
    }

    /// Each longhand `slot` sets, with its writes, in the order its rules
    /// set them, without writing anything: a dry run that types the hooks.
    fn dry_place(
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
    fn place(&mut self, slot: usize, rules: &[&'a Rule]) {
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
    fn inherits(&mut self, slot: usize, variables: &BTreeMap<String, Ty>) {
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

    fn writes_owned(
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
    fn transitions(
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

    /// When `rule` holds on `slot`.
    fn condition(&self, rule: &Rule, slot: usize) -> Result<When, String> {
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
    fn term(&self, condition: &Condition, slot: usize) -> Result<Option<String>, String> {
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
    fn within(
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
    fn holds(&self, names: &[String], part: &str) -> Result<Option<String>, String> {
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
    fn place_holds(&self, slot: usize, place: Place) -> Result<String, String> {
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
    fn interaction(&self, slot: usize, name: &str) -> Result<String, String> {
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
    fn wrap_holds(&self, node: &Node) -> Option<String> {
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
    fn ancestor(&self, slot: usize, part: &str) -> Option<usize> {
        let mut at = self.slots[slot].parent;
        while let Some(index) = at {
            if self.slots[index].target == part && self.slots[index].place == Where::Node {
                return Some(index);
            }
            at = self.slots[index].parent;
        }
        None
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
    fn attribute_holds(&self, node: Option<&Node>, name: &str) -> Option<String> {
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
    fn holds_name(&self, name: &str) -> Option<String> {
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

    /// Sets `slot`'s variables on the element expression in `out`.
    fn apply(&self, slot: usize, out: &mut String, depth: usize) {
        let indent = "    ".repeat(depth);
        let key = &self.slots[slot].key;
        let Some(variables) = self.variables.get(slot) else {
            return;
        };
        let mut ordered: Vec<(&String, &Ty)> = variables.iter().collect();
        /* `display` first, since a later call may refine it, and `position`
        last, since `static` clears the insets set before it. */
        ordered.sort_by_key(|(name, _)| match name.as_str() {
            "display" => 0,
            "position" => 2,
            _ => 1,
        });
        for (longhand, _) in ordered {
            let Some((_, call)) = setter(longhand) else {
                continue;
            };
            if call == "el" {
                continue;
            }
            let _ = write!(
                out,
                "\n{indent}.when_some({key}_{}.clone(), |el, v| {call})",
                field(longhand)
            );
        }
        if variables.contains_key("outline-width") && variables.contains_key("outline-color") {
            let radius = if variables.contains_key("radius-top-left") {
                format!("{key}_radius_top_left.unwrap_or(crate::runtime::L::Px(0.0))")
            } else {
                "crate::runtime::L::Px(0.0)".to_owned()
            };
            let offset = if variables.contains_key("outline-offset") {
                format!("{key}_outline_offset.unwrap_or(crate::runtime::L::Px(0.0))")
            } else {
                "crate::runtime::L::Px(0.0)".to_owned()
            };
            let _ = write!(
                out,
                "\n{indent}.when_some({key}_outline_width.zip({key}_outline_color), |el, (w, c)| el.child(crate::runtime::ring(w, {offset}, {radius}, c)))"
            );
        }
    }

    /// The slot drawn for `node` under `parent`.
    fn slot_of(&self, node: &Node, place: &Where) -> Option<usize> {
        self.slots.iter().position(|slot| {
            slot.node.is_some_and(|one| std::ptr::eq(one, node)) && slot.place == *place
        })
    }

    /// `node`, appended to the element expression in `out` as a child.
    fn node(&mut self, node: &'a Node, out: &mut String, depth: usize) {
        let indent = "    ".repeat(depth);
        match node.kind {
            NodeKind::Box | NodeKind::Pressable | NodeKind::Text | NodeKind::Wrap => {
                let Some(slot) = self.slot_of(node, &Where::Node) else {
                    return;
                };
                let mut child = format!("div()\n{indent}        .id(\"{}-{slot}\")", node.name);
                self.apply(slot, &mut child, depth + 2);
                self.semantics(node, slot, &mut child, depth + 2);
                if node.kind == NodeKind::Text {
                    self.text(node, &mut child, depth + 2);
                }
                if node.attributes.contains_key("glyph") {
                    self.glyph(node, slot, &mut child, depth + 2);
                }
                for inner in &node.children {
                    self.node(inner, &mut child, depth + 2);
                }
                if let Some(holds) = self.wrap_holds(node) {
                    /* Drawn around its children only while it has somewhere to
                       go, and else they stand in its place. The tree writes
                       both: a region is taken by whichever is drawn. */
                    let mut bare = "el".to_owned();
                    for inner in &node.children {
                        self.node(inner, &mut bare, depth + 1);
                    }
                    let _ = write!(
                        out,
                        "\n{indent}.when({holds}, |el| el.child(\n{indent}    {child}\n{indent}))\n{indent}.when(!({holds}), |el| {{\n{indent}    {bare}\n{indent}}})"
                    );
                    return;
                }
                let _ = write!(out, "\n{indent}.child(\n{indent}    {child}\n{indent})");
            }
            NodeKind::Region => self.region(node, out, depth),
            NodeKind::When => {
                let unless = matches!(node.attributes.get("unless"), Some(Attribute::Flag(true)));
                let Some(holds) = self.holds_name(&node.name) else {
                    self.faults
                        .push(format!("a `when` reads `{}`, which is no prop", node.name));
                    return;
                };
                let holds = if unless { format!("!({holds})") } else { holds };
                let mut inner = "el".to_owned();
                for child in &node.children {
                    self.node(child, &mut inner, depth + 1);
                }
                let _ = write!(
                    out,
                    "\n{indent}.when({holds}, |el| {{\n{indent}    {inner}\n{indent}}})"
                );
            }
            NodeKind::Live => self.note(format!(
                "the live region `{}` is not announced: GPUI's AccessKit tree has no live regions in the spike",
                node.name
            )),
            other => self.faults.push(format!(
                "its `{other:?}` node `{}` is a later phase's",
                node.name
            )),
        }
    }

    /// The words a text node says.
    fn text(&mut self, node: &Node, out: &mut String, depth: usize) {
        let indent = "    ".repeat(depth);
        match node.attributes.get("says") {
            Some(Attribute::Bound(Binding::Bind(name))) => {
                /* Words that say nothing draw nothing, so an empty text takes
                no line. */
                let optional = self.props.iter().any(|(prop, kind)| {
                    prop.name == *name && matches!(kind, Kind::Words { optional: true })
                });
                if let Some((variable, _)) = self.derived.get(name) {
                    let _ = write!(
                        out,
                        "\n{indent}.when(!{variable}.is_empty(), |el| el.child({variable}.clone()))"
                    );
                } else if optional {
                    let _ = write!(
                        out,
                        "\n{indent}.when_some({}.clone().filter(|words| !words.is_empty()), |el, words| el.child(words))",
                        field(name)
                    );
                } else if self.props.iter().any(|(prop, _)| prop.name == *name) {
                    let _ = write!(
                        out,
                        "\n{indent}.when(!{0}.is_empty(), |el| el.child({0}.clone()))",
                        field(name)
                    );
                } else {
                    self.faults.push(format!(
                        "the text `{}` says `{name}`, which is no prop",
                        node.name
                    ));
                }
            }
            Some(Attribute::Text(words)) => {
                let _ = write!(out, "\n{indent}.child({words:?})");
            }
            _ => self.faults.push(format!(
                "the text `{}` says words a later phase writes",
                node.name
            )),
        }
    }

    /// An icon drawn from its glyph's name, as an SVG asset.
    fn glyph(&mut self, node: &Node, slot: usize, out: &mut String, depth: usize) {
        let indent = "    ".repeat(depth);
        let path = match node.attributes.get("glyph") {
            Some(Attribute::Text(name)) => format!("\"icons/{name}.svg\""),
            Some(Attribute::Bound(Binding::Bind(prop)))
                if self.props.iter().any(|(one, _)| one.name == *prop) =>
            {
                format!("format!(\"icons/{{}}.svg\", {})", field(prop))
            }
            _ => {
                self.note(format!(
                    "`{}` draws a glyph the spike cannot name",
                    node.name
                ));
                return;
            }
        };
        let _ = write!(
            out,
            "\n{indent}.child(gpui::svg().path({path}).size_full().text_color({}_current))",
            self.slots[slot].key
        );
    }

    /// A region: what a caller passes in, in a box where its rules style it.
    fn region(&mut self, node: &'a Node, out: &mut String, depth: usize) {
        let indent = "    ".repeat(depth);
        let Some(slot) = self.slot_of(node, &Where::Region(node.name.clone())) else {
            return;
        };
        let slotted = self.slot_of(node, &Where::Slotted(node.name.clone()));
        let mut wrap = String::new();
        if let Some(inner) = slotted {
            let mut calls = "el".to_owned();
            self.apply(inner, &mut calls, depth + 3);
            if calls != "el" {
                wrap = calls;
            }
        }
        let wrapped = |each: &str| -> String {
            if wrap.is_empty() {
                each.to_owned()
            } else {
                format!("crate::runtime::slotted({each}, |el| {wrap})")
            }
        };
        let content = if node.name == "default" {
            if wrap.is_empty() {
                ".children(std::mem::take(&mut children))".to_owned()
            } else {
                format!(
                    ".children(std::mem::take(&mut children).into_iter().map(|child| {}))",
                    wrapped("child")
                )
            }
        } else {
            format!(
                ".when_some({}.take(), |el, child| el.child({}))",
                super::region_field(self.props, &node.name),
                wrapped("child")
            )
        };
        let mut styled = String::new();
        self.apply(slot, &mut styled, depth + 2);
        let part = matches!(node.attributes.get("part"), Some(Attribute::Text(_)));
        if part || !styled.is_empty() {
            /* Drawn only while it holds something, as an empty slot on the web
            takes no room in a flex or grid parent's gaps. A column, so what
            is passed in stretches across it and can align itself, as a
            cell of a one-column grid does. */
            let _ = write!(
                out,
                "\n{indent}.when({}, |el| el.child(\n{indent}    div()\n{indent}        .id(\"{}-{slot}\")\n{indent}        .flex()\n{indent}        .flex_col(){styled}\n{indent}        {content}\n{indent}))",
                self.filled(&node.name),
                self.slots[slot].target
            );
        } else {
            let _ = write!(out, "\n{indent}{content}");
        }
    }

    /// The role, the name, and the press of `node`.
    fn semantics(&mut self, node: &Node, slot: usize, out: &mut String, depth: usize) {
        let indent = "    ".repeat(depth);
        let key = self.slots[slot].key.clone();
        if self.tracked.contains(&slot) {
            let _ = write!(
                out,
                "\n{indent}.map(|el| crate::runtime::track(el, {key}_ix_state.clone()))"
            );
        }
        for (name, attribute) in &node.attributes {
            match (name.as_str(), attribute) {
                /* A part drawn for its looks alone takes no role: GPUI keeps
                it out of the accessibility tree by itself. */
                ("role", Attribute::Text(role)) if role == "presentation" || role == "none" => {}
                ("role", Attribute::Text(role)) => match super::role_name(role) {
                    Some(role) => {
                        let _ = write!(out, "\n{indent}.role(gpui::Role::{role})");
                    }
                    None => self.note(format!(
                        "the role `{role}` has no AccessKit form in the spike"
                    )),
                },
                ("label", Attribute::Bound(Binding::Bind(prop))) => {
                    if let Some((variable, _)) = self.derived.get(prop) {
                        let _ = write!(
                            out,
                            "\n{indent}.when(!{variable}.is_empty(), |el| el.aria_label({variable}.clone()))"
                        );
                        continue;
                    }
                    let label = field(prop);
                    let optional = self.props.iter().any(|(one, kind)| {
                        one.name == *prop && matches!(kind, Kind::Words { optional: true })
                    });
                    if optional {
                        let _ = write!(
                            out,
                            "\n{indent}.when_some({label}.clone(), |el, label| el.aria_label(label))"
                        );
                    } else if self.props.iter().any(|(one, _)| one.name == *prop) {
                        let _ = write!(
                            out,
                            "\n{indent}.when(!{label}.is_empty(), |el| el.aria_label({label}.clone()))"
                        );
                    }
                }
                _ => {}
            }
        }
        let Some((part, event)) = self.press.clone() else {
            return;
        };
        if part != node.name {
            return;
        }
        let disabled = self
            .attribute_holds(Some(node), "disabled")
            .unwrap_or_else(|| "false".to_owned());
        let detail: Vec<String> = self
            .family
            .api
            .events
            .iter()
            .find(|one| one.name == event)
            .map(|one| one.detail.clone())
            .unwrap_or_default();
        let fields: Vec<String> = detail
            .iter()
            .map(|name| {
                if name == "pointerType" {
                    "pointer_type: SharedString::new_static(match event { ClickEvent::Keyboard(_) => \"keyboard\", _ => \"mouse\" })".to_owned()
                } else {
                    format!("{}: SharedString::default()", field(name))
                }
            })
            .collect();
        let _ = write!(
            out,
            "\n{indent}.track_focus(&{key}_focus)\n{indent}.when_some(on_{}.clone().filter(|_| !({disabled})), |el, handler| {{\n{indent}    el.on_click(move |event, window, cx| {{\n{indent}        handler(&{}{}Event {{ {} }}, window, cx);\n{indent}    }})\n{indent}}})",
            field(&event),
            self.ty,
            pascal(&event),
            fields.join(", ")
        );
    }
}

/// `holds`, or its negation where `value` is false.
fn negated(holds: String, value: bool) -> String {
    if value {
        holds
    } else {
        format!("!({holds})")
    }
}

/// A media query on a desktop window: `None` where it never holds.
fn media(query: &str) -> Result<Option<String>, String> {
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

/// `variable = value` under `write`'s condition.
fn assign(variable: &str, write: &Write) -> String {
    let set = format!("{variable} = {};", write.value.some());
    match &write.holds {
        None => set,
        Some(holds) => format!("if {holds} {{ {set} }}"),
    }
}

/// The type a `line-height` value is read as: a multiple, or a length.
fn line_height_ty(_value: &Value) -> Ty {
    Ty::Num
}

/// Whether every private value `value` reads already has a type.
fn references_known(value: &Value, owns: &BTreeMap<String, Ty>) -> bool {
    let mut read = BTreeSet::new();
    references(value, &mut read);
    read.iter()
        .all(|(hook, name)| *hook || owns.contains_key(name))
}

/// Every private value and hook `value` reads, as `(is a hook, name)`.
fn references(value: &Value, out: &mut BTreeSet<(bool, String)>) {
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

/// The slots whose interaction `condition` on `slot` reads.
fn pseudo_targets(condition: &Condition, slot: usize, slots: &[Slot], out: &mut Vec<usize>) {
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

/// A Rust copy of one of core's derivations, as its expression and type,
/// where the spike has one.
fn derivation(name: &str, props: &[(&Prop, Kind)]) -> Option<(String, Ty)> {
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
