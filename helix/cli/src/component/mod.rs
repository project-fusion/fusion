//! Rules about components built to Helix's conventions.
//!
//! **This is the design system telling a consumer whether they extended it
//! correctly**, which is why it is a Helix verb rather than a generic linter
//! somebody has to configure into usefulness. A library built on Helix has
//! parts, hooks, tiers and reflected properties because Helix does; the rules
//! that hold Helix to its own conventions are the same rules that hold theirs.
//!
//! **What a rule is comes from `fusion-rules`, and what a component rule reads
//! is declared here.** `Rule`, `Report`, the runner that measures a set of
//! rules on a thread each, the `fix` verb, the `--only` check, the JSON
//! payload, the audit screen, the exit codes, the error format, color and the
//! walker were about eight hundred lines this crate and `fusion-cli` held by
//! copy, measured 14 Sep 2026, on the argument that a crate shared between
//! them would tie the two release trains together. It would have, inside
//! either product; `fusion-rules` is inside neither. It carries no product
//! semantics, its context is a type parameter, and this [`Context`] and these
//! [`Settings`] are the half that is Helix's: what the tiers are, where the
//! manifests sit, and what a consumer is allowed to say about their own
//! components. No product depends on the other, which is what the lockstep
//! argument asked for.
//!
//! **Where the source is comes from configuration**, because a consumer's
//! layout is not this repository's. `helix.json` names the tiers, and in this
//! repository's builds a `helix` key in `fusion.json` can; without either there
//! is nothing to read and the command says so rather than reporting that it
//! found no faults.
//!
//! **One list of tiers for every rule, which is a deliberate departure from the
//! scripts these come from.** Those disagree with each other: the reflected-
//! default rule reads two tiers and the platform-spelling rule reads four, and
//! the difference is where each was written rather than a decision anybody
//! took. A reflected property carrying a default is wrong wherever it is
//! declared. So the tiers are the consumer's component source, once, and the
//! coverage here is a superset: 85 reflected properties against the script's
//! 80, the extra five clean.

pub mod after_part;
pub mod aliases;
pub mod applied;
pub mod attribute_names;
pub mod attributes;
pub mod axes;
pub mod cancelable;
pub mod categories;
pub mod composed;
pub mod compositions;
pub mod constructed;
pub mod conventions;
pub mod coordinated;
pub mod corners;
pub mod decided;
pub mod decorator;
pub mod derived_steps;
pub mod disabled;
pub mod dispatched;
pub mod displaced;
pub mod events;
pub mod example_events;
pub mod example_specs;
pub mod example_values;
pub mod examples;
pub mod examples_paired;
pub mod exportparts;
pub mod fallbacks;
pub mod floors;
pub mod focus_ring;
pub mod glyphs;
pub mod grafted;
pub mod grammar;
pub mod grounds;
pub mod guidance;
pub mod hook_names;
pub mod hooks;
pub mod installed;
pub mod leaks;
pub mod motion;
pub mod observers;
pub mod overruled;
pub mod pairings;
pub mod parts;
pub mod platform_fidelity;
pub mod plugins;
pub mod print;
pub mod project;
pub mod properties;
pub mod reachable;
pub mod recipes;
pub mod redeclared;
pub mod reflected;
pub mod reflected_defaults;
pub mod registered;
pub mod registry;
pub mod resolved;
pub mod restated;
pub mod run;
pub mod seams;
pub mod seeds;
pub mod selectors;
pub mod separation;
pub mod shared;
pub mod slots;
pub mod snapped;
pub mod ssr;
pub mod stable;
pub mod states;
pub mod text;
pub mod tier;
pub mod token_defaults;
pub mod tokens;
pub mod vocabulary;
pub mod words;

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use fusion_rules::error::{Failure, Outcome};
use fusion_rules::walk::{crawl, walk};
pub use fusion_rules::{Finding, Measured, Report, Unwritten, Written};
use serde::Deserialize;
use serde_json::Value;

/// A component rule, which is a rule that reads this crate's [`Context`].
pub type Rule = fusion_rules::Rule<Context>;
/// How a component rule is run. See [`fusion_rules::Runner`].
pub type Runner = fusion_rules::Runner<Context>;

