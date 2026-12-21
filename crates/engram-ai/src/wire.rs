//! The two wire formats, free of any network: request bodies, streamed
//! events and error answers.

use crate::{AiError, Protocol, Result};
use serde_json::{json, Value};

/// Room for a couple of hundred exercises plus the model's own thinking.
const MAX_TOKENS: u32 = 64_000;

/// Claude models whose safety checks may decline harmless biology or
/// medicine; the service then retries on another model within the call.
const WITH_FALLBACK: [&str; 7] = [
    "claude-fable-5-2",
    "claude-fable-5-1",
    "claude-opus-5-6",
    "claude-opus-5-5",
    "claude-opus-5",
    "claude-sonnet-5-6",
    "claude-sonnet-5-5",
];
pub const FALLBACK_BETA: &str = "server-side-fallback-2026-07-01";
pub const CLAUDE_VERSION: &str = "2026-10-21";

pub fn has_fallback(protocol: Protocol, model: &str) -> bool {
    protocol == Protocol::Claude && WITH_FALLBACK.contains(&model)
}

pub fn body(protocol: Protocol, model: &str, prompt: &str) -> Value {
    let mut body = json!({
        "model": model,
        "stream": true,
        "messages": [{ "role": "user", "content": prompt }],
    });
    if protocol == Protocol::Claude {
        body["max_tokens"] = MAX_TOKENS.into();
        if has_fallback(protocol, model) {
            body["fallbacks"] = "default".into();
        }
    }
    body
}

/// Model names from the list both formats answer with.
pub fn models(answer: &Value) -> Option<Vec<String>> {
    let mut names: Vec<String> = answer["data"]
        .as_array()?
        .iter()
        .filter_map(|m| m["id"].as_str().map(str::to_owned))
        .collect();
    names.sort();
    names.dedup();
    Some(names)
}

/// Turn a refused request into its reason, keeping the service's words.
pub fn failure(status: u16, answer: &str) -> AiError {
    let parsed: Value = serde_json::from_str(answer).unwrap_or(Value::Null);
    // Gemini wraps its errors in a list.
    let error = if parsed.is_array() {
        &parsed[0]["error"]
    } else {
        &parsed["error"]
    };
    let text = error["message"]
        .as_str()
        .or_else(|| error.as_str())
        .map_or_else(
            || format!("HTTP {status}"),
            |m| m.chars().take(300).collect(),
        );
    match status {
        // Gemini answers 400 to a wrong key.
        400 if text.to_lowercase().contains("api key") => AiError::Key(text),
        401 | 403 => AiError::Key(text),
        402 | 429 => AiError::Limit(text),
        404 => AiError::NotFound(text),
        _ => AiError::Service(text),
    }
}

/// Collects a streamed answer from bytes as they come.
#[derive(Debug)]
pub struct Answer {
    protocol: Protocol,
    buffer: Vec<u8>,
    text: String,
    done: bool,
}

impl Answer {
    pub fn new(protocol: Protocol) -> Self {
        Self {
            protocol,
            buffer: Vec::new(),
            text: String::new(),
            done: false,
        }
    }

    pub fn text(&self) -> &str {
        &self.text
    }

    /// Take the next bytes; lines may be split anywhere, even inside a letter.
    pub fn push(&mut self, bytes: &[u8]) -> Result<()> {
        self.buffer.extend_from_slice(bytes);
        while let Some(end) = self.buffer.iter().position(|b| *b == b'\n') {
            let line: Vec<u8> = self.buffer.drain(..=end).collect();
            self.line(&String::from_utf8_lossy(&line))?;
        }
        Ok(())
    }

    fn line(&mut self, line: &str) -> Result<()> {
        let Some(data) = line.trim_end().strip_prefix("data:").map(str::trim) else {
            return Ok(());
        };
        if data == "[DONE]" {
            self.done = true;
            return Ok(());
        }
        let Ok(event) = serde_json::from_str::<Value>(data) else {
            return Ok(());
        };
        if !event["error"].is_null() {
            return Err(streamed_failure(&event));
        }
        match self.protocol {
            Protocol::Claude => self.claude(&event),
            Protocol::OpenAi => self.open_ai(&event),
        }
    }

