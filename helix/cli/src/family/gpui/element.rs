//! One element as a GPUI component: its prop types, its struct and builder,
//! and its render function, which `render/` fills.

use std::collections::BTreeMap;
use std::fmt::Write as _;

use super::lower::Ty;
use super::render::Build;
use super::{field, header, pascal, region_field, walk, Kind, Tokens};
use crate::family::api::{Literal, NodeKind, Primitive, Prop, PropType};
use crate::family::ir::Family;

/// One element, read for writing.
pub(super) struct Element<'a> {
    family: &'a Family,
    tokens: &'a Tokens,
    name: String,
    ty: String,
    props: Vec<(&'a Prop, Kind)>,
    hooks: BTreeMap<String, Ty>,
    left: Vec<String>,
    /// The part the press machine binds, with the event it sends.
    press: Option<(String, String)>,
}

impl<'a> Element<'a> {
    pub(super) fn new(family: &'a Family, tokens: &'a Tokens) -> Result<Self, Vec<String>> {
        let name = family
            .tag
            .split_once('-')
            .map_or(family.tag.as_str(), |(_, rest)| rest)
            .to_owned();
        let ty = pascal(&name);
        let mut faults = Vec::new();
        let mut left = Vec::new();
        if family.tree.is_empty() {
            faults.push("it has no part tree".to_owned());
        }
        let mut press = None;
        for machine in &family.machines {
            if machine.machine == "press" {
                let part = machine.bind.get("part");
                let sends = machine.bind.get("sends");
                if let (
                    Some(crate::family::ir::machines::Bound::Part(part)),
                    Some(crate::family::ir::machines::Bound::Event(event)),
                ) = (part, sends)
                {
                    press = Some((part.clone(), event.clone()));
                }
            } else {
                left.push(format!(
                    "the `{}` machine: it is drawn at rest, and nothing runs it",
                    machine.machine
                ));
            }
        }
        let mut props = Vec::new();
        for prop in &family.api.props {
            if prop.platform.is_some() {
                continue;
            }
            let optional = prop.default.is_none();
            let kind = match &prop.kind {
                PropType::Primitive(Primitive::Boolean) => Kind::Flag,
                PropType::Primitive(Primitive::String | Primitive::NumberOrString) => {
                    Kind::Words { optional }
                }
                PropType::Primitive(Primitive::Number) => Kind::Number,
                PropType::Values(values)
                    if values.iter().all(|value| {
                        value.starts_with(|first: char| first.is_ascii_alphabetic())
                    }) =>
                {
                    Kind::Choice {
                        optional,
                        of: format!("{ty}{}", pascal(&prop.name)),
                    }
                }
                _ => {
                    left.push(format!(
                        "the prop `{}`, whose type is a later phase's",
                        prop.name
                    ));
                    continue;
                }
            };
            props.push((prop, kind));
        }
        if faults.is_empty() {
            Ok(Self {
                family,
                tokens,
                name,
                ty,
                props,
                hooks: BTreeMap::new(),
                left,
                press,
            })
        } else {
            Err(faults)
        }
    }

    /// The module's file name and text.
    pub(super) fn module(mut self, source: &str) -> Result<(String, String), Vec<String>> {
        let mut build = Build::new(
            self.family,
            self.tokens,
            &self.props,
            &self.ty,
            self.press.clone(),
        );
        let (prelude, tree) = build.body();
        if !build.faults.is_empty() {
            return Err(build.faults);
        }
        self.hooks = std::mem::take(&mut build.hooks);
        self.left.extend(std::mem::take(&mut build.left));
        let mut out = header(
            &format!("the `{}` element of {source}", self.family.tag),
            &self.left,
        );
        out.push_str(
            "use std::rc::Rc;\n\n\
             use gpui::prelude::*;\n\
             use gpui::{div, AnyElement, App, ClickEvent, ElementId, SharedString, Window};\n\n\
             use super::theme::ActiveTheme as _;\n\n",
        );
        self.choices(&mut out);
        self.event_types(&mut out);
        self.hooks_type(&mut out);
        self.component(&mut out);
        self.builder(&mut out);
        self.render(&mut out, &prelude, &tree);
        Ok((field(&self.name), out))
    }

