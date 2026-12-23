//! `helix visual accept`: the captures a test run left in its report, written
//! into the baselines they failed against.
//!
//! **No second run.** A failed shot's capture is in the run's report already,
//! taken in the environment the baselines are compared in. Taking it again
//! costs a run, and the new picture can differ from the one a reviewer looked
//! at. So the capture in the report is the one that becomes the baseline.
//!
//! **Only from the commit that was pictured.** A capture shows the code it was
//! taken from. Accepted into a checkout of other code, it becomes a baseline
//! for a page nobody pictured, so a run of another commit is refused unless
//! `--any-commit` says the difference is known.
//!
//! **Only into baselines.** Each record names the files it would write, and a
//! record can come from an artifact that any branch can upload. A path is
//! written only when it stays inside the repository, is in no `.git` or
//! `.github` folder, and names a picture or an accessibility snapshot, and what
//! is written has to be one: a workflow named `x.aria.yml` would otherwise run
//! with the repository's secrets. **Not held to the paths the config makes**,
//! because a new entry has no baseline yet, and finding a server's or a
//! Storybook's entries needs it running, which an accept does without. A capture is read only from the record's own folder:
//! a record naming `/proc/self/environ` as its picture would otherwise commit
//! the job's token as a baseline.
//!
//! **Only what still stands.** A run keeps the artifacts of every attempt, so a
//! shard that failed and then passed still has the captures it failed with.
//! They are left once a later attempt has run that shard, and kept while it
//! has not.
//!
//! **The environment fingerprint is left alone.** A run whose environment
//! differs from the fingerprint compares nothing and leaves no capture, so
//! every capture accepted here was taken in the environment the fingerprint
//! names.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use fusion_rules::error::{Failure, Outcome};
use fusion_rules::exit::Code;
use serde_json::{json, Value};

use crate::out::say;

/// The report directory read when none is named: the config's default.
const REPORT: &str = ".helix/visual";

/// What the name of an artifact `--run` downloads starts with: the reports and
/// run records the GitHub Action uploads, and any other named the same way.
const ARTIFACTS: &str = "visual-";

/// What a run record's name starts with, before its shard.
const RECORD: &str = "visual-run-";

/// What a report's name starts with, before its shard: the Action's, and the
/// one Fusion's own checks write.
const REPORTS: [&str; 2] = ["visual-report-", "visual-diffs-"];

/// What `helix visual accept` was asked.
pub struct Options<'a> {
    pub any_commit: bool,
    pub reports: &'a [PathBuf],
    pub run: Option<&'a str>,
}

/// One failed shot in a record.
struct Shot {
    detail: String,
    entry: String,
    /// The capture or snapshot in the report, when the record has one.
    file: Option<PathBuf>,
    /// Where it is kept in the repository, as the record names it.
    keep: Option<String>,
    /// The shot's name, such as `wide`.
    name: String,
}

/// A record, and the commit it pictured.
struct Record {
    head: String,
    path: PathBuf,
    shots: Vec<Shot>,
}

/// The top of the git repository `dir` is in, when it is in one.
pub(crate) fn root(dir: &Path) -> Option<PathBuf> {
    let output = Command::new("git")
        .current_dir(dir)
        .args(["rev-parse", "--show-toplevel"])
        .output()
        .ok()
        .filter(|output| output.status.success())?;
    let top = String::from_utf8_lossy(&output.stdout).trim().to_string();
    fs::canonicalize(top).ok()
}

/// The commit checked out at `root`.
fn checked_out(root: &Path) -> String {
    Command::new("git")
        .current_dir(root)
        .args(["rev-parse", "HEAD"])
        .output()
        .ok()
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_string())
        .unwrap_or_default()
}

