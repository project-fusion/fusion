//! The contract, asserted.
//!
//! **These test the interface rather than the derivation**, which
//! `fusion-helix-theme`'s own suite covers against the TypeScript. What is here is
//! everything a caller depends on and no library test can see: which stream each
//! thing lands on, what the process exits with, and whether `--json` is really
//! parseable rather than merely present.
//!
//! Run against the built binary rather than by calling into the modules, because
//! the two questions this file asks, exit code and stream, are properties of a
//! process and have no answer inside one.

use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};

/// The binary under test.
///
/// Cargo builds integration tests into `target/<profile>/deps`, so the binary is
/// two levels up. Derived from the test's own path rather than assuming `debug`,
/// which is wrong the moment anyone runs `cargo test --release`.
fn binary() -> PathBuf {
    let mut path = std::env::current_exe().expect("a test knows where it is");
    path.pop();
    if path.ends_with("deps") {
        path.pop();
    }
    path.join("helix")
}

fn run(directory: &Path, args: &[&str]) -> Output {
    colored(directory, args, false)
}

/// **The same command with color forced on**, which is the only way one class of
/// bug is visible. See [`the_matrix_stays_aligned_when_it_is_coloured`].
fn colored(directory: &Path, args: &[&str], paint: bool) -> Output {
    let mut command = Command::new(binary());
    command.args(args).current_dir(directory);
    if paint {
        command.env_remove("NO_COLOR");
        /* The binary decides on `stdout().is_terminal()`, which is false for a
        pipe, so the flag is what forces the branch. There is no `--color`, so the
        test asks for the absence of the thing that turns it off and supplies the
        rest through the environment the process actually reads. */
        command.env("HELIX_FORCE_COLOR", "1");
    } else {
        command.env("NO_COLOR", "1");
    }
    command.output().expect("the binary runs")
}

fn out(output: &Output) -> String {
    String::from_utf8_lossy(&output.stdout).into_owned()
}

fn err(output: &Output) -> String {
    String::from_utf8_lossy(&output.stderr).into_owned()
}

fn code(output: &Output) -> i32 {
    output.status.code().expect("the process exited normally")
}

/// A directory holding one intent as the `theme` of its `helix.json`, cleaned
/// up when it drops.
struct Sandbox(PathBuf);

impl Sandbox {
    fn new(name: &str, intent: Option<&str>) -> Self {
        let path = std::env::temp_dir().join(format!("fusion-helix-cli-{name}"));
        let _ = std::fs::remove_dir_all(&path);
        std::fs::create_dir_all(&path).expect("a temp directory");
        /* A `.git` marker, so discovery stops here rather than walking out of the
        temp directory and finding whatever is above it. That is the search's own
        rule and the test would be at the mercy of the host machine without it. */
        std::fs::write(path.join(".git"), "").expect("a root marker");
        if let Some(intent) = intent {
            std::fs::write(path.join("helix.json"), configuration(intent)).expect("an intent");
        }
        Self(path)
    }
}

/// `helix.json` holding `intent` as its `theme`.
fn configuration(intent: &str) -> String {
    format!("{{ \"theme\": {intent} }}\n")
}

/// The `theme` of the `helix.json` in `directory`.
fn theme_of(directory: &Path) -> serde_json::Value {
    let text = std::fs::read_to_string(directory.join("helix.json")).expect("init wrote the file");
    serde_json::from_str::<serde_json::Value>(&text).expect("the file is JSON")["theme"].clone()
}