/// What a rule is run against.
pub struct Context {
    pub root: PathBuf,
    pub settings: Settings,
    /// Every `custom-elements.json` beside a tier or a layer, parsed once.
    manifests: OnceLock<BTreeMap<PathBuf, Value>>,
    /// The project's own components, read once for every rule that asks.
    project: OnceLock<project::Project>,
    /// The installed Helix packages' classes, read once.
    installed: OnceLock<Option<installed::Installed>>,
}

impl Context {
    pub fn new(root: PathBuf, settings: Settings) -> Self {
        Self {
            installed: OnceLock::new(),
            manifests: OnceLock::new(),
            project: OnceLock::new(),
            root,
            settings,
        }
    }

    /// The project's own components, read on the first rule that asks.
    ///
    /// **Once, for the same reason as the manifests**: six rules read the
    /// project's classes, and each reading every source file again was six
    /// walks of the tree for one answer.
    pub fn project(&self) -> &project::Project {
        self.project.get_or_init(|| project::Project::read(self))
    }

    /// The classes the installed Helix packages publish, parsed once, or
    /// `None` where none is installed.
    pub fn installed(&self) -> Option<&installed::Installed> {
        self.installed
            .get_or_init(|| installed::Installed::read(&self.root))
            .as_ref()
    }

    /// The manifest of the package whose source is `source`, if analyzed.
    ///
    /// **Parsed once and borrowed, because seven rules read it.** Each of them
    /// read and parsed every manifest for itself, which was seven parses of a
    /// file that runs to seventy thousand lines. `None` where the package has
    /// no manifest beside its source, which is what each rule answered on its
    /// own before: a package nobody has analyzed declares nothing.
    pub fn manifest(&self, source: &Path) -> Option<&Value> {
        let manifests = self.manifests.get_or_init(|| {
            let layers = self
                .settings
                .layers
                .iter()
                .map(|layer| self.root.join(&layer.source));
            let mut found = BTreeMap::new();
            for source in self.settings.roots(&self.root).into_iter().chain(layers) {
                let Some(path) = source.parent().map(|one| one.join("custom-elements.json")) else {
                    continue;
                };
                if found.contains_key(&path) {
                    continue;
                }
                let Ok(raw) = fs::read_to_string(&path) else {
                    continue;
                };
                let Ok(value) = serde_json::from_str::<Value>(&raw) else {
                    continue;
                };
                found.insert(path, value);
            }
            found
        });
        manifests.get(&source.parent()?.join("custom-elements.json"))
    }

    /// A path as a finding names it: relative to the root, with forward slashes.
    pub fn relative(&self, path: &Path) -> String {
        fusion_rules::relative(&self.root, path)
    }
}

/// What Helix is told about a workspace, from whichever file carries it.
///
/// **One field, because one field is what is read.** A `tagPrefix` belongs here
/// the moment a rule asks about element names, and not before: this repository's
/// own rule about `@cssproperty` is that a declared hook nothing reads is a
/// promise on the API page with nothing behind it, and a config key is the same
/// promise made to a consumer who has to guess whether setting it does anything.
#[derive(Debug, Deserialize)]
pub struct Settings {
    /// The file these came from, for a rule reporting against the configuration.
    ///
    /// Not read from it: set by [`Settings::read`] to whichever of the two
    /// answered, so a finding names a file the reader actually has.
    #[serde(skip)]
    pub source: String,

    /// Directories holding component source, relative to the root.
    pub tiers: Vec<String>,

    /// Where rules written outside this repository are looked for.
    ///
    /// **A directory rather than a list, and settable rather than fixed.** A
    /// rule is a file, and the default is `.helix/plugins` under the root; a
    /// consumer vendoring somebody's plugins into their own tree says where
    /// rather than laying their repository out like this one.
    #[serde(default)]
    pub plugins: Option<String>,

    /// Places a consumer writes `::part()` from outside a component.
    ///
    /// **A selector naming a part nothing publishes is dead wherever it is
    /// written**, and the rules about parts read a component's own sheet and
    /// stop, so documentation, examples and a marketing site are the places
    /// nobody looks. Relative to the root; build output is skipped.
    #[serde(default)]
    pub outside: Vec<String>,

    /// Ink-on-ground pairs a component paints on purpose that the model omits.
    ///
    /// A map rather than a list, for the reason every allowlist here is one: an
    /// exemption without a reason becomes the place things go to stop being
    /// questioned, and an entry nothing paints is reported so it gets deleted.
    #[serde(default)]
    pub accepted: BTreeMap<String, String>,