/// Whether a record's `keep` may be written: a relative path that stays
/// inside the repository, out of the folders git and GitHub read, and names a
/// picture or an accessibility snapshot. Case is ignored for those folders, as
/// macOS and Windows ignore it, and so are the dots and spaces Windows drops
/// from the end of a name.
/// The record writes `/` on every platform, so the path is read as written:
/// `Path` would drop a `.` it holds.
#[allow(clippy::case_sensitive_file_extension_comparisons)] // The Action commits `*.png`, which git matches by case.
pub(crate) fn writable(keep: &str) -> bool {
    !keep.contains('\\')
        && !keep.contains(':')
        && keep
            .split('/')
            .all(|part| !part.is_empty() && part != "." && part != ".." && !reserved(part))
        && (keep.ends_with(".png") || keep.ends_with(".aria.yml"))
        && !keep.ends_with(".diff.png")
}

/// Whether a folder's name is one git or GitHub reads its own files from.
fn reserved(part: &str) -> bool {
    let name = part.trim_end_matches(['.', ' ']);
    name.eq_ignore_ascii_case(".git") || name.eq_ignore_ascii_case(".github")
}

/// Whether `bytes` are what `keep` names: a PNG that decodes, or a list of
/// elements as Playwright writes a snapshot. A list is never a workflow or
/// another tool's settings, which are a mapping at the top.
#[allow(clippy::case_sensitive_file_extension_comparisons)] // `writable` has held it to the case.
fn fits(keep: &str, bytes: &[u8]) -> bool {
    if keep.ends_with(".png") {
        return crate::image::decode(bytes).is_ok();
    }
    std::str::from_utf8(bytes).is_ok_and(|text| {
        let mut lines = text.lines().filter(|line| !line.trim().is_empty());
        lines.next().is_none_or(|first| first.starts_with("- "))
            && lines.all(|line| line.starts_with("- ") || line.starts_with(' '))
    })
}

/// Where a record's `keep` is written, when that is inside the repository. Read
/// from the disk, since a folder on the way can be a link that leads out of the
/// repository or into `.github`. A link in the file's own place is refused too:
/// a write goes through it to the file it names.
fn landing(root: &Path, keep: &str) -> Option<PathBuf> {
    let path = root.join(keep);
    if fs::symlink_metadata(&path).is_ok_and(|found| !found.is_file()) {
        return None;
    }
    let nearest = path
        .ancestors()
        .skip(1)
        .find(|folder| fs::symlink_metadata(folder).is_ok())?;
    let inside = fs::canonicalize(nearest).ok()?;
    let inside = inside.strip_prefix(fs::canonicalize(root).ok()?).ok()?;
    inside
        .iter()
        .all(|part| !reserved(&part.to_string_lossy()))
        .then_some(path)
}

/// The capture a record names, when it is inside the record's own folder.
/// Resolved first, so a link that leads out of the folder is outside it.
pub(crate) fn carried(folder: &Path, at: &str) -> Option<PathBuf> {
    /* The parent of a bare file name is empty, and an empty path resolves to
    nothing. */
    let folder = fs::canonicalize(Path::new(".").join(folder)).ok()?;
    let file = fs::canonicalize(folder.join(at)).ok()?;
    (file.starts_with(&folder) && file.is_file()).then_some(file)
}

/// A GitHub Actions run, given by its ID or its page: the ID, and the
/// repository when the page names one.
pub(crate) fn run_of(given: &str) -> Option<(String, Option<String>)> {
    if !given.is_empty() && given.chars().all(|c| c.is_ascii_digit()) {
        return Some((given.to_string(), None));
    }
    let (page, rest) = given.split_once("/actions/runs/")?;
    let id: String = rest.chars().take_while(char::is_ascii_digit).collect();
    let repository = page
        .trim_start_matches("https://")
        .trim_start_matches("http://");
    let parts = repository
        .split('/')
        .filter(|part| !part.is_empty())
        .count();
    (!id.is_empty() && parts == 3).then(|| (id, Some(repository.to_string())))
}