    fn choices(&self, out: &mut String) {
        for (prop, kind) in &self.props {
            let (Kind::Choice { of, .. }, PropType::Values(values)) = (kind, &prop.kind) else {
                continue;
            };
            let _ = writeln!(
                out,
                "/// The values of `{}`.\n#[derive(Clone, Copy, Debug, PartialEq, Eq)]\npub enum {of} {{",
                prop.name
            );
            for value in values {
                let _ = writeln!(out, "    {},", pascal(value));
            }
            out.push_str("}\n\n");
        }
    }

    fn event_types(&self, out: &mut String) {
        for event in &self.family.api.events {
            let _ = writeln!(
                out,
                "/// What `on_{}` hears.\n#[derive(Clone, Debug)]\npub struct {}{}Event {{",
                field(&event.name),
                self.ty,
                pascal(&event.name)
            );
            for detail in &event.detail {
                let _ = writeln!(out, "    pub {}: SharedString,", field(detail));
            }
            out.push_str("}\n\n");
        }
    }

    fn hooks_type(&self, out: &mut String) {
        let _ = writeln!(
            out,
            "/// The values a caller sets over the element's defaults, the web's `--{}-*` custom properties.\n#[derive(Clone, Debug, Default)]\npub struct {}Hooks {{",
            self.family.name, self.ty
        );
        for (hook, ty) in &self.hooks {
            let _ = writeln!(out, "    pub {}: Option<{}>,", field(hook), ty.rust());
        }
        out.push_str("}\n\n");
    }

    fn prop_type(kind: &Kind) -> String {
        match kind {
            Kind::Flag => "bool".to_owned(),
            Kind::Words { optional: false } => "SharedString".to_owned(),
            Kind::Words { optional: true } => "Option<SharedString>".to_owned(),
            Kind::Choice {
                optional: false,
                of,
            } => of.clone(),
            Kind::Choice { optional: true, of } => format!("Option<{of}>"),
            Kind::Number => "Option<f64>".to_owned(),
        }
    }

    fn regions(&self) -> (bool, Vec<String>) {
        let mut default = false;
        let mut named = Vec::new();
        walk(&self.family.tree, &mut |node| {
            if node.kind == NodeKind::Region {
                if node.name == "default" {
                    default = true;
                } else if !named.contains(&node.name) {
                    named.push(node.name.clone());
                }
            }
        });
        (default, named)
    }

    fn component(&self, out: &mut String) {
        let (default, named) = self.regions();
        let _ = writeln!(
            out,
            "/// The `{}` element.\n#[derive(IntoElement)]\npub struct {} {{\n    id: ElementId,",
            self.family.tag, self.ty
        );
        for (prop, kind) in &self.props {
            let _ = writeln!(out, "    {}: {},", field(&prop.name), Self::prop_type(kind));
        }
        let _ = writeln!(out, "    hooks: {}Hooks,", self.ty);
        for event in &self.family.api.events {
            let _ = writeln!(
                out,
                "    on_{}: Option<Rc<dyn Fn(&{}{}Event, &mut Window, &mut App)>>,",
                field(&event.name),
                self.ty,
                pascal(&event.name)
            );
        }
        for region in &named {
            let _ = writeln!(
                out,
                "    {}: Option<AnyElement>,",
                region_field(&self.props, region)
            );
        }
        if default {
            out.push_str("    children: Vec<AnyElement>,\n");
        }
        out.push_str("}\n\n");
        if default {
            let _ = writeln!(
                out,
                "impl ParentElement for {} {{\n    fn extend(&mut self, elements: impl IntoIterator<Item = AnyElement>) {{\n        self.children.extend(elements);\n    }}\n}}\n",
                self.ty
            );
        }
    }