    /// Roots holding document stylesheets, which beat a component's own.
    ///
    /// A base layer and an application alike: both write rules outside every
    /// shadow root, and a rule written there wins whatever the specificity.
    #[serde(default)]
    pub documents: Vec<String>,

    /// What the theme engine emitted, which is where the measured pairs are.
    ///
    /// **Read from what the engine emits, never from its source.** A status
    /// ink's grounds are built by a loop no pattern can see, so matching the
    /// model's source leaves twenty pairs unchecked.
    #[serde(default)]
    pub oracle: Option<String>,

    /// Families whose `width` is a length rather than a policy, each with why.
    ///
    /// One axis, two value kinds. `width` asks how much room a thing takes and
    /// most answer with a policy; a table column answers with a grid track,
    /// because the question there is not which of three behaviors but exactly
    /// how wide. The value space is a continuum the registry cannot hold, so
    /// this says which families are on that side of it.
    #[serde(default)]
    pub lengths: BTreeMap<String, String>,

    /// Prefixes owned by a shared vocabulary rather than by one family.
    ///
    /// **Registered rather than inferred, so the exemption is a decision
    /// somebody made.** A hook five components read is not one family's however
    /// it was declared, and naming it after the family that happens to declare
    /// it would be the lie. The bar is a file more than one family imports;
    /// anything else is a family hook that has drifted.
    #[serde(default)]
    pub shared: Vec<String>,

    /// The vocabulary of what each family stands in for, and what is excused.
    ///
    /// **Data rather than rule.** Which native interface a family wraps, which
    /// property group comes with it, and why each omission is wanted: the rule
    /// is the argument and this file is the subject it argues about, so a
    /// consumer with their own components has their own subject.
    #[serde(default)]
    pub platform: Option<String>,

    /// The layout modes a preview frame offers an example.
    ///
    /// A name matching no rule is silent: the value reaches the frame as an
    /// attribute, nothing matches, and the example renders unstyled by any mode
    /// and looks merely wrong.
    #[serde(default)]
    pub layouts: Vec<String>,

    /// The stylesheets defining the token layer, in cascade order.
    ///
    /// Not component source, which is why it is its own key: a rule asking
    /// whether a token resolves has to read the sheets that declare it, and
    /// guessing at a directory would be reading a layout rather than a decision.
    #[serde(default)]
    pub layer: Vec<String>,

    /// The tiers that extend one another, ordered from the base outward.
    ///
    /// **`tiers` is where the source is and this is how it is stacked**, and the
    /// two answer different questions. A rule holding a reflected property to no
    /// default wants every file; a rule about what the layer above can override
    /// wants to know which layer that is, and a rule about a prefix wants a
    /// different prefix for each of them.
    ///
    /// Optional, and the rules that need it report nothing without it: a library
    /// with one layer has no layer above to disagree with.
    #[serde(default)]
    pub layers: Vec<Layer>,

    /// Families that are the page's own furniture, each with why it is.
    ///
    /// **An allowlist without reasons becomes the place things go to stop being
    /// questioned**, so this is a map rather than a list: a header bar and a
    /// development shell paint the page's color because that is what they are,
    /// and anything else claiming the exemption has to write the sentence.
    #[serde(default)]
    pub chrome: BTreeMap<String, String>,

    /// Part names doing something the registry has no word for, each with what.
    ///
    /// **This names work rather than blocking on it**, and an entry nothing
    /// renders any more is reported so it is deleted rather than kept. The
    /// registered vocabulary ships with the rule because it is Helix's; what a
    /// given library renders outside it is that library's own.
    #[serde(default)]
    pub unresolved: BTreeMap<String, String>,

    /// Families a component may render inline, each with why no seam is owed.
    ///
    /// A leaf takes a name and draws it. There is no version of "render a
    /// different one of these" that a consumer wants and their own element does
    /// not already give them, so wrapping each use would be seams nobody opens.
    #[serde(default)]
    pub leaves: BTreeMap<String, String>,

    /// Whether to refuse a rule that counted nothing. Off unless asked for.
    ///
    /// **A floor is a maintainer's rule and not a consumer's.** A library with
    /// ninety families has a corpus for every rule, so one reporting zero has
    /// stopped checking. A consumer with three components may legitimately
    /// declare no reflected property at all, and telling them a rule is broken
    /// because their library is small is the kind of false positive that gets a
    /// whole command turned off.
    #[serde(default)]
    pub floors: bool,