impl Drop for Sandbox {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

const CLEAN: &str = r##"{ "brand": "#3b82f6" }"##;
/// A pinned ink that cannot be read on any surface: the shortest way to a theme
/// that derives successfully and fails its own contract, which is the state the
/// exit codes are there to tell apart from a broken input.
const FAILING: &str = r##"{ "brand": "#3b82f6", "tokens": { "color-foreground": "#eeeeee" } }"##;

#[test]
fn a_clean_theme_checks_quietly() {
    let sandbox = Sandbox::new("clean", Some(CLEAN));
    let output = run(&sandbox.0, &["theme", "check"]);
    assert_eq!(code(&output), 0);
    /* **Nothing on either stream**, which is the whole of what `check` is for: a
    green pipeline stays quiet, so the job with output in it is the one to read. */
    assert_eq!(out(&output), "", "check wrote to stdout on a clean theme");
    assert_eq!(err(&output), "", "check wrote to stderr on a clean theme");
}

/// **No brand is a theme, and it is ink.** `init` writes an empty intent, and
/// `build` derives it in both modes as one block of `light-dark()` pairs, with no
/// brand seed for the stylesheet to read a brand ramp from.
#[test]
fn an_intent_with_no_brand_builds_ink_in_both_modes() {
    let sandbox = Sandbox::new("ink", None);
    let init = run(&sandbox.0, &["theme", "init"]);
    assert_eq!(code(&init), 0, "{}", err(&init));
    assert_eq!(theme_of(&sandbox.0), serde_json::json!({}));

    let build = run(&sandbox.0, &["theme", "build"]);
    assert_eq!(code(&build), 0, "{}", err(&build));
    let css = out(&build);
    assert!(
        css.contains("--helix-color-primary: light-dark(#181818, #e1e1e1);"),
        "{css}"
    );
    assert!(
        css.contains("--helix-color-foreground-on-primary: light-dark(#ffffff, #000000);"),
        "{css}"
    );
    assert!(!css.contains("--helix-seed-brand"), "{css}");
}

/// **A brand for each mode is the brand each mode takes**, read from the file
/// as `{ "light": ..., "dark": ... }`. Both colors already read where they are
/// given, so each mode's primary is its brand as written.
#[test]
fn a_brand_for_each_mode_builds_each_mode_from_its_own() {
    let sandbox = Sandbox::new(
        "two-brands",
        Some(r##"{ "brand": { "light": "#1e3a8a", "dark": "#7dd3fc" } }"##),
    );
    let build = run(&sandbox.0, &["theme", "build"]);
    assert_eq!(code(&build), 0, "{}", err(&build));
    let css = out(&build);
    assert!(
        css.contains("--helix-color-primary: light-dark(#1e3a8a, #7dd3fc);"),
        "{css}"
    );
}

/// A `scheme` in the intent is that one mode, and no pairs.
#[test]
fn a_scheme_in_the_intent_builds_that_mode_alone() {
    let sandbox = Sandbox::new(
        "one-mode",
        Some(r##"{ "brand": "#3b82f6", "scheme": "dark" }"##),
    );
    let build = run(&sandbox.0, &["theme", "build"]);
    assert_eq!(code(&build), 0, "{}", err(&build));
    assert!(!out(&build).contains("light-dark("), "{}", out(&build));
}

#[test]
fn a_failing_theme_exits_one_and_says_why() {
    let sandbox = Sandbox::new("failing", Some(FAILING));
    let output = run(&sandbox.0, &["theme", "check"]);
    assert_eq!(code(&output), 1, "a measured failure is 1");
    assert!(
        err(&output).contains("below target"),
        "check said nothing useful: {}",
        err(&output)
    );
}

/// **The line the whole exit-code table exists to draw.** A missing file and a
/// failing contrast are both "it did not work" to a shell and are entirely
/// different to a person: 3 means the tool never got far enough to have an
/// answer, 1 means it ran and the answer was no. A CI job that treats them alike
/// reports a typo in a path as a contrast violation.
#[test]
fn a_missing_intent_is_not_a_violation() {
    let sandbox = Sandbox::new("missing", None);
    let output = run(&sandbox.0, &["theme", "check"]);
    assert_eq!(code(&output), 3);
    assert!(err(&output).contains("helix.json"), "{}", err(&output));
    assert!(
        err(&output).contains("helix theme init"),
        "no hint at the command that fixes it"
    );
}

#[test]
fn an_unparseable_intent_names_the_key_and_the_line() {
    let sandbox = Sandbox::new(
        "typo",
        Some(r##"{ "brand": "#3b82f6", "contrastTraget": 7 }"##),
    );
    let output = run(&sandbox.0, &["theme", "check"]);
    assert_eq!(code(&output), 3);
    /* **The typo is refused rather than ignored**, which is the departure from
    `JSON.parse` into a structural type. Accepted and dropped, this file is a
    theme that quietly ships at AA when its author asked for AAA. */
    assert!(
        err(&output).contains("contrastTraget"),
        "the message does not name the offending key: {}",
        err(&output)
    );
}

#[test]
fn every_verb_has_a_json_form_and_it_parses() {
    let sandbox = Sandbox::new("json", Some(CLEAN));
    for args in [
        vec!["theme", "audit", "--json"],
        vec!["theme", "build", "--json"],
    ] {
        let output = run(&sandbox.0, &args);
        assert_eq!(code(&output), 0, "{args:?}");
        serde_json::from_str::<serde_json::Value>(&out(&output))
            .unwrap_or_else(|failure| panic!("{args:?} emitted unparseable JSON: {failure}"));
    }
}

/// **An error is never on stdout, in either mode.** A caller piping `--json` into
/// another program gets a clean stream or an empty one, never a document they
/// have to inspect to find out whether it is an answer or an apology.
#[test]
fn errors_stay_off_stdout() {
    let sandbox = Sandbox::new("streams", Some(FAILING));
    for args in [
        vec!["theme", "build"],
        vec!["theme", "build", "--json"],
        vec!["theme", "check", "--json"],
    ] {
        let output = run(&sandbox.0, &args);
        let stdout = out(&output);
        assert!(
            stdout.is_empty() || serde_json::from_str::<serde_json::Value>(&stdout).is_ok(),
            "{args:?} put something on stdout that is neither empty nor JSON: {stdout}"
        );
    }
}

#[test]
fn build_refuses_a_failing_theme_and_force_overrides_it() {
    let sandbox = Sandbox::new("force", Some(FAILING));
    let refused = run(&sandbox.0, &["theme", "build"]);
    assert_eq!(code(&refused), 1);
    assert_eq!(
        out(&refused),
        "",
        "a refused build still wrote CSS to stdout"
    );

    let forced = run(&sandbox.0, &["theme", "build", "--force"]);
    assert_eq!(code(&forced), 0);
    assert!(out(&forced).starts_with(":root {"), "{}", out(&forced));
}

/// A namespace that is not a token prefix is an input error, and `--force` does
/// not write it: `--my` would emit `----my-color-background`.
#[test]
fn build_refuses_a_namespace_that_is_not_a_token_prefix() {
    let sandbox = Sandbox::new("namespace", Some(r#"{ "namespace": "--my" }"#));
    for args in [&["theme", "build"][..], &["theme", "build", "--force"]] {
        let refused = run(&sandbox.0, args);
        assert_eq!(code(&refused), 3, "{args:?}: {}", err(&refused));
        assert_eq!(out(&refused), "", "{args:?} still wrote CSS to stdout");
        assert!(
            err(&refused).contains("namespace is not a token prefix")
                && err(&refused).contains(r#"received "--my""#),
            "{args:?}: {}",
            err(&refused)
        );
    }
}

/// The artifact goes to stdout and everything else goes to stderr, so
/// `helix theme build > theme.css` is a complete stylesheet and not a stylesheet
/// with a progress note in it.
#[test]
fn the_artifact_is_the_only_thing_on_stdout() {
    let sandbox = Sandbox::new("artifact", Some(CLEAN));
    let output = run(&sandbox.0, &["theme", "build"]);
    assert_eq!(code(&output), 0);
    let css = out(&output);
    assert!(css.starts_with(":root {"), "{css}");
    assert!(css.trim_end().ends_with('}'), "{css}");
    assert!(
        !css.contains("helix:"),
        "a note leaked into the artifact: {css}"
    );
}

/// **The module a phone reads is the stylesheet's colors**, each mode's under
/// its own key, so a phone without the engine draws what the web draws.
#[test]
fn the_native_format_writes_each_mode_s_colors_as_the_stylesheet_does() {
    let sandbox = Sandbox::new("native", Some(r##"{ "brand": "#3451b2" }"##));
    let css = out(&run(&sandbox.0, &["theme", "build"]));
    let output = run(&sandbox.0, &["theme", "build", "--format", "native"]);
    assert_eq!(code(&output), 0, "{}", err(&output));
    let module = out(&output);
    assert!(module.contains("export const theme = {"), "{module}");
    let (dark, light) = module
        .split_once("  light: {")
        .expect("a light block after the dark one");
    assert!(dark.contains("  dark: {"), "{module}");
    /* Each color the stylesheet writes as a pair is the light half under
    `light` and the dark half under `dark`. */
    let mut pairs = 0;
    for line in css.lines() {
        let Some((name, rest)) = line.trim().split_once(": light-dark(") else {
            continue;
        };
        let Some(name) = name
            .strip_prefix("--helix-")
            .filter(|name| name.starts_with("color-"))
        else {
            continue;
        };
        let (bright, dim) = rest
            .trim_end_matches(");")
            .split_once(", ")
            .expect("a pair");
        assert!(
            light.contains(&format!("'{name}': '{bright}',")),
            "{name} in light"
        );
        assert!(
            dark.contains(&format!("'{name}': '{dim}',")),
            "{name} in dark"
        );
        pairs += 1;
    }
    assert!(pairs > 20, "only {pairs} pairs compared");
}

/// **A check passes on the file a build wrote, and fails once the intent
/// moves**, and writes nothing either way.
#[test]
fn a_check_fails_when_the_written_theme_is_behind_its_intent() {
    let sandbox = Sandbox::new("build-check", Some(CLEAN));
    for format in ["css", "native"] {
        let missing = run(
            &sandbox.0,
            &[
                "theme",
                "build",
                "--check",
                "--format",
                format,
                "--out",
                "theme.out",
            ],
        );
        assert_eq!(code(&missing), 1, "{format}: {}", err(&missing));
        assert!(
            !sandbox.0.join("theme.out").exists(),
            "{format}: a check wrote"
        );

        let built = run(
            &sandbox.0,
            &["theme", "build", "--format", format, "--out", "theme.out"],
        );
        assert_eq!(code(&built), 0, "{format}: {}", err(&built));
        let checked = run(
            &sandbox.0,
            &[
                "theme",
                "build",
                "--check",
                "--format",
                format,
                "--out",
                "theme.out",
            ],
        );
        assert_eq!(code(&checked), 0, "{format}: {}", err(&checked));
        assert_eq!(out(&checked), "", "{format}: a passing check printed");
        assert_eq!(err(&checked), "", "{format}: a passing check printed");

        std::fs::write(
            sandbox.0.join("helix.json"),
            configuration(r##"{ "brand": "#c1272d" }"##),
        )
        .expect("a new intent");
        let stale = run(
            &sandbox.0,
            &[
                "theme",
                "build",
                "--check",
                "--format",
                format,
                "--out",
                "theme.out",
            ],
        );
        assert_eq!(code(&stale), 1, "{format}");
        assert_eq!(
            out(&stale),
            "",
            "{format}: a failing check printed to stdout"
        );
        assert!(
            err(&stale).contains("out of date"),
            "{format}: {}",
            err(&stale)
        );

        std::fs::write(sandbox.0.join("helix.json"), configuration(CLEAN)).expect("the intent");
        std::fs::remove_file(sandbox.0.join("theme.out")).expect("the file");
    }
    let unaimed = run(&sandbox.0, &["theme", "build", "--check"]);
    assert_eq!(
        code(&unaimed),
        2,
        "a check with nothing to read is a usage error"
    );
}

#[test]
fn init_writes_a_file_the_next_command_can_read() {
    let sandbox = Sandbox::new("init", None);
    let written = run(&sandbox.0, &["theme", "init"]);
    assert_eq!(code(&written), 0);

    /* **The point of this test, and it caught the bug it was written after.**
    The first starter file carried a `$schema` line pointing at a URL nothing
    publishes, and the intent reader refuses unknown keys, so the tool's own
    output was rejected by the tool on the very next command. Any two commands
    that hand a file between them need one test that runs both. */
    let checked = run(&sandbox.0, &["theme", "check"]);
    assert_eq!(
        code(&checked),
        0,
        "the file `init` wrote does not check: {}",
        err(&checked)
    );
}

#[test]
fn init_refuses_to_overwrite_without_force() {
    let sandbox = Sandbox::new("overwrite", Some(CLEAN));
    let refused = run(&sandbox.0, &["theme", "init", "--brand", "#c1272d"]);
    assert_eq!(code(&refused), 3);
    assert_eq!(
        std::fs::read_to_string(sandbox.0.join("helix.json")).expect("still there"),
        configuration(CLEAN),
        "the intent was overwritten anyway"
    );

    let forced = run(
        &sandbox.0,
        &["theme", "init", "--brand", "#c1272d", "--force"],
    );
    assert_eq!(code(&forced), 0);
    assert_eq!(theme_of(&sandbox.0)["brand"], "#c1272d");
}

/// **`init` writes the theme and keeps the rest of the file.** `helix.json`
/// holds every section, so a theme written into it leaves the component
/// settings as they were.
#[test]
fn init_keeps_the_other_sections_of_the_file() {
    let sandbox = Sandbox::new("init-sections", None);
    std::fs::write(
        sandbox.0.join("helix.json"),
        r#"{ "components": { "tiers": ["src"] } }"#,
    )
    .expect("a configuration");
    let written = run(&sandbox.0, &["theme", "init", "--brand", "#c1272d"]);
    assert_eq!(code(&written), 0, "{}", err(&written));
    let text = std::fs::read_to_string(sandbox.0.join("helix.json")).expect("the file");
    let held: serde_json::Value = serde_json::from_str(&text).expect("JSON");
    assert_eq!(held["components"]["tiers"][0], "src");
    assert_eq!(held["theme"]["brand"], "#c1272d");
}

/// **A theme file named by `helix.json` is read**, relative to it, which is
/// how a theme file handed out on its own stays a file of its own.
#[test]
fn a_theme_named_by_its_path_is_read_from_that_file() {
    let sandbox = Sandbox::new("theme-path", None);
    std::fs::create_dir_all(sandbox.0.join("design")).expect("a folder");
    std::fs::write(sandbox.0.join("design/brand.json"), FAILING).expect("a theme file");
    std::fs::write(
        sandbox.0.join("helix.json"),
        r#"{ "theme": "design/brand.json" }"#,
    )
    .expect("a configuration");
    let output = run(&sandbox.0, &["theme", "check"]);
    assert_eq!(
        code(&output),
        1,
        "the file's failing pair: {}",
        err(&output)
    );
}

/// **`helix.theme.json` is read for one more release**, with a notice on
/// stderr that says where its intent moves.
#[test]
fn a_theme_file_of_the_old_name_is_read_with_a_notice() {
    let sandbox = Sandbox::new("legacy", None);
    std::fs::write(sandbox.0.join("helix.theme.json"), CLEAN).expect("an intent");
    let output = run(&sandbox.0, &["theme", "build"]);
    assert_eq!(code(&output), 0, "{}", err(&output));
    assert!(out(&output).starts_with(":root {"), "{}", out(&output));
    assert!(
        err(&output).contains("read for one more release"),
        "{}",
        err(&output)
    );
}

/// **The `helix` key of `fusion.json` is read before `helix.json`**, in the
/// same directory, and `init` does not write a theme nothing would read.
#[test]
fn the_helix_key_of_fusion_json_is_read_first() {
    let sandbox = Sandbox::new("product", Some(CLEAN));
    std::fs::write(
        sandbox.0.join("fusion.json"),
        format!(r#"{{ "helix": {} }}"#, configuration(FAILING).trim()),
    )
    .expect("the product's file");
    let output = run(&sandbox.0, &["theme", "check"]);
    assert_eq!(
        code(&output),
        1,
        "fusion.json's failing theme: {}",
        err(&output)
    );
    let refused = run(&sandbox.0, &["theme", "init", "--force"]);
    assert_eq!(code(&refused), 3);
    assert!(err(&refused).contains("fusion.json"), "{}", err(&refused));
}

/// A bare noun prints help and exits 2, rather than guessing at a verb.
#[test]
fn an_incomplete_command_is_a_usage_error() {
    let sandbox = Sandbox::new("usage", Some(CLEAN));
    for args in [vec![], vec!["theme"], vec!["theme", "frobnicate"]] {
        let output = run(&sandbox.0, &args);
        assert_eq!(code(&output), 2, "{args:?} did not exit 2");
    }
}

/// **Under `--json`, a usage error is the object every other error is**, on
/// stderr with code 2, and the verbs that would have parsed are `choices`.
#[test]
fn a_usage_error_under_json_is_a_json_error_with_the_choices() {
    let sandbox = Sandbox::new("usage-json", Some(CLEAN));
    let commands = vec![
        "mcp",
        "api",
        "component",
        "diagnostics",
        "manifest",
        "new",
        "scan",
        "shared",
        "system",
        "theme",
        "visual",
    ];
    for (args, choices) in [
        (vec!["--json", "frobnicate"], commands),
        (
            vec!["--json", "theme"],
            vec!["init", "build", "audit", "check"],
        ),
        (
            vec!["--json", "theme", "biuld"],
            vec!["init", "build", "audit", "check"],
        ),
    ] {
        let output = run(&sandbox.0, &args);
        assert_eq!(code(&output), 2, "{args:?} did not exit 2");
        assert_eq!(out(&output), "", "an error reached stdout");
        let object: serde_json::Value =
            serde_json::from_str(&err(&output)).expect("the error on stderr is JSON");
        assert_eq!(object["code"], 2);
        assert_eq!(
            object["error"]["choices"],
            serde_json::json!(choices),
            "{args:?}"
        );
    }
    /* Help is an answer, so it prints as help in both modes. */
    let help = run(&sandbox.0, &["--json", "--help"]);
    assert_eq!(code(&help), 0);
    assert!(out(&help).contains("Usage"));
}

/// **A closed pipe ends the output and leaves the verdict alone.** The reader
/// that closed it has what it asked for, so nothing panics, and a failing
/// check still exits 1.
#[test]
fn a_closed_pipe_is_not_a_panic_and_the_exit_code_stands() {
    let sandbox = Sandbox::new("pipe", Some(FAILING));
    let mut child = Command::new(binary())
        .args(["--json", "theme", "audit"])
        .current_dir(&sandbox.0)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("helix starts");
    /* Closed before a byte is read, which is `| head -c 0`. */
    drop(child.stdout.take());
    let output = child.wait_with_output().expect("helix exits");
    assert_eq!(code(&output), 1, "{}", err(&output));
    assert!(!err(&output).contains("panicked"), "{}", err(&output));
}

/// A brand the engine cannot read is refused before the file is written.
#[test]
fn init_refuses_a_brand_it_cannot_read() {
    let sandbox = Sandbox::new("init-brand", None);
    let refused = run(&sandbox.0, &["theme", "init", "--brand", "red"]);
    assert_eq!(code(&refused), 3);
    assert!(err(&refused).contains("red"), "{}", err(&refused));
    assert!(
        !sandbox.0.join("helix.json").exists(),
        "the file was written anyway"
    );
}

/* `--version`, which is the interface a release is checked against.

**It is read from the package beside the binary and not compiled in**, which is
what lets one build serve every release that changes no Rust: the same five
platform binaries, two of them macOS, were rebuilt for each number otherwise.
`binaries.yml` proves the first of these on a runner and `publish.mjs` refuses a
platform package whose binary disagrees with its manifest. */

/// A copy of the binary in a directory of its own, with `manifest` beside it
/// where there is one, which is the shape npm installs.
fn installed(name: &str, manifest: Option<&str>) -> PathBuf {
    let at = std::env::temp_dir().join(format!("helix-version-{name}"));
    let _ = std::fs::remove_dir_all(&at);
    std::fs::create_dir_all(&at).expect("a scratch directory");
    let binary = at.join(if cfg!(windows) { "helix.exe" } else { "helix" });
    std::fs::copy(self::binary(), &binary).expect("a copy of the binary");
    if let Some(manifest) = manifest {
        std::fs::write(at.join("package.json"), manifest).expect("a manifest");
    }
    binary
}

/* **A binary this test just wrote can be refused as busy, and it is not this
binary's fault.** `installed` copies the executable, and cargo runs the tests in
this file on threads of one process: another thread forking between the copy's
`open` and its `close` gives the child a write handle to the file, and Linux
refuses to execute a file anybody holds open for writing. The copy has long
returned by then, so there is nothing here to wait on. Measured 16 Sep 2026 on a
runner, where `--version` came back `ExecutableFileBusy` with the assertion it
was making unrelated to the fault.

Retried rather than serialized, because the fork that holds the handle belongs
to a thread this test cannot see, and the window closes as soon as that child
execs. Three tries at 50ms, and the error is still returned if it outlasts them,
since a binary that is busy for 150ms is saying something else. */
fn asked(binary: &Path, args: &[&str]) -> Output {
    let mut attempt = 0;
    loop {
        let mut command = Command::new(binary);
        command.args(args).env("NO_COLOR", "1");
        match command.output() {
            Ok(output) => break output,
            Err(error) if error.kind() == std::io::ErrorKind::ExecutableFileBusy && attempt < 3 => {
                attempt += 1;
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
            Err(error) => panic!("the binary runs: {error:?}"),
        }
    }
}

/// What `--version` prints, through [`asked`].
fn said(binary: &Path) -> String {
    out(&asked(binary, &["--version"])).trim().to_owned()
}

#[test]
fn the_version_is_the_one_the_package_beside_it_carries() {
    let platform = installed(
        "platform",
        Some(r#"{ "name": "@fusion.dev/helix-cli-darwin-arm64", "version": "9.9.9-proof" }"#),
    );
    assert_eq!(said(&platform), "helix 9.9.9-proof");

    /* The wrapper's own manifest answers too, since which of the two sits beside
    the binary is the package manager's business and not this binary's. */
    let wrapper = installed(
        "wrapper",
        Some(r#"{ "name": "@fusion.dev/helix-cli", "version": "1.2.3" }"#),
    );
    assert_eq!(said(&wrapper), "helix 1.2.3");
}

/// **It says the compiled value rather than guessing**, which is the honest
/// answer for a binary run out of `target/` in this checkout and for one whose
/// neighbor is somebody else's manifest or is not a manifest at all.
#[test]
fn a_binary_with_nothing_to_read_reports_what_it_was_compiled_at() {
    let compiled = format!("helix {}", env!("CARGO_PKG_VERSION"));
    for (name, manifest) in [
        ("none", None),
        (
            "stranger",
            Some(r#"{ "name": "helix", "version": "4.5.6" }"#),
        ),
        ("unparseable", Some("not json")),
        (
            "empty",
            Some(r#"{ "name": "@fusion.dev/helix-cli", "version": "" }"#),
        ),
    ] {
        assert_eq!(said(&installed(name, manifest)), compiled, "{name}");
    }
}

/// `--version --json` names the package, which is how the npm shim tells this
/// command line from another program called `helix` on `PATH`, such as the
/// Helix text editor. `--version` alone stays the line a release checks.
#[test]
fn the_version_as_json_names_the_package() {
    let platform = installed(
        "json",
        Some(r#"{ "name": "@fusion.dev/helix-cli-linux-x64", "version": "9.9.9-proof" }"#),
    );
    for question in [
        ["--version", "--json"],
        ["--json", "--version"],
        ["-V", "--json"],
    ] {
        let output = asked(&platform, &question);
        assert_eq!(code(&output), 0, "{question:?}");
        let said: serde_json::Value =
            serde_json::from_str(out(&output).trim()).expect("one JSON object");
        assert_eq!(
            said,
            serde_json::json!({
                "name": "helix",
                "package": "@fusion.dev/helix-cli",
                "version": "9.9.9-proof",
            }),
            "{question:?}"
        );
    }
    assert_eq!(said(&platform), "helix 9.9.9-proof");
}

/// Discovery walks up, which is what lets a command run from anywhere in a tree.
#[test]
fn the_intent_is_found_from_a_subdirectory() {
    let sandbox = Sandbox::new("nested", Some(CLEAN));
    let deep = sandbox.0.join("packages").join("site");
    std::fs::create_dir_all(&deep).expect("a nested directory");
    let output = run(&deep, &["theme", "check"]);
    assert_eq!(code(&output), 0, "{}", err(&output));
}

/// **Explicit beats discovered**, which is the first rung of the precedence
/// table and the one a reader relies on to override a repository's own theme.
#[test]
fn an_explicit_path_wins_over_the_search() {
    let sandbox = Sandbox::new("precedence", Some(CLEAN));
    let other = sandbox.0.join("other.json");
    std::fs::write(&other, FAILING).expect("a second intent");

    let discovered = run(&sandbox.0, &["theme", "check"]);
    assert_eq!(code(&discovered), 0, "the clean one was not found");

    let explicit = run(&sandbox.0, &["theme", "check", "other.json"]);
    assert_eq!(code(&explicit), 1, "the explicit path was ignored");
}

/// **A colored column is padded before it is colored, never after.**
///
/// A terminal counts an escape sequence as characters, so a width format applied
/// to an already-colored one-character glyph sees a string of twelve and adds
/// nothing, while the same format on an uncoloured one adds a space. The matrix
/// was straight with `NO_COLOR` set and ragged by exactly one character without
/// it, which is a bug that survives every run in CI: CI is not a terminal.
///
/// Asserted on the visible text with the escapes stripped, which is what a reader
/// sees and what the format is for.
#[test]
fn the_matrix_stays_aligned_when_it_is_coloured() {
    let sandbox = Sandbox::new("aligned", Some(FAILING));
    let output = colored(&sandbox.0, &["theme", "audit"], true);
    assert_eq!(code(&output), 1);

    /* **The output has to actually be colored, or this test is about the other
    branch.** Without the check, breaking the thing that turns color on makes
    the assertions below run against plain text, where the alignment has never
    been in question: the test would go on passing while covering nothing.
    Measured by removing the force, which is how the hole was found. */
    let printed = out(&output);
    assert!(
        printed.contains('\u{1b}'),
        "nothing was colored, so the alignment below is about the plain branch"
    );

    let rows: Vec<String> = printed
        .lines()
        .filter(|line| line.contains("  on  "))
        .map(strip)
        .collect();
    assert!(
        rows.len() > 10,
        "not enough rows to compare: {}",
        rows.len()
    );

    /* Every row's ink name starts in the same column, whatever its glyph. */
    let columns: Vec<usize> = rows
        .iter()
        .map(|row| row.find("color-").expect("a row names a token"))
        .collect();
    let first = columns[0];
    assert!(
        columns.iter().all(|column| *column == first),
        "the glyph column is ragged: {columns:?}"
    );
    /* And at least two different glyphs are present, or the assertion above is
    about one case and proves nothing. */
    assert!(
        rows.iter().any(|row| row.trim_start().starts_with('x'))
            && rows.iter().any(|row| row.trim_start().starts_with("ok")),
        "the theme under test did not produce both a pass and a fail"
    );
}

/// Drops ANSI escapes, so an assertion is about what a reader sees.
fn strip(line: &str) -> String {
    let mut visible = String::with_capacity(line.len());
    let mut characters = line.chars();
    while let Some(character) = characters.next() {
        if character != '\u{1b}' {
            visible.push(character);
            continue;
        }
        /* CSI runs to a letter, which is the only terminator this emits. */
        for inside in characters.by_ref() {
            if inside.is_ascii_alphabetic() {
                break;
            }
        }
    }
    visible
}

/// **The table is what a pipe gets, and the screen is not.** A TUI written to
/// something that is not a terminal is escape sequences in a log file, so the
/// branch is on `stdout().is_terminal()` and every one of these tests exercises
/// the false side of it by being a pipe. This is the test that says so out loud,
/// because the day somebody makes the screen the default unconditionally, every
/// other test in this file starts asserting against a raw-mode alternate screen
/// and none of them explains why.
#[test]
fn audit_prints_the_table_when_there_is_no_terminal() {
    let sandbox = Sandbox::new("audit-piped", Some(CLEAN));
    let output = run(&sandbox.0, &["theme", "audit"]);
    assert_eq!(code(&output), 0);

    let printed = out(&output);
    assert!(printed.contains("color-foreground"), "{printed}");
    assert!(printed.contains("passed,"), "{printed}");
    /* No alternate screen and no cursor moves, which is what a TUI would have
    written first. Checked as an absence because that is the failure: a table with
    an escape sequence in front of it looks fine on a terminal and is unusable in
    a file. */
    assert!(
        !printed.contains("\u{1b}[?1049h"),
        "entered an alternate screen"
    );
}

/// `--plain` is the same output on a terminal, and the flag exists so a reader
/// can have it there.
///
/// Asserted as byte equality against the piped run rather than by looking for
/// words in it: the claim is that the flag selects the *same* presentation, and
/// two renderings that merely both mention a token name are not that.
#[test]
fn plain_asks_for_the_table_and_gets_exactly_the_table() {
    let sandbox = Sandbox::new("audit-plain", Some(CLEAN));
    let piped = run(&sandbox.0, &["theme", "audit"]);
    let plain = run(&sandbox.0, &["theme", "audit", "--plain"]);
    assert_eq!(code(&plain), code(&piped));
    assert_eq!(out(&plain), out(&piped));
}

/// The exit code is the measurement's, whichever presentation ran.
///
/// `audit` is a gate as well as a report, so a failing theme has to exit 1 down
/// the plain path too: a flag about how something is drawn must not change what
/// it concluded.
#[test]
fn plain_does_not_change_the_verdict() {
    let sandbox = Sandbox::new("audit-plain-fails", Some(FAILING));
    assert_eq!(code(&run(&sandbox.0, &["theme", "audit"])), 1);
    assert_eq!(code(&run(&sandbox.0, &["theme", "audit", "--plain"])), 1);
}

/// `--json` outranks `--plain`, and neither opens a screen.
///
/// A caller passing both is asking for a document, and the flag that says which
/// human rendering to use has nothing to say about that.
#[test]
fn json_wins_over_plain() {
    let sandbox = Sandbox::new("audit-json-plain", Some(CLEAN));
    let output = run(&sandbox.0, &["theme", "audit", "--plain", "--json"]);
    assert_eq!(code(&output), 0);
    let parsed: serde_json::Value =
        serde_json::from_str(&out(&output)).expect("--json --plain is still JSON");
    assert!(parsed.get("pairings").is_some_and(|pairings| pairings
        .as_array()
        .is_some_and(|pairings| !pairings.is_empty())));
}

/* `helix new`, which is the one verb that writes a tree rather than a file.
Driven through `HELIX_TEMPLATES` at the package in this repository, so the
tests do not need it installed and do not assert against a copy that could
drift from the one shipped. */

fn templates() -> PathBuf {
    let mut path = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    path.pop();
    path.join("templates")
}

fn scaffold(directory: &Path, args: &[&str]) -> Output {
    let mut command = Command::new(binary());
    command
        .args(args)
        .current_dir(directory)
        .env("NO_COLOR", "1")
        .env("HELIX_TEMPLATES", templates());
    command.output().expect("the binary runs")
}

/// A directory of this test's own, removed first so a rerun is a fresh one.
fn scratch(name: &str) -> PathBuf {
    let path = std::env::temp_dir().join(format!("helix-new-{name}"));
    let _ = std::fs::remove_dir_all(&path);
    std::fs::create_dir_all(&path).expect("a scratch directory");
    path
}

#[test]
fn an_omitted_template_lists_them_and_succeeds() {
    let at = scratch("omitted");
    let output = scaffold(&at, &["new", "my-app"]);
    assert_eq!(code(&output), 0, "asking what there is, is a question");
    assert!(out(&output).contains("react-vite"));
    assert!(!at.join("my-app").exists(), "listing writes nothing");
}

/// A prompt with nobody at it would wait forever, and these tests have no terminal.
#[test]
fn an_omitted_name_without_a_terminal_is_a_usage_error_naming_the_command() {
    let at = scratch("nameless");
    let output = scaffold(&at, &["new"]);
    assert_eq!(code(&output), 2);
    assert!(err(&output).contains("needs a project name"));
    assert!(err(&output).contains("helix new my-app --template react-vite"));
    assert_eq!(std::fs::read_dir(&at).expect("a directory").count(), 0);
}

/// **`Failed` rather than `Input`**: the command line parsed and the answer is no.
#[test]
fn an_unknown_template_lists_them_and_fails() {
    let at = scratch("unknown");
    let output = scaffold(&at, &["new", "my-app", "--template", "svelte"]);
    assert_eq!(code(&output), 1);
    assert!(
        out(&output).contains("react-vite"),
        "it says what there is instead"
    );
    assert!(!at.join("my-app").exists());
}

#[test]
fn it_writes_the_template_and_substitutes_only_the_named_files() {
    let at = scratch("writes");
    let output = scaffold(&at, &["new", "my-app", "--template", "react-vite"]);
    assert_eq!(code(&output), 0, "{}", err(&output));

    let project = at.join("my-app");
    let manifest = std::fs::read_to_string(project.join("package.json")).expect("a manifest");
    assert!(manifest.contains("\"name\": \"my-app\""));

    /* The Helix it asks for is the one the templates were published with. */
    let own: serde_json::Value = serde_json::from_str(
        &std::fs::read_to_string(templates().join("package.json")).expect("the templates manifest"),
    )
    .expect("a manifest that parses");
    let version = own["version"].as_str().expect("a version");
    assert!(
        manifest.contains(&format!("\"@fusion.dev/helix\": \"^{version}\"")),
        "{manifest}"
    );
    assert!(
        out(&output).contains(&format!("Helix {version}")),
        "it says which Helix it wrote: {}",
        out(&output)
    );

    /* The placeholder is gone from the whole tree, which is the assertion that
    catches a `named` list missing a file: the register says which files carry it
    and this says none of them still do. */
    let mut found = Vec::new();
    walk_files(&project, &mut found);
    assert!(!found.is_empty(), "it wrote something");
    for file in &found {
        let read = std::fs::read_to_string(file).unwrap_or_default();
        for placeholder in ["__PROJECT_NAME__", "__HELIX_VERSION__"] {
            assert!(
                !read.contains(placeholder),
                "{} still holds {placeholder}",
                file.display()
            );
        }
    }

    /* A file the register does not name still travels, unchanged. */
    assert!(project.join("vite.config.ts").is_file());
}

/// **npm and bun leave a `.gitignore` out of a tarball**, so each template
/// carries `gitignore`, and a project written without the dot committed
/// `node_modules` on its first `git add .`.
#[test]
fn every_template_writes_its_gitignore_under_the_real_name() {
    let at = scratch("gitignore");
    let register: serde_json::Value = serde_json::from_str(
        &std::fs::read_to_string(templates().join("templates.json")).expect("the register"),
    )
    .expect("a register that parses");
    let ids: Vec<&str> = register["templates"]
        .as_array()
        .expect("a list of templates")
        .iter()
        .filter_map(|one| one["id"].as_str())
        .collect();
    assert!(!ids.is_empty(), "the register names templates");

    for id in ids {
        let name = format!("app-{id}");
        let output = scaffold(&at, &["new", &name, "--template", id]);
        assert_eq!(code(&output), 0, "{id}: {}", err(&output));

        let project = at.join(&name);
        let ignore = std::fs::read_to_string(project.join(".gitignore"))
            .unwrap_or_else(|_| panic!("{id} wrote no .gitignore"));
        assert!(
            ignore.lines().any(|line| line == "node_modules"),
            "{id} ignores node_modules: {ignore}"
        );
        assert!(
            !project.join("gitignore").exists(),
            "{id} left the name the package carries it under"
        );
    }
}

/// **The guard that matters**, there being no undo for a scaffolder that writes
/// over somebody's work.
#[test]
fn it_refuses_a_directory_that_holds_anything() {
    let at = scratch("occupied");
    let project = at.join("my-app");
    std::fs::create_dir_all(&project).expect("a directory");
    std::fs::write(project.join("README.md"), "mine").expect("a file");

    let output = scaffold(&at, &["new", "my-app", "--template", "react-vite"]);
    assert_eq!(code(&output), 3);
    assert!(err(&output).contains("is not empty"));
    assert_eq!(
        std::fs::read_to_string(project.join("README.md")).expect("still there"),
        "mine",
        "it wrote nothing over the file that was there"
    );
}

#[test]
fn an_existing_empty_directory_is_fine() {
    let at = scratch("empty");
    std::fs::create_dir_all(at.join("my-app")).expect("a directory");
    let output = scaffold(&at, &["new", "my-app", "--template", "react-vite"]);
    assert_eq!(code(&output), 0, "{}", err(&output));
    assert!(at.join("my-app").join("package.json").is_file());
}

#[test]
fn the_json_shape_is_parseable_and_names_what_it_wrote() {
    let at = scratch("json");
    let output = scaffold(
        &at,
        &["new", "my-app", "--template", "react-vite", "--json"],
    );
    assert_eq!(code(&output), 0, "{}", err(&output));
    let value: serde_json::Value = serde_json::from_str(&out(&output)).expect("parseable");
    assert_eq!(value["name"], "my-app");
    assert_eq!(value["template"], "react-vite");
    assert!(value["files"].as_u64().unwrap_or(0) > 0);
}

/// Without the package there is nothing to read, and the message names the other
/// door rather than leaving a reader to find it.
#[test]
fn it_says_so_when_the_templates_package_is_not_resolvable() {
    let at = scratch("absent");
    let mut command = Command::new(binary());
    command
        .args(["new", "my-app", "--template", "react-vite"])
        .current_dir(&at)
        .env("NO_COLOR", "1")
        .env_remove("HELIX_TEMPLATES");
    let output = command.output().expect("the binary runs");
    assert_eq!(code(&output), 3);
    assert!(err(&output).contains("@fusion.dev/helix-templates"));
    assert!(err(&output).contains("npm create @fusion.dev/helix-app"));
}

fn walk_files(directory: &Path, found: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(directory) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            walk_files(&path, found);
        } else {
            found.push(path);
        }
    }
}

/// **`name` is a directory and a package name at once**, and holding it to
/// neither wrote outside the working directory and produced manifests npm
/// refuses. Absolute first, because `Path::join` replaces the base rather than
/// appending, so that one is the escape.
#[test]
fn a_name_that_is_not_usable_as_both_is_refused() {
    let at = scratch("names");
    let escape = std::env::temp_dir().join("helix-new-must-not-exist");
    let _ = std::fs::remove_dir_all(&escape);

    for name in [
        escape.to_string_lossy().as_ref(),
        "../sibling",
        "MyApp",
        ".hidden",
        "_leading",
        "has space",
        "",
    ] {
        let output = scaffold(&at, &["new", name, "--template", "react-vite"]);
        assert_eq!(code(&output), 3, "`{name}` should be refused");
        assert!(
            err(&output).contains("cannot be a project name"),
            "`{name}` should say why"
        );
    }
    assert!(
        !escape.exists(),
        "an absolute name wrote nothing outside the cwd"
    );
}

/// The three lines a reader is handed have to work, and with `--into` the first
/// one named a directory this had not created.
#[test]
fn the_closing_hint_names_what_was_written() {
    let at = scratch("hint");

    let plain = scaffold(&at, &["new", "my-app", "--template", "react-vite"]);
    assert_eq!(code(&plain), 0, "{}", err(&plain));
    assert!(
        out(&plain).contains("cd my-app"),
        "relative to where they stand"
    );

    let into = scaffold(
        &at,
        &[
            "new",
            "my-app",
            "--into",
            "apps/web",
            "--template",
            "react-vite",
        ],
    );
    assert_eq!(code(&into), 0, "{}", err(&into));
    assert!(out(&into).contains("cd apps/web"), "the directory it wrote");
    assert!(!out(&into).contains("cd my-app"), "not the one it did not");
}

/// A wrong override sent a reader to look in `node_modules`, which the code had
/// not consulted. Same shape as the `regen` failure that names a missing file
/// when the fault is a stale registry.
#[test]
fn a_wrong_templates_override_says_so_rather_than_blaming_node_modules() {
    let at = scratch("override");
    let mut command = Command::new(binary());
    command
        .args(["new", "my-app", "--template", "react-vite"])
        .current_dir(&at)
        .env("NO_COLOR", "1")
        .env("HELIX_TEMPLATES", at.join("nothing-here"));
    let output = command.output().expect("the binary runs");

    assert_eq!(code(&output), 3);
    assert!(err(&output).contains("HELIX_TEMPLATES is set"));
    assert!(
        !err(&output).contains("nothing above this directory"),
        "the node_modules walk never ran, so it must not be blamed"
    );
}

/// **The templates named outrank a copy the project installed.** The npm shim
/// names the copy `@fusion.dev/helix-cli` depends on, at the command's own
/// version, and another version in the project's `node_modules` must not change
/// the Helix a new project asks for.
#[test]
fn the_named_templates_outrank_a_copy_in_node_modules() {
    let at = scratch("outranked");
    let other = at.join("node_modules/@fusion.dev/helix-templates");
    std::fs::create_dir_all(other.join("templates/react-vite")).expect("another copy");
    std::fs::write(
        other.join("package.json"),
        r#"{ "name": "@fusion.dev/helix-templates", "version": "0.0.1-other" }"#,
    )
    .expect("its manifest");
    std::fs::copy(
        templates().join("templates.json"),
        other.join("templates.json"),
    )
    .expect("its register");
    std::fs::write(other.join("templates/react-vite/package.json"), "{}").expect("its file");

    let helix = |output: &Output| -> serde_json::Value {
        assert_eq!(code(output), 0, "{}", err(output));
        serde_json::from_str::<serde_json::Value>(&out(output)).expect("parseable")["helix"].clone()
    };

    /* The walk finds the other copy, so it is a real alternative. */
    let mut walked = Command::new(binary());
    walked
        .args(["new", "walked", "--template", "react-vite", "--json"])
        .current_dir(&at)
        .env("NO_COLOR", "1")
        .env_remove("HELIX_TEMPLATES");
    assert_eq!(
        helix(&walked.output().expect("the binary runs")),
        "0.0.1-other"
    );

    let own: serde_json::Value = serde_json::from_str(
        &std::fs::read_to_string(templates().join("package.json")).expect("the templates manifest"),
    )
    .expect("a manifest that parses");
    let named = scaffold(&at, &["new", "named", "--template", "react-vite", "--json"]);
    assert_eq!(helix(&named), own["version"]);
}

/// A manifest against itself is the case the oracle has to get right first.
///
/// **A differ that reports nothing is a differ that passes this test**, so it is
/// planted against three shapes below rather than trusted on a clean run alone:
/// a field that changed, a member that left, and an order that moved.
#[test]
fn a_manifest_agrees_with_itself() {
    let sandbox = Sandbox::new("manifest-same", None);
    let manifest = r#"{"modules":[{"path":"src/chip.ts","declarations":[
      {"name":"HelixChip","tagName":"helix-chip","members":[
        {"name":"label","default":"''"},{"name":"tone"}]}]}]}"#;
    std::fs::write(sandbox.0.join("a.json"), manifest).expect("a manifest");
    std::fs::write(sandbox.0.join("b.json"), manifest).expect("a manifest");
    let output = run(&sandbox.0, &["manifest", "diff", "a.json", "b.json"]);
    assert_eq!(code(&output), 0);
    assert!(
        out(&output).contains("say the same thing"),
        "{}",
        out(&output)
    );
}

#[test]
fn a_manifest_is_held_to_the_field_the_member_and_the_order() {
    let sandbox = Sandbox::new("manifest-differs", None);
    let before = r#"{"modules":[{"path":"src/chip.ts","declarations":[
      {"name":"HelixChip","tagName":"helix-chip","members":[
        {"name":"label","default":"''"},{"name":"tone"},{"name":"size"}]}]}]}"#;
    /* `label` keeps its name and loses its default, `size` is gone, and `tone`
    has moved ahead of `label`: three kinds of change at once, because a differ
    that finds one of them and stops is the failure worth catching. */
    let after = r#"{"modules":[{"path":"src/chip.ts","declarations":[
      {"name":"HelixChip","tagName":"helix-chip","members":[
        {"name":"tone"},{"name":"label"}]}]}]}"#;
    std::fs::write(sandbox.0.join("a.json"), before).expect("a manifest");
    std::fs::write(sandbox.0.join("b.json"), after).expect("a manifest");
    let output = run(&sandbox.0, &["manifest", "diff", "a.json", "b.json"]);
    assert_eq!(code(&output), 1);
    let said = out(&output);
    assert!(said.contains("members size"), "the departed member: {said}");
    assert!(
        said.contains("members.label › default"),
        "the field: {said}"
    );
    /* The order report is suppressed where the names differ, which they do here,
    so what this asserts is that the reader is told once and accurately. */
    assert!(
        !said.contains("in a different order"),
        "order is not reported beside a membership change: {said}"
    );
}

/// The manifest's own top-level lists are addressed to the file, not to nothing.
#[test]
fn a_difference_above_any_module_is_addressed_to_the_manifest() {
    let sandbox = Sandbox::new("manifest-top", None);
    std::fs::write(
        sandbox.0.join("a.json"),
        r#"{"modules":[{"path":"src/one.ts"},{"path":"src/two.ts"}]}"#,
    )
    .expect("a manifest");
    std::fs::write(
        sandbox.0.join("b.json"),
        r#"{"modules":[{"path":"src/two.ts"},{"path":"src/one.ts"}]}"#,
    )
    .expect("a manifest");
    let output = run(&sandbox.0, &["manifest", "diff", "a.json", "b.json"]);
    assert_eq!(code(&output), 1);
    let said = out(&output);
    assert!(
        said.contains("the manifest › modules in a different order"),
        "{said}"
    );
    assert!(said.contains("from position 0"), "{said}");
}

/// The generator reads both routes out of a module, and keeps source order.
///
/// `ScrollArea` is the case in the real tiers: `EDGES` is declared privately on
/// line 6 and exported on line 241, and reading only the inline route dropped
/// it. One declaration missing from two hundred and twenty-nine modules, which
/// the diff found and a reader would not have.
#[test]
fn a_declaration_exported_below_is_still_declared_above() {
    let sandbox = Sandbox::new("manifest-build", None);
    let src = sandbox.0.join("src/area");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("area.ts"),
        "const EDGES = ['start'] as const\nexport class HelixArea {}\nexport { EDGES }\n",
    )
    .expect("a source");
    /* A spec beside it, which the manifest does not speak for. */
    std::fs::write(src.join("area.spec.ts"), "export const nope = 1\n").expect("a spec");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);
    let at = |needle: &str| said.find(needle).expect(needle);
    assert!(said.contains("src/area/area.ts"), "{said}");
    assert!(!said.contains("area.spec.ts"), "a spec is not API: {said}");
    assert!(said.contains("EDGES"), "exported below: {said}");
    /* Where it is written rather than where it is exported. */
    assert!(at("EDGES") < at("HelixArea"), "source order: {said}");
}

/// What a class body says, in the four shapes that are not one-to-one.
///
/// Each was found by the diff rather than by reading the schema, and each is a
/// rule about what the manifest describes: the surface a consumer reaches,
/// rather than how the class is written.
#[test]
fn a_class_body_is_read_as_the_surface_it_publishes() {
    let sandbox = Sandbox::new("manifest-members", None);
    let src = sandbox.0.join("src/editor");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("editor.ts"),
        "export class HelixEditor extends HelixElement {\n\
         \x20 label = 'Source'\n\
         \x20 private view: string | undefined\n\
         \x20 get caret(): CaretDetail { return this.at }\n\
         \x20 focus(mode: string): void {}\n\
         }\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);

    /* A field with no annotation takes its type from the literal, which is the
    only inference here and one a parser can do. */
    assert!(said.contains("\"text\": \"string\""), "inferred: {said}");
    /* A getter is a readonly field, not a method: what a consumer reaches is a
    value, and its type is the return annotation. */
    assert!(
        said.contains("\"CaretDetail\""),
        "the getter's type: {said}"
    );
    /* A method carries `return` and `parameters` and no `type` of its own. */
    assert!(
        said.contains("\"parameters\""),
        "the method's parameters: {said}"
    );
    assert!(
        said.contains("\"privacy\": \"private\""),
        "the keyword: {said}"
    );
    /* And the class says what it extends. */
    assert!(said.contains("HelixElement"), "the superclass: {said}");
}

/// Where a base class came from, which the manifest records three ways.
///
/// A mixin is unwrapped, a bare import names a package, a relative one names a
/// rooted module keeping the `.js` the source wrote, and a name with no import
/// at all is taken to be this module's own. The last two are the analyzer's own
/// shapes rather than tidy ones, and are reproduced because this is measured
/// against it.
#[test]
fn a_superclass_says_where_it_came_from() {
    let sandbox = Sandbox::new("manifest-heritage", None);
    let src = sandbox.0.join("src/badge/root");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("badge-root.ts"),
        "import { HelixHeadlessBadge } from '@fusion.dev/helix-headless/badge'\n\
         export class HelixBadge extends HelixHeadlessBadge {}\n",
    )
    .expect("a source");
    std::fs::write(
        src.join("near.ts"),
        "import { Mixin } from './mixin.js'\n\
         import { Base } from '../../base/base.js'\n\
         export class Near extends Mixin(Base) {}\n\
         export class Alone extends CustomEvent {}\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);
    assert!(
        said.contains("\"package\": \"@fusion.dev/helix-headless/badge\""),
        "a bare import is a package: {said}"
    );
    /* The mixin is taken off and the class inside it is the base. */
    assert!(said.contains("\"name\": \"Base\""), "unwrapped: {said}");
    assert!(
        said.contains("\"module\": \"/src/base/base.js\""),
        "rooted, and the `.js` as written: {said}"
    );
    /* No import, so the analyzer calls it this module's own, even though
    `CustomEvent` is the platform's. */
    assert!(
        said.contains("\"module\": \"src/badge/root/near.ts\""),
        "an unimported name is this module's: {said}"
    );
}

/// What a class takes from a base in another package.
///
/// The three rules that are not obvious, each measured against the real tiers
/// before it was written: a name the child also declares keeps the child's
/// words and is marked all the same; the mark names where the entry started
/// rather than where it was picked up; and a name the child alone has stays
/// unmarked.
#[test]
fn a_class_takes_what_its_base_has() {
    let sandbox = Sandbox::new("manifest-inherit", None);
    let src = sandbox.0.join("src/badge/root");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("badge-root.ts"),
        "import { HelixHeadlessBadge } from '@fusion.dev/helix-headless/badge'\n\
         /**\n * @csspart mark - The styled one, said at more length.\n */\n\
         export class HelixBadge extends HelixHeadlessBadge {\n\
         \x20 tone = 'neutral'\n\
         }\n",
    )
    .expect("a source");
    /* The parent owns `mark` and was given `tier`, which is the difference the
    stamp has to tell. */
    std::fs::write(
        sandbox.0.join("headless.json"),
        r#"{"modules":[{"path":"src/badge/root/badge-root.ts","declarations":[
          {"name":"HelixHeadlessBadge","members":[
            {"name":"label"},
            {"name":"tier","inheritedFrom":{"name":"HelixElement","module":"src/helix-element/helix-element.ts"}}],
           "cssParts":[{"name":"mark","description":"The plain one."}]}]}]}"#,
    )
    .expect("a manifest");

    let output = run(
        &sandbox.0,
        &[
            "manifest",
            "build",
            ".",
            "--dependency",
            "@fusion.dev/helix-headless=headless.json",
        ],
    );
    assert_eq!(code(&output), 0);
    let said = out(&output);

    /* The child's own words survive, and the part is marked anyway. */
    assert!(
        said.contains("said at more length"),
        "the child's text: {said}"
    );
    /* `tier` came through the parent but started at `HelixElement`. */
    assert!(
        said.contains("HelixElement"),
        "the origin, not the parent: {said}"
    );
    /* And `label`, which the parent owns, names the parent. */
    assert!(said.contains("HelixHeadlessBadge"), "the parent: {said}");
    /* `tone` is the child's alone and stays unmarked, which is what makes the
    stamp mean anything. */
    let parsed: serde_json::Value = serde_json::from_str(&said).expect("a manifest");
    let tone = parsed["modules"][0]["declarations"][0]["members"]
        .as_array()
        .expect("the members")
        .iter()
        .find(|one| one["name"] == "tone")
        .expect("tone is declared");
    assert!(
        tone.get("inheritedFrom").is_none(),
        "the child's own: {tone}"
    );
    /* And it is first, which is the ordering rule: a class's own before
    anything it was given. The assertion that stood here read a fixed two
    hundred bytes after the name instead, which ran past the entry into the
    member below it and so depended on where in the list `tone` fell. */
    let members = parsed["modules"][0]["declarations"][0]["members"]
        .as_array()
        .expect("the members");
    assert_eq!(members[0]["name"], "tone", "the child's own first: {said}");
}

