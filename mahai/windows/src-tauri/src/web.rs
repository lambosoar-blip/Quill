// One request to the server a plugin is for. mahai/src/plugins.js decides which requests may go out; a page by itself may not reach such a server.
use serde_json::{json, Value};
use std::{net::IpAddr, time::Duration};
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};

const MOST: u64 = 12_000_000;

// Without encryption only inside the house: this PC, a private address, or a name without a dot.
fn near(uri: &ureq::http::Uri) -> bool {
    let host = uri.host().unwrap_or("").trim_matches(|c| c == '[' || c == ']').to_ascii_lowercase();
    match host.parse::<IpAddr>() {
        Ok(IpAddr::V4(ip)) => ip.is_private() || ip.is_loopback(),
        Ok(IpAddr::V6(ip)) => ip.is_loopback(),
        Err(_) => !host.is_empty() && (!host.contains('.') || [".local", ".lan", ".internal"].iter().any(|end| host.ends_with(end))),
    }
}

// With a body it is a POST, without one a GET.
pub fn ask(url: &str, headers: &Value, body: Option<String>) -> Result<Value, String> {
    let uri: ureq::http::Uri = url.parse().map_err(|_| "This address could not be read.")?;
    match uri.scheme_str() {
        Some("https") => {}
        Some("http") if near(&uri) => {}
        _ => return Err("The address has to start with https://, so that nobody on the way can read the key.".into()),
    }
    let agent: ureq::Agent = ureq::Agent::config_builder()
        // Windows' own list of trusted certificates, so a company's own server works as in its browser.
        .tls_config(TlsConfig::builder().provider(TlsProvider::NativeTls).root_certs(RootCerts::PlatformVerifier).build())
        .max_redirects(0) // the key must not travel on to another address
        .max_redirects_will_error(false)
        .http_status_as_error(false)
        .timeout_connect(Some(Duration::from_secs(15)))
        .timeout_global(Some(Duration::from_secs(60)))
        .build()
        .into();
    let named = headers.as_object().into_iter().flatten().map(|(name, value)| (name.as_str(), value.as_str().unwrap_or("")));
    let mut answer = match body {
        Some(body) => named.fold(agent.post(uri), |ask, (name, value)| ask.header(name, value)).send(body),
        None => named.fold(agent.get(uri), |ask, (name, value)| ask.header(name, value)).call(),
    }
    .map_err(|e| match e {
        ureq::Error::Timeout(_) => "The server took too long to answer.".to_string(),
        ureq::Error::HostNotFound => "There is no server at that address, or this PC is offline.".to_string(),
        ureq::Error::Tls(_) | ureq::Error::NativeTls(_) => "The server's certificate is not trusted by this PC.".to_string(),
        e => format!("The server could not be reached ({e})."),
    })?;
    let status = answer.status().as_u16();
    let to = answer.headers().get("location").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let text = answer.body_mut().with_config().limit(MOST).read_to_string().map_err(|_| "The answer was too large or broke off.".to_string())?;
    Ok(json!({ "status": status, "text": text, "to": to }))
}
