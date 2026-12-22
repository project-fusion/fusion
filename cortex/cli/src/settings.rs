//! What a command runs against: the store, the models, and the scopes.
//!
//! **A flag, then its `CORTEX_` variable, then the config file, then the
//! default.** The config file is JSON, `config.json` in a `cortex` folder in your
//! config directory or wherever `--config` points, and every field in it is
//! optional:
//!
//! ```json
//! {
//!   "store": "postgres://cortex@db.example.com/cortex",
//!   "provider": "ollama",
//!   "model": "qwen3:4b",
//!   "embedder": "ollama",
//!   "embed_model": "nomic-embed-text",
//!   "scope": "project:checkout",
//!   "read": ["personal", "project:checkout"],
//!   "quarantine": true
//! }
//! ```
//!
//! **A key comes from the environment, by the variable's name.** The config
//! file names the variable, `key_env`, and never holds the key, so the file
//! can be shared and committed. Nothing here has a key of its own.

use std::path::{Path, PathBuf};

use fusion_cortex_engram::Scope;
use fusion_rules::error::{Failure, Outcome};
use serde::Deserialize;

/// The chat model the `ollama` provider runs when none is named.
pub const DEFAULT_MODEL: &str = "qwen3:4b";

/// The embedding model the `ollama` embedder runs when none is named.
pub const DEFAULT_EMBED_MODEL: &str = "nomic-embed-text";

/// The config file's fields, each optional.
#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct File {
    pub base: Option<String>,
    pub embed_base: Option<String>,
    pub embed_key_env: Option<String>,
    pub embed_model: Option<String>,
    pub embedder: Option<String>,
    pub key_env: Option<String>,
    pub local: Option<bool>,
    pub model: Option<String>,
    pub provider: Option<String>,
    pub quarantine: Option<bool>,
    pub read: Option<Vec<String>>,
    pub scope: Option<String>,
    pub script: Option<PathBuf>,
    /// Where the organization's shared memory is.
    pub shared: Option<crate::login::Place>,
    pub store: Option<String>,
}

/// The flags and variables, before the config file fills what they leave out.
#[derive(Clone, Debug, Default)]
pub struct Given {
    pub base: Option<String>,
    pub config: Option<PathBuf>,
    pub embed_base: Option<String>,
    pub embed_key_env: Option<String>,
    pub embed_model: Option<String>,
    pub embedder: Option<String>,
    pub key_env: Option<String>,
    pub local: bool,
    pub model: Option<String>,
    pub provider: Option<String>,
    pub quarantine: bool,
    pub read: Vec<String>,
    pub scope: Option<String>,
    pub script: Option<PathBuf>,
    pub store: Option<String>,
}

/// A model client, by the name of its API.
#[derive(Clone, Debug, PartialEq)]
pub struct Client {
    pub base: Option<String>,
    /// The variable the key is read from, where the client takes one.
    pub key_env: Option<String>,
    pub local: bool,
    pub model: Option<String>,
    pub name: String,
}

/// Everything a command runs against.
#[derive(Clone, Debug)]
pub struct Settings {
    pub embedder: Option<Client>,
    pub provider: Client,
    /// Whether `ask` holds every untrusted fact, in every scope.
    pub quarantine: bool,
    /// The scopes a command may read.
    pub read: Vec<Scope>,
    /// The scope new episodes are recorded in.
    pub scope: Scope,
    /// The script the `scripted` provider and embedder answer from.
    pub script: Option<PathBuf>,
    /// Where the organization's shared memory is, where it has one.
    pub shared: Option<crate::login::Place>,
    /// Whether a flag or the config file named the scope, rather than the
    /// default.
    pub scope_named: bool,
    pub store: String,
}