/// What diagnostics reads to judge markup: the native control an element
/// draws its content inside, and how each boolean attribute turns its
/// property on.
///
/// `@interactive` reaches a subclass, as `tier` does, and a word other than
/// `button` or `link` is dropped. A boolean is `present` for Lit's
/// `type: Boolean`, where `disabled="false"` is on, and `unless-false` for
/// `onUnlessFalse`; a property with no attribute, or another converter, says
/// neither.
#[test]
fn a_class_says_what_it_draws_and_how_its_booleans_read() {
    let sandbox = Sandbox::new("manifest-interactive", None);
    let src = sandbox.0.join("src/thing/root");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("thing-root.ts"),
        "/**\n * @interactive button\n */\n\
         export class HelixThing extends HelixElement {\n\
         \x20 @property({ reflect: true, type: Boolean })\n\
         \x20 disabled = false\n\
         \x20 @property({ converter: onUnlessFalse })\n\
         \x20 modal = true\n\
         \x20 @property({ attribute: 'close-on-select', converter: onUnlessFalse })\n\
         \x20 closeOnSelect?: boolean\n\
         \x20 @property({ attribute: false, type: Boolean })\n\
         \x20 busy = false\n\
         \x20 @property({ attribute: 'tone-labels', converter: wordsConverter, type: Boolean })\n\
         \x20 toneLabels = false\n\
         }\n\
         export class HelixIconThing extends HelixThing {}\n\
         /**\n * @interactive menu\n */\n\
         export class HelixOther extends HelixElement {}\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let parsed: serde_json::Value = serde_json::from_str(&out(&output)).expect("a manifest");
    let declarations = parsed["modules"][0]["declarations"]
        .as_array()
        .expect("the declarations");
    let named = |name: &str| {
        declarations
            .iter()
            .find(|one| one["name"] == name)
            .unwrap_or_else(|| panic!("{name} is declared"))
    };
    assert_eq!(named("HelixThing")["helix"]["interactive"], "button");
    assert_eq!(
        named("HelixIconThing")["helix"]["interactive"],
        "button",
        "inherited: {}",
        named("HelixIconThing")
    );
    assert!(named("HelixOther")["helix"]["interactive"].is_null());

    let boolean = |field: &str| {
        named("HelixThing")["members"]
            .as_array()
            .expect("the members")
            .iter()
            .find(|one| one["name"] == field)
            .unwrap_or_else(|| panic!("{field} is declared"))["helix"]["boolean"]
            .clone()
    };
    assert_eq!(boolean("disabled"), "present");
    assert_eq!(boolean("modal"), "unless-false");
    assert_eq!(boolean("closeOnSelect"), "unless-false");
    assert!(boolean("busy").is_null(), "no attribute");
    assert!(boolean("toneLabels").is_null(), "its own converter");
}