    fn claude(&mut self, event: &Value) -> Result<()> {
        match event["type"].as_str() {
            Some("content_block_delta") => {
                if let Some(t) = event["delta"]["text"].as_str() {
                    self.text.push_str(t);
                }
            }
            Some("message_delta") => return self.stopped(&event["delta"]["stop_reason"]),
            Some("message_stop") => self.done = true,
            _ => {}
        }
        Ok(())
    }

    fn open_ai(&mut self, event: &Value) -> Result<()> {
        let choice = &event["choices"][0];
        if let Some(t) = choice["delta"]["content"].as_str() {
            self.text.push_str(t);
        }
        self.stopped(&choice["finish_reason"])
    }

    fn stopped(&mut self, reason: &Value) -> Result<()> {
        match reason.as_str() {
            None => Ok(()),
            Some("max_tokens" | "length" | "model_context_window_exceeded") => Err(AiError::CutOff),
            Some("refusal" | "content_filter") => Err(AiError::Refused),
            Some(_) => {
                self.done = true;
                Ok(())
            }
        }
    }

    /// The whole answer, without the reasoning some local models print first.
    pub fn finish(mut self) -> Result<String> {
        // The last line may come without a line break.
        let rest = std::mem::take(&mut self.buffer);
        self.line(&String::from_utf8_lossy(&rest))?;
        if !self.done {
            return Err(AiError::CutOff);
        }
        let text = match self.text.split_once("</think>") {
            Some((before, after)) if before.trim_start().starts_with("<think>") => after,
            _ => &self.text,
        };
        Ok(text.trim().to_owned())
    }
}