impl Settings {
    /// The settings `given` names, with the config file and the defaults
    /// filling the rest.
    ///
    /// # Errors
    ///
    /// [`Failure`] if the config file does not parse, or a scope is not one.
    pub fn resolve(given: Given) -> Outcome<Self> {
        let file = read_config(given.config.as_deref())?;
        let store = given.store.or(file.store).map_or_else(default_store, Ok)?;
        let of_file = file.provider.unwrap_or_else(|| "ollama".to_owned());
        let name = given.provider.unwrap_or_else(|| of_file.clone());
        // The config file's address, key, and model are its provider's. A
        // flag that names another provider takes none of them, or its key
        // would go to the server the file names.
        let same = name == of_file;
        let provider = Client {
            base: given.base.or(file.base.filter(|_| same)),
            key_env: given.key_env.or(file.key_env.filter(|_| same)),
            local: given.local || (same && file.local.unwrap_or(false)),
            model: given.model.or(file.model.filter(|_| same)),
            name,
        };
        let of_file = file.embedder.unwrap_or_else(|| "ollama".to_owned());
        let embedder = given.embedder.unwrap_or_else(|| of_file.clone());
        let same = embedder == of_file;
        let embedder = (embedder != "none").then(|| Client {
            base: given.embed_base.or(file.embed_base.filter(|_| same)),
            key_env: given.embed_key_env.or(file.embed_key_env.filter(|_| same)),
            local: provider.local,
            model: given.embed_model.or(file.embed_model.filter(|_| same)),
            name: embedder,
        });
        let named = given.scope.or(file.scope);
        let scope_named = named.is_some();
        let scope = named.map_or(Ok(Scope::Personal), |text| parse_scope(&text))?;
        let read = if given.read.is_empty() {
            file.read.unwrap_or_default()
        } else {
            given.read
        };
        let mut read: Vec<Scope> = read
            .iter()
            .map(|text| parse_scope(text))
            .collect::<Outcome<_>>()?;
        /* **What you write, you read.** With no scopes named, a command reads
        personal memory and the scope it writes to, so a project's facts answer
        the questions asked in that project. */
        if read.is_empty() {
            read.push(Scope::Personal);
            if scope != Scope::Personal {
                read.push(scope.clone());
            }
        }
        Ok(Self {
            embedder,
            provider,
            quarantine: given.quarantine || file.quarantine.unwrap_or(false),
            read,
            scope,
            script: given.script.or(file.script),
            shared: file.shared,
            scope_named,
            store,
        })
    }
}

/// A scope as the command line writes it: `personal`, `organization`,
/// `project:<name>`, or `team:<name>`.
///
/// # Errors
///
/// [`Failure`] if `text` is none of those.
pub fn parse_scope(text: &str) -> Outcome<Scope> {
    let (kind, name) = match text.split_once(':') {
        Some((kind, name)) => (kind, Some(name.trim()).filter(|name| !name.is_empty())),
        None => (text, None),
    };
    Scope::parts(kind.trim(), name).ok_or_else(|| {
        Failure::input(
            format!("`{text}` is not a scope"),
            "a scope is personal, organization, project:<name>, or team:<name>",
        )
        .choices(
            ["personal", "organization", "project:<name>", "team:<name>"]
                .map(str::to_owned)
                .to_vec(),
        )
    })
}

/// A scope as [`parse_scope`] reads it.
pub fn scope_text(scope: &Scope) -> String {
    match scope.name() {
        Some(name) => format!("{}:{name}", scope.kind()),
        None => scope.kind().to_owned(),
    }
}

/// The config file `path` names, or `config.json` in your config directory
/// where it names none.
fn config_path(path: Option<&Path>) -> Option<PathBuf> {
    path.map(Path::to_path_buf)
        .or_else(|| Some(config_dir()?.join("cortex").join("config.json")))
}

