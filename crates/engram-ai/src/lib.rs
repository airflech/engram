//! Asks an AI model, any the learner has access to, to write text.
//!
//! Two wire formats cover practically every service: the Claude API and
//! the "OpenAI-compatible" one that `OpenAI`, Gemini, `OpenRouter`,
//! `DeepSeek`, Ollama, LM Studio and most others speak. This crate knows
//! nothing about exercises: the caller brings the request and reads the
//! answer.

mod address;
mod client;
mod wire;

pub use address::check as check_address;
pub use client::Client;

use serde::{Deserialize, Serialize};

/// How a service is spoken to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum Protocol {
    /// The Claude API (`/messages`).
    Claude,
    /// The chat completions format most services share (`/chat/completions`).
    OpenAi,
}

/// Where a model lives.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct Service {
    pub protocol: Protocol,
    /// Address up to the version, e.g. `https://api.openai.com/v1`.
    pub base_url: String,
}

/// Why a model gave no usable answer.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum AiError {
    #[error("bad address: {0}")]
    Address(String),
    #[error("cannot reach the service: {0}")]
    Unreachable(String),
    #[error("the service rejected the key: {0}")]
    Key(String),
    #[error("no such model or address: {0}")]
    NotFound(String),
    #[error("over a limit or out of funds: {0}")]
    Limit(String),
    #[error("the model declined the request")]
    Refused,
    #[error("the answer was cut off")]
    CutOff,
    #[error("the service failed: {0}")]
    Service(String),
}

pub type Result<T> = std::result::Result<T, AiError>;
