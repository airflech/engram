//! The learner's AI model: which one, its key, and asking it.
//!
//! The key lives in the system's password store, never in the library
//! file, so that backups do not carry it. The UI can set it but not read it.

use crate::commands::{CommandError, ErrorKind};
use engram_ai::{AiError, Client, Service};
use engram_service::Engram;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tokio::sync::Notify;

/// Setting that holds [`AiSetup`].
const SETTING: &str = "ai";

type Res<T> = Result<T, CommandError>;

/// The model exercises are asked from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct AiSetup {
    pub service: Service,
    pub model: String,
    /// A key is saved for this service.
    pub has_key: bool,
}

/// Where keys are kept, by service address.
pub trait Vault: std::fmt::Debug + Send + Sync {
    fn get(&self, address: &str) -> Option<String>;
    /// False if the system refused to keep it.
    fn set(&self, address: &str, key: &str) -> bool;
    fn delete(&self, address: &str);
}

/// Keychain on macOS, Credential Manager on Windows, Secret Service on Linux.
#[derive(Debug)]
pub struct SystemVault;

impl SystemVault {
    fn entry(address: &str) -> Option<keyring::Entry> {
        keyring::Entry::new("io.github.airflech.engram", address).ok()
    }
}

impl Vault for SystemVault {
    fn get(&self, address: &str) -> Option<String> {
        Self::entry(address)?.get_password().ok()
    }

    fn set(&self, address: &str, key: &str) -> bool {
        Self::entry(address).is_some_and(|e| e.set_password(key).is_ok())
    }

    fn delete(&self, address: &str) {
        if let Some(e) = Self::entry(address) {
            let _ = e.delete_credential();
        }
    }
}

/// State of the AI feature while the app runs.
#[derive(Debug)]
pub struct Ai {
    pub client: Client,
    vault: Box<dyn Vault>,
    /// Address and key used last: asks the system once per run, and keeps
    /// the key until exit where the system has no password store.
    used: Mutex<Option<(String, String)>>,
    pub stop: Notify,
}

impl From<AiError> for CommandError {
    fn from(e: AiError) -> Self {
        let (kind, message) = match e {
            AiError::Address(m) => (ErrorKind::AiAddress, m),
            AiError::Unreachable(m) => (ErrorKind::AiUnreachable, m),
            AiError::Key(m) => (ErrorKind::AiKey, m),
            AiError::NotFound(m) => (ErrorKind::AiNotFound, m),
            AiError::Limit(m) => (ErrorKind::AiLimit, m),
            AiError::Refused => (ErrorKind::AiRefused, e.to_string()),
            AiError::CutOff => (ErrorKind::AiCutOff, e.to_string()),
            AiError::Service(m) => (ErrorKind::AiService, m),
        };
        Self::new(kind, message)
    }
}

pub fn setup(app: &Engram) -> Res<Option<AiSetup>> {
    Ok(app.storage().setting::<Option<AiSetup>>(SETTING)?.flatten())
}

pub fn store(app: &Engram, setup: Option<&AiSetup>) -> Res<()> {
    Ok(app.storage().set_setting(SETTING, &setup)?)
}

/// How many exercises an unfinished answer holds so far.
pub fn written(text: &str) -> u32 {
    u32::try_from(text.matches("\"kind\"").count()).unwrap_or(u32::MAX)
}

fn typed(key: Option<&str>) -> Option<&str> {
    key.map(str::trim).filter(|k| !k.is_empty())
}

impl Ai {
    pub fn new(vault: Box<dyn Vault>) -> Res<Self> {
        Ok(Self {
            client: Client::new()?,
            vault,
            used: Mutex::new(None),
            stop: Notify::new(),
        })
    }

    fn remember(&self, value: Option<(String, String)>) {
        if let Ok(mut used) = self.used.lock() {
            *used = value;
        }
    }

    /// The key saved with `setup`. May wait for the system to ask the learner.
    pub fn key(&self, setup: &AiSetup) -> Res<Option<String>> {
        if !setup.has_key {
            return Ok(None);
        }
        let address = &setup.service.base_url;
        let used = self.used.lock().ok().and_then(|u| u.clone());
        if let Some((_, key)) = used.filter(|(a, _)| a == address) {
            return Ok(Some(key));
        }
        let key = self.vault.get(address).ok_or_else(|| {
            CommandError::new(ErrorKind::AiKey, "the saved key is not available".into())
        })?;
        self.remember(Some((address.clone(), key.clone())));
        Ok(Some(key))
    }

    /// The key to try a service with: the one just typed, or the one saved
    /// for this very address. A saved key never goes to another address.
    pub fn key_for(
        &self,
        service: &Service,
        key: Option<&str>,
        saved: Option<&AiSetup>,
    ) -> Res<Option<String>> {
        if let Some(key) = typed(key) {
            return Ok(Some(key.to_owned()));
        }
        let address = engram_ai::check_address(&service.base_url, false)?;
        match saved {
            Some(s) if s.service.base_url == address => self.key(s),
            _ => Ok(None),
        }
    }