/// What `gh` answers, or why it did not.
fn gh(args: &[&str], refused: &str) -> Outcome<String> {
    let output = Command::new("gh").args(args).output().map_err(|error| {
        Failure::input("cannot run gh", error.to_string().to_lowercase()).hint(
            "install the GitHub CLI, or download the run's report artifacts and name their folders",
        )
    })?;
    if !output.status.success() {
        return Err(Failure::input(
            refused,
            String::from_utf8_lossy(&output.stderr).trim().to_string(),
        ));
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

/// An artifact of a run, as its name tells it.
struct Artifact<'a> {
    /// The attempt in the name, where it ends in `-attempt-2`.
    attempt: Option<u32>,
    made: &'a str,
    name: &'a str,
    /// Whether it is a run record, which holds no captures.
    record: bool,
    /// The job or the shard it came from, when the name is one the GitHub
    /// Action writes.
    shard: Option<&'a str>,
}

impl<'a> Artifact<'a> {
    fn read(made: &'a str, name: &'a str) -> Self {
        let (rest, attempt) = match name.rsplit_once("-attempt-") {
            Some((rest, number)) if number.parse::<u32>().is_ok() => (rest, number.parse().ok()),
            _ => (name, None),
        };
        let record = rest.strip_prefix(RECORD);
        Self {
            attempt,
            made,
            name,
            record: record.is_some(),
            shard: record.or_else(|| REPORTS.iter().find_map(|kind| rest.strip_prefix(kind))),
        }
    }

    /// Whether this was uploaded by a later attempt than `other` was. Without
    /// both attempts it is told by the time, and by a record alone: a job
    /// uploads its record before its report, so a record made after a report is
    /// a later attempt's.
    fn follows(&self, other: &Self) -> bool {
        match (self.attempt, other.attempt) {
            (Some(mine), Some(theirs)) => mine > theirs,
            _ => self.record && self.made > other.made,
        }
    }
}

/// Whether `time` is one GitHub writes, in UTC to the second. They sort as
/// text, and anything else, such as nothing or `null`, would sort as text too.
fn is_time(time: &str) -> bool {
    time.len() == 20
        && time.bytes().enumerate().all(|(at, byte)| match at {
            4 | 7 => byte == b'-',
            10 => byte == b'T',
            13 | 16 => byte == b':',
            19 => byte == b'Z',
            _ => byte.is_ascii_digit(),
        })
}

/// Whether a run is being run again: a shard that is still running has not left
/// its new record, so its earlier report reads as the one that stands.
fn again(attempt: &str, status: &str) -> bool {
    attempt.parse::<u32>().is_ok_and(|number| number > 1) && status != "completed"
}

/// The artifacts of a run to download, and those a later attempt replaced.
/// `listing` is a line for each, its creation time, a tab, and its name.
///
/// **By shard, because an attempt runs only some jobs again.** A job that was
/// not run again keeps its result, and its captures are still what the check
/// failed on. Every check leaves a record, passing or not, so a shard's report
/// stands until a later record of that shard, or until anything numbered as a
/// later attempt's: an attempt that dies before its record can still leave a
/// report. One with no record to tell by has to be of the latest attempt, which
/// began at `started`.
fn standing<'a>(started: &str, listing: &'a str) -> Result<(Vec<&'a str>, Vec<&'a str>), String> {
    if !is_time(started) {
        return Err(format!("GitHub gave `{started}` as when it started"));
    }
    let mut all = Vec::new();
    for (made, name) in listing.lines().filter_map(|line| line.split_once('\t')) {
        if !name.starts_with(ARTIFACTS) {
            continue;
        }
        if !is_time(made) {
            return Err(format!("GitHub gave `{made}` as when `{name}` was made"));
        }
        all.push(Artifact::read(made, name));
    }
    let (mut kept, mut replaced) = (Vec::new(), Vec::new());
    for one in &all {
        let of_shard = || {
            all.iter()
                .filter(|other| one.shard.is_some() && other.shard == one.shard)
        };
        let stands = !of_shard().any(|other| other.follows(one))
            && (of_shard().any(|other| other.record) || one.made >= started);
        if stands {
            kept.push(one);
        } else {
            replaced.push(one);
        }
    }
    /* `gh` downloads by name. A record of either attempt has nothing to
    accept, so only a report has to be told apart. */
    if let Some(both) = kept
        .iter()
        .find(|one| !one.record && replaced.iter().any(|other| other.name == one.name))
    {
        return Err(format!(
            "two attempts each left a `{}`, and `gh` cannot be told which to download",
            both.name
        ));
    }
    let names = |all: Vec<&Artifact<'a>>| all.iter().map(|one| one.name).collect();
    Ok((names(kept), names(replaced)))
}