/// Writes `place` as the `shared` object of the config file `path` names, or
/// of the one in your config directory, made where there is none. Every other
/// field stays as it is. Returns the file.
///
/// # Errors
///
/// [`Failure`] where the file does not parse or cannot be written.
pub fn keep_shared(path: Option<&Path>, place: &crate::login::Place) -> Outcome<PathBuf> {
    let path = config_path(path).ok_or_else(|| {
        Failure::input("no place for a config file", "there is no home directory")
            .hint("cortex login --config <file>")
    })?;
    let cannot = |error: &std::io::Error| {
        Failure::input(
            format!("cannot write {}", path.display()),
            error.to_string().to_lowercase(),
        )
    };
    let mut fields = match std::fs::read_to_string(&path) {
        Ok(text) => serde_json::from_str::<serde_json::Map<String, serde_json::Value>>(&text)
            .map_err(|error| {
                Failure::input(
                    format!("{} is not a Cortex config", path.display()),
                    error.to_string(),
                )
            })?,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => serde_json::Map::new(),
        Err(error) => return Err(cannot(&error)),
    };
    let shared = serde_json::to_value(place)
        .map_err(|error| Failure::input("cannot write the config file", error.to_string()))?;
    fields.insert("shared".to_owned(), shared);
    let mut text = serde_json::to_string_pretty(&fields)
        .map_err(|error| Failure::input("cannot write the config file", error.to_string()))?;
    text.push('\n');
    if let Some(dir) = path.parent().filter(|dir| !dir.as_os_str().is_empty()) {
        std::fs::create_dir_all(dir).map_err(|error| cannot(&error))?;
    }
    // Written whole beside the file, then moved over it, so a write that
    // stops midway leaves the settings as they were. A link, as dotfiles
    // keep one, is followed, so the file it names changes and it stays.
    let target = path.canonicalize().unwrap_or_else(|_| path.clone());
    let temporary = target.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
    // Made readable by this person alone from the start: a config file can
    // hold a store's password.
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt as _;
        options.mode(0o600);
    }
    let written = options
        .open(&temporary)
        .and_then(|mut file| std::io::Write::write_all(&mut file, text.as_bytes()))
        .and_then(|()| match std::fs::metadata(&target) {
            Ok(held) => std::fs::set_permissions(&temporary, held.permissions()),
            Err(_) => Ok(()),
        })
        .and_then(|()| std::fs::rename(&temporary, &target));
    if let Err(error) = written {
        let _ = std::fs::remove_file(&temporary);
        return Err(cannot(&error));
    }
    Ok(path)
}

/// The config file `path` names, or the one in your config directory, or
/// none.
fn read_config(path: Option<&Path>) -> Outcome<File> {
    let named = path.is_some();
    let Some(path) = config_path(path) else {
        return Ok(File::default());
    };
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(error) if !named && error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(File::default())
        }
        Err(error) => {
            return Err(Failure::input(
                format!("cannot read {}", path.display()),
                error.to_string().to_lowercase(),
            ))
        }
    };
    serde_json::from_str(&text).map_err(|error| {
        Failure::input(
            format!("{} is not a Cortex config", path.display()),
            error.to_string(),
        )
    })
}

/// `cortex.db` in a `cortex` folder in your data directory, created where it does not
/// exist.
fn default_store() -> Outcome<String> {
    let Some(dir) = data_dir() else {
        return Err(
            Failure::input("no store", "there is no home directory to keep one in")
                .hint("cortex --store memory.db ..."),
        );
    };
    let dir = dir.join("cortex");
    std::fs::create_dir_all(&dir).map_err(|error| {
        Failure::input(
            format!("cannot create {}", dir.display()),
            error.to_string().to_lowercase(),
        )
    })?;
    Ok(dir.join("cortex.db").to_string_lossy().into_owned())
}

fn home() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .filter(|home| !home.is_empty())
        .map(PathBuf::from)
}

/// Where your data goes: `$XDG_DATA_HOME`, then each platform's own place.
pub fn data_dir() -> Option<PathBuf> {
    platform_dir("XDG_DATA_HOME", ".local/share")
}

/// Where your config goes: `$XDG_CONFIG_HOME`, then each platform's own place.
fn config_dir() -> Option<PathBuf> {
    platform_dir("XDG_CONFIG_HOME", ".config")
}