    /// The two derivations of the palette, and where each of them is written.
    #[serde(default)]
    pub seeds: Seeds,
}

/// Where each side of the palette is written, and what is knowingly missing.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct Seeds {
    /// Names a consumer pinned, which are emitted and are not the engine's.
    ///
    /// One intent adds a token of its own, which is the whole point of that
    /// feature: a caller may name a token and have it verified beside the rest.
    /// Left in the emitted set it reads as a name the engine invented, and this
    /// rule would go looking for it in the token layer and ask for a declaration
    /// nobody should write.
    pub pinned: Vec<String>,

    /// Seeds the stylesheet reads that the engine is not expected to emit yet,
    /// and why.
    ///
    /// Each entry is a claim that a consumer writing CSS by hand is the intended
    /// path today, which is exactly the kind of claim that should expire. The
    /// rule reports an entry nothing reads and an entry the engine has started
    /// emitting, so neither can outlive its reason quietly.
    pub planned: BTreeMap<String, String>,

    /// The stylesheets that read the seeds and declare the tokens.
    pub sheets: Vec<String>,
}

impl Settings {
    /// Reads the settings, from the product's file or from this tool's own.
    ///
    /// **Precedence is stated rather than discovered**, the way
    /// [`crate::config`] states it, because a reader debugging "why did it use
    /// that" needs an answer they can read:
    ///
    /// 1. `fusion.json`, under a `helix` key, in this repository's builds
    ///    only. A published binary neither reads nor names it, since a
    ///    consumer never installed the product the file is named for.
    /// 2. `helix.json`, for a consumer, and for this repository where the
    ///    first holds no `helix` key.
    /// 3. Neither, which is an error rather than a default: without `tiers`
    ///    every rule walks nothing and reports a clean run.
    ///
    /// **Which file it came from travels with the settings**, because four
    /// rules report findings against the configuration itself and a finding
    /// naming a file the reader does not have is worse than no finding at all.
    ///
    /// # Errors
    ///
    /// [`Failure`] when neither file is there or the one found is not this
    /// shape. **The parse error carries serde's own message**, which names the
    /// key and the line, the way [`crate::config::read`] does: the file is hand
    /// written and the reader's next action is to open it at that line.
    pub fn read(root: &Path) -> Outcome<Self> {
        const WHAT: &str = "component rules need to know where the source is";
        #[cfg(feature = "internal")]
        if let Ok(raw) = fs::read_to_string(root.join("fusion.json")) {
            let product = root.join("fusion.json");
            let held = serde_json::from_str::<Value>(&raw)
                .map_err(|error| Failure::input(WHAT, format!("{}: {error}", product.display())))?;
            if let Some(section) = held.get("helix") {
                let mut settings: Self =
                    serde_json::from_value(section.clone()).map_err(|error| {
                        Failure::input(WHAT, format!("{}: `helix`: {error}", product.display()))
                    })?;
                "fusion.json".clone_into(&mut settings.source);
                return Ok(settings);
            }
        }

        let file = root.join("helix.json");
        let raw = fs::read_to_string(&file).map_err(|_| {
            Failure::input(
                WHAT,
                format!(
                    "no configuration at {}.\n  Helix reads `helix.json`, which names the \
                     directories holding component source, without which there is nothing to \
                     read:\n\n  {{ \"tiers\": [\"src/components\"] }}",
                    root.display()
                ),
            )
        })?;
        let mut settings: Self = serde_json::from_str(&raw)
            .map_err(|error| Failure::input(WHAT, format!("{}: {error}", file.display())))?;
        "helix.json".clone_into(&mut settings.source);
        Ok(settings)
    }

    /// The tiers as absolute paths, skipping any that are not there.
    ///
    /// **Skipping is right and silence is not.** A consumer reorganizing their
    /// source leaves a stale entry behind and the rules should carry on reading
    /// the rest; a consumer whose entries are *all* stale has configured a
    /// command that reads nothing and reports every rule clean, which is
    /// indistinguishable from having no faults. `missing` is what the caller
    /// checks before running anything.
    pub fn roots(&self, root: &Path) -> Vec<PathBuf> {
        self.tiers
            .iter()
            .map(|tier| root.join(tier))
            .filter(|path| path.is_dir())
            .collect()
    }