/// Downloads the report artifacts of the run that still stand into `into`.
fn download(given: &str, into: &Path) -> Outcome<()> {
    let (id, repository) = run_of(given).ok_or_else(|| {
        Failure::new(
            Code::Usage,
            format!("`{given}`"),
            "a run is its ID or the address of its page, such as https://github.com/owner/repo/actions/runs/123",
        )
    })?;
    /* `gh` fills the braces from `GH_REPO`, or from the checkout's remote. */
    let (host, place) = match repository.as_deref().and_then(|page| page.split_once('/')) {
        Some((host, place)) => (Some(host), place),
        None => (None, "{owner}/{repo}"),
    };
    let refused = format!("cannot read run {id}");
    let api = |address: &str, query: &str| {
        let mut args = vec!["api", "--paginate", address, "--jq", query];
        if let Some(host) = host {
            args.extend(["--hostname", host]);
        }
        gh(&args, &refused)
    };
    let run = format!("repos/{place}/actions/runs/{id}");
    let about = api(
        &run,
        "\"\\(.run_started_at)\\t\\(.run_attempt)\\t\\(.status)\"",
    )?;
    let mut about = about.split('\t');
    let mut next = || about.next().unwrap_or_default();
    let (started, attempt, status) = (next(), next(), next());
    if again(attempt, status) {
        say!(
            "helix: run {id} is being run again, so a shard that has not finished gives its earlier captures. Accept it again when the run has finished."
        );
    }
    let listing = api(
        &format!("{run}/artifacts?per_page=100"),
        ".artifacts[] | select(.expired | not) | \"\\(.created_at)\\t\\(.name)\"",
    )?;
    let (kept, replaced) = standing(started, &listing).map_err(|why| {
        Failure::input(format!("cannot tell the attempts of run {id} apart"), why).hint(
            "name each shard's artifacts `visual-run-<shard>-attempt-${{ github.run_attempt }}` and `visual-report-<shard>-attempt-${{ github.run_attempt }}`, and run the check again",
        )
    })?;
    if !replaced.is_empty() {
        say!(
            "helix: left out {} of run {id} that a later attempt replaced.",
            if replaced.len() == 1 {
                "1 artifact".to_string()
            } else {
                format!("{} artifacts", replaced.len())
            }
        );
    }
    if kept.is_empty() {
        return Err(Failure::input(
            format!("no report in run {id}"),
            "it kept none, or a later attempt replaced each",
        )
        .hint("accept a run whose check failed"));
    }
    say!("helix: downloading the reports of run {id}.");
    let into = into.display().to_string();
    let mut args = vec!["run", "download", id.as_str(), "--dir", into.as_str()];
    for name in &kept {
        args.extend(["--name", name]);
    }
    if let Some(repository) = &repository {
        args.extend(["--repo", repository]);
    }
    gh(&args, &format!("cannot download the reports of run {id}"))?;
    Ok(())
}

/// Every `run.json` at or under `path`, outside `node_modules` and `.git`.
fn walk(path: &Path, found: &mut Vec<PathBuf>) {
    if path.is_file() {
        found.push(path.to_path_buf());
        return;
    }
    let Ok(entries) = fs::read_dir(path) else {
        return;
    };
    let mut entries: Vec<PathBuf> = entries.flatten().map(|entry| entry.path()).collect();
    entries.sort();
    for next in entries {
        let name = next.file_name().unwrap_or_default();
        if next.is_dir() {
            if name != "node_modules" && name != ".git" {
                walk(&next, found);
            }
        } else if name == "run.json" {
            found.push(next);
        }
    }
}