/// The layer a surface sits in, from `@layer`: `floating` is published, and a
/// word other than `floating` is dropped.
#[test]
fn a_class_says_when_its_surface_floats() {
    let sandbox = Sandbox::new("manifest-layer", None);
    let src = sandbox.0.join("src/thing/root");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("thing-root.ts"),
        "/**\n * @layer floating\n */\n\
         export class HelixPanel extends HelixElement {}\n\
         /**\n * @layer content\n */\n\
         export class HelixCard extends HelixElement {}\n\
         export class HelixChart extends HelixElement {}\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let parsed: serde_json::Value = serde_json::from_str(&out(&output)).expect("a manifest");
    let declarations = parsed["modules"][0]["declarations"]
        .as_array()
        .expect("the declarations");
    let layer = |name: &str| {
        declarations
            .iter()
            .find(|one| one["name"] == name)
            .unwrap_or_else(|| panic!("{name} is declared"))["helix"]["layer"]
            .clone()
    };
    assert_eq!(layer("HelixPanel"), "floating");
    assert!(layer("HelixCard").is_null());
    assert!(layer("HelixChart").is_null());
}

/// A mixin is a link in the chain, not a wrapper to see past.
///
/// `MixinControllerChecked(MixinField(HelixFormElement))` gives Checkbox
/// members from all three, and the manifest lists them nearest first, which is
/// the prototype chain. Unwrapping to the base alone dropped twenty-two members
/// and an event from that one element.
#[test]
fn every_link_above_a_class_contributes() {
    let sandbox = Sandbox::new("manifest-mixins", None);
    let src = sandbox.0.join("src/checkbox/root");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("checkbox-root.ts"),
        "import { Outer, Inner, Base } from '@fusion.dev/helix-core'\n\
         export class HelixCheckbox extends Outer(Inner(Base)) {\n\
         \x20 checked = false\n\
         \x20 protected override render(): void {}\n\
         \x20 static override shadowRootOptions = {}\n\
         }\n",
    )
    .expect("a source");
    std::fs::write(
        sandbox.0.join("core.json"),
        r#"{"modules":[{"path":"src/m.ts","declarations":[
          {"name":"Outer","kind":"mixin","members":[{"name":"fromOuter"}]},
          {"name":"Inner","kind":"mixin","members":[{"name":"fromInner"}]},
          {"name":"Base","members":[{"name":"fromBase"}]}]}]}"#,
    )
    .expect("a manifest");

    let output = run(
        &sandbox.0,
        &[
            "manifest",
            "build",
            ".",
            "--dependency",
            "@fusion.dev/helix-core=core.json",
        ],
    );
    assert_eq!(code(&output), 0);
    let said = out(&output);
    let at = |needle: &str| said.find(needle).expect(needle);

    for name in ["fromOuter", "fromInner", "fromBase"] {
        assert!(said.contains(name), "every link contributes: {name}");
    }
    /* Nearest first, which is the prototype chain and not the writing order. */
    assert!(
        at("fromOuter") < at("fromInner"),
        "outer before inner: {said}"
    );
    assert!(
        at("fromInner") < at("fromBase"),
        "inner before base: {said}"
    );
    /* The base is the superclass; the mixins are not. */
    assert!(said.contains("\"superclass\""), "{said}");
    assert!(
        !said.contains("\"name\": \"Outer\"\n        }"),
        "a mixin is not a superclass: {said}"
    );

    /* An instance `override` reimplements what was given and is not API. A
    static one is configuration on the class and is kept. */
    assert!(!said.contains("\"render\""), "an instance override: {said}");
    assert!(said.contains("shadowRootOptions"), "a static one: {said}");
}

/// A family's examples, which come off the disk rather than out of a parse.
///
/// `preview` first and the rest alphabetically, which is the reference page's
/// own order: the preview is the picture at the top and the others are the list
/// beneath it. Only on the root, because a family has one set of examples and a
/// part is not a second family.
#[test]
fn a_family_carries_its_examples_and_its_root_alone_does() {
    let sandbox = Sandbox::new("manifest-examples", None);
    let root = sandbox.0.join("src/badge/root");
    let item = sandbox.0.join("src/badge/item");
    let shown = sandbox.0.join("src/badge/.examples");
    for at in [&root, &item, &shown] {
        std::fs::create_dir_all(at).expect("a source tree");
    }
    /* Components, because the block these fields sit in is a component's: a
    plain class has no family and no examples to carry. */
    std::fs::write(
        root.join("badge-root.ts"),
        "@customElement('helix-badge')\nexport class HelixBadge {}\n",
    )
    .expect("a source");
    std::fs::write(
        item.join("badge-item.ts"),
        "@customElement('helix-badge-item')\nexport class HelixBadgeItem {}\n",
    )
    .expect("a source");
    std::fs::write(
        shown.join("tones.html"),
        "<!-- @summary Each tone. -->\n<helix-badge></helix-badge>\n",
    )
    .expect("an example");
    std::fs::write(
        shown.join("preview.html"),
        "<!-- @summary The picture. -->\n<helix-badge></helix-badge>\n",
    )
    .expect("an example");
    /* The `.tsx` beside it says the same thing for a framework consumer, and
    counting both would list every example twice. */
    std::fs::write(shown.join("preview.tsx"), "export function Example() {}\n").expect("a twin");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);
    let at = |needle: &str| said.find(needle).expect(needle);

    assert!(said.contains("The picture."), "the summary is read: {said}");
    assert!(at("preview") < at("tones"), "preview leads: {said}");
    assert_eq!(
        said.matches("\"slug\": \"preview\"").count(),
        1,
        "not twice"
    );
    /* The repository's path, since a reader opens a checkout. The package is
    the repository here, which is written `src/…` rather than `./src/…`. */
    assert!(
        said.contains("\"source\": \"src/badge\""),
        "from the repository: {said}"
    );
    /* And the item carries none of it. **Counted rather than read positionally**:
    the modules are sorted, `item` comes before `root`, and looking at
    everything after the item's name finds the root's examples and calls them
    the item's. One family, one set. */
    assert_eq!(
        said.matches("\"examples\"").count(),
        1,
        "a part is not a family: {said}"
    );
    assert_eq!(said.matches("\"source\"").count(), 1, "nor a second source");
}