    fn builder(&self, out: &mut String) {
        let (default, named) = self.regions();
        let _ = writeln!(
            out,
            "impl {} {{\n    /// The element, known by `id` among the elements around it.\n    pub fn new(id: impl Into<ElementId>) -> Self {{\n        Self {{\n            id: id.into(),",
            self.ty
        );
        for (prop, kind) in &self.props {
            let default_value = match (kind, &prop.default) {
                (Kind::Flag, Some(Literal::Flag(flag))) => flag.to_string(),
                (Kind::Flag, _) => "false".to_owned(),
                (Kind::Words { optional: false }, Some(Literal::Text(text))) => {
                    format!("SharedString::new_static({text:?})")
                }
                (Kind::Words { optional: false }, Some(Literal::Number(number))) => {
                    format!("SharedString::new_static(\"{number}\")")
                }
                (
                    Kind::Choice {
                        optional: false,
                        of,
                    },
                    Some(Literal::Text(text)),
                ) => {
                    format!("{of}::{}", pascal(text))
                }
                (Kind::Number, Some(Literal::Number(number))) => format!("Some({number:?})"),
                _ => "None".to_owned(),
            };
            let _ = writeln!(out, "            {}: {default_value},", field(&prop.name));
        }
        out.push_str("            hooks: Default::default(),\n");
        for event in &self.family.api.events {
            let _ = writeln!(out, "            on_{}: None,", field(&event.name));
        }
        for region in &named {
            let _ = writeln!(
                out,
                "            {}: None,",
                region_field(&self.props, region)
            );
        }
        if default {
            out.push_str("            children: Vec::new(),\n");
        }
        out.push_str("        }\n    }\n");
        for (prop, kind) in &self.props {
            let name = field(&prop.name);
            let (argument, value) = match kind {
                Kind::Flag => ("bool".to_owned(), name.clone()),
                Kind::Words { optional } => (
                    "impl Into<SharedString>".to_owned(),
                    if *optional {
                        format!("Some({name}.into())")
                    } else {
                        format!("{name}.into()")
                    },
                ),
                Kind::Choice { optional, of } => (
                    of.clone(),
                    if *optional {
                        format!("Some({name})")
                    } else {
                        name.clone()
                    },
                ),
                Kind::Number => ("f64".to_owned(), format!("Some({name})")),
            };
            let _ = writeln!(
                out,
                "\n    /// Sets `{}`.\n    pub fn {name}(mut self, {name}: {argument}) -> Self {{\n        self.{name} = {value};\n        self\n    }}",
                prop.name
            );
        }
        let _ = writeln!(
            out,
            "\n    /// Sets the values the caller lays over the element's defaults.\n    pub fn hooks(mut self, hooks: {}Hooks) -> Self {{\n        self.hooks = hooks;\n        self\n    }}",
            self.ty
        );
        for event in &self.family.api.events {
            let name = field(&event.name);
            let _ = writeln!(
                out,
                "\n    /// Hears `{}`, the web's `{}` event.\n    pub fn on_{name}(mut self, handler: impl Fn(&{}{}Event, &mut Window, &mut App) + 'static) -> Self {{\n        self.on_{name} = Some(Rc::new(handler));\n        self\n    }}",
                event.name,
                event.name,
                self.ty,
                pascal(&event.name)
            );
        }
        for region in &named {
            let name = region_field(&self.props, region);
            let _ = writeln!(
                out,
                "\n    /// Fills the `{region}` region.\n    pub fn {name}(mut self, {name}: impl IntoElement) -> Self {{\n        self.{name} = Some({name}.into_any_element());\n        self\n    }}"
            );
        }
        out.push_str("}\n\n");
    }

    fn render(&self, out: &mut String, prelude: &[String], tree: &str) {
        let (default, named) = self.regions();
        let mut fields = vec!["id".to_owned()];
        fields.extend(self.props.iter().map(|(prop, _)| field(&prop.name)));
        fields.push("hooks".to_owned());
        fields.extend(
            self.family
                .api
                .events
                .iter()
                .map(|event| format!("on_{}", field(&event.name))),
        );
        fields.extend(named.iter().map(|region| region_field(&self.props, region)));
        if default {
            fields.push("children".to_owned());
        }
        let _ = writeln!(
            out,
            "impl RenderOnce for {} {{\n    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {{\n        let {} {{ {} }} = self;\n        let theme = cx.theme().clone();",
            self.ty,
            self.ty,
            fields.join(", ")
        );
        for line in prelude {
            let _ = writeln!(out, "        {line}");
        }
        /* A region the tree draws in two places, under conditions only one of
        which holds, is taken by whichever draws it. */
        for region in &named {
            let name = region_field(&self.props, region);
            let _ = writeln!(out, "        let mut {name} = {name};");
        }
        if default {
            out.push_str("        let mut children = children;\n");
        }
        let _ = writeln!(out, "        {tree}\n    }}\n}}");
    }
}