/// A record's failed shots, or nothing when it is no test run's record or
/// names pictures it does not carry, as a run record kept without its report
/// does.
fn read(path: &Path) -> Outcome<Option<Record>> {
    let text = fs::read_to_string(path).map_err(|error| {
        Failure::input(
            format!("cannot read {}", path.display()),
            error.to_string().to_lowercase(),
        )
    })?;
    let value: Value = serde_json::from_str(&text).map_err(|error| {
        Failure::input(format!("cannot read {}", path.display()), error.to_string())
    })?;
    if value["mode"].as_str() != Some("test") || !value["shots"].is_array() {
        return Ok(None);
    }
    let folder = path.parent().unwrap_or(Path::new("."));
    let mut named = 0;
    let mut present = 0;
    let mut shots = Vec::new();
    for shot in value["shots"].as_array().into_iter().flatten() {
        let text = |field: &str| shot[field].as_str().unwrap_or_default().to_string();
        if !matches!(
            shot["result"].as_str(),
            Some("broken" | "differs" | "missing" | "resized" | "spent")
        ) {
            continue;
        }
        let file = ["current", "snapshot"]
            .iter()
            .find_map(|field| shot[*field].as_str());
        named += usize::from(file.is_some());
        let file = file.and_then(|at| carried(folder, at));
        present += usize::from(file.is_some());
        shots.push(Shot {
            detail: text("detail"),
            entry: text("entry"),
            file,
            keep: shot["keep"].as_str().map(str::to_string),
            name: text("shot"),
        });
    }
    if named > 0 && present == 0 {
        return Ok(None);
    }
    let run = &value["run"];
    let head = run["head"]
        .as_str()
        .filter(|head| !head.is_empty())
        .or_else(|| run["commit"].as_str())
        .unwrap_or_default()
        .to_string();
    Ok(Some(Record {
        head,
        path: path.to_path_buf(),
        shots,
    }))
}

/// `helix visual accept`: writes each failed shot's capture into its
/// baseline, and says what it wrote and what it could not.
pub fn accept(options: &Options) -> Outcome<Code> {
    let here = std::env::current_dir()
        .map_err(|error| Failure::input("cannot read the working directory", error.to_string()))?;
    let root = root(&here).ok_or_else(|| {
        Failure::input(
            "not in a git repository",
            "baselines are kept in git, and a record names each one by its path in the repository",
        )
    })?;

    let downloaded = options
        .run
        .map(|_| std::env::temp_dir().join(format!("helix-visual-accept-{}", std::process::id())));
    let result = (|| {
        let mut reports: Vec<PathBuf> = options.reports.to_vec();
        if let (Some(given), Some(into)) = (options.run, &downloaded) {
            download(given, into)?;
            reports.push(into.clone());
        }
        if reports.is_empty() {
            reports.push(here.join(REPORT));
        }
        let mut files = Vec::new();
        for report in &reports {
            walk(report, &mut files);
        }
        let mut records = Vec::new();
        for file in &files {
            if let Some(record) = read(file)? {
                records.push(record);
            }
        }
        if records.is_empty() {
            return Err(Failure::input(
                "no report",
                format!(
                    "no test run's report is in {}",
                    reports
                        .iter()
                        .map(|path| path.display().to_string())
                        .collect::<Vec<_>>()
                        .join(", ")
                ),
            )
            .hint("helix visual test"));
        }
        write(&root, &records, options.any_commit, records.len())
    })();
    if let Some(into) = &downloaded {
        let _ = fs::remove_dir_all(into);
    }
    result
}

/// Refuses a record of a commit other than the one checked out, when it
/// carries a capture to accept.
fn same_commit(root: &Path, records: &[Record]) -> Outcome<()> {
    let current = checked_out(root);
    for record in records.iter().filter(|record| {
        record
            .shots
            .iter()
            .any(|shot| shot.file.is_some() && shot.keep.is_some())
    }) {
        if record.head.is_empty() || record.head != current {
            return Err(Failure::input(
                format!("{}", record.path.display()),
                format!(
                    "the run pictured commit {}, and {} is checked out, so its captures show other code",
                    if record.head.is_empty() { "unknown" } else { &record.head },
                    if current.is_empty() { "no commit" } else { &current },
                ),
            )
            .hint("check out the commit the run pictured, or pass --any-commit"));
        }
    }
    Ok(())
}