/// An element names the family it joins with `@family`, where the package it
/// ships in holds no root of that family: `helix-sandbox-editor` ships in
/// `@fusion.dev/helix-sandbox`, and the Sandbox family's root in
/// `@fusion.dev/helix`. The folder still names the part.
#[test]
fn an_element_names_the_family_it_joins() {
    let sandbox = Sandbox::new("manifest-family", None);
    let editor = sandbox.0.join("src/sandbox/editor");
    let badge = sandbox.0.join("src/badge/root");
    for at in [&editor, &badge] {
        std::fs::create_dir_all(at).expect("a source tree");
    }
    std::fs::write(
        editor.join("sandbox-editor.ts"),
        "/**\n * @summary An editable pane.\n *\n * @since 0.1.0\n * @family sandbox\n */\n\
         @customElement('helix-sandbox-editor')\nexport class HelixSandboxEditor {}\n",
    )
    .expect("a source");
    /* A word that is not a slug names no family, and the folder decides. */
    std::fs::write(
        badge.join("badge-root.ts"),
        "/**\n * @summary A count.\n *\n * @family Sandbox Things\n */\n\
         @customElement('helix-badge')\nexport class HelixBadge {}\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0, "{}", err(&output));
    let parsed: serde_json::Value = serde_json::from_str(&out(&output)).expect("a manifest");
    let declared = |tag: &str| {
        parsed["modules"]
            .as_array()
            .expect("the modules")
            .iter()
            .flat_map(|module| module["declarations"].as_array().into_iter().flatten())
            .find(|one| one["tagName"] == tag)
            .unwrap_or_else(|| panic!("{tag} is declared"))["helix"]
            .clone()
    };
    let joined = declared("helix-sandbox-editor");
    assert_eq!(joined["family"], "sandbox");
    assert_eq!(joined["group"], "Sandbox");
    assert_eq!(joined["part"], "Editor");
    assert!(joined["source"].is_null(), "a part has no source: {joined}");
    let keys: Vec<&String> = joined.as_object().expect("a block").keys().collect();
    assert!(
        keys.iter().position(|one| *one == "family") < keys.iter().position(|one| *one == "tier"),
        "the family before the tier: {keys:?}"
    );

    let own = declared("helix-badge");
    assert!(own["family"].is_null(), "not a slug: {own}");
    assert_eq!(own["group"], "Badge");
}

/// What `@property` says about the attribute behind a field.
///
/// The field's own name unless the decorator says otherwise, `false` for a
/// property that is not an attribute at all, and the attributes list written
/// from the members so the two cannot disagree.
#[test]
fn a_property_decorator_names_its_attribute() {
    let sandbox = Sandbox::new("manifest-attributes", None);
    let src = sandbox.0.join("src/badge/root");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("badge-root.ts"),
        "@customElement('helix-badge')\n\
         export class HelixBadge {\n\
         \x20 @property()\n\
         \x20 label = ''\n\
         \x20 @property({ attribute: 'default-open', type: Boolean })\n\
         \x20 defaultOpen = false\n\
         \x20 @property({ reflect: true })\n\
         \x20 tone?: string\n\
         \x20 @property({ attribute: false })\n\
         \x20 rows: string[] = []\n\
         \x20 plain = 1\n\
         }\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);

    assert!(
        said.contains("\"attribute\": \"label\""),
        "the field's own name"
    );
    /* Kebab is written, not derived: the library says it rather than leaving it
    to the framework's lowercasing. */
    assert!(
        said.contains("\"attribute\": \"default-open\""),
        "as written"
    );
    assert!(said.contains("\"reflects\": true"), "reflect is carried");
    /* `attribute: false` is a property a consumer sets in JavaScript and
    cannot write in markup, and a field with no decorator is not one either. */
    assert!(!said.contains("\"rows\"\n"), "{said}");
    assert_eq!(
        said.matches("\"fieldName\"").count(),
        3,
        "three attributes, not five: {said}"
    );
    /* The join, because the two names differ whenever the attribute is kebab. */
    assert!(
        said.contains("\"fieldName\": \"defaultOpen\""),
        "the attribute says which field it writes to: {said}"
    );
}

/// What the framework owns, and what a value is not.
///
/// Three rules, each measured across the four tiers rather than reasoned from
/// one example: the framework's lifecycle goes by name, a hidden method carries
/// no signature, and a field holding a function has no default.
#[test]
fn the_framework_and_the_implementation_are_not_api() {
    let sandbox = Sandbox::new("manifest-framework", None);
    let src = sandbox.0.join("src/editor/root");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("editor-root.ts"),
        "@customElement('helix-editor')\n\
         export class HelixEditor {\n\
         \x20 protected override render(): void {}\n\
         \x20 override focus(): void {}\n\
         \x20 private hidden(at: string): void {}\n\
         \x20 handle = (event: Event): void => { this.focus() }\n\
         \x20 label = ''\n\
         }\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);

    /* Lit's lifecycle is the framework's, by name and not by `override`:
    `focus` is overridden too and is a thing a consumer calls. */
    assert!(!said.contains("\"render\""), "the framework's: {said}");
    assert!(said.contains("\"focus\""), "the consumer's: {said}");
    /* A public method says how it is called; a hidden one is merely listed. */
    assert!(said.contains("focus() => void"), "the signature: {said}");
    assert!(
        !said.contains("hidden(at: string)"),
        "not a hidden one: {said}"
    );
    /* A field holding a function has no default: printing the body would put
    the implementation into a reference page. */
    assert!(!said.contains("this.focus()"), "not a default: {said}");
    assert!(said.contains("\"default\": \"''\""), "a real one: {said}");
}

/// Four things about a type, each measured rather than reasoned.
#[test]
fn a_type_says_what_a_reader_may_find() {
    let sandbox = Sandbox::new("manifest-types", None);
    let src = sandbox.0.join("src/item/root");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("item-root.ts"),
        "import { Open, Base } from '@fusion.dev/helix-core'\n\
         @customElement('helix-item')\n\
         export class HelixItem extends Open(Base) {\n\
         \x20 name?: string\n\
         \x20 keys = new Controller(this, {\n\
         \x20   origin: 'focus',\n\
         \x20 })\n\
         }\n",
    )
    .expect("a source");
    std::fs::write(
        sandbox.0.join("core.json"),
        r#"{"modules":[{"path":"src/m.ts","declarations":[
          {"name":"Open","kind":"mixin","members":[
            {"kind":"method","name":"requestOpen",
             "parameters":[{"name":"next","type":{"text":"boolean"}}],
             "return":{"type":{"text":"boolean"}}}]},
          {"name":"Base","members":[]}]}]}"#,
    )
    .expect("a manifest");

    let output = run(
        &sandbox.0,
        &[
            "manifest",
            "build",
            ".",
            "--dependency",
            "@fusion.dev/helix-core=core.json",
        ],
    );
    assert_eq!(code(&output), 0);
    let said = out(&output);

    /* An optional property says `| undefined` out loud, because the manifest
    describes what a reader may find rather than how it was written. */
    assert!(said.contains("string | undefined"), "the optional: {said}");
    /* A default is one value on one line, whatever the source's formatting. */
    assert!(
        said.contains("new Controller(this, { origin: 'focus', })"),
        "one line: {said}"
    );
    /* The mixin is listed beside the superclass, not as one. */
    assert!(said.contains("\"mixins\""), "{said}");
    /* And an inherited method is signed where it lands: the mixin carries no
    type for it, being a plain class, and this element publishes one. */
    assert!(
        said.contains("requestOpen(next: boolean) => boolean"),
        "signed on arrival: {said}"
    );
}

/// A mixin is a function that makes a class, and the manifest says so.
#[test]
fn a_mixin_publishes_the_class_it_makes() {
    let sandbox = Sandbox::new("manifest-mixin-kind", None);
    let src = sandbox.0.join("src/mixins");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("mixin-open.ts"),
        "export const MixinOpen = <T>(Base: T): Opened => {\n\
         \x20 class OpenElement extends Base {\n\
         \x20   open = false\n\
         \x20   /** @param next Where to move it to. */\n\
         \x20   requestOpen(next: boolean, why?: string): boolean { return next }\n\
         \x20 }\n\
         \x20 return OpenElement\n\
         }\n\
         export const plain = (at: string): number => 1\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);

    assert!(said.contains("\"kind\": \"mixin\""), "a mixin: {said}");
    /* What a consumer gets is the inner class's members, not the call. */
    assert!(said.contains("\"requestOpen\""), "its members: {said}");
    /* And no return: the class whose members are listed is what it hands back,
    so naming the type again would say it twice. */
    /* Asserted on the mixin's own return type, annotated with a name used
    nowhere else so the parameter `Base: T` cannot be mistaken for it. The word
    `return` alone will not do: `requestOpen` has one. */
    assert!(
        !said.contains("Opened"),
        "a mixin has no return of its own: {said}"
    );
    /* An arrow that makes no class is an ordinary function and keeps one. */
    assert!(
        said.contains("\"kind\": \"function\""),
        "a function: {said}"
    );

    /* `@param` says which parameter it describes, and an optional one says so. */
    assert!(said.contains("Where to move it to."), "the tag: {said}");
    assert!(
        said.contains("\"optional\": true"),
        "the question mark: {said}"
    );
}

/// What an example says about itself, which is three directives and no more.
///
/// Read wherever they sit in the file and joined where they wrap, both of
/// which the library does and neither of which reading the opening lines
/// alone could see.
#[test]
fn an_example_opens_with_what_it_needs_said() {
    let sandbox = Sandbox::new("manifest-directives", None);
    let src = sandbox.0.join("src/chart/root");
    let shown = sandbox.0.join("src/chart/.examples");
    for at in [&src, &shown] {
        std::fs::create_dir_all(at).expect("a source tree");
    }
    std::fs::write(
        src.join("chart-root.ts"),
        "@customElement('helix-chart')\nexport class HelixChart {}\n",
    )
    .expect("a source");
    std::fs::write(
        shown.join("preview.html"),
        "<link\n  href=\"styles.css\"\n  rel=\"stylesheet\"\n>\n\
         <!-- @summary A month of visits, which is a sentence\n\
         \x20    that wrapped. -->\n\
         <!-- @min 300 -->\n\
         <!-- @layout fullscreen -->\n\
         <!-- @react-native-summary A month of visits, on a phone. -->\n\
         <helix-chart></helix-chart>\n\
         <!-- @min 999 -->\n",
    )
    .expect("an example");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);

    /* The directive sits under the stylesheet and its sentence wrapped; the
    manifest has one sentence, the breaks being the file's width. */
    assert!(
        said.contains("A month of visits, which is a sentence that wrapped."),
        "{said}"
    );
    /* A height is a number in the manifest and a word in the markup. */
    assert!(said.contains("\"min\": 300"), "read as a number: {said}");
    assert!(said.contains("\"layout\": \"fullscreen\""), "{said}");
    /* What it shows in React Native, keyed by the platform. */
    assert!(
        said.contains("\"react-native\": {"),
        "keyed by the platform: {said}"
    );
    assert!(
        said.contains("\"description\": \"A month of visits, on a phone.\""),
        "{said}"
    );
    /* A directive is read wherever it sits, because two of the slider's
    examples open with the stylesheet they need and write theirs under it. The
    first of a name wins, so a second `@min` further down is markup a consumer
    wrote rather than a second answer. */
    assert!(!said.contains("999"), "the first of a name: {said}");
}

/// A class may extend one in its own package, which takes two passes.
///
/// `HelixFormElement extends HelixElement` through a relative import, and until
/// every module has been read there is nothing to resolve it in. So the first
/// pass writes the declarations and the second gives each what its heritage
/// has, with this package's own manifest standing among the dependencies.
#[test]
fn a_base_in_the_same_package_is_found() {
    let sandbox = Sandbox::new("manifest-same-package", None);
    let base = sandbox.0.join("src/element");
    let form = sandbox.0.join("src/form");
    for at in [&base, &form] {
        std::fs::create_dir_all(at).expect("a source tree");
    }
    /* The base is written second alphabetically and read second, so the class
    extending it is finished before its parent exists: that ordering is the
    whole reason one pass will not do. */
    std::fs::write(
        base.join("element.ts"),
        "export class HelixElement {\n  assignsByName = true\n}\n",
    )
    .expect("a source");
    std::fs::write(
        form.join("form.ts"),
        "import { HelixElement } from '../element/element.js'\n\
         export class HelixFormElement extends HelixElement {\n  name = ''\n}\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);
    assert!(
        said.matches("assignsByName").count() == 2,
        "the base has it and the class inherits it: {said}"
    );
    assert!(said.contains("\"inheritedFrom\""), "and is marked: {said}");
}

/// Being an element and registering a tag are two facts.
///
/// `HelixElement extends LitElement` registers nothing and the analyzer counts
/// it as an element anyway, reading Lit's own base as the mark. One case in the
/// library, so the rule is as narrow as the evidence.
#[test]
fn a_lit_base_is_an_element_without_registering_one() {
    let sandbox = Sandbox::new("manifest-lit-base", None);
    let src = sandbox.0.join("src/element");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("element.ts"),
        "export class HelixElement extends LitElement {}\n\
         export class Controller extends Object {}\n\
         /** @reference https://example.test/spec the specification */\n\
         export class Other extends LitElement {\n\
         \x20 form = null\n\
         }\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);
    /* Two classes extend Lit's base and neither registers anything. */
    assert_eq!(said.matches("\"customElement\": true").count(), 2, "{said}");
    assert!(
        !said.contains("\"tagName\""),
        "none registers a tag: {said}"
    );
    /* And extending anything else is not it. */
    let at = said.find("Controller").expect("the controller");
    assert!(
        !said[at..].starts_with("Controller\",\n          \"customElement\""),
        "a plain class is not an element: {said}"
    );
}

/// A parent's list is regrouped when a child takes it, not appended whole.
///
/// **By the mixin that wrote each entry, in the order the parent applied
/// them**, and what no mixin of the parent's wrote keeps the place the parent
/// had it in. Which mixin wrote an entry is not what its stamp says: the date
/// input's `requestValue` is stamped `MixinControllerValue`, where it started,
/// and sits third among `MixinPickerEditing`'s, where it was last written.
///
/// Four models were tried before this one fitted. Grouping by the stamp moved
/// forty-two of that class's hundred and fourteen members.
#[test]
fn a_child_takes_the_mixins_before_the_parents_own() {
    let sandbox = Sandbox::new("manifest-regroup", None);
    let src = sandbox.0.join("src/item/root");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("item-root.ts"),
        "import { HeadlessItem } from '@fusion.dev/helix-headless/item'\n\
         @customElement('helix-item')\n\
         export class HelixItem extends HeadlessItem {\n  separation = 'plain'\n}\n",
    )
    .expect("a source");
    /* The parent's own comes first in its own manifest and its mixins' after,
    which is the order a child inverts. `shut` is stamped from further up and
    written by `MixinOpen`, so it sits where that mixin has it rather than at
    the head of a group of its own. */
    std::fs::write(
        sandbox.0.join("core.json"),
        r#"{"modules":[
          {"path":"src/m.ts","declarations":[{"name":"MixinOpen","members":[
            {"name":"open"},{"name":"shut"}]}]},
          {"path":"src/n.ts","declarations":[{"name":"MixinNamed","members":[
            {"name":"label"}]}]}]}"#,
    )
    .expect("a manifest");
    std::fs::write(
        sandbox.0.join("headless.json"),
        r#"{"modules":[{"path":"src/item/root/item-root.ts","declarations":[
          {"name":"HeadlessItem","mixins":[{"name":"MixinOpen"},{"name":"MixinNamed"}],
           "members":[
            {"name":"chevron"},
            {"name":"label","inheritedFrom":{"name":"MixinNamed","module":"src/n.ts"}},
            {"name":"open","inheritedFrom":{"name":"MixinOpen","module":"src/m.ts"}},
            {"name":"shut","inheritedFrom":{"name":"Base","module":"src/b.ts"}},
            {"name":"fromAbove","inheritedFrom":{"name":"Base","module":"src/b.ts"}}]}]}]}"#,
    )
    .expect("a manifest");

    let output = run(
        &sandbox.0,
        &[
            "manifest",
            "build",
            ".",
            "--dependency",
            "@fusion.dev/helix-core=core.json",
            "--dependency",
            "@fusion.dev/helix-headless=headless.json",
        ],
    );
    assert_eq!(code(&output), 0);
    let said = out(&output);
    let parsed: serde_json::Value = serde_json::from_str(&said).expect("a manifest");
    let names: Vec<&str> = parsed["modules"][0]["declarations"][0]["members"]
        .as_array()
        .expect("the members")
        .iter()
        .map(|one| one["name"].as_str().unwrap_or_default())
        .collect();

    /* The child's own leads. Then `MixinOpen`'s pair in that mixin's order,
    `shut` among them despite its stamp naming something else, then
    `MixinNamed`'s, then what no mixin of the parent's wrote, in the order the
    parent had it. */
    assert_eq!(
        names,
        vec![
            "separation",
            "open",
            "shut",
            "label",
            "chevron",
            "fromAbove"
        ],
        "{said}"
    );
}

/// A getter and its setter are one field, and each half knows something.
#[test]
fn an_accessor_pair_is_one_field() {
    let sandbox = Sandbox::new("manifest-accessors", None);
    let src = sandbox.0.join("src/carousel/root");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("carousel-root.ts"),
        "@customElement('helix-carousel')\n\
         export class HelixCarousel {\n\
         \x20 /** Which slide is showing. */\n\
         \x20 @property({ type: Number })\n\
         \x20 get index(): number { return this.at }\n\
         \x20 set index(next: number) { this.at = next }\n\
         \x20 get reading(): string { return '' }\n\
         }\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);

    /* One field, not two members with one name. Counted on the kind rather
    than the name: `index` is also an attribute, so the name appears twice for
    a reason that has nothing to do with the pair. */
    assert_eq!(said.matches("\"kind\": \"field\"").count(), 2, "{said}");
    /* The description comes from the half that carries a doc block, the type
    from either, and the attribute from the decorator on the getter. */
    assert!(said.contains("Which slide is showing."), "{said}");
    assert!(said.contains("\"attribute\": \"index\""), "{said}");
    /* And a pair is not readonly: a setter is the half that can be assigned.
    A getter standing alone still is. */
    let index_at = said.find("\"index\"").expect("index");
    let reading_at = said.find("\"reading\"").expect("reading");
    assert!(
        !said[index_at..reading_at].contains("\"readonly\""),
        "a pair can be written: {said}"
    );
    assert!(
        said[reading_at..].contains("\"readonly\""),
        "alone it cannot"
    );
}

