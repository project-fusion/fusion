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

mod conditions;
mod place;
mod state;
mod tree;
mod variables;

use std::collections::{BTreeMap, BTreeSet};

use super::lower::{Expr, Ty};
use super::theme::Tokens;
use super::{field, pascal, region_field, role_name, walk, Kind};
use crate::family::api::{Attribute, Node, NodeKind, Prop};
use crate::family::ir::{Family, Item, Rule, Value};
use conditions::pseudo_targets;
use variables::assign;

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
}
