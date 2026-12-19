//! The one HTTP client of the app (weather and paper metadata), so the
//! connection pool and TLS setup are shared instead of rebuilt per request.
//!
//! Every response body is read up to `MAX_BODY_BYTES` and refused past it,
//! and a redirect is followed only over HTTPS to one of the fixed hosts the
//! app talks to, a few hops at most: a misbehaving or hijacked endpoint can
//! neither fill memory nor send the app somewhere else.

use std::sync::OnceLock;
use std::time::Duration;

const UA: &str = concat!(
    "vindictive/",
    env!("CARGO_PKG_VERSION"),
    " (https://github.com/Zwl20085/vindictive)"
);
const TIMEOUT_SECS: u64 = 15;
const CONNECT_TIMEOUT_SECS: u64 = 5;
/// Largest response body read; the real ones are a few KiB.
pub const MAX_BODY_BYTES: usize = 2 * 1024 * 1024;
const MAX_REDIRECTS: usize = 5;
/// The hosts the app requests, and the only ones a redirect may lead to.
const ALLOWED_HOSTS: [&str; 4] = [
    "export.arxiv.org",
    "api.crossref.org",
    "geocoding-api.open-meteo.com",
    "api.open-meteo.com",
];

#[derive(Debug, thiserror::Error)]
pub enum NetError {
    #[error("network error: {0}")]
    Http(#[from] reqwest::Error),
    #[error("response larger than {} MiB", MAX_BODY_BYTES / (1024 * 1024))]
    TooLarge,
    #[error("unreadable response: {0}")]
    Decode(String),
}

pub fn http() -> reqwest::Result<&'static reqwest::Client> {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    if let Some(client) = CLIENT.get() {
        return Ok(client);
    }
    let client = reqwest::Client::builder()
        .user_agent(UA)
        .connect_timeout(Duration::from_secs(CONNECT_TIMEOUT_SECS))
        .timeout(Duration::from_secs(TIMEOUT_SECS))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= MAX_REDIRECTS {
                attempt.error("too many redirects")
            } else if may_follow(attempt.url()) {
                attempt.follow()
            } else {
                attempt.error("redirect to a host the app does not use")
            }
        }))
        .build()?;
    // A racing first call may have set it already; either client is fine.
    Ok(CLIENT.get_or_init(|| client))
}

/// A redirect may go to `url`: HTTPS, to one of `ALLOWED_HOSTS`.
fn may_follow(url: &reqwest::Url) -> bool {
    url.scheme() == "https" && url.host_str().is_some_and(|h| ALLOWED_HOSTS.contains(&h))
}

/// Send `request` and return the body as text (success status only).
pub async fn get_text(request: reqwest::RequestBuilder) -> Result<String, NetError> {
    let body = get_bytes(request).await?;
    String::from_utf8(body).map_err(|e| NetError::Decode(e.to_string()))
}

/// Send `request` and parse the body as JSON (success status only).
pub async fn get_json(request: reqwest::RequestBuilder) -> Result<serde_json::Value, NetError> {
    let body = get_bytes(request).await?;
    serde_json::from_slice(&body).map_err(|e| NetError::Decode(e.to_string()))
}

async fn get_bytes(request: reqwest::RequestBuilder) -> Result<Vec<u8>, NetError> {
    let response = request.send().await?.error_for_status()?;
    read_capped(response, MAX_BODY_BYTES).await
}

/// The body of `response`, refused once it passes `max` bytes (by its
/// declared length, or while it streams in without one).
async fn read_capped(mut response: reqwest::Response, max: usize) -> Result<Vec<u8>, NetError> {
    if response.content_length().is_some_and(|n| n > max as u64) {
        return Err(NetError::TooLarge);
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        if body.len() + chunk.len() > max {
            return Err(NetError::TooLarge);
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};

    #[test]
    fn redirects_stay_on_the_fixed_hosts_over_https() {
        let url = |s: &str| reqwest::Url::parse(s).unwrap();
        assert!(may_follow(&url("https://export.arxiv.org/api/query?x=1")));
        assert!(may_follow(&url("https://api.open-meteo.com/v1/forecast")));
        assert!(!may_follow(&url("http://export.arxiv.org/api/query")));
        assert!(!may_follow(&url("https://evil.example/api")));
        assert!(!may_follow(&url("https://api.crossref.org.evil.example/")));
        assert!(!may_follow(&url("https://127.0.0.1/")));
    }

    /// Serve one HTTP response with `head` (status line and headers) and a
    /// body of `len` bytes, then close.
    fn serve_once(head: &'static str, len: usize) -> String {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buf = [0u8; 1024];
            let _ = stream.read(&mut buf);
            let _ = stream.write_all(head.as_bytes());
            let _ = stream.write_all(&vec![b'x'; len]);
        });
        format!("http://{addr}/")
    }

    fn fetch(url: &str, max: usize) -> Result<Vec<u8>, NetError> {
        tauri::async_runtime::block_on(async {
            let response = reqwest::Client::new().get(url).send().await?;
            read_capped(response, max).await
        })
    }

    #[test]
    fn bodies_past_the_cap_are_refused_with_or_without_a_length() {
        let declared = serve_once("HTTP/1.1 200 OK\r\nContent-Length: 5000\r\n\r\n", 5000);
        assert!(matches!(fetch(&declared, 4096), Err(NetError::TooLarge)));
        let streamed = serve_once("HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n", 5000);
        assert!(matches!(fetch(&streamed, 4096), Err(NetError::TooLarge)));
        let small = serve_once("HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n", 4096);
        assert_eq!(fetch(&small, 4096).unwrap().len(), 4096);
    }
}
