//! Checks a service address before anything is sent to it.

use crate::{AiError, Result};
use reqwest::Url;

/// The address in the form requests build on: no trailing slash, query or
/// fragment. A key may only travel encrypted, or within this computer.
pub fn check(raw: &str, with_key: bool) -> Result<String> {
    let bad = |why: &str| AiError::Address(why.to_owned());
    let url = Url::parse(raw.trim()).map_err(|e| AiError::Address(e.to_string()))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err(bad("only http and https work"));
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(bad("the key goes in its own field, not in the address"));
    }
    if url.query().is_some() || url.fragment().is_some() {
        return Err(bad("the address must end before ? or #"));
    }
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if with_key && url.scheme() == "http" && !local {
        return Err(bad("a key is sent only over https"));
    }
    Ok(url.as_str().trim_end_matches('/').to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_good_addresses_and_drops_the_trailing_slash() {
        assert_eq!(
            check(" https://api.openai.com/v1/ ", true).unwrap(),
            "https://api.openai.com/v1"
        );
        assert_eq!(
            check("http://localhost:11434/v1", true).unwrap(),
            "http://localhost:11434/v1"
        );
        assert!(check("http://192.168.1.5:11434/v1", false).is_ok());
    }

    #[test]
    fn a_key_never_leaves_unencrypted_and_odd_addresses_are_refused() {
        for (raw, key) in [
            ("http://192.168.1.5:11434/v1", true),
            ("http://localhost.evil.com/v1", true),
            ("file:///etc/passwd", false),
            ("https://user:pass@host/v1", false),
            ("https://host/v1?key=1", false),
            ("host/v1", false),
            ("", false),
        ] {
            assert!(
                matches!(check(raw, key), Err(AiError::Address(_))),
                "{raw} should be refused"
            );
        }
    }
}