/// Checks every record, then writes what they carry.
fn write(root: &Path, records: &[Record], any_commit: bool, read: usize) -> Outcome<Code> {
    if !any_commit {
        same_commit(root, records)?;
    }
    let mut chosen: BTreeMap<&str, (Vec<u8>, &Shot)> = BTreeMap::new();
    let mut left: Vec<&Shot> = Vec::new();
    for record in records {
        for shot in &record.shots {
            let (Some(file), Some(keep)) = (&shot.file, &shot.keep) else {
                left.push(shot);
                continue;
            };
            if !writable(keep) || landing(root, keep).is_none() {
                return Err(Failure::input(
                    format!("{}", record.path.display()),
                    format!("it names `{keep}`, which is not a baseline inside the repository"),
                ));
            }
            let bytes = fs::read(file).map_err(|error| {
                Failure::input(
                    format!("cannot read {}", file.display()),
                    error.to_string().to_lowercase(),
                )
            })?;
            if !fits(keep, &bytes) {
                return Err(Failure::input(
                    format!("{}", record.path.display()),
                    format!(
                        "what it carries for `{keep}` is not a PNG or an accessibility snapshot"
                    ),
                ));
            }
            if let Some((earlier, _)) = chosen.get(keep.as_str()) {
                if *earlier != bytes {
                    return Err(Failure::input(
                        format!("`{keep}`"),
                        "two reports carry different captures of it",
                    )
                    .hint("name the report of one run"));
                }
                continue;
            }
            chosen.insert(keep, (bytes, shot));
        }
    }
    let mut accepted = Vec::new();
    for (keep, (bytes, shot)) in &chosen {
        let path = root.join(keep);
        if fs::read(&path).ok().as_deref() != Some(bytes.as_slice()) {
            crate::run::write(&path, bytes)?;
        }
        /* The image of the difference the capture was failed for. */
        if let Some(stem) = keep.strip_suffix(".png") {
            let _ = fs::remove_file(root.join(format!("{stem}.diff.png")));
        }
        accepted.push((*keep, *shot));
    }
    Ok(answer(&accepted, &left, read))
}