fn platform_dir(variable: &str, unix: &str) -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os(variable).filter(|dir| !dir.is_empty()) {
        return Some(PathBuf::from(dir));
    }
    if cfg!(windows) {
        return std::env::var_os("APPDATA").map(PathBuf::from);
    }
    let home = home()?;
    if cfg!(target_os = "macos") {
        return Some(home.join("Library").join("Application Support"));
    }
    Some(home.join(unix))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_scope_reads_back_from_its_text() {
        for text in ["personal", "organization", "project:checkout", "team:core"] {
            assert_eq!(scope_text(&parse_scope(text).unwrap()), text);
        }
        assert!(parse_scope("project").is_err(), "a project names itself");
        assert!(parse_scope("personal:dana").is_err());
        assert!(parse_scope("everyone").is_err());
    }

    #[test]
    fn a_command_reads_the_scope_it_writes_to() {
        let settings = Settings::resolve(Given {
            config: Some(PathBuf::from("/dev/null/none.json")),
            scope: Some("project:checkout".into()),
            store: Some("memory.db".into()),
            ..Given::default()
        });
        // A config file named and missing is an error, unlike the default one.
        assert!(settings.is_err());

        let settings = Settings::resolve(Given {
            scope: Some("project:checkout".into()),
            store: Some("memory.db".into()),
            ..Given::default()
        })
        .unwrap();
        assert_eq!(
            settings.read,
            [Scope::Personal, Scope::Project("checkout".into())]
        );
        assert_eq!(settings.provider.name, "ollama");
        assert_eq!(settings.embedder.unwrap().name, "ollama");
    }

    #[test]
    fn keeping_an_organization_changes_nothing_else_in_the_config() {
        let dir = std::env::temp_dir().join(format!("cortex-config-{}", uuid::Uuid::new_v4()));
        let path = dir.join("cortex").join("config.json");
        let place = crate::login::Place {
            approvals: "https://app.example.com/memory/7".to_owned(),
            client: uuid::Uuid::from_u128(1),
            issuer: "https://auth.example.com/auth/v1".to_owned(),
            organization: uuid::Uuid::from_u128(7),
            ports: crate::login::PORTS.to_vec(),
            service: "https://memory.example.com".to_owned(),
        };
        // No file and no folder yet.
        keep_shared(Some(&path), &place).unwrap();
        assert_eq!(
            read_config(Some(&path)).unwrap().shared,
            Some(place.clone())
        );

        std::fs::write(&path, r#"{ "scope": "project:checkout", "model": "m" }"#).unwrap();
        keep_shared(Some(&path), &place).unwrap();
        let file = read_config(Some(&path)).unwrap();
        assert_eq!(file.scope.as_deref(), Some("project:checkout"));
        assert_eq!(file.model.as_deref(), Some("m"));
        assert_eq!(file.shared, Some(place.clone()));

        // A file that does not parse is left as it is.
        std::fs::write(&path, "{ not json").unwrap();
        assert!(keep_shared(Some(&path), &place).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{ not json");
        assert_eq!(
            std::fs::read_dir(path.parent().unwrap()).unwrap().count(),
            1,
            "no half write is left"
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_provider_named_by_a_flag_takes_nothing_from_another_ones_config() {
        let path =
            std::env::temp_dir().join(format!("cortex-config-{}.json", uuid::Uuid::now_v7()));
        std::fs::write(
            &path,
            r#"{ "provider": "chat", "base": "http://127.0.0.1:1/v1", "key_env": "MINE", "model": "m",
                 "embedder": "embeddings", "embed_base": "http://127.0.0.1:2/v1", "embed_key_env": "MINE" }"#,
        )
        .unwrap();
        let given = |provider: Option<&str>, embedder: Option<&str>| {
            Settings::resolve(Given {
                config: Some(path.clone()),
                embedder: embedder.map(str::to_owned),
                provider: provider.map(str::to_owned),
                store: Some(":memory:".to_owned()),
                ..Given::default()
            })
            .unwrap()
        };
        let other = given(Some("anthropic"), Some("gemini"));
        assert_eq!(other.provider.base, None, "its key stays from that server");
        assert_eq!(other.provider.key_env, None);
        assert_eq!(other.provider.model, None);
        let embedder = other.embedder.unwrap();
        assert_eq!((embedder.base, embedder.key_env), (None, None));
        for same in [given(None, None), given(Some("chat"), Some("embeddings"))] {
            assert_eq!(same.provider.base.as_deref(), Some("http://127.0.0.1:1/v1"));
            assert_eq!(same.embedder.unwrap().key_env.as_deref(), Some("MINE"));
        }
        std::fs::remove_file(&path).unwrap();
    }
}