/// A default is what a field starts as, not the sum that reaches it.
#[test]
fn a_field_default_is_a_value_and_not_a_calculation() {
    let sandbox = Sandbox::new("manifest-field-defaults", None);
    let src = sandbox.0.join("src/aura/root");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("aura-root.ts"),
        "@customElement('helix-aura')\n\
         export class HelixAura {\n\
         \x20 label = ''\n\
         \x20 stuckAt = -1\n\
         \x20 failedLabel = FAILED_LABEL\n\
         \x20 watcher = undefined\n\
         \x20 keys = new Controller(this)\n\
         \x20 capped = 1 / 30\n\
         \x20 trail = new Float32Array(9).fill(1)\n\
         }\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);

    /* A literal, a negative number, a name, and a thing constructed. */
    for value in [
        "\"''\"",
        "\"-1\"",
        "FAILED_LABEL",
        "undefined",
        "new Controller(this)",
    ] {
        assert!(said.contains(value), "a value: {value} in {said}");
    }
    /* Arithmetic and a call over a construction are steps, not values. */
    assert!(
        !said.contains("1 / 30"),
        "arithmetic is not a default: {said}"
    );
    assert!(!said.contains(".fill(1)"), "nor a call: {said}");
}

/// A redeclared member is filled in from the one above it.
///
/// A styled component writes `static override tier = 'helix-'` and says
/// nothing else about it. The manifest carries that default beside the
/// description and the type the base wrote: a consumer reading the child is
/// owed what the field means, and the child only changed what it is.
#[test]
fn a_redeclared_member_keeps_what_it_says_and_gains_what_it_left_out() {
    let sandbox = Sandbox::new("manifest-fill-in", None);
    let src = sandbox.0.join("src/chat/composer");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("chat-composer.ts"),
        "import { HelixElement } from '@fusion.dev/helix-core'\n\
         @customElement('helix-chat-composer')\n\
         export class HelixChatComposer extends HelixElement {\n\
         \x20 static override tier = 'helix-'\n\
         }\n",
    )
    .expect("a source");
    std::fs::write(
        sandbox.0.join("core.json"),
        r#"{"modules":[{"path":"src/e.ts","declarations":[
          {"name":"HelixElement","customElement":true,"helix":{"tier":"core"},"members":[
            {"kind":"field","name":"tier","static":true,"type":{"text":"string"},
             "default":"'helix-headless-'","description":"The prefix this tier registers under."}]}]}]}"#,
    )
    .expect("a manifest");

    let output = run(
        &sandbox.0,
        &[
            "manifest",
            "build",
            ".",
            "--dependency",
            "@fusion.dev/helix-core=core.json",
        ],
    );
    assert_eq!(code(&output), 0);
    let said = out(&output);

    /* What the child said stands. */
    assert!(
        said.contains("\"'helix-'\""),
        "the child's own default: {said}"
    );
    assert!(
        !said.contains("helix-headless-"),
        "not the parent's: {said}"
    );
    /* What it left out is filled. */
    assert!(
        said.contains("The prefix this tier registers under."),
        "{said}"
    );
    assert!(
        said.contains("\"text\": \"string\""),
        "the type too: {said}"
    );
    /* And descending from the root is what carries the tier, which the child
    has without a decorator saying so. */
    assert!(said.contains("\"tier\": \"styled\""), "{said}");
}

/// `as const` is a note to the type checker, not part of the value.
///
/// `['native', 'light'] as const` is that list, and the manifest prints the
/// list. Reading the assertion as the expression left eleven shapes and five
/// interactions with no default at all.
#[test]
fn a_type_assertion_is_not_part_of_the_value() {
    let sandbox = Sandbox::new("manifest-as-const", None);
    let src = sandbox.0.join("src/aura");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("shader.ts"),
        "export const INTERACTIONS = ['native', 'light'] as const\n\
         export const COUNT = 5 as number\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);
    assert!(said.contains("['native', 'light']"), "the list: {said}");
    assert!(!said.contains("as const"), "not the assertion: {said}");
    assert!(said.contains("\"default\": \"5\""), "nor any other: {said}");
}

/// What a literal initializer says its own type is, in the three shapes that
/// are not a scalar.
///
/// All three were found by diffing, and all three read oddly enough that only
/// measurement would have settled them: a list is its own type spelled out, an
/// object is `object` however many fields it has, and a template literal is
/// nothing at all.
#[test]
fn a_literal_says_its_own_type_and_a_template_says_none() {
    let sandbox = Sandbox::new("manifest-inference", None);
    let src = sandbox.0.join("src/aura");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("shader.ts"),
        "export const INTERACTIONS = ['native', 'light'] as const\n\
         export const BOX = { width: 0, height: 0 }\n\
         export const FRAGMENT = `#version 300 es\nvoid main() {}`\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);

    let parsed: serde_json::Value = serde_json::from_str(&said).expect("a manifest");
    let declared = parsed["modules"][0]["declarations"]
        .as_array()
        .expect("the declarations")
        .clone();
    let of = |name: &str| {
        declared
            .iter()
            .find(|one| one["name"] == name)
            .unwrap_or_else(|| panic!("{name} is declared: {said}"))
            .clone()
    };

    /* A list is its type, written the way the source wrote it, and `as const`
    is not part of the value. */
    assert_eq!(of("INTERACTIONS")["type"]["text"], "['native', 'light']");
    /* An object is `object`: the shape of its fields is nowhere written down. */
    assert_eq!(of("BOX")["type"]["text"], "object");
    /* A template literal carries a default and no type beside it. Calling it
    `string`, which was the first try, invented one. */
    let shader = of("FRAGMENT");
    assert!(shader.get("type").is_none(), "no type: {shader}");
    assert_eq!(shader["default"], "`#version 300 es void main() {}`");
}

/// What a module publishes, which is five rules and one of them a quirk.
///
/// Measured over the four tiers: sixteen hundred entries, all but one of which
/// these rules account for.
#[test]
fn a_module_publishes_its_statements_in_the_order_it_writes_them() {
    let sandbox = Sandbox::new("manifest-exports", None);
    let src = sandbox.0.join("src/badge");
    std::fs::create_dir_all(src.join("root")).expect("a source tree");
    std::fs::write(
        src.join("index.ts"),
        "export * from './root/badge-root.js'\n\
         export * from '@fusion.dev/helix-core'\n\
         export { hue, type Tone } from './root/badge-root.js'\n",
    )
    .expect("an index");
    std::fs::write(
        src.join("root/badge-root.ts"),
        "const hue = 'plum'\n\
         export type Tone = 'plain'\n\
         export interface Options { at: number }\n\
         @customElement('helix-badge')\n\
         export class HelixBadge extends HelixElement {}\n\
         export { hue }\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);
    let parsed: serde_json::Value = serde_json::from_str(&said).expect("a manifest");
    let of = |path: &str| {
        parsed["modules"]
            .as_array()
            .expect("the modules")
            .iter()
            .find(|one| one["path"] == path)
            .unwrap_or_else(|| panic!("{path} is a module: {said}"))["exports"]
            .clone()
    };

    /* A star re-export resolves its specifier against this module and drops the
    leading slash a superclass's module keeps; a bare package is said as one;
    and a named re-export keeps the specifier exactly as written. */
    let index = of("src/badge/index.ts");
    assert_eq!(
        index[0]["declaration"]["module"],
        "src/badge/root/badge-root.js"
    );
    assert_eq!(index[1]["declaration"]["package"], "@fusion.dev/helix-core");
    assert_eq!(index[2]["name"], "hue");
    assert_eq!(index[2]["declaration"]["module"], "./root/badge-root.js");
    /* A type in a clause is published; a type declaration is not. */
    assert_eq!(index[3]["name"], "Tone");
    assert_eq!(index.as_array().expect("the exports").len(), 4);

    /* The class, then the tag it registers, then the clause at the foot of the
    file: statements in the order they are written, so the name declared first
    is published last. */
    let root = of("src/badge/root/badge-root.ts");
    let said_by: Vec<(&str, &str)> = root
        .as_array()
        .expect("the exports")
        .iter()
        .map(|one| {
            (
                one["kind"].as_str().unwrap_or_default(),
                one["name"].as_str().unwrap_or_default(),
            )
        })
        .collect();
    assert_eq!(
        said_by,
        vec![
            ("js", "HelixBadge"),
            ("custom-element-definition", "helix-badge"),
            ("js", "hue"),
        ],
        "in statement order: {said}"
    );
}

/// A chain inside one package is followed all the way down.
///
/// Three classes in a row, each extending the one before, which is the shape
/// the first pass could not read: it resolved every class against the
/// declarations as parsed, so the middle one was given what its parent
/// declared rather than what its parent had, and the last one inherited the
/// shortfall. Ninety-nine of headless's differences were this.
#[test]
fn a_chain_inside_one_package_reaches_the_bottom_of_it() {
    let sandbox = Sandbox::new("manifest-chain", None);
    let src = sandbox.0.join("src/button");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("button.ts"),
        "export class HelixButton extends HelixElement {\n\
         \x20 label = 'Go'\n\
         }\n",
    )
    .expect("a source");
    std::fs::write(
        src.join("icon-button.ts"),
        "import { HelixButton } from './button.js'\n\
         export class HelixIconButton extends HelixButton {}\n",
    )
    .expect("a source");
    std::fs::write(
        src.join("copy-button.ts"),
        "import { HelixIconButton } from './icon-button.js'\n\
         export class HelixCopyButton extends HelixIconButton {}\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);
    let parsed: serde_json::Value = serde_json::from_str(&said).expect("a manifest");
    let members = |name: &str| {
        parsed["modules"]
            .as_array()
            .expect("the modules")
            .iter()
            .flat_map(|one| one["declarations"].as_array().expect("the declarations"))
            .find(|one| one["name"] == name)
            .unwrap_or_else(|| panic!("{name} is declared: {said}"))["members"]
            .clone()
    };

    /* The grandchild has the field, stamped with where it started rather than
    with the class it was copied through. */
    for name in ["HelixIconButton", "HelixCopyButton"] {
        let label = members(name)
            .as_array()
            .expect("the members")
            .iter()
            .find(|one| one["name"] == "label")
            .cloned()
            .unwrap_or_else(|| panic!("{name} has label: {said}"));
        assert_eq!(label["default"], "'Go'", "{name}: {said}");
        assert_eq!(label["inheritedFrom"]["name"], "HelixButton", "{name}");
    }
}

/// What a parameter carries beyond its name and its type.
#[test]
fn a_parameter_says_its_default_and_names_a_pattern_by_its_text() {
    let sandbox = Sandbox::new("manifest-parameters", None);
    let src = sandbox.0.join("src/note");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("note.ts"),
        "@customElement('helix-note')\n\
         export class HelixNote extends HelixElement {\n\
         \x20 markRead(next = true): boolean { return next }\n\
         \x20 moveTo(next: number, settled = false): void {}\n\
         \x20 arranged({ query, spec }: { query: string; spec: string }): void {}\n\
         }\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);
    let parsed: serde_json::Value = serde_json::from_str(&said).expect("a manifest");
    let of = |name: &str| {
        parsed["modules"][0]["declarations"][0]["members"]
            .as_array()
            .expect("the members")
            .iter()
            .find(|one| one["name"] == name)
            .unwrap_or_else(|| panic!("{name} is declared: {said}"))
            .clone()
    };

    /* A default is the initializer's text, and it stands in the signature too:
    a caller reading the signature is told what it may leave out. */
    let read = of("markRead");
    assert_eq!(read["parameters"][0]["default"], "true");
    assert_eq!(read["type"]["text"], "markRead(next = true) => boolean");
    /* A typed parameter keeps its type and a defaulted one its default. */
    assert_eq!(
        of("moveTo")["type"]["text"],
        "moveTo(next: number, settled = false) => void"
    );
    /* A pattern has no identifier to report, so it is named by its own text.
    Reading only identifiers dropped these parameters entirely. */
    let arranged = of("arranged");
    assert_eq!(arranged["parameters"][0]["name"], "{ query, spec }");
    assert_eq!(
        arranged["parameters"][0]["type"]["text"],
        "{ query: string; spec: string }"
    );
}

/// `@internal` takes a member out of the manifest.
#[test]
fn a_member_marked_internal_is_not_published() {
    let sandbox = Sandbox::new("manifest-internal", None);
    let src = sandbox.0.join("src/field");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("field.ts"),
        "export class HelixField extends HelixElement {\n\
         \x20 /** What a consumer binds to. */\n\
         \x20 disabled = false\n\
         \x20 /**\n\
         \x20  * The same question, answered for the component itself.\n\
         \x20  *\n\
         \x20  * @internal Read here and nowhere outside.\n\
         \x20  */\n\
         \x20 get isDisabled(): boolean { return this.disabled }\n\
         }\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);
    assert!(said.contains("\"disabled\""), "the public one: {said}");
    assert!(!said.contains("isDisabled"), "the internal one: {said}");
}

/// The attribute of an `@internal` field is published, and names no field.
#[test]
fn the_attribute_of_an_internal_field_names_no_field() {
    let sandbox = Sandbox::new("manifest-internal-attribute", None);
    let src = sandbox.0.join("src/field");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("field.ts"),
        "@customElement('helix-field')\n\
         export class HelixField extends HelixElement {\n\
         \x20 /**\n\
         \x20  * @internal The host's own name, observed.\n\
         \x20  */\n\
         \x20 @property({ attribute: 'aria-label' })\n\
         \x20 protected namedBy: string | null = null\n\
         }\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);
    let parsed: serde_json::Value = serde_json::from_str(&said).expect("a manifest");
    let class = &parsed["modules"][0]["declarations"][0];
    assert_eq!(class["attributes"][0]["name"], "aria-label", "{said}");
    assert!(
        class["attributes"][0].get("fieldName").is_none(),
        "the attribute names no field: {said}"
    );
    assert!(
        !said.contains("\"namedBy\""),
        "the field is not published: {said}"
    );
}

/// The attribute of a protected or private field names no field either, and
/// keeps the field's description, which is what describes it. A public
/// field's attribute still names its field.
#[test]
fn the_attribute_of_a_protected_field_names_no_field() {
    let sandbox = Sandbox::new("manifest-protected-attribute", None);
    let src = sandbox.0.join("src/field");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("field.ts"),
        "@customElement('helix-field')\n\
         export class HelixField extends HelixElement {\n\
         \x20 /**\n\
         \x20  * The name a screen reader says for the field.\n\
         \x20  */\n\
         \x20 @property({ attribute: 'aria-label' })\n\
         \x20 protected namedBy: string | null = null\n\
         \x20 /** Kept to the class. */\n\
         \x20 @property({ attribute: 'hint-id' })\n\
         \x20 private hintId = 'hint'\n\
         \x20 /** The visible label. */\n\
         \x20 @property()\n\
         \x20 label = ''\n\
         }\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);
    let parsed: serde_json::Value = serde_json::from_str(&said).expect("a manifest");
    let attributes = parsed["modules"][0]["declarations"][0]["attributes"]
        .as_array()
        .expect("the attributes")
        .clone();
    let of = |name: &str| {
        attributes
            .iter()
            .find(|one| one["name"] == name)
            .unwrap_or_else(|| panic!("{name} is published: {said}"))
            .clone()
    };
    assert!(of("aria-label").get("fieldName").is_none(), "{said}");
    assert_eq!(
        of("aria-label")["description"],
        "The name a screen reader says for the field.",
        "{said}"
    );
    assert!(of("hint-id").get("fieldName").is_none(), "{said}");
    assert_eq!(of("label")["fieldName"], "label", "{said}");
}

/// A field initialized from a constant beside it, and the attribute that
/// mirrors it, which do not say the same thing.
#[test]
fn a_constant_is_resolved_for_the_field_and_not_for_the_attribute() {
    let sandbox = Sandbox::new("manifest-constants", None);
    let src = sandbox.0.join("src/chat");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("message.ts"),
        "export const FAILED_LABEL = 'Not sent'\n\
         @customElement('helix-message')\n\
         export class HelixMessage extends HelixElement {\n\
         \x20 @property({ attribute: 'failed-label' })\n\
         \x20 failedLabel = FAILED_LABEL\n\
         }\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);
    let parsed: serde_json::Value = serde_json::from_str(&said).expect("a manifest");
    let class = parsed["modules"][0]["declarations"]
        .as_array()
        .expect("the declarations")
        .iter()
        .find(|one| one["name"] == "HelixMessage")
        .expect("the class")
        .clone();

    /* The field publishes the value, and its type follows from it: a reader of
    the reference page learns nothing from the name of a constant. */
    assert_eq!(class["members"][0]["default"], "'Not sent'");
    assert_eq!(class["members"][0]["type"]["text"], "string");
    /* The attribute is generated from the field as written, and says the name.
    It has no type either, the field's having come from the constant. */
    assert_eq!(class["attributes"][0]["default"], "FAILED_LABEL");
    assert!(
        class["attributes"][0].get("type").is_none(),
        "no type: {said}"
    );
}

/// `@summary` keeps the line breaks the author wrote, as `@description` does.
#[test]
fn a_summary_keeps_the_wrap_the_author_wrote() {
    let sandbox = Sandbox::new("manifest-summary", None);
    let src = sandbox.0.join("src/list");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("list.ts"),
        "/**\n\
         \x20* @summary Labels and their values, read as pairs: the details panel every\n\
         \x20* product has.\n\
         \x20*\n\
         \x20* @csspart mark - One part, whose sentence runs past the margin and\n\
         \x20* continues here.\n\
         \x20*/\n\
         export class HelixList extends HelixElement {}\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let parsed: serde_json::Value = serde_json::from_str(&out(&output)).expect("a manifest");
    let class = parsed["modules"][0]["declarations"][0].clone();
    assert_eq!(
        class["summary"],
        "Labels and their values, read as pairs: the details panel every\nproduct has."
    );
    /* Every other tag is one sentence, and the wrap is the file's width. */
    assert_eq!(
        class["cssParts"][0]["description"],
        "One part, whose sentence runs past the margin and continues here."
    );
}

/// Four rules about how a doc block and a directory are read.
#[test]
fn a_tag_and_a_file_name_are_read_the_way_the_analyzer_reads_them() {
    let sandbox = Sandbox::new("manifest-tags", None);
    let src = sandbox.0.join("src/axis");
    std::fs::create_dir_all(src.join(".examples")).expect("a source tree");
    std::fs::write(
        src.join("axis.ts"),
        "/**\n\
         \x20* Where the axis crosses.\n\
         \x20*\n\
         \x20* @param tilt - The angle, in degrees.\n\
         \x20* @returns The crossing, as a fraction.\n\
         \x20*/\n\
         export const exitOf = (tilt: number): number => tilt\n\
         /** Plain, with no tag about what it hands back. */\n\
         export const twice = (tilt: number): number => tilt * 2\n",
    )
    .expect("a source");
    for slug in ["preview", "compact", "compact-counts"] {
        std::fs::write(
            src.join(format!(".examples/{slug}.html")),
            format!("<!-- @summary The {slug} one. -->\n<helix-axis></helix-axis>\n"),
        )
        .expect("an example");
    }
    std::fs::create_dir_all(src.join("root")).expect("a root directory");
    std::fs::write(
        src.join("root/axis-root.ts"),
        "@customElement('helix-axis')\nexport class HelixAxis extends HelixElement {}\n",
    )
    .expect("a root");

    let output = run(&sandbox.0, &["manifest", "build", ".", "--tier", "styled"]);
    assert_eq!(code(&output), 0);
    let said = out(&output);
    let parsed: serde_json::Value = serde_json::from_str(&said).expect("a manifest");
    let all: Vec<serde_json::Value> = parsed["modules"]
        .as_array()
        .expect("the modules")
        .iter()
        .flat_map(|one| one["declarations"].as_array().expect("the declarations"))
        .cloned()
        .collect();
    let of = |name: &str| {
        all.iter()
            .find(|one| one["name"] == name)
            .unwrap_or_else(|| panic!("{name} is declared: {said}"))
            .clone()
    };

    /* The dash between a `@param`'s name and its sentence is punctuation. */
    assert_eq!(
        of("exitOf")["parameters"][0]["description"],
        "The angle, in degrees."
    );
    /* `@returns` takes the annotation's place and says nothing, where a
    declaration without the tag keeps what the signature states. */
    assert_eq!(of("exitOf")["return"]["type"]["text"], "");
    assert_eq!(of("twice")["return"]["type"]["text"], "number");
    /* Examples read by file name, so the dash sorts before the dot. */
    let axis = of("HelixAxis");
    let slugs: Vec<&str> = axis["helix"]["examples"]
        .as_array()
        .expect("the examples")
        .iter()
        .map(|one| one["slug"].as_str().unwrap_or_default())
        .collect();
    assert_eq!(slugs, vec!["preview", "compact-counts", "compact"]);
}

/// A class that took another's stylesheet answers its hooks.
///
/// Borrowing a stylesheet is not inheritance, not a mixin and not a part, and
/// no manifest field has a name for it: the rules reading the lender's hooks
/// are in the borrower's shadow root because it put them there.
#[test]
fn a_class_that_borrowed_a_stylesheet_answers_its_hooks() {
    let sandbox = Sandbox::new("manifest-borrowed", None);
    let src = sandbox.0.join("src");
    std::fs::create_dir_all(src.join("copy-button")).expect("a source tree");
    std::fs::create_dir_all(src.join("icon-button")).expect("a source tree");
    std::fs::write(
        src.join("icon-button/icon-button.ts"),
        "/**\n\
         \x20* @cssproperty --icon-button-size - Edge length of the control.\n\
         \x20* @cssproperty --icon-button-shadow - What it casts.\n\
         \x20*/\n\
         @customElement('helix-icon-button')\n\
         export class HelixIconButton extends HelixElement {}\n",
    )
    .expect("a source");
    std::fs::write(
        src.join("copy-button/copy-button.ts"),
        "import { HelixIconButton } from '../icon-button/icon-button.js'\n\
         /**\n\
         \x20* @cssproperty --icon-button-size - Said here, and said first.\n\
         \x20*/\n\
         @customElement('helix-copy-button')\n\
         export class HelixCopyButton extends HelixElement {\n\
         \x20 static override styles = [HelixIconButton.styles, styles].flat()\n\
         }\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);
    let parsed: serde_json::Value = serde_json::from_str(&said).expect("a manifest");
    let borrower = parsed["modules"]
        .as_array()
        .expect("the modules")
        .iter()
        .flat_map(|one| one["declarations"].as_array().expect("the declarations"))
        .find(|one| one["name"] == "HelixCopyButton")
        .expect("the borrower")
        .clone();
    let hooks = borrower["cssProperties"].as_array().expect("the hooks");

    /* The borrower's own wins and is first: it documents the hook against the
    component a reader is reading about, and two entries would print the row
    twice. The rest follow, naming the lender. */
    assert_eq!(hooks.len(), 2, "one of each: {said}");
    assert_eq!(hooks[0]["name"], "--icon-button-size");
    assert_eq!(hooks[0]["description"], "Said here, and said first.");
    assert!(hooks[0].get("inheritedFrom").is_none(), "its own: {said}");
    assert_eq!(hooks[1]["name"], "--icon-button-shadow");
    assert_eq!(hooks[1]["inheritedFrom"]["name"], "HelixIconButton");
}

/// Two rules about what comes down a chain and what does not.
#[test]
fn a_stamp_names_the_furthest_link_and_a_nameless_entry_stays_put() {
    let sandbox = Sandbox::new("manifest-furthest", None);
    let src = sandbox.0.join("src/field");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("field.ts"),
        "import { MixinNear, MixinFar } from '@fusion.dev/helix-core'\n\
         export class HelixField extends MixinNear(MixinFar(HelixElement)) {}\n",
    )
    .expect("a source");
    std::fs::write(
        sandbox.0.join("core.json"),
        r#"{"modules":[{"path":"src/mixins/near.ts","declarations":[
          {"name":"MixinNear","members":[{"name":"requestValue"}],
           "events":[{"type":{"text":"HelixActivateEvent"}}]}]},
          {"path":"src/mixins/far.ts","declarations":[
          {"name":"MixinFar","members":[{"name":"requestValue"}]}]}]}"#,
    )
    .expect("a manifest");

    let output = run(
        &sandbox.0,
        &[
            "manifest",
            "build",
            ".",
            "--dependency",
            "@fusion.dev/helix-core=core.json",
        ],
    );
    assert_eq!(code(&output), 0);
    let said = out(&output);
    let parsed: serde_json::Value = serde_json::from_str(&said).expect("a manifest");
    let field = parsed["modules"][0]["declarations"][0].clone();

    /* Both links declare the name and the stamp says the further one, because
    a stamp names where an entry started rather than where it was picked up. */
    assert_eq!(field["members"][0]["name"], "requestValue");
    assert_eq!(field["members"][0]["inheritedFrom"]["name"], "MixinFar");
    /* A nameless entry is a record of what the analyzer saw rather than
    anything a consumer can reach, and it does not come down. */
    assert!(field.get("events").is_none(), "no events: {said}");
}