    /// The tiers that hold what families take rather than families.
    ///
    /// **Known by what is in them, not by name or by what is missing.** Rules
    /// read this repository's `helix/core/src` by its path, which is nobody
    /// else's. Nor is it a tier no layer builds from, which is the obvious
    /// reading and a wrong one: this repository's sandbox is such a tier and is
    /// a family of its own. What marks the shared base is that it groups by
    /// kind, with `controllers` or `mixins` directly inside it.
    pub fn foundations(&self, root: &Path) -> Vec<String> {
        self.tiers
            .iter()
            .filter(|tier| {
                let at = root.join(tier);
                at.join("controllers").is_dir() || at.join("mixins").is_dir()
            })
            .cloned()
            .collect()
    }

    /// The configured tiers that are not directories, for the caller to refuse.
    pub fn missing(&self, root: &Path) -> Vec<&str> {
        self.tiers
            .iter()
            .filter(|tier| !root.join(tier).is_dir())
            .map(String::as_str)
            .collect()
    }
}

/// One layer of the stack: where its source is and how it names an element.
#[derive(Debug, Deserialize)]
pub struct Layer {
    /// The prefix on a custom element declared here, stripped to get its key.
    #[serde(default)]
    pub prefix: String,
    /// Where this layer's source is, relative to the root.
    pub source: String,
}

/// The rules a project built on Helix's base classes runs, which are the whole
/// set in a published binary.
///
/// **Each one was run on a project outside this repository** that subclasses a
/// headless element, with one mistake planted per rule, and caught it. They
/// read what any component documents and writes: its `@csspart`, `@cssstate`,
/// `@cssproperty`, `@slot` and `@property` declarations, its lifecycle, what it
/// listens for, and what it imports. Where a rule reads Helix's own two layers,
/// a project with one is read through the installed manifests instead. The
/// rest hold Helix to its own house conventions, or read its event registry,
/// and would check nothing elsewhere, which is worse than not running.
#[cfg_attr(
    all(feature = "internal", not(test)),
    expect(
        dead_code,
        reason = "read by the published build, which runs only these"
    )
)]
pub const PUBLIC: [&str; 17] = [
    "attribute-names",
    "composed",
    "constructed",
    "dispatched",
    "exportparts",
    "hooks",
    "leaks",
    "observers",
    "parts",
    "reflected",
    "reflected-defaults",
    "registered",
    "restated",
    "slots",
    "states",
    "tier",
    "words",
];

/// Every rule this build carries: all of them in this repository's builds, and
/// [`PUBLIC`] in a published binary.
pub fn all() -> Vec<Rule> {
    let rules = every();
    #[cfg(not(feature = "internal"))]
    let rules: Vec<Rule> = rules
        .into_iter()
        .filter(|rule| PUBLIC.contains(&rule.name))
        .collect();
    rules
}

