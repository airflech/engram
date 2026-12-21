//! Sends requests and reads answers as they are written.

use crate::wire::{self, Answer};
use crate::{address, AiError, Protocol, Result, Service};
use reqwest::{RequestBuilder, Response};
use std::time::Duration;

const CONNECT: Duration = Duration::from_secs(15);
/// Longest silence: a local model may load and read the request for minutes.
const SILENCE: Duration = Duration::from_secs(300);
const LIST: Duration = Duration::from_secs(30);

/// Talks to AI services. Cheap to clone.
#[derive(Debug, Clone)]
pub struct Client {
    http: reqwest::Client,
}

fn unreachable(e: &reqwest::Error) -> AiError {
    // The innermost cause says what happened; the outer ones only wrap it.
    let mut cause: &dyn std::error::Error = e;
    while let Some(next) = cause.source() {
        cause = next;
    }
    AiError::Unreachable(cause.to_string())
}

impl Client {
    pub fn new() -> Result<Self> {
        // The updater uses the same provider; whichever comes first sets it.
        #[allow(deprecated)] // `ring` lacks only post-quantum key exchange
        let _ = rustls::crypto::ring::default_provider().install_default();
        let http = reqwest::Client::builder()
            .connect_timeout(CONNECT)
            .read_timeout(SILENCE)
            // A redirect could carry the key to another host.
            .redirect(reqwest::redirect::Policy::none())
            .user_agent("engram")
            .build()
            .map_err(|e| unreachable(&e))?;
        Ok(Self { http })
    }

    /// Names of the models the service offers; also proves the key works.
    pub async fn models(&self, service: &Service, key: Option<&str>) -> Result<Vec<String>> {
        let base = address::check(&service.base_url, key.is_some())?;
        let query = match service.protocol {
            Protocol::Claude => "?limit=1000",
            Protocol::OpenAi => "",
        };
        let request = self.http.get(format!("{base}/models{query}")).timeout(LIST);
        let response = send(authorize(request, service.protocol, key)).await?;
        let text = response.text().await.map_err(|e| unreachable(&e))?;
        serde_json::from_str(&text)
            .ok()
            .as_ref()
            .and_then(wire::models)
            .ok_or_else(|| AiError::NotFound("no list of models at this address".to_owned()))
    }

    /// Ask a model and return its whole answer. `on_text` sees the text so
    /// far each time more arrives. Dropping the future stops the request.
    pub async fn ask(
        &self,
        service: &Service,
        key: Option<&str>,
        model: &str,
        prompt: &str,
        mut on_text: impl FnMut(&str) + Send,
    ) -> Result<String> {
        let base = address::check(&service.base_url, key.is_some())?;
        let path = match service.protocol {
            Protocol::Claude => "messages",
            Protocol::OpenAi => "chat/completions",
        };
        let mut request = self
            .http
            .post(format!("{base}/{path}"))
            .header("content-type", "application/json")
            .body(wire::body(service.protocol, model, prompt).to_string());
        if wire::has_fallback(service.protocol, model) {
            request = request.header("anthropic-beta", wire::FALLBACK_BETA);
        }
        let mut response = send(authorize(request, service.protocol, key)).await?;
        let mut answer = Answer::new(service.protocol);
        while let Some(bytes) = response.chunk().await.map_err(|e| unreachable(&e))? {
            answer.push(&bytes)?;
            on_text(answer.text());
        }
        answer.finish()
    }
}

fn authorize(request: RequestBuilder, protocol: Protocol, key: Option<&str>) -> RequestBuilder {
    let request = match protocol {
        Protocol::Claude => request.header("anthropic-version", wire::CLAUDE_VERSION),
        Protocol::OpenAi => request,
    };
    match (protocol, key) {
        (_, None) => request,
        (Protocol::Claude, Some(key)) => request.header("x-api-key", key),
        (Protocol::OpenAi, Some(key)) => request.bearer_auth(key),
    }
}

async fn send(request: RequestBuilder) -> Result<Response> {
    let response = request.send().await.map_err(|e| unreachable(&e))?;
    let status = response.status();
    if status.is_success() {
        return Ok(response);
    }
    let text = response.text().await.unwrap_or_default();
    Err(wire::failure(status.as_u16(), &text))
}