/// Which of a chain's links an inherited entry takes its words from.
///
/// Two rules, and between them they read all twenty-four entries in the
/// library whose parent and origin disagree. Three earlier attempts read
/// seven, twenty and twenty-two.
#[test]
fn an_inherited_entry_takes_the_words_of_the_nearest_link_that_wrote_them() {
    let sandbox = Sandbox::new("manifest-nearest", None);
    let src = sandbox.0.join("src");
    std::fs::create_dir_all(src.join("input")).expect("a source tree");
    std::fs::create_dir_all(src.join("copy")).expect("a source tree");
    std::fs::write(
        src.join("input/input.ts"),
        "import { HelixHeadlessInput } from '@fusion.dev/helix-headless/input'\n\
         export class HelixInput extends HelixHeadlessInput {}\n",
    )
    .expect("a source");
    std::fs::write(
        src.join("copy/copy.ts"),
        "import { MixinSurface } from '@fusion.dev/helix-core'\n\
         import { HelixHeadlessCopy } from '@fusion.dev/helix-headless/copy'\n\
         export class HelixCopy extends MixinSurface(HelixHeadlessCopy) {}\n",
    )
    .expect("a source");
    std::fs::write(
        sandbox.0.join("core.json"),
        r#"{"modules":[
          {"path":"src/mixins/near.ts","declarations":[
            {"name":"MixinNear","members":[{"name":"requestValue","description":"The near one."}]}]},
          {"path":"src/mixins/far.ts","declarations":[
            {"name":"MixinFar","members":[{"name":"requestValue","description":"The far one."}]}]},
          {"path":"src/mixins/surface.ts","declarations":[{"name":"MixinSurface","members":[]}]}]}"#,
    )
    .expect("a manifest");
    std::fs::write(
        sandbox.0.join("headless.json"),
        r#"{"modules":[
          {"path":"src/input/input.ts","declarations":[
            {"name":"HelixHeadlessInput",
             "mixins":[{"name":"MixinNear"},{"name":"MixinFar"}],
             "members":[{"name":"requestValue","description":"The parent's own.",
               "inheritedFrom":{"name":"MixinFar","module":"src/mixins/far.ts"}}]}]},
          {"path":"src/copy/copy.ts","declarations":[
            {"name":"HelixHeadlessCopy","mixins":[],
             "members":[{"name":"label","description":"The parent's own.",
               "inheritedFrom":{"name":"MixinFar","module":"src/mixins/far.ts"}}]}]}]}"#,
    )
    .expect("a manifest");

    let output = run(
        &sandbox.0,
        &[
            "manifest",
            "build",
            ".",
            "--dependency",
            "@fusion.dev/helix-core=core.json",
            "--dependency",
            "@fusion.dev/helix-headless=headless.json",
        ],
    );
    assert_eq!(code(&output), 0);
    let said = out(&output);
    let parsed: serde_json::Value = serde_json::from_str(&said).expect("a manifest");
    let of = |name: &str| {
        parsed["modules"]
            .as_array()
            .expect("the modules")
            .iter()
            .flat_map(|one| one["declarations"].as_array().expect("the declarations"))
            .find(|one| one["name"] == name)
            .unwrap_or_else(|| panic!("{name} is declared: {said}"))
            .clone()
    };

    /* Extending outright reads past the parent's own words to whoever wrote
    them, and takes the nearest of the parent's mixins that did: the stamp
    says where the entry started and the words are the last to be written. */
    let input = of("HelixInput")["members"][0].clone();
    assert_eq!(input["description"], "The near one.");
    assert_eq!(input["inheritedFrom"]["name"], "MixinFar");
    /* A mixin of the child's puts the parent back in the chain, so the
    parent's own words stand. */
    let copy = of("HelixCopy")["members"][0].clone();
    assert_eq!(copy["description"], "The parent's own.");
}

/// An inherited entry read where it started keeps the parent's default,
/// which is the value the class holds. The headless combobox declares
/// `static words = 'helix-combobox'` over the mixin's empty one, and the
/// styled combobox published the mixin's, so `words.d.ts` filed it under an
/// empty key. Found through the parent's mixins and through the stamp alone.
#[test]
fn an_inherited_entry_keeps_the_default_its_parent_declares() {
    let sandbox = Sandbox::new("manifest-parent-default", None);
    let src = sandbox.0.join("src");
    std::fs::create_dir_all(src.join("combobox")).expect("a source tree");
    std::fs::create_dir_all(src.join("listbox")).expect("a source tree");
    std::fs::write(
        src.join("combobox/combobox.ts"),
        "import { HelixHeadlessCombobox } from '@fusion.dev/helix-headless/combobox'\n\
         export class HelixCombobox extends HelixHeadlessCombobox {}\n",
    )
    .expect("a source");
    std::fs::write(
        src.join("listbox/listbox.ts"),
        "import { HelixHeadlessListbox } from '@fusion.dev/helix-headless/listbox'\n\
         export class HelixListbox extends HelixHeadlessListbox {}\n",
    )
    .expect("a source");
    std::fs::write(
        sandbox.0.join("core.json"),
        r#"{"modules":[
          {"path":"src/mixins/tokens.ts","declarations":[
            {"name":"MixinTokens","members":[
              {"name":"words","static":true,"default":"''","description":"The mixin's."}]}]},
          {"path":"src/mixins/collection.ts","declarations":[
            {"name":"MixinCollection","members":[
              {"name":"emptyText","default":"'Nothing to show'","description":"The mixin's."}]}]}]}"#,
    )
    .expect("a manifest");
    std::fs::write(
        sandbox.0.join("headless.json"),
        r#"{"modules":[
          {"path":"src/combobox/combobox.ts","declarations":[
            {"name":"HelixHeadlessCombobox","mixins":[{"name":"MixinTokens"}],
             "members":[{"name":"words","static":true,"default":"'helix-combobox'",
               "inheritedFrom":{"name":"MixinTokens","module":"src/mixins/tokens.ts"}}]}]},
          {"path":"src/listbox/listbox.ts","declarations":[
            {"name":"HelixHeadlessListbox",
             "members":[{"name":"emptyText","default":"'No matches'",
               "inheritedFrom":{"name":"MixinCollection","module":"src/mixins/collection.ts"}}]}]}]}"#,
    )
    .expect("a manifest");

    let output = run(
        &sandbox.0,
        &[
            "manifest",
            "build",
            ".",
            "--dependency",
            "@fusion.dev/helix-core=core.json",
            "--dependency",
            "@fusion.dev/helix-headless=headless.json",
        ],
    );
    assert_eq!(code(&output), 0);
    let said = out(&output);
    let parsed: serde_json::Value = serde_json::from_str(&said).expect("a manifest");
    let member = |class: &str| {
        parsed["modules"]
            .as_array()
            .expect("the modules")
            .iter()
            .flat_map(|one| one["declarations"].as_array().expect("the declarations"))
            .find(|one| one["name"] == class)
            .unwrap_or_else(|| panic!("{class} is declared: {said}"))["members"][0]
            .clone()
    };

    let words = member("HelixCombobox");
    assert_eq!(words["default"], "'helix-combobox'", "{said}");
    assert_eq!(words["description"], "The mixin's.", "{said}");
    assert_eq!(words["inheritedFrom"]["name"], "MixinTokens", "{said}");
    let empty = member("HelixListbox");
    assert_eq!(empty["default"], "'No matches'", "{said}");
    assert_eq!(empty["description"], "The mixin's.", "{said}");
}

/// What the analyzer sees dispatched, and who keeps it.
///
/// It records an event for every `dispatchEvent` it can see, and a call inside
/// a mixin cannot be named correctly, so an event with no description came
/// from inference rather than from an `@event` tag. A component publishes only
/// what it declared; a mixin keeps what was inferred on it.
#[test]
fn an_inferred_event_stands_on_a_mixin_and_not_on_a_component() {
    let sandbox = Sandbox::new("manifest-dispatch", None);
    let src = sandbox.0.join("src/field");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("field.ts"),
        "export const MixinChecked = <T>(Base: T) => {\n\
         \x20 class Checked extends Base {\n\
         \x20   toggle() {\n\
         \x20     this.dispatchEvent(new Event('input', { bubbles: true }))\n\
         \x20     this.dispatchEvent(new HelixActivateEvent({ value: 1 }))\n\
         \x20   }\n\
         \x20 }\n\
         \x20 return Checked\n\
         }\n\
         /**\n\
         \x20* @event {HelixSelectEvent} helix-select - Said out loud.\n\
         \x20*/\n\
         @customElement('helix-field')\n\
         export class HelixField extends HelixElement {\n\
         \x20 pick() {\n\
         \x20   this.dispatchEvent(new Event('change', { bubbles: true }))\n\
         \x20 }\n\
         }\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);
    let parsed: serde_json::Value = serde_json::from_str(&said).expect("a manifest");
    let of = |name: &str| {
        parsed["modules"][0]["declarations"]
            .as_array()
            .expect("the declarations")
            .iter()
            .find(|one| one["name"] == name)
            .unwrap_or_else(|| panic!("{name} is declared: {said}"))
            .clone()
    };

    /* On a mixin both stand: the named one from its string argument, the other
    with a type and no name, the first argument being no help. */
    let mixin = of("MixinChecked");
    assert_eq!(mixin["events"][0]["name"], "input");
    assert_eq!(mixin["events"][0]["type"]["text"], "Event");
    assert_eq!(mixin["events"][1]["type"]["text"], "HelixActivateEvent");
    assert!(mixin["events"][1].get("name").is_none(), "{said}");

    /* On a component only what it declared, and the list stays behind as an
    empty one where everything in it was inferred. */
    let field = of("HelixField");
    let events = field["events"].as_array().expect("the events");
    assert_eq!(events.len(), 1, "{said}");
    assert_eq!(events[0]["name"], "helix-select");
}