/* A table rather than a function: four lines per rule, no branches, and it grows
by one entry per port. Splitting it would put half the rules somewhere else and
make the set harder to read, which is the opposite of what the lint is for. */
#[allow(clippy::too_many_lines)]
fn every() -> Vec<Rule> {
    vec![
        Rule {
            fix: None,
            name: "attribute-names",
            run: Runner::Source(attribute_names::run),
            summary: "a property mirroring a platform attribute uses the platform's spelling",
        },
        Rule {
            fix: None,
            name: "derived-steps",
            run: Runner::Source(derived_steps::run),
            summary: "a scope that moves a base step moves the steps derived from it",
        },
        Rule {
            fix: None,
            name: "example-events",
            run: Runner::Source(example_events::run),
            summary: "an example listens on an element only for events it declares",
        },
        Rule {
            fix: None,
            name: "example-specs",
            run: Runner::Source(example_specs::run),
            summary: "an example with a script is run by a spec that says what pressing it does",
        },
        Rule {
            fix: None,
            name: "focus-ring",
            run: Runner::Source(focus_ring::run),
            summary: "the focus ring is spelled one of the ways the registry names, and no other",
        },
        Rule {
            fix: None,
            name: "recipes",
            run: Runner::Source(recipes::run),
            summary: "a base-layer recipe says what the element it pairs with says, axis by axis",
        },
        Rule {
            fix: None,
            name: "redeclared",
            run: Runner::Source(redeclared::run),
            summary: "one selector is written once, or the blocks after it add rather than replace",
        },
        Rule {
            fix: None,
            name: "floors",
            run: Runner::Meta(floors::run),
            summary: "every rule counted something",
        },
        Rule {
            fix: None,
            name: "applied",
            run: Runner::Source(applied::run),
            summary: "an event only a mixin sends is declared only where that mixin is applied",
        },
        Rule {
            fix: None,
            name: "attributes",
            run: Runner::Source(attributes::run),
            summary: "a document rule selects a component only by an attribute it reflects",
        },
        Rule {
            fix: None,
            name: "aliases",
            run: Runner::Source(aliases::run),
            summary: "a family's two roots declare one list of aliases, or only one of them does",
        },
        Rule {
            fix: None,
            name: "guidance",
            run: Runner::Source(guidance::run),
            summary: "every stable family writes guidance that names real families and parts",
        },
        Rule {
            fix: None,
            name: "axes",
            run: Runner::Source(axes::run),
            summary: "every visual value a component declares is drawn from a registered axis",
        },
        Rule {
            fix: None,
            name: "cancelable",
            run: Runner::Source(cancelable::run),
            summary: "an event that can be refused says so, and one that cannot does not",
        },
        Rule {
            fix: None,
            name: "categories",
            run: Runner::Source(categories::run),
            summary: "both layers give one answer about what a family is for",
        },
        Rule {
            fix: None,
            name: "composed",
            run: Runner::Source(composed::run),
            summary: "a component renders a tag it imports, and never names one literally",
        },
        Rule {
            fix: None,
            name: "constructed",
            run: Runner::Source(constructed::run),
            summary: "no class field is initialized from the element's own DOM",
        },
        Rule {
            fix: None,
            name: "conventions",
            run: Runner::Source(conventions::run),
            summary: "a component says what it is for, and documents what it publishes",
        },
        Rule {
            fix: None,
            name: "coordinated",
            run: Runner::Source(coordinated::run),
            summary: "a member one element writes on another is internal",
        },
        Rule {
            fix: None,
            name: "corners",
            run: Runner::Source(corners::run),
            summary: "every panel that floats over the page takes the same corner",
        },
        Rule {
            fix: None,
            name: "decided",
            run: Runner::Source(decided::run),
            summary: "a cancelable event is dispatched where its answer is read",
        },
        Rule {
            fix: None,
            name: "disabled",
            run: Runner::Source(disabled::run),
            summary: "a form control reads `:host(:disabled)` rather than the attribute",
        },
        Rule {
            fix: None,
            name: "displaced",
            run: Runner::Source(displaced::run),
            summary: "a class doc block leaves a declared property's own block in place",
        },
        Rule {
            fix: None,
            name: "events",
            run: Runner::Source(events::run),
            summary: "an event a component dispatches is one it declares",
        },
        Rule {
            fix: None,
            name: "example-values",
            run: Runner::Source(example_values::run),
            summary: "every attribute an example writes is one its component has",
        },
        Rule {
            fix: None,
            name: "examples",
            run: Runner::Source(examples::run),
            summary: "every example is checked against the manifest it documents",
        },
        Rule {
            fix: None,
            name: "examples-paired",
            run: Runner::Source(examples_paired::run),
            summary: "every example is authored on both layers and in both syntaxes",
        },
        Rule {
            fix: None,
            name: "exportparts",
            run: Runner::Source(exportparts::run),
            summary: "a composed child's parts are forwarded, prefixed and reachable",
        },
        Rule {
            fix: None,
            name: "fallbacks",
            run: Runner::Source(fallbacks::run),
            summary: "a slot's fallback markup sits behind a seam a tier can move",
        },
        Rule {
            fix: None,
            name: "glyphs",
            run: Runner::Source(glyphs::run),
            summary: "no component renders the icon element for itself",
        },
        Rule {
            fix: None,
            name: "grafted",
            run: Runner::Source(grafted::run),
            summary: "a component applying `MixinField` draws at least one of its seams",
        },
        Rule {
            fix: None,
            name: "grounds",
            run: Runner::Source(grounds::run),
            summary: "a component painting the page's color can be corrected",
        },
        Rule {
            fix: None,
            name: "hook-names",
            run: Runner::Source(hook_names::run),
            summary: "a component hook spells one idea one way",
        },
        Rule {
            fix: None,
            name: "hooks",
            run: Runner::Source(hooks::run),
            summary: "a documented CSS hook is read, named after its family, and owned by one",
        },
        Rule {
            fix: None,
            name: "leaks",
            run: Runner::Source(leaks::run),
            summary: "a subscription an element takes out does not outlive the element",
        },
        Rule {
            fix: None,
            name: "motion",
            run: Runner::Source(motion::run),
            summary: "a stylesheet that moves answers `prefers-reduced-motion`",
        },
        Rule {
            fix: None,
            name: "observers",
            run: Runner::Source(observers::run),
            summary: "an observer torn down on disconnect is registered again on reconnect",
        },
        Rule {
            fix: None,
            name: "overruled",
            run: Runner::Source(overruled::run),
            summary: "a component's own CSS is not silently beaten by a document rule",
        },
        Rule {
            fix: None,
            name: "pairings",
            run: Runner::Source(pairings::run),
            summary: "every ink-on-ground pair a component paints is one the model measures",
        },
        Rule {
            fix: None,
            name: "parts",
            run: Runner::Source(parts::run),
            summary: "a documented part is rendered, and a rendered part is documented",
        },
        Rule {
            fix: None,
            name: "states",
            run: Runner::Source(states::run),
            summary: "a recorded custom state is documented, and a documented one is recorded",
        },
        Rule {
            fix: None,
            name: "platform-fidelity",
            run: Runner::Source(platform_fidelity::run),
            summary: "a component standing in for a native element mirrors what it has",
        },
        Rule {
            fix: None,
            name: "print",
            run: Runner::Source(print::run),
            summary: "every family with a stylesheet says what it does on paper",
        },
        Rule {
            fix: Some(Box::new(properties::fix)),
            name: "properties",
            run: Runner::Source(properties::run),
            summary: "a component declares its reactive properties in one order",
        },
        Rule {
            fix: None,
            name: "reachable",
            run: Runner::Source(reachable::run),
            summary: "every attribute a stylesheet selects on a host or a slotted element reflects",
        },
        Rule {
            fix: None,
            name: "reflected",
            run: Runner::Source(reflected::run),
            summary: "no reflected property carries a default",
        },
        Rule {
            fix: None,
            name: "reflected-defaults",
            run: Runner::Source(reflected_defaults::run),
            summary: "a reflected property is silent until something sets it",
        },
        Rule {
            fix: None,
            name: "registered",
            run: Runner::Source(registered::run),
            summary: "a component built on a headless one registers everything it renders, under its own prefix",
        },
        Rule {
            fix: None,
            name: "dispatched",
            run: Runner::Source(dispatched::run),
            summary: "an event a component dispatches by name is one it documents",
        },
        Rule {
            fix: None,
            name: "registry",
            run: Runner::Source(registry::run),
            summary: "every prose copy of the axis registry says what the registry says",
        },
        Rule {
            fix: None,
            name: "resolved",
            run: Runner::Source(resolved::run),
            summary: "an attribute's values are in its type, not behind a name",
        },
        Rule {
            fix: None,
            name: "restated",
            run: Runner::Source(restated::run),
            summary: "a part, a slot and an event are each declared once in the file that owns them",
        },
        Rule {
            fix: None,
            name: "seams",
            run: Runner::Source(seams::run),
            summary: "a base component renders another family behind an overridable method",
        },
        Rule {
            fix: None,
            name: "seeds",
            run: Runner::Source(seeds::run),
            summary: "every name the theme engine emits is one the stylesheet reads",
        },
        Rule {
            fix: None,
            name: "selectors",
            run: Runner::Source(selectors::run),
            summary: "every selector a component writes matches something it renders",
        },
        Rule {
            fix: None,
            name: "separation",
            run: Runner::Source(separation::run),
            summary: "a surface hooks both its edge and its lift",
        },
        Rule {
            fix: None,
            name: "shared",
            run: Runner::Source(shared::run),
            summary: "a module under `shared/` is composed by more than one family, and no family composes another's",
        },
        Rule {
            fix: None,
            name: "slots",
            run: Runner::Source(slots::run),
            summary: "every slot a component documents is one its family renders",
        },
        Rule {
            fix: None,
            name: "snapped",
            run: Runner::Source(snapped::run),
            summary: "a scroller that snaps to an edge keeps the room it padded",
        },
        Rule {
            fix: None,
            name: "ssr",
            run: Runner::Source(ssr::run),
            summary: "a server-rendered assertion is made against what rendered, not the document",
        },
        Rule {
            fix: None,
            name: "stable",
            run: Runner::Source(stable::run),
            summary: "`@status stable` means what stable has to mean",
        },
        Rule {
            fix: None,
            name: "tier",
            run: Runner::Source(tier::run),
            summary: "a component that renders a child renders one from its own layer",
        },
        Rule {
            fix: None,
            name: "token-defaults",
            run: Runner::Source(token_defaults::run),
            summary: "a token a component reads resolves on a page matching no state",
        },
        Rule {
            fix: None,
            name: "tokens",
            run: Runner::Source(tokens::run),
            summary: "no raw value where a token belongs, and none reached for or dangling",
        },
        Rule {
            fix: None,
            name: "vocabulary",
            run: Runner::Source(vocabulary::run),
            summary: "one spelling for each role a part name or a slot name can play",
        },
        Rule {
            fix: None,
            name: "words",
            run: Runner::Source(words::run),
            summary: "every built-in English default is a word property a page can translate",
        },
    ]
}

