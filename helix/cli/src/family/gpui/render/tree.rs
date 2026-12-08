//! The tree the render draws: each part with its variables set, its role
//! and name, its press, and the regions a caller fills.

use std::fmt::Write as _;

use super::super::lower::{setter, Ty};
use super::{field, pascal, Build, Kind, Where};
use crate::family::api::{Attribute, Binding, Node, NodeKind};

impl<'a> Build<'a, '_> {
    /// Sets `slot`'s variables on the element expression in `out`.
    pub(super) fn apply(&self, slot: usize, out: &mut String, depth: usize) {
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
    pub(super) fn slot_of(&self, node: &Node, place: &Where) -> Option<usize> {
        self.slots.iter().position(|slot| {
            slot.node.is_some_and(|one| std::ptr::eq(one, node)) && slot.place == *place
        })
    }

    /// `node`, appended to the element expression in `out` as a child.
    pub(super) fn node(&mut self, node: &'a Node, out: &mut String, depth: usize) {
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
    pub(super) fn text(&mut self, node: &Node, out: &mut String, depth: usize) {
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
    pub(super) fn glyph(&mut self, node: &Node, slot: usize, out: &mut String, depth: usize) {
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
    pub(super) fn region(&mut self, node: &'a Node, out: &mut String, depth: usize) {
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
    pub(super) fn semantics(&mut self, node: &Node, slot: usize, out: &mut String, depth: usize) {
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