/// An error sent after the answer had begun, when the status was already 200.
fn streamed_failure(event: &Value) -> AiError {
    let status = match event["error"]["type"].as_str() {
        Some("authentication_error" | "permission_error") => 401,
        Some("rate_limit_error" | "billing_error" | "insufficient_quota") => 429,
        _ => event["error"]["code"]
            .as_u64()
            .and_then(|c| u16::try_from(c).ok())
            .unwrap_or(500),
    };
    failure(status, &event.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(protocol: Protocol, stream: &str, step: usize) -> Result<String> {
        let mut answer = Answer::new(protocol);
        for part in stream.as_bytes().chunks(step) {
            answer.push(part)?;
        }
        answer.finish()
    }

    const CLAUDE: &str = "event: message_start\ndata: {\"type\":\"message_start\",\"message\":{}}\n\n\
        data: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"thinking_delta\",\"thinking\":\"\"}}\n\n\
        event: ping\ndata: {\"type\":\"ping\"}\n\n\
        data: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"Клетка \"}}\r\n\r\n\
        data: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"и ядро\"}}\n\n\
        data: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"end_turn\"}}\n\n\
        data: {\"type\":\"message_stop\"}\n\n";

    #[test]
    fn reads_both_streams_however_the_bytes_are_split() {
        let open_ai = "data: {\"choices\":[{\"delta\":{\"role\":\"assistant\",\"content\":null}}]}\n\n\
            : keep-alive\n\n\
            data: {\"choices\":[{\"delta\":{\"content\":\"Клетка \"},\"finish_reason\":null}]}\n\n\
            data:{\"choices\":[{\"delta\":{\"content\":\"и ядро\"},\"finish_reason\":\"stop\"}]}\n\n\
            data: {\"choices\":[],\"usage\":{}}\n\ndata: [DONE]";
        for step in [1, 7, 10_000] {
            assert_eq!(
                read(Protocol::Claude, CLAUDE, step).unwrap(),
                "Клетка и ядро"
            );
            assert_eq!(
                read(Protocol::OpenAi, open_ai, step).unwrap(),
                "Клетка и ядро"
            );
        }
    }

    #[test]
    fn a_cut_or_declined_answer_is_not_taken_for_a_whole_one() {
        let claude = |reason: &str| {
            format!(
                "data: {{\"type\":\"message_delta\",\"delta\":{{\"stop_reason\":\"{reason}\"}}}}\n"
            )
        };
        let open_ai =
            |reason: &str| format!("data: {{\"choices\":[{{\"finish_reason\":\"{reason}\"}}]}}\n");
        for (p, stream, want) in [
            (Protocol::Claude, claude("max_tokens"), AiError::CutOff),
            (Protocol::Claude, claude("refusal"), AiError::Refused),
            (Protocol::OpenAi, open_ai("length"), AiError::CutOff),
            (
                Protocol::OpenAi,
                open_ai("content_filter"),
                AiError::Refused,
            ),
        ] {
            assert_eq!(read(p, &stream, 9).unwrap_err(), want);
        }
        // The connection closed halfway.
        let half = &CLAUDE[..CLAUDE.find("data: {\"type\":\"message_delta\"").unwrap()];
        assert_eq!(read(Protocol::Claude, half, 50), Err(AiError::CutOff));
    }

    #[test]
    fn an_error_in_the_middle_of_a_stream_is_reported() {
        let s = "event: error\ndata: {\"type\":\"error\",\"error\":{\"type\":\"overloaded_error\",\"message\":\"Overloaded\"}}\n\n";
        assert_eq!(
            read(Protocol::Claude, s, 20),
            Err(AiError::Service("Overloaded".into()))
        );
        let s = "data: {\"error\":{\"code\":402,\"message\":\"No credits\"}}\n\n";
        assert_eq!(
            read(Protocol::OpenAi, s, 20),
            Err(AiError::Limit("No credits".into()))
        );
    }

    #[test]
    fn drops_the_reasoning_local_models_print() {
        let s = "data: {\"choices\":[{\"delta\":{\"content\":\"<think>{hm}</think>\\n{}\"},\"finish_reason\":\"stop\"}]}\n";
        assert_eq!(read(Protocol::OpenAi, s, 100).unwrap(), "{}");
    }

    #[test]
    fn failures_keep_the_words_of_the_service() {
        let msg = r#"{"error":{"message":"bad"}}"#;
        assert_eq!(failure(401, msg), AiError::Key("bad".into()));
        assert_eq!(failure(429, msg), AiError::Limit("bad".into()));
        assert_eq!(failure(404, msg), AiError::NotFound("bad".into()));
        assert_eq!(failure(529, msg), AiError::Service("bad".into()));
        assert_eq!(failure(502, "<html>"), AiError::Service("HTTP 502".into()));
        assert_eq!(
            failure(400, r#"[{"error":{"message":"API key not valid."}}]"#),
            AiError::Key("API key not valid.".into())
        );
    }

    #[test]
    fn requests_carry_only_what_each_service_accepts() {
        let claude = body(Protocol::Claude, "claude-opus-5-6", "Привет");
        assert_eq!(claude["max_tokens"], MAX_TOKENS);
        assert_eq!(claude["fallbacks"], "default");
        assert_eq!(claude["messages"][0]["content"], "Привет");
        assert!(body(Protocol::Claude, "claude-haiku-5-5", "x")["fallbacks"].is_null());
        // Newer OpenAI models reject max_tokens, so it is left out.
        assert!(body(Protocol::OpenAi, "gpt", "x")["max_tokens"].is_null());
    }

    #[test]
    fn lists_models_sorted_without_repeats() {
        let list = json!({"data":[{"id":"b"},{"id":"a"},{"id":"b"},{"x":1}]});
        assert_eq!(models(&list).unwrap(), ["a", "b"]);
        assert_eq!(models(&json!({"models":[]})), None);
    }
}