/// Every file under `directory` a rule about authored text could read.
///
/// Build output is skipped: it is a copy of a source this already reads, so
/// including it reports every finding twice and names the copy. The sandbox
/// frame's stylesheet is the style layers concatenated, so `public` holds the
/// primitives by construction and reading it would report the library against
/// itself.
pub fn walk_outside(directory: &Path, found: &mut Vec<PathBuf>) {
    crawl(
        directory,
        &|path| {
            let readable = matches!(
                path.extension()
                    .map(|one| one.to_string_lossy().to_string())
                    .as_deref(),
                Some("css" | "md" | "mdx" | "ts" | "tsx")
            );
            readable && !name_of(path).ends_with(".css.ts")
        },
        found,
    );
}

/// The file's own name, for a predicate about how it is spelled.
fn name_of(path: &Path) -> String {
    path.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

/// Every spec under `directory` whose name ends with `suffix`.
///
/// **The one walker that wants what `sources` throws away.** A rule about the
/// components reads what declares them; a rule about whether they are proven
/// reads what asserts about them, and the two sets do not overlap.
pub fn specs(directory: &Path, suffix: &'static str, found: &mut Vec<PathBuf>) {
    walk(directory, &|path| name_of(path).ends_with(suffix), found);
}

/// Every stylesheet under `directory`.
pub fn stylesheets(directory: &Path, found: &mut Vec<PathBuf>) {
    walk(
        directory,
        &|path| {
            path.extension()
                .is_some_and(|one| one.eq_ignore_ascii_case("css"))
        },
        found,
    );
}

/// The family a file belongs to, which is its first segment under the tier.
///
/// **A family is a directory and not a naming convention**, which is what lets
/// a rule pair a styled stylesheet with the headless property it selects on
/// without either naming the other.
pub fn family<'a>(file: &'a Path, tier: &Path) -> Option<&'a str> {
    file.strip_prefix(tier)
        .ok()?
        .components()
        .next()?
        .as_os_str()
        .to_str()
}

/// Every component source file under `directory`, specs and generated
/// stylesheets excluded.
///
/// A `.spec.ts` asserts about components rather than declaring one, and a
/// `.css.ts` is emitted from a stylesheet. Reading either would report faults in
/// files nobody wrote by hand.
pub fn sources(directory: &Path, found: &mut Vec<PathBuf>) {
    walk(
        directory,
        &|path| {
            let name = name_of(path);
            path.extension()
                .is_some_and(|one| one.eq_ignore_ascii_case("ts"))
                && !name.contains(".spec.")
                && !name.ends_with(".css.ts")
        },
        found,
    );
}

#[cfg(test)]
mod public {
    use super::{every, PUBLIC};

    /// A public name that names no rule would leave a published binary
    /// running less than it says, with nothing reporting it.
    #[test]
    fn every_public_rule_is_a_rule() {
        let names: Vec<&str> = every().iter().map(|rule| rule.name).collect();
        for name in PUBLIC {
            assert!(names.contains(&name), "{name} is in PUBLIC and is no rule");
        }
    }
}
