//! DeepSeek preferences expose a masked hint and the selected translation provider.
use crate::{credential_store::CredentialStore, jobs, transcription_credentials::masked_hint};
use serde::Serialize;

static CREDENTIALS: CredentialStore = CredentialStore::new(
    "Videomaxxing.Translation",
    "Videomaxxing.Staging.Translation",
    "deepseek",
);

pub(crate) fn read() -> Result<Option<String>, String> {
    CREDENTIALS.read().map(|(key, _)| key)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DeepSeekStatus {
    configured: bool,
    hint: Option<String>,
    credential_error: Option<String>,
}

fn status() -> DeepSeekStatus {
    match read() {
        Ok(key) => DeepSeekStatus {
            configured: key.is_some(),
            hint: key.as_deref().map(masked_hint),
            credential_error: None,
        },
        Err(error) => DeepSeekStatus {
            configured: false,
            hint: None,
            credential_error: Some(error),
        },
    }
}

#[tauri::command]
pub(crate) async fn deepseek_key_status() -> Result<DeepSeekStatus, String> {
    jobs::spawn(None, || Ok(status())).await
}

#[tauri::command]
pub(crate) async fn save_deepseek_key(key: String) -> Result<DeepSeekStatus, String> {
    jobs::spawn(None, move || {
        let key = key.trim();
        if !key.starts_with("sk-")
            || !(16..=512).contains(&key.len())
            || !key
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
        {
            return Err("Enter a DeepSeek API key beginning with sk-.".into());
        }
        CREDENTIALS.store(key, true)?;
        Ok(status())
    })
    .await
}

#[tauri::command]
pub(crate) async fn remove_deepseek_key() -> Result<DeepSeekStatus, String> {
    jobs::spawn(None, || {
        CREDENTIALS.clear()?;
        Ok(status())
    })
    .await
}
