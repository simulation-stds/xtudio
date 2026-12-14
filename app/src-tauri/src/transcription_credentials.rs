//! Hugging Face credentials stay in the OS credential store or this process only.
use crate::credential_store::CredentialStore;

static CREDENTIALS: CredentialStore = CredentialStore::new(
    "Videomaxxing.WhisperX",
    "Videomaxxing.Staging.WhisperX",
    "hugging-face",
);

pub fn read() -> Result<(Option<String>, bool), String> {
    CREDENTIALS.read()
}

pub fn store(token: String, remember: bool) -> Result<(), String> {
    let token = token.trim();
    if !token.starts_with("hf_")
        || token.len() < 10
        || token.len() > 512
        || token.chars().any(char::is_whitespace)
    {
        return Err("Enter a Hugging Face access token beginning with hf_.".into());
    }
    CREDENTIALS.store(token, remember)
}

pub fn clear() -> Result<(), String> {
    CREDENTIALS.clear()
}

/// Return a masked display hint. Short tokens remain fully hidden.
pub fn masked_hint(token: &str) -> String {
    let chars: Vec<char> = token.chars().collect();
    if chars.len() < 12 {
        return "••••••••".into();
    }
    format!(
        "{}••••{}",
        chars[..4].iter().collect::<String>(),
        chars[chars.len() - 4..].iter().collect::<String>()
    )
}

#[cfg(test)]
mod hint_tests {
    use super::masked_hint;
    #[test]
    fn masks_short_and_long_tokens_without_revealing_the_middle() {
        assert_eq!(masked_hint("hf_1234567"), "••••••••");
        assert_eq!(masked_hint("hf_abcdefghijkl"), "hf_a••••ijkl");
    }
}
