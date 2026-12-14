//! The application's named OS keyring entries and session credentials.
use std::sync::Mutex;

struct State {
    loaded: bool,
    token: Option<String>,
    persistent: bool,
}

pub(crate) struct CredentialStore {
    service: &'static str,
    staging_service: &'static str,
    account: &'static str,
    state: Mutex<State>,
}

impl CredentialStore {
    pub(crate) const fn new(
        service: &'static str,
        staging_service: &'static str,
        account: &'static str,
    ) -> Self {
        Self {
            service,
            staging_service,
            account,
            state: Mutex::new(State {
                loaded: false,
                token: None,
                persistent: false,
            }),
        }
    }

    fn entry(&self) -> Result<keyring::Entry, String> {
        #[cfg(any(target_os = "linux", target_os = "windows"))]
        {
            let service = if std::env::var_os("VIDEOMAXXING_STAGING_PROFILE").is_some() {
                self.staging_service
            } else {
                self.service
            };
            keyring::Entry::new(service, self.account)
                .map_err(|_| "Could not open the system credential store.".into())
        }
        #[cfg(not(any(target_os = "linux", target_os = "windows")))]
        Err("Remembered credentials are supported on Windows and Linux.".into())
    }

    pub(crate) fn read(&self) -> Result<(Option<String>, bool), String> {
        let mut state = self
            .state
            .lock()
            .map_err(|_| "Credential storage is busy.")?;
        if !state.loaded {
            match self.entry()?.get_password() {
                Ok(token) => {
                    state.token = Some(token);
                    state.persistent = true;
                }
                Err(keyring::Error::NoEntry) => {
                    state.token = None;
                    state.persistent = false;
                }
                Err(_) => return Err(storage_error()),
            }
            state.loaded = true;
        }
        Ok((state.token.clone(), state.persistent))
    }

    pub(crate) fn store(&self, token: &str, remember: bool) -> Result<(), String> {
        let mut state = self
            .state
            .lock()
            .map_err(|_| "Credential storage is busy.")?;
        if remember {
            self.entry()?
                .set_password(token)
                .map_err(|_| storage_error())?;
        } else if state.persistent {
            match self.entry()?.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => (),
                Err(_) => return Err(storage_error()),
            }
        }
        state.token = Some(token.to_owned());
        state.persistent = remember;
        state.loaded = true;
        Ok(())
    }

    pub(crate) fn clear(&self) -> Result<(), String> {
        let mut state = self
            .state
            .lock()
            .map_err(|_| "Credential storage is busy.")?;
        match self.entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => (),
            Err(_) if state.loaded && !state.persistent => (),
            Err(_) => return Err(storage_error()),
        }
        state.token = None;
        state.persistent = false;
        state.loaded = true;
        Ok(())
    }
}

fn storage_error() -> String {
    "Secure credential storage is unavailable or locked. Unlock your system keyring and try again."
        .into()
}