/// Says what was accepted and what was left, and returns the code.
fn answer(accepted: &[(&str, &Shot)], left: &[&Shot], read: usize) -> Code {
    if crate::out::json() {
        println!(
            "{}",
            json!({
                "accepted": accepted.iter().map(|(keep, shot)| json!({ "entry": shot.entry, "keep": keep, "shot": shot.name })).collect::<Vec<_>>(),
                "left": left.iter().map(|shot| json!({ "detail": shot.detail, "entry": shot.entry, "shot": shot.name })).collect::<Vec<_>>(),
                "reports": read,
            })
        );
    }
    for shot in left {
        say!(
            "helix: {}, {} has no capture to accept: {}",
            shot.entry,
            shot.name,
            shot.detail
        );
    }
    let reports = if read == 1 {
        "1 report".to_string()
    } else {
        format!("{read} reports")
    };
    if accepted.is_empty() {
        say!(
            "helix: {reports} {} no capture to accept.",
            if read == 1 { "holds" } else { "hold" }
        );
        return if left.is_empty() {
            Code::Ok
        } else {
            Code::Failed
        };
    }
    let mut verdict = format!(
        "helix: accepted {} from {reports} into the baselines",
        if accepted.len() == 1 {
            "1 capture".to_string()
        } else {
            format!("{} captures", accepted.len())
        }
    );
    if accepted.len() <= 12 {
        verdict.push_str(": ");
        verdict.push_str(
            &accepted
                .iter()
                .map(|(keep, _)| *keep)
                .collect::<Vec<_>>()
                .join(", "),
        );
    }
    verdict.push('.');
    say!("{verdict}");
    say!("helix: review each picture before you commit it. A baseline records whatever was on screen as correct.");
    Code::Ok
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_baseline_inside_the_repository_is_writable() {
        assert!(writable("helix/styled/src/badge/.examples/preview.png"));
        assert!(writable("fusion/site/baselines/home.aria.yml"));
        assert!(!writable("../outside.png"));
        assert!(!writable("/etc/picture.png"));
        assert!(!writable("helix/./badge.png"));
        assert!(!writable(".github/workflows/verify.yml"));
        assert!(!writable("helix/badge/preview.diff.png"));
        assert!(!writable("C:/badge.png"));
        assert!(!writable(""));
    }

    #[test]
    fn nothing_is_written_where_git_or_github_reads_it() {
        for keep in [
            ".github/workflows/x.aria.yml",
            "site/.GitHub/workflows/x.aria.yml",
            ".github./workflows/x.aria.yml",
            ".git/x.png",
            "vendor/.GIT/x.png",
        ] {
            assert!(!writable(keep), "{keep}");
        }
        assert!(writable("site/.github-page/home.png"));
    }

    #[test]
    fn a_baseline_is_a_png_or_a_snapshot() {
        let picture = crate::image::encode(&crate::image::Image {
            rgba: vec![0; 4],
            height: 1,
            width: 1,
        })
        .expect("the picture is encoded");
        assert!(fits("a.png", &picture));
        assert!(!fits("a.png", b"#!/bin/sh"));
        assert!(fits(
            "a.aria.yml",
            b"- main:\n  - link \"Home\":\n    - /url: /\n- text: x\n"
        ));
        assert!(fits("a.aria.yml", b"\n"));
        assert!(!fits("a.aria.yml", b"on: push\njobs:\n  a:\n"));
        assert!(!fits("a.aria.yml", b"- main\non: push\n"));
        assert!(!fits("a.aria.yml", b"  on: push\n"));
        assert!(!fits("a.aria.yml", &picture));
    }

    const STARTED: &str = "2026-12-22T21:00:00Z";

    #[test]
    fn a_shard_keeps_its_report_until_a_later_attempt_runs_it() {
        /* The first attempt fails `a` and `b`, and only `a` is run again. */
        let first = "2026-12-22T20:50:00Z\tvisual-run-a-0-attempt-1\n2026-12-22T20:50:01Z\tvisual-report-a-0-attempt-1\n2026-12-22T20:50:00Z\tvisual-run-b-0-attempt-1\n2026-12-22T20:50:01Z\tvisual-report-b-0-attempt-1\n";
        let passed = format!("{first}2026-12-22T21:05:00Z\tvisual-run-a-0-attempt-2\n");
        let (kept, replaced) = standing(STARTED, &passed).expect("told apart");
        assert_eq!(
            kept,
            [
                "visual-run-b-0-attempt-1",
                "visual-report-b-0-attempt-1",
                "visual-run-a-0-attempt-2"
            ]
        );
        assert_eq!(
            replaced,
            ["visual-run-a-0-attempt-1", "visual-report-a-0-attempt-1"]
        );
        let failed = format!("{passed}2026-12-22T21:05:01Z\tvisual-report-a-0-attempt-2\n");
        let (kept, _) = standing(STARTED, &failed).expect("told apart");
        assert!(kept.contains(&"visual-report-a-0-attempt-2"));
        assert!(!kept.contains(&"visual-report-a-0-attempt-1"));
    }

    #[test]
    fn an_attempt_that_left_no_record_still_replaces_the_one_before() {
        let listing = "2026-12-22T20:50:00Z\tvisual-run-a-0-attempt-1\n2026-12-22T20:50:01Z\tvisual-report-a-0-attempt-1\n2026-12-22T21:05:00Z\tvisual-report-a-0-attempt-2\n";
        assert_eq!(
            standing(STARTED, listing).expect("told apart"),
            (
                vec!["visual-report-a-0-attempt-2"],
                vec!["visual-run-a-0-attempt-1", "visual-report-a-0-attempt-1"]
            )
        );
    }

    #[test]
    fn a_run_is_being_run_again_until_its_later_attempt_finishes() {
        assert!(again("2", "in_progress"));
        assert!(again("3", "queued"));
        assert!(!again("2", "completed"));
        assert!(!again("1", "in_progress"));
        assert!(!again("", ""));
    }

    #[test]
    fn attempts_with_no_number_in_the_name_are_told_by_the_time() {
        let kept = "2026-12-22T20:50:00Z\tvisual-run-a-0\n2026-12-22T20:50:01Z\tvisual-diffs-a-0\n";
        assert_eq!(standing(STARTED, kept).expect("told apart").1.len(), 0);
        let passed = format!("{kept}2026-12-22T21:05:00Z\tvisual-run-a-0\n");
        assert_eq!(
            standing(STARTED, &passed).expect("told apart"),
            (
                vec!["visual-run-a-0"],
                vec!["visual-run-a-0", "visual-diffs-a-0"]
            )
        );
        let failed = format!("{passed}2026-12-22T21:05:01Z\tvisual-diffs-a-0\n");
        assert!(standing(STARTED, &failed).is_err());
    }

    #[test]
    fn a_report_with_no_record_is_of_the_latest_attempt_or_left() {
        let listing = "2026-12-22T20:50:00Z\tvisual-mine\n2026-12-22T21:05:00Z\tvisual-other\n2026-12-22T21:05:00Z\tdiagnostics-a\n";
        assert_eq!(
            standing(STARTED, listing).expect("told apart"),
            (vec!["visual-other"], vec!["visual-mine"])
        );
    }

    #[test]
    fn a_time_github_did_not_give_is_refused() {
        let listing = "2026-12-22T20:50:00Z\tvisual-mine\n";
        for started in ["", "null", "2026-12-22"] {
            assert!(standing(started, listing).is_err(), "{started}");
        }
        assert!(standing(STARTED, "null\tvisual-mine\n").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn a_link_is_never_written_through() {
        use std::os::unix::fs::symlink;
        let top = std::env::temp_dir().join(format!("helix-visual-landing-{}", std::process::id()));
        let root = top.join("repository");
        fs::create_dir_all(root.join(".github/workflows")).expect("the folders are made");
        fs::create_dir_all(root.join("site")).expect("the folder is made");
        fs::write(root.join("site/a.png"), "a").expect("the picture is written");
        symlink(&top, root.join("out")).expect("linked");
        symlink(root.join(".github/workflows"), root.join("shots")).expect("linked");
        symlink(root.join("site/a.png"), root.join("site/link.png")).expect("linked");
        symlink(top.join("nowhere"), root.join("gone")).expect("linked");
        assert!(landing(&root, "site/a.png").is_some());
        assert!(landing(&root, "site/new/deep/b.png").is_some());
        for keep in [
            "out/a.png",
            "out/new/a.png",
            "shots/x.aria.yml",
            "site/link.png",
            "gone/a.png",
            "site",
        ] {
            assert!(landing(&root, keep).is_none(), "{keep}");
        }
        let _ = fs::remove_dir_all(&top);
    }

    #[test]
    fn a_capture_is_read_only_from_the_folder_of_its_record() {
        let top = std::env::temp_dir().join(format!("helix-visual-carried-{}", std::process::id()));
        let folder = top.join("report");
        fs::create_dir_all(folder.join("shots")).expect("the folder is made");
        fs::write(folder.join("shots/a.png"), "a").expect("the capture is written");
        fs::write(top.join("token"), "secret").expect("the file outside is written");
        let outside = top.join("token");
        assert!(carried(&folder, "shots/a.png").is_some());
        assert!(carried(&folder, "shots").is_none());
        assert!(carried(&folder, "shots/none.png").is_none());
        assert!(carried(&folder, "../token").is_none());
        assert!(carried(&folder, &outside.display().to_string()).is_none());
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&outside, folder.join("shots/link.png")).expect("linked");
            assert!(carried(&folder, "shots/link.png").is_none());
        }
        let _ = fs::remove_dir_all(&top);
    }

    #[test]
    fn a_run_is_read_from_its_id_or_its_page() {
        assert_eq!(run_of("123"), Some(("123".to_string(), None)));
        assert_eq!(
            run_of("https://github.com/owner/repo/actions/runs/456/job/7"),
            Some(("456".to_string(), Some("github.com/owner/repo".to_string())))
        );
        assert_eq!(run_of("https://github.com/owner/repo/pull/8"), None);
        assert_eq!(run_of("latest"), None);
    }
}