/// A tag registered by a call is a definition too.
///
/// There is one such call in the library and it is inside the decorator every
/// other component registers through, so what it publishes is the identifiers
/// as written rather than anything they stand for at run time: the analyzer's
/// own bug rather than its rule, reproduced because this is held to its
/// output.
#[test]
fn a_tag_registered_by_a_call_is_a_definition() {
    let sandbox = Sandbox::new("manifest-define", None);
    let src = sandbox.0.join("src/utils");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("custom-element.ts"),
        "/* Prose mentioning customElements.define(one, two) and no more. */\n\
         export const customElement =\n\
         \x20 (tagName: string) =>\n\
         \x20 (target: CustomElementConstructor): void => {\n\
         \x20   customElements.define(tagName, target)\n\
         \x20 }\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);
    let parsed: serde_json::Value = serde_json::from_str(&said).expect("a manifest");
    let exports = parsed["modules"][0]["exports"]
        .as_array()
        .expect("the exports");

    /* The definition follows whatever the statement itself publishes, and the
    call written in prose above is not one: the text is read with its comments
    blanked. */
    assert_eq!(exports.len(), 2, "{said}");
    assert_eq!(exports[0]["name"], "customElement");
    assert_eq!(exports[1]["kind"], "custom-element-definition");
    assert_eq!(exports[1]["name"], "tagName");
    assert_eq!(exports[1]["declaration"]["name"], "target");
}

/// A tag written as a string is the tag, and the class it registers is an
/// element with that `tagName`, exported or not. The guide to building on the
/// headless tier registers this way, and the quotes left no typings.
#[test]
fn a_tag_registered_by_a_call_with_a_string_names_its_class() {
    let sandbox = Sandbox::new("manifest-define-literal", None);
    let src = sandbox.0.join("src/combobox");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("combobox.ts"),
        "import { HelixHeadlessCombobox } from '@fusion.dev/helix-headless/combobox'\n\
         export class AcmeCombobox extends HelixHeadlessCombobox {\n\
         \x20 static override tier = 'acme-'\n\
         }\n\
         customElements.define('acme-combobox', AcmeCombobox)\n\
         class AcmeOption extends HTMLElement {}\n\
         customElements.define(\"acme-option\", AcmeOption)\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);
    let parsed: serde_json::Value = serde_json::from_str(&said).expect("a manifest");
    let module = &parsed["modules"][0];
    let definitions: Vec<(String, String)> = module["exports"]
        .as_array()
        .expect("the exports")
        .iter()
        .filter(|one| one["kind"] == "custom-element-definition")
        .map(|one| {
            (
                one["name"].as_str().unwrap_or_default().to_owned(),
                one["declaration"]["name"]
                    .as_str()
                    .unwrap_or_default()
                    .to_owned(),
            )
        })
        .collect();
    assert_eq!(
        definitions,
        [
            ("acme-combobox".to_owned(), "AcmeCombobox".to_owned()),
            ("acme-option".to_owned(), "AcmeOption".to_owned()),
        ],
        "{said}"
    );
    let class = |name: &str| {
        module["declarations"]
            .as_array()
            .expect("the declarations")
            .iter()
            .find(|one| one["name"] == name)
            .unwrap_or_else(|| panic!("{name} is declared: {said}"))
            .clone()
    };
    assert_eq!(class("AcmeCombobox")["tagName"], "acme-combobox", "{said}");
    assert_eq!(class("AcmeCombobox")["customElement"], true, "{said}");
    assert_eq!(class("AcmeOption")["tagName"], "acme-option", "{said}");
}

/// A manifest says which package and version it describes, from the
/// `package.json` beside the sources, and says nothing where there is none.
#[test]
fn a_manifest_names_the_package_and_version_it_describes() {
    let sandbox = Sandbox::new("manifest-version", None);
    let src = sandbox.0.join("src/badge/root");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("badge-root.ts"),
        "/**\n * A badge.\n *\n * @summary Says one word.\n */\n@customElement('helix-badge')\nexport class HelixBadge extends HelixElement {}\n",
    )
    .expect("a source");

    let bare = run(&sandbox.0, &["manifest", "build", ".", "--tier", "styled"]);
    assert_eq!(code(&bare), 0);
    let without: serde_json::Value = serde_json::from_str(&out(&bare)).expect("json");
    assert!(without.get("helix").is_none(), "{without}");

    std::fs::write(
        sandbox.0.join("package.json"),
        r#"{ "name": "@fusion.dev/helix", "version": "0.136.0" }"#,
    )
    .expect("a package.json");
    let named = run(&sandbox.0, &["manifest", "build", ".", "--tier", "styled"]);
    assert_eq!(code(&named), 0);
    let with: serde_json::Value = serde_json::from_str(&out(&named)).expect("json");
    assert_eq!(
        with["helix"],
        serde_json::json!({ "package": "@fusion.dev/helix", "version": "0.136.0" })
    );
}

/// The keys come out in the analyzer's order, which is not one anyone chose.
///
/// It is a trace of that tool's own execution: a class begins as a literal
/// with ten keys in it, the empty lists among them are deleted, and what comes
/// after lands in the order the plugin that set it ran. The four tiers' files
/// are byte for byte what the analyzer writes, and this is the shape of it.
#[test]
fn a_manifest_is_written_in_the_order_the_analyzer_writes_one() {
    let sandbox = Sandbox::new("manifest-order", None);
    let src = sandbox.0.join("src/badge/root");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("badge-root.ts"),
        "/**\n\
         \x20* A badge.\n\
         \x20*\n\
         \x20* @summary Says one word.\n\
         \x20* @csspart mark - The mark.\n\
         \x20*/\n\
         @customElement('helix-badge')\n\
         export class HelixBadge extends HelixElement {\n\
         \x20 /** What it says. */\n\
         \x20 @property({ reflect: true })\n\
         \x20 readonly label = 'New'\n\
         \x20 /** Says it again. */\n\
         \x20 announce(twice = false): boolean { return twice }\n\
         }\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", ".", "--tier", "styled"]);
    assert_eq!(code(&output), 0);
    let said = out(&output);
    let keys = |at: &str, upto: &str| {
        let from = said.find(at).unwrap_or_else(|| panic!("{at}: {said}"));
        let to = said[from..].find(upto).map_or(said.len(), |one| from + one);
        said[from..to]
            .lines()
            .filter_map(|line| line.trim().strip_prefix('"')?.split('"').next())
            .filter(|one| !one.is_empty())
            .collect::<Vec<&str>>()
    };

    /* The document, then a module: `schemaVersion` leads because the analyzer
    writes it first, not because it sorts first. */
    assert_eq!(
        &keys("\"schemaVersion\"", "\"declarations\"")[..4],
        ["schemaVersion", "readme", "modules", "kind"]
    );
    /* The class: the template's ten in their own order, with the lists it
    filled kept and the empty ones gone, then the heritage, the summary, the
    block, the tag, and the two paths a plugin writes once inheritance has
    finished. */
    let class = keys("\"kind\": \"class\"", "\"exports\"");
    let shape: Vec<&str> = class
        .into_iter()
        .filter(|one| {
            [
                "kind",
                "description",
                "name",
                "cssParts",
                "members",
                "attributes",
                "superclass",
                "summary",
                "helix",
                "tagName",
                "customElement",
                "modulePath",
                "definitionPath",
            ]
            .contains(one)
        })
        .collect();
    assert_eq!(shape.first(), Some(&"kind"), "{said}");
    for (before, after) in [
        ("description", "name"),
        ("name", "cssParts"),
        ("cssParts", "members"),
        ("members", "superclass"),
        ("superclass", "summary"),
        ("summary", "helix"),
        ("helix", "tagName"),
        ("tagName", "customElement"),
        ("customElement", "modulePath"),
        ("modulePath", "definitionPath"),
    ] {
        let at = |one: &str| shape.iter().position(|two| *two == one);
        assert!(
            at(before) < at(after),
            "{before} before {after}: {shape:?}\n{said}"
        );
    }
}

/// A family's source path is the repository's, however the command was run.
///
/// `helix/headless/src/accordion` from the root and `./src/accordion` from the
/// package are the same directory, and the manifest is read by someone opening
/// a checkout, so it says the first either way. Running `analyze` from each
/// package's own directory, which is what replacing the analyzer meant, wrote
/// the second until this.
#[test]
fn a_source_path_is_the_repository_s_wherever_it_was_asked_from() {
    let sandbox = Sandbox::new("manifest-rooted", None);
    let package = sandbox.0.join("helix/tier");
    std::fs::create_dir_all(package.join("src/badge/root")).expect("a source tree");
    std::fs::write(
        package.join("src/badge/root/badge-root.ts"),
        "@customElement('helix-badge')\nexport class HelixBadge extends HelixElement {}\n",
    )
    .expect("a source");

    let source = |from: &std::path::Path, argument: &str| {
        let output = run(from, &["manifest", "build", argument, "--tier", "styled"]);
        assert_eq!(code(&output), 0, "{}", err(&output));
        let parsed: serde_json::Value = serde_json::from_str(&out(&output)).expect("a manifest");
        parsed["modules"][0]["declarations"][0]["helix"]["source"].clone()
    };
    assert_eq!(source(&sandbox.0, "helix/tier"), "helix/tier/src/badge");
    assert_eq!(source(&package, "."), "helix/tier/src/badge");
    /* A package at the root of its repository names its source from there. */
    assert_eq!(
        source(&sandbox.0.join("helix"), "../helix/tier"),
        "helix/tier/src/badge"
    );
}

/// A name a reader can substitute is written out; one they cannot is left.
///
/// The three places an alias lives, in one tree: the file that uses it, a file
/// beside it, and the package it was imported from. What is not a union of
/// literals stays the name it was written as, which is the platform's types and
/// the shapes whose name is the honest answer.
#[test]
fn a_named_union_is_written_out_wherever_its_alias_lives() {
    let sandbox = Sandbox::new("manifest-unions", None);
    let src = sandbox.0.join("src/field");
    std::fs::create_dir_all(&src).expect("a source tree");
    let core = sandbox.0.join("node_modules/@acme/core/src");
    std::fs::create_dir_all(&core).expect("a dependency tree");
    std::fs::write(
        core.join("floating.ts"),
        "export type Placement =\n  | 'bottom'\n  | 'top'\n",
    )
    .expect("a dependency source");
    std::fs::write(
        src.join("tone.ts"),
        "export type Tone = 'danger' | 'info'\n",
    )
    .expect("a source beside it");
    std::fs::write(
        src.join("field.ts"),
        "import { type Placement } from '@acme/core'\n\
         import type { Tone } from './tone.js'\n\
         export type FieldType = 'email' | 'text'\n\
         @customElement('helix-field')\n\
         export class HelixField extends HelixElement {\n\
         \x20 @property() type: FieldType = 'text'\n\
         \x20 @property() tone?: Tone\n\
         \x20 @property() placement: Placement = 'top'\n\
         \x20 @property() behavior: ScrollBehavior = 'smooth'\n\
         \x20 watcher?: ResizeObserver\n\
         }\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let said = out(&output);
    let parsed: serde_json::Value = serde_json::from_str(&said).expect("a manifest");
    let class = parsed["modules"]
        .as_array()
        .expect("the modules")
        .iter()
        .flat_map(|one| one["declarations"].as_array().cloned().unwrap_or_default())
        .find(|one| one["name"] == "HelixField")
        .expect("the class");
    let typed = |name: &str, list: &str| -> String {
        class[list]
            .as_array()
            .expect("the list")
            .iter()
            .find(|one| one["name"] == name)
            .and_then(|one| one["type"]["text"].as_str().map(ToOwned::to_owned))
            .unwrap_or_default()
    };

    /* Declared in the file that uses it, in a file beside it, and in the
    package the import names: each is a substitution a reader can make. */
    assert_eq!(typed("type", "members"), "'email' | 'text'");
    assert_eq!(typed("tone", "members"), "'danger' | 'info' | undefined");
    assert_eq!(typed("placement", "members"), "'bottom' | 'top'");
    /* The attribute carries what the field says, which is the surface a
    consumer types into and the reason any of this is written out. */
    assert_eq!(typed("placement", "attributes"), "'bottom' | 'top'");
    /* The platform's type and a class are names with no values under them, and
    a name is the honest answer rather than a failure to resolve. */
    assert_eq!(typed("behavior", "members"), "ScrollBehavior");
    assert_eq!(typed("watcher", "members"), "ResizeObserver | undefined");
}

/// A union that is not all literals is left as the name it was written as.
#[test]
fn a_union_with_a_name_in_it_is_not_written_out() {
    let sandbox = Sandbox::new("manifest-unions-partial", None);
    let src = sandbox.0.join("src/stop");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("stop.ts"),
        "export type Side = 'left' | 'right'\n\
         export type Anchored = Side | 'center'\n\
         export type Derived = (typeof STOPS)[number]\n\
         @customElement('helix-stop')\n\
         export class HelixStop extends HelixElement {\n\
         \x20 @property() at?: Anchored\n\
         \x20 @property() from?: Derived\n\
         }\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let parsed: serde_json::Value = serde_json::from_str(&out(&output)).expect("a manifest");
    let members = parsed["modules"][0]["declarations"]
        .as_array()
        .expect("the declarations")
        .iter()
        .find(|one| one["name"] == "HelixStop")
        .expect("the class")["members"]
        .clone();
    /* Half a union written out would publish a shorter list than the type
    takes, which reads as the whole of it and is worse than the name. */
    assert_eq!(members[0]["type"]["text"], "Anchored | undefined");
    assert_eq!(members[1]["type"]["text"], "Derived | undefined");
}

/// The render graph is published rather than derived and thrown away.
///
/// **What a consumer has to register, and cannot see.** A component that
/// interpolates another family's tag gives them two things to define; an
/// unregistered element is an inert inline box, so the second one is invisible
/// until something looks like it failed to open.
#[test]
fn a_component_publishes_the_families_its_template_renders() {
    let sandbox = Sandbox::new("manifest-renders", None);
    let src = sandbox.0.join("src/combobox/root");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("combobox-root.ts"),
        "@customElement('helix-combobox')\n\
         export class HelixCombobox extends HelixElement {\n\
         \x20 override render() {\n\
         \x20   /* this.tag('commented') is not read */\n\
         \x20   const listbox = this.tag('listbox')\n\
         \x20   return html`<${listbox}><${this.tag('tag')}></${this.tag('tag')}></${listbox}>`\n\
         \x20 }\n\
         }\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    assert_eq!(code(&output), 0);
    let parsed: serde_json::Value = serde_json::from_str(&out(&output)).expect("a manifest");
    let class = parsed["modules"][0]["declarations"]
        .as_array()
        .expect("the declarations")
        .iter()
        .find(|one| one["name"] == "HelixCombobox")
        .expect("the class");

    /* Sorted and said once, whatever order a template renders them in and
    however many call sites name the same family. */
    assert_eq!(class["helix"]["renders"][0], "listbox");
    assert_eq!(class["helix"]["renders"][1], "tag");
    assert_eq!(
        class["helix"]["renders"].as_array().map(Vec::len),
        Some(2),
        "a comment names a third and is not one"
    );
}

/// A class that renders nothing carries no list at all.
#[test]
fn a_component_that_renders_no_family_says_nothing() {
    let sandbox = Sandbox::new("manifest-renders-none", None);
    let src = sandbox.0.join("src/badge/root");
    std::fs::create_dir_all(&src).expect("a source tree");
    std::fs::write(
        src.join("badge-root.ts"),
        "@customElement('helix-badge')\n\
         export class HelixBadge extends HelixElement {}\n",
    )
    .expect("a source");

    let output = run(&sandbox.0, &["manifest", "build", "."]);
    let parsed: serde_json::Value = serde_json::from_str(&out(&output)).expect("a manifest");
    let class = parsed["modules"][0]["declarations"]
        .as_array()
        .expect("the declarations")
        .iter()
        .find(|one| one["name"] == "HelixBadge")
        .expect("the class");
    assert!(
        class["helix"].get("renders").is_none(),
        "no empty list: {}",
        class["helix"]
    );
}
