//! The client against a small HTTP server on this computer.

use engram_ai::{AiError, Client, Protocol, Service};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::task::JoinHandle;

/// Answer one request with `reply`; the handle gives the request as sent.
async fn serve(protocol: Protocol, status: &str, reply: &str) -> (Service, JoinHandle<String>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base_url = format!("http://{}/v1/", listener.local_addr().unwrap());
    let reply = format!("HTTP/1.1 {status}\r\nconnection: close\r\n\r\n{reply}");
    let seen = tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        let mut request = Vec::new();
        let mut part = [0; 4096];
        loop {
            let n = socket.read(&mut part).await.unwrap();
            request.extend_from_slice(&part[..n]);
            let text = String::from_utf8_lossy(&request).into_owned();
            if let Some((head, body)) = text.split_once("\r\n\r\n") {
                let length = head
                    .to_lowercase()
                    .lines()
                    .find_map(|l| l.strip_prefix("content-length: ")?.parse().ok())
                    .unwrap_or(0);
                if body.len() >= length {
                    socket.write_all(reply.as_bytes()).await.unwrap();
                    return text;
                }
            }
        }
    });
    (Service { protocol, base_url }, seen)
}

#[tokio::test]
async fn asks_an_open_ai_compatible_service_and_shows_progress() {
    let reply = "data: {\"choices\":[{\"delta\":{\"content\":\"Да\"},\"finish_reason\":\"stop\"}]}\n\ndata: [DONE]\n\n";
    let (service, seen) = serve(Protocol::OpenAi, "200 OK", reply).await;
    let mut progress = String::new();
    let text = Client::new()
        .unwrap()
        .ask(&service, Some("secret"), "m1", "Вопрос", |t| {
            t.clone_into(&mut progress);
        })
        .await
        .unwrap();
    assert_eq!((text.as_str(), progress.as_str()), ("Да", "Да"));
    let request = seen.await.unwrap();
    assert!(request.starts_with("POST /v1/chat/completions "));
    assert!(request.contains("authorization: Bearer secret"));
    assert!(request.contains("\"model\":\"m1\""));
}

#[tokio::test]
async fn asks_claude_with_its_own_headers() {
    let reply = "data: {\"type\":\"content_block_delta\",\"delta\":{\"text\":\"Да\"}}\n\ndata: {\"type\":\"message_stop\"}\n\n";
    let (service, seen) = serve(Protocol::Claude, "200 OK", reply).await;
    let client = Client::new().unwrap();
    let text = client
        .ask(&service, Some("secret"), "claude-opus-5-6", "?", |_| {})
        .await
        .unwrap();
    assert_eq!(text, "Да");
    let request = seen.await.unwrap();
    assert!(request.starts_with("POST /v1/messages "));
    for header in [
        "x-api-key: secret",
        "anthropic-version: 2026-10-21",
        "anthropic-beta: server-side-fallback-2026-07-01",
    ] {
        assert!(request.contains(header), "{header}");
    }
}

#[tokio::test]
async fn lists_models_without_a_key() {
    let (service, seen) = serve(Protocol::OpenAi, "200 OK", r#"{"data":[{"id":"llama"}]}"#).await;
    let client = Client::new().unwrap();
    assert_eq!(client.models(&service, None).await.unwrap(), ["llama"]);
    let request = seen.await.unwrap();
    assert!(request.starts_with("GET /v1/models "));
    assert!(!request.contains("authorization"));
}

#[tokio::test]
async fn explains_a_wrong_key_a_wrong_page_a_redirect_and_no_server() {
    let client = Client::new().unwrap();
    let (service, _) = serve(
        Protocol::Claude,
        "401 Unauthorized",
        r#"{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}"#,
    )
    .await;
    assert_eq!(
        client.models(&service, Some("k")).await,
        Err(AiError::Key("invalid x-api-key".into()))
    );
    let (service, _) = serve(Protocol::OpenAi, "200 OK", "<html>").await;
    assert!(matches!(
        client.models(&service, None).await,
        Err(AiError::NotFound(_))
    ));
    let (service, _) = serve(
        Protocol::OpenAi,
        "302 Found\r\nlocation: http://127.0.0.1:9/",
        "",
    )
    .await;
    assert!(matches!(
        client.models(&service, Some("k")).await,
        Err(AiError::Service(_))
    ));
    let closed = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base_url = format!("http://{}", closed.local_addr().unwrap());
    drop(closed);
    let service = Service {
        protocol: Protocol::OpenAi,
        base_url,
    };
    assert!(matches!(
        client.models(&service, None).await,
        Err(AiError::Unreachable(_))
    ));
}