    /// Keep the key and return what to store in the library, with whether
    /// the key will outlive this run.
    pub fn save(
        &self,
        service: &Service,
        model: &str,
        key: Option<&str>,
        saved: Option<&AiSetup>,
    ) -> Res<(AiSetup, bool)> {
        let model = model.trim();
        if model.is_empty() {
            return Err(CommandError::new(
                ErrorKind::Invalid,
                "no model chosen".into(),
            ));
        }
        let key = typed(key);
        let same = |a: &str| saved.is_some_and(|s| s.has_key && s.service.base_url == a);
        let address = engram_ai::check_address(&service.base_url, key.is_some())?;
        let has_key = key.is_some() || same(&address);
        let mut kept = true;
        if let Some(key) = key {
            kept = self.vault.set(&address, key);
            self.remember(Some((address.clone(), key.to_owned())));
        }
        if let Some(old) = saved.filter(|s| s.has_key && s.service.base_url != address) {
            self.vault.delete(&old.service.base_url);
        }
        let setup = AiSetup {
            service: Service {
                protocol: service.protocol,
                base_url: address,
            },
            model: model.to_owned(),
            has_key,
        };
        Ok((setup, kept))
    }

    pub fn forget(&self, saved: Option<&AiSetup>) {
        if let Some(s) = saved {
            self.vault.delete(&s.service.base_url);
        }
        self.remember(None);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use engram_ai::Protocol;
    use std::collections::HashMap;
    use std::sync::Arc;

    #[derive(Debug, Default, Clone)]
    struct Fake {
        keys: Arc<Mutex<HashMap<String, String>>>,
        broken: bool,
    }

    impl Vault for Fake {
        fn get(&self, address: &str) -> Option<String> {
            self.keys.lock().unwrap().get(address).cloned()
        }
        fn set(&self, address: &str, key: &str) -> bool {
            if !self.broken {
                self.keys.lock().unwrap().insert(address.into(), key.into());
            }
            !self.broken
        }
        fn delete(&self, address: &str) {
            self.keys.lock().unwrap().remove(address);
        }
    }

    fn at(base_url: &str) -> Service {
        Service {
            protocol: Protocol::OpenAi,
            base_url: base_url.into(),
        }
    }

    const A: &str = "https://a.example/v1";
    const B: &str = "https://b.example/v1";

    fn ai(vault: &Fake) -> Ai {
        Ai::new(Box::new(vault.clone())).unwrap()
    }

    #[test]
    fn keeps_the_key_outside_the_library() {
        let vault = Fake::default();
        let app = Engram::new(engram_storage::Storage::open_in_memory().unwrap());
        assert_eq!(setup(&app).unwrap(), None);

        let (saved, kept) = ai(&vault)
            .save(&at("https://a.example/v1/"), " m ", Some(" secret "), None)
            .unwrap();
        assert!(kept && saved.has_key);
        assert_eq!(
            (saved.model.as_str(), saved.service.base_url.as_str()),
            ("m", A)
        );
        store(&app, Some(&saved)).unwrap();
        let read = setup(&app).unwrap().unwrap();
        assert!(!serde_json::to_string(&read).unwrap().contains("secret"));
        // The next run of the app finds the key again.
        assert_eq!(ai(&vault).key(&read).unwrap().as_deref(), Some("secret"));

        store(&app, None).unwrap();
        assert_eq!(setup(&app).unwrap(), None);
    }

    #[test]
    fn a_saved_key_never_goes_to_another_address() {
        let vault = Fake::default();
        let ai = ai(&vault);
        let (saved, _) = ai.save(&at(A), "m", Some("secret"), None).unwrap();
        let key = |url, typed| ai.key_for(&at(url), typed, Some(&saved)).unwrap();
        assert_eq!(key(A, None).as_deref(), Some("secret"));
        assert_eq!(key(A, Some("new")).as_deref(), Some("new"));
        assert_eq!(key(B, None), None);

        // Another model of the same service keeps the key; another service drops it.
        let (same, _) = ai.save(&at(A), "m2", None, Some(&saved)).unwrap();
        assert!(same.has_key);
        let (moved, _) = ai.save(&at(B), "m", Some("  "), Some(&same)).unwrap();
        assert!(!moved.has_key);
        assert!(vault.keys.lock().unwrap().is_empty());
        assert_eq!(ai.key(&moved).unwrap(), None);
    }

    #[test]
    fn without_a_password_store_the_key_lasts_until_exit() {
        let vault = Fake {
            broken: true,
            ..Fake::default()
        };
        let first = ai(&vault);
        let (saved, kept) = first.save(&at(A), "m", Some("secret"), None).unwrap();
        assert!(!kept);
        assert_eq!(first.key(&saved).unwrap().as_deref(), Some("secret"));
        let error = ai(&vault).key(&saved).unwrap_err();
        assert_eq!(error.kind, ErrorKind::AiKey);

        first.forget(Some(&saved));
        assert!(first.key(&saved).is_err());
    }

    #[test]
    fn refuses_a_missing_model_and_an_open_address() {
        let ai = ai(&Fake::default());
        let kind = |url, model| ai.save(&at(url), model, Some("k"), None).unwrap_err().kind;
        assert_eq!(kind(A, " "), ErrorKind::Invalid);
        assert_eq!(kind("http://a.example/v1", "m"), ErrorKind::AiAddress);
    }

    #[test]
    fn counts_exercises_as_they_are_written() {
        assert_eq!(
            written(r#"{"decks":[{"exercises":[{"kind":"cloze"},{"kind"#),
            1
        );
        assert_eq!(written(""), 0);
    }
}
