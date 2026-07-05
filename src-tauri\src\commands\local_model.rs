use std::{
    collections::HashSet,
    io::{Read, Write},
    net::{IpAddr, SocketAddr, TcpStream, ToSocketAddrs},
    sync::{Mutex, OnceLock},
    time::Duration,
};

use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::{Emitter, Window};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const READ_TIMEOUT: Duration = Duration::from_secs(120);
const OLLAMA_STREAM_READ_TIMEOUT: Duration = Duration::from_millis(750);
const OLLAMA_STREAM_MIN_EMIT_CHARS: usize = 64;
const OLLAMA_STREAM_MIN_EMIT_INTERVAL: Duration = Duration::from_millis(75);
const OLLAMA_STREAM_DEFAULT_TOTAL_TIMEOUT: Duration = Duration::from_secs(180);
const OLLAMA_STREAM_MIN_TOTAL_TIMEOUT: Duration = Duration::from_secs(5);
const OLLAMA_STREAM_MAX_TOTAL_TIMEOUT: Duration = Duration::from_secs(600);
const MAX_RESPONSE_BYTES: usize = 4 * 1024 * 1024;
const OLLAMA_STREAM_EVENT: &str = "cluex-ollama-stream";
static OLLAMA_CANCELLED_REQUESTS: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalModelMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalModelProxyRequest {
    pub runtime: String,
    pub endpoint_url: String,
    pub model_name: String,
    pub messages: Vec<LocalModelMessage>,
    pub temperature: f64,
    pub max_output_tokens: u64,
    pub allow_external_endpoint: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalModelProxyResponse {
    pub runtime_path: String,
    pub provider_kind: String,
    pub endpoint: String,
    pub model_name: String,
    pub content: String,
    pub status: String,
    pub diagnostic: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OllamaNativeHealthResponse {
    pub endpoint: String,
    pub state: String,
    pub version: Option<String>,
    pub error_code: Option<String>,
    pub safe_message: Option<String>,
    pub diagnostic_summary: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OllamaNativeModelDetails {
    pub family: Option<String>,
    pub format: Option<String>,
    pub parameter_size: Option<String>,
    pub quantization_level: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OllamaNativeModelMetadata {
    pub id: String,
    pub name: String,
    pub digest: Option<String>,
    pub modified_at: Option<String>,
    pub size_bytes: Option<u64>,
    pub details: Option<OllamaNativeModelDetails>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OllamaNativeModelListResponse {
    pub endpoint: String,
    pub models: Vec<OllamaNativeModelMetadata>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OllamaNativeChatRequest {
    pub endpoint_url: String,
    pub model_name: String,
    pub messages: Vec<LocalModelMessage>,
    pub temperature: f64,
    pub max_output_tokens: u64,
    pub request_id: String,
    pub total_timeout_ms: Option<u64>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OllamaNativeStreamEvent {
    pub request_id: String,
    pub event_type: String,
    pub content: Option<String>,
    pub error_code: Option<String>,
    pub safe_message: Option<String>,
    pub diagnostic_summary: Option<String>,
    pub retryable: Option<bool>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OllamaNativeChatTerminal {
    pub request_id: String,
    pub outcome: String,
    pub error_code: Option<String>,
    pub safe_message: Option<String>,
    pub diagnostic_summary: Option<String>,
    pub retryable: Option<bool>,
    pub first_token_latency_ms: Option<u128>,
    pub total_duration_ms: u128,
}

#[derive(Debug, Clone)]
struct OllamaNativeError {
    code: String,
    safe_message: String,
    diagnostic_summary: String,
    retryable: bool,
}

#[derive(Debug)]
struct OllamaStreamMetrics {
    first_token_latency_ms: Option<u128>,
    last_emit_at: std::time::Instant,
    pending_content: String,
    saw_done: bool,
    started_at: std::time::Instant,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedHttpUrl {
    pub host: String,
    pub port: u16,
    pub path: String,
}

#[tauri::command]
pub fn local_model_health_check(
    runtime: String,
    endpoint_url: String,
    model_name: String,
    allow_external_endpoint: bool,
) -> Result<LocalModelProxyResponse, String> {
    local_model_chat_completion(LocalModelProxyRequest {
        runtime,
        endpoint_url,
        model_name,
        messages: vec![LocalModelMessage {
            role: "user".to_string(),
            content: "Reply with exactly: CLUEX_LOCAL_OK".to_string(),
        }],
        temperature: 0.0,
        max_output_tokens: 16,
        allow_external_endpoint,
    })
}

#[tauri::command]
pub fn local_model_chat_completion(
    request: LocalModelProxyRequest,
) -> Result<LocalModelProxyResponse, String> {
    let parsed = parse_http_url(&request.endpoint_url)?;
    ensure_endpoint_allowed(&parsed.host, request.allow_external_endpoint)?;
    let payload = json!({
        "model": request.model_name,
        "messages": request.messages.iter().map(|message| {
            json!({
                "role": message.role,
                "content": message.content,
            })
        }).collect::<Vec<_>>(),
        "temperature": request.temperature,
        "max_tokens": request.max_output_tokens,
        "stream": false,
    });
    let body = payload.to_string();
    let response_body = post_json(&parsed, &body)?;
    let content = extract_assistant_content(&response_body)?;

    Ok(LocalModelProxyResponse {
        runtime_path: "tauri-proxy".to_string(),
        provider_kind: normalize_provider_kind(&request.runtime),
        endpoint: request.endpoint_url,
        model_name: request.model_name,
        content,
        status: "ok".to_string(),
        diagnostic: "Local model response completed through Tauri proxy.".to_string(),
    })
}

#[tauri::command]
pub fn ollama_health_check(endpoint_url: String) -> Result<OllamaNativeHealthResponse, String> {
    let endpoint = normalize_ollama_endpoint(&endpoint_url)?;
    let parsed = parse_http_url(&format!("{endpoint}/api/version"))?;
    ensure_endpoint_allowed(&parsed.host, false)?;
    match get_json(&parsed) {
        Ok(body) => {
            let parsed_json: serde_json::Value = serde_json::from_str(&body)
                .map_err(|_| "Ollama version response was not valid JSON.".to_string())?;
            let version = parsed_json
                .get("version")
                .and_then(|value| value.as_str())
                .map(|value| value.trim().to_string())
                .filter(|value| !value.is_empty());
            if version.is_none() {
                return Ok(OllamaNativeHealthResponse {
                    endpoint,
                    state: "incompatible".to_string(),
                    version: None,
                    error_code: Some("incompatible_provider".to_string()),
                    safe_message: Some(
                        "The configured endpoint does not look like a compatible Ollama server."
                            .to_string(),
                    ),
                    diagnostic_summary: Some(
                        "Ollama version endpoint did not return a version string.".to_string(),
                    ),
                });
            }
            Ok(OllamaNativeHealthResponse {
                endpoint,
                state: "available".to_string(),
                version,
                error_code: None,
                safe_message: None,
                diagnostic_summary: None,
            })
        }
        Err(error) => Ok(OllamaNativeHealthResponse {
            endpoint,
            state: "unavailable".to_string(),
            version: None,
            error_code: Some("provider_unavailable".to_string()),
            safe_message: Some(
                "Ollama is not reachable on the configured local endpoint.".to_string(),
            ),
            diagnostic_summary: Some(error),
        }),
    }
}

#[tauri::command]
pub fn ollama_list_models(endpoint_url: String) -> Result<OllamaNativeModelListResponse, String> {
    let endpoint = normalize_ollama_endpoint(&endpoint_url)?;
    let parsed = parse_http_url(&format!("{endpoint}/api/tags"))?;
    ensure_endpoint_allowed(&parsed.host, false)?;
    let body = get_json(&parsed)?;
    let parsed_json: serde_json::Value = serde_json::from_str(&body)
        .map_err(|_| "Ollama model list response was not valid JSON.".to_string())?;
    let mut models = Vec::new();
    if let Some(items) = parsed_json.get("models").and_then(|value| value.as_array()) {
        for item in items {
            let name = item
                .get("name")
                .or_else(|| item.get("model"))
                .and_then(|value| value.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            if name.is_empty() {
                continue;
            }
            let details = item.get("details").and_then(|details| {
                Some(OllamaNativeModelDetails {
                    family: details
                        .get("family")
                        .and_then(|value| value.as_str())
                        .map(|value| value.to_string()),
                    format: details
                        .get("format")
                        .and_then(|value| value.as_str())
                        .map(|value| value.to_string()),
                    parameter_size: details
                        .get("parameter_size")
                        .and_then(|value| value.as_str())
                        .map(|value| value.to_string()),
                    quantization_level: details
                        .get("quantization_level")
                        .and_then(|value| value.as_str())
                        .map(|value| value.to_string()),
                })
            });
            models.push(OllamaNativeModelMetadata {
                id: name.clone(),
                name,
                digest: item
                    .get("digest")
                    .and_then(|value| value.as_str())
                    .map(|value| value.to_string()),
                modified_at: item
                    .get("modified_at")
                    .and_then(|value| value.as_str())
                    .map(|value| value.to_string()),
                size_bytes: item.get("size").and_then(|value| value.as_u64()),
                details,
            });
        }
    }
    models.sort_by(|left, right| left.id.cmp(&right.id));
    Ok(OllamaNativeModelListResponse { endpoint, models })
}

#[tauri::command]
pub fn ollama_cancel_request(request_id: String) -> Result<bool, String> {
    if request_id.trim().is_empty() {
        return Ok(false);
    }
    let mut cancelled = cancelled_ollama_requests()
        .lock()
        .map_err(|_| "Ollama cancellation state is unavailable.".to_string())?;
    cancelled.insert(request_id);
    Ok(true)
}

#[tauri::command]
pub async fn ollama_stream_chat(
    window: Window,
    request: OllamaNativeChatRequest,
) -> Result<OllamaNativeChatTerminal, String> {
    tauri::async_runtime::spawn_blocking(move || ollama_stream_chat_blocking(window, request))
        .await
        .map_err(|error| format!("Ollama stream worker failed: {error}"))?
}

fn ollama_stream_chat_blocking(
    window: Window,
    request: OllamaNativeChatRequest,
) -> Result<OllamaNativeChatTerminal, String> {
    let endpoint = normalize_ollama_endpoint(&request.endpoint_url)?;
    let parsed = parse_http_url(&format!("{endpoint}/api/chat"))?;
    ensure_endpoint_allowed(&parsed.host, false)?;
    clear_ollama_cancelled(&request.request_id);

    let payload = json!({
        "model": request.model_name,
        "messages": request.messages.iter().map(|message| {
            json!({
                "role": message.role,
                "content": message.content,
            })
        }).collect::<Vec<_>>(),
        "options": {
            "temperature": request.temperature,
            "num_predict": request.max_output_tokens,
        },
        "stream": true,
    });
    let body = payload.to_string();
    let mut metrics = OllamaStreamMetrics {
        first_token_latency_ms: None,
        last_emit_at: std::time::Instant::now(),
        pending_content: String::new(),
        saw_done: false,
        started_at: std::time::Instant::now(),
    };

    let total_timeout = bounded_total_timeout(request.total_timeout_ms);
    let result = post_ollama_stream(
        &window,
        &parsed,
        &body,
        &request.request_id,
        total_timeout,
        &mut metrics,
    );
    clear_ollama_cancelled(&request.request_id);
    let total_duration_ms = metrics.started_at.elapsed().as_millis();
    match result {
        Ok(()) => Ok(OllamaNativeChatTerminal {
            request_id: request.request_id,
            outcome: "completed".to_string(),
            error_code: None,
            safe_message: None,
            diagnostic_summary: None,
            retryable: None,
            first_token_latency_ms: metrics.first_token_latency_ms,
            total_duration_ms,
        }),
        Err(error) => {
            let _ = emit_ollama_event(
                &window,
                OllamaNativeStreamEvent {
                    request_id: request.request_id.clone(),
                    event_type: "error".to_string(),
                    content: None,
                    error_code: Some(error.code.clone()),
                    safe_message: Some(error.safe_message.clone()),
                    diagnostic_summary: Some(error.diagnostic_summary.clone()),
                    retryable: Some(error.retryable),
                },
            );
            Ok(OllamaNativeChatTerminal {
                request_id: request.request_id,
                outcome: match error.code.as_str() {
                    "cancelled" => "cancelled",
                    "first_token_timeout" => "first_token_timeout",
                    "total_timeout" => "total_timeout",
                    _ => "failed",
                }
                .to_string(),
                error_code: Some(error.code),
                safe_message: Some(error.safe_message),
                diagnostic_summary: Some(error.diagnostic_summary),
                retryable: Some(error.retryable),
                first_token_latency_ms: metrics.first_token_latency_ms,
                total_duration_ms,
            })
        }
    }
}

pub fn parse_http_url(endpoint_url: &str) -> Result<ParsedHttpUrl, String> {
    let trimmed = endpoint_url.trim();
    let without_scheme = trimmed.strip_prefix("http://").ok_or_else(|| {
        "Only http:// local model endpoints are supported by the desktop proxy.".to_string()
    })?;
    let slash_index = without_scheme.find('/').ok_or_else(|| {
        "Endpoint URL must include a path such as /v1/chat/completions.".to_string()
    })?;
    let authority = &without_scheme[..slash_index];
    let path = &without_scheme[slash_index..];
    if path.trim().is_empty() {
        return Err("Endpoint URL must include a request path.".to_string());
    }

    let (host, port) = if let Some(rest) = authority.strip_prefix('[') {
        let end = rest
            .find(']')
            .ok_or_else(|| "IPv6 endpoint host is missing closing bracket.".to_string())?;
        let host = rest[..end].to_string();
        let remainder = &rest[end + 1..];
        let port = remainder
            .strip_prefix(':')
            .ok_or_else(|| "Endpoint URL must include an explicit port.".to_string())?
            .parse::<u16>()
            .map_err(|_| "Endpoint port is invalid.".to_string())?;
        (host, port)
    } else {
        let (host, port) = authority
            .rsplit_once(':')
            .ok_or_else(|| "Endpoint URL must include an explicit port.".to_string())?;
        (
            host.to_string(),
            port.parse::<u16>()
                .map_err(|_| "Endpoint port is invalid.".to_string())?,
        )
    };

    if host.trim().is_empty() {
        return Err("Endpoint host is required.".to_string());
    }

    Ok(ParsedHttpUrl {
        host,
        port,
        path: path.to_string(),
    })
}

pub fn ensure_endpoint_allowed(host: &str, allow_external_endpoint: bool) -> Result<(), String> {
    if is_local_host(host) {
        return Ok(());
    }

    if allow_external_endpoint {
        return Ok(());
    }

    Err(format!(
        "Blocked non-local model endpoint host '{host}'. Use localhost, 127.0.0.1, or ::1, or explicitly allow non-local endpoints in Settings."
    ))
}

fn is_local_host(host: &str) -> bool {
    let normalized = host
        .trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_ascii_lowercase();
    normalized == "localhost"
        || normalized == "::1"
        || normalized == "0:0:0:0:0:0:0:1"
        || normalized.starts_with("127.")
}

fn post_json(parsed: &ParsedHttpUrl, body: &str) -> Result<String, String> {
    let address = resolve_socket_addr(&parsed.host, parsed.port)?;
    let mut stream = TcpStream::connect_timeout(&address, CONNECT_TIMEOUT).map_err(|error| {
        format!(
            "Could not connect to local model endpoint {}:{}: {error}",
            parsed.host, parsed.port
        )
    })?;
    stream
        .set_read_timeout(Some(READ_TIMEOUT))
        .map_err(|error| error.to_string())?;
    stream
        .set_write_timeout(Some(CONNECT_TIMEOUT))
        .map_err(|error| error.to_string())?;

    let request = format!(
        "POST {} HTTP/1.1\r\nHost: {}:{}\r\nContent-Type: application/json\r\nAccept: application/json\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
        parsed.path,
        parsed.host,
        parsed.port,
        body.len(),
        body
    );
    stream
        .write_all(request.as_bytes())
        .map_err(|error| format!("Could not send local model request: {error}"))?;

    let mut bytes = Vec::new();
    stream
        .take(MAX_RESPONSE_BYTES as u64)
        .read_to_end(&mut bytes)
        .map_err(|error| format!("Could not read local model response: {error}"))?;
    parse_http_response(&bytes)
}

fn resolve_socket_addr(host: &str, port: u16) -> Result<SocketAddr, String> {
    if let Ok(ip) = host.parse::<IpAddr>() {
        return Ok(SocketAddr::new(ip, port));
    }

    let mut addresses = (host, port)
        .to_socket_addrs()
        .map_err(|error| format!("Could not resolve endpoint host '{host}': {error}"))?;
    addresses
        .find(|address| address.ip().is_loopback())
        .or_else(|| addresses.next())
        .ok_or_else(|| format!("No socket address resolved for endpoint host '{host}'."))
}

fn parse_http_response(bytes: &[u8]) -> Result<String, String> {
    let raw = String::from_utf8_lossy(bytes);
    let (head, body) = raw
        .split_once("\r\n\r\n")
        .ok_or_else(|| "Local model endpoint returned an invalid HTTP response.".to_string())?;
    let status_line = head.lines().next().unwrap_or_default();
    let status_code = status_line
        .split_whitespace()
        .nth(1)
        .and_then(|value| value.parse::<u16>().ok())
        .ok_or_else(|| "Local model endpoint returned an invalid HTTP status.".to_string())?;

    let decoded_body = if head
        .lines()
        .any(|line| line.to_ascii_lowercase().trim() == "transfer-encoding: chunked")
    {
        decode_chunked_body(body)?
    } else {
        body.to_string()
    };

    if !(200..300).contains(&status_code) {
        return Err(format!(
            "Endpoint returned HTTP {status_code}: {}",
            decoded_body.chars().take(240).collect::<String>()
        ));
    }

    Ok(decoded_body)
}

fn decode_chunked_body(body: &str) -> Result<String, String> {
    let bytes = body.as_bytes();
    let mut index = 0;
    let mut decoded = Vec::new();

    loop {
        let line_end = find_crlf(bytes, index)
            .ok_or_else(|| "Chunked local model response was incomplete.".to_string())?;
        let size_line = String::from_utf8_lossy(&bytes[index..line_end]);
        let size_text = size_line.split(';').next().unwrap_or("").trim();
        let size = usize::from_str_radix(size_text, 16)
            .map_err(|_| "Chunked local model response had invalid chunk size.".to_string())?;
        index = line_end + 2;
        if size == 0 {
            break;
        }
        if index + size > bytes.len() {
            return Err(
                "Chunked local model response ended before the declared chunk size.".to_string(),
            );
        }
        decoded.extend_from_slice(&bytes[index..index + size]);
        index += size;
        if bytes.get(index..index + 2) == Some(b"\r\n") {
            index += 2;
        }
    }

    String::from_utf8(decoded)
        .map_err(|_| "Chunked local model response was not UTF-8.".to_string())
}

fn find_crlf(bytes: &[u8], start: usize) -> Option<usize> {
    bytes
        .get(start..)?
        .windows(2)
        .position(|pair| pair == b"\r\n")
        .map(|offset| start + offset)
}

fn extract_assistant_content(body: &str) -> Result<String, String> {
    let parsed: serde_json::Value = serde_json::from_str(body)
        .map_err(|_| "Endpoint returned non-JSON content.".to_string())?;
    let content = parsed
        .get("choices")
        .and_then(|choices| choices.get(0))
        .and_then(|choice| {
            choice
                .get("message")
                .and_then(|message| message.get("content"))
                .or_else(|| choice.get("text"))
        })
        .and_then(|content| content.as_str())
        .unwrap_or("")
        .trim()
        .to_string();

    if content.is_empty() {
        return Err("Endpoint response did not include assistant content.".to_string());
    }

    Ok(content)
}

fn normalize_provider_kind(runtime: &str) -> String {
    match runtime {
        "ollama" => "ollama",
        "lm-studio" => "lm-studio",
        "llama-cpp" => "llama-cpp",
        "koboldcpp" => "koboldcpp",
        _ => "openai-compatible",
    }
    .to_string()
}

fn cancelled_ollama_requests() -> &'static Mutex<HashSet<String>> {
    OLLAMA_CANCELLED_REQUESTS.get_or_init(|| Mutex::new(HashSet::new()))
}

fn clear_ollama_cancelled(request_id: &str) {
    if let Ok(mut cancelled) = cancelled_ollama_requests().lock() {
        cancelled.remove(request_id);
    }
}

fn is_ollama_cancelled(request_id: &str) -> bool {
    cancelled_ollama_requests()
        .lock()
        .map(|cancelled| cancelled.contains(request_id))
        .unwrap_or(false)
}

fn normalize_ollama_endpoint(endpoint_url: &str) -> Result<String, String> {
    let trimmed = endpoint_url.trim();
    if trimmed.is_empty() {
        return Ok("http://127.0.0.1:11434".to_string());
    }
    let without_scheme = trimmed.strip_prefix("http://").ok_or_else(|| {
        "Only http:// local Ollama endpoints are supported in certified mode.".to_string()
    })?;
    let authority = without_scheme.split('/').next().unwrap_or("").trim();
    if authority.is_empty() {
        return Err("Ollama endpoint host is required.".to_string());
    }
    Ok(format!("http://{authority}"))
}

fn get_json(parsed: &ParsedHttpUrl) -> Result<String, String> {
    let address = resolve_socket_addr(&parsed.host, parsed.port)?;
    let mut stream = TcpStream::connect_timeout(&address, CONNECT_TIMEOUT).map_err(|error| {
        format!(
            "Could not connect to local Ollama endpoint {}:{}: {error}",
            parsed.host, parsed.port
        )
    })?;
    stream
        .set_read_timeout(Some(READ_TIMEOUT))
        .map_err(|error| error.to_string())?;
    stream
        .set_write_timeout(Some(CONNECT_TIMEOUT))
        .map_err(|error| error.to_string())?;

    let request = format!(
        "GET {} HTTP/1.1\r\nHost: {}:{}\r\nAccept: application/json\r\nConnection: close\r\n\r\n",
        parsed.path, parsed.host, parsed.port
    );
    stream
        .write_all(request.as_bytes())
        .map_err(|error| format!("Could not send Ollama request: {error}"))?;
    let mut bytes = Vec::new();
    stream
        .take(MAX_RESPONSE_BYTES as u64)
        .read_to_end(&mut bytes)
        .map_err(|error| format!("Could not read Ollama response: {error}"))?;
    parse_http_response(&bytes)
}

fn post_ollama_stream(
    window: &Window,
    parsed: &ParsedHttpUrl,
    body: &str,
    request_id: &str,
    total_timeout: Duration,
    metrics: &mut OllamaStreamMetrics,
) -> Result<(), OllamaNativeError> {
    let address = resolve_socket_addr(&parsed.host, parsed.port)
        .map_err(|error| native_ollama_error("provider_unavailable", error, true))?;
    let mut stream = TcpStream::connect_timeout(&address, CONNECT_TIMEOUT).map_err(|error| {
        native_ollama_error(
            "provider_unavailable",
            format!(
                "Could not connect to local Ollama endpoint {}:{}: {error}",
                parsed.host, parsed.port
            ),
            true,
        )
    })?;
    stream
        .set_read_timeout(Some(OLLAMA_STREAM_READ_TIMEOUT))
        .map_err(|error| native_ollama_error("connection_lost", error.to_string(), true))?;
    stream
        .set_write_timeout(Some(CONNECT_TIMEOUT))
        .map_err(|error| native_ollama_error("connection_lost", error.to_string(), true))?;

    let request = build_ollama_stream_request(parsed, body);
    stream.write_all(request.as_bytes()).map_err(|error| {
        native_ollama_error(
            "connection_lost",
            format!("Could not send Ollama stream request: {error}"),
            true,
        )
    })?;

    let mut reader = std::io::BufReader::new(stream);
    let mut headers = Vec::new();
    check_ollama_stream_deadline(metrics, total_timeout)?;
    let status_line = read_line_with_cancel(&mut reader, request_id, metrics, total_timeout)?
        .ok_or_else(|| {
            native_ollama_error("connection_lost", "Ollama returned no HTTP status.", true)
        })?;
    let status_code = status_line
        .split_whitespace()
        .nth(1)
        .and_then(|value| value.parse::<u16>().ok())
        .ok_or_else(|| {
            native_ollama_error(
                "connection_lost",
                "Ollama returned an invalid HTTP status.",
                true,
            )
        })?;

    loop {
        check_ollama_stream_deadline(metrics, total_timeout)?;
        let line = read_line_with_cancel(&mut reader, request_id, metrics, total_timeout)?
            .ok_or_else(|| {
                native_ollama_error("connection_lost", "Ollama headers ended early.", true)
            })?;
        let trimmed = line.trim_end_matches(['\r', '\n']);
        if trimmed.is_empty() {
            break;
        }
        headers.push(trimmed.to_string());
    }

    let chunked = headers
        .iter()
        .any(|line| line.to_ascii_lowercase().trim() == "transfer-encoding: chunked");

    if !(200..300).contains(&status_code) {
        let body = read_remaining_body(&mut reader, request_id).unwrap_or_default();
        return Err(map_native_ollama_provider_message(
            body.as_deref().unwrap_or(""),
            Some(status_code),
        ));
    }

    let mut buffer = String::new();
    if chunked {
        loop {
            check_native_ollama_cancelled(request_id)?;
            check_ollama_stream_deadline(metrics, total_timeout)?;
            let size_line = read_line_with_cancel(&mut reader, request_id, metrics, total_timeout)?
                .ok_or_else(|| {
                    native_ollama_error(
                        "connection_lost",
                        "Ollama chunked stream ended early.",
                        true,
                    )
                })?;
            let size_text = size_line.split(';').next().unwrap_or("").trim();
            if size_text.is_empty() {
                continue;
            }
            let size = usize::from_str_radix(size_text, 16).map_err(|_| {
                native_ollama_error(
                    "malformed_stream",
                    "Ollama chunked stream returned an invalid chunk size.",
                    true,
                )
            })?;
            if size == 0 {
                break;
            }
            check_ollama_stream_deadline(metrics, total_timeout)?;
            let mut chunk = vec![0_u8; size];
            read_exact_with_cancel(&mut reader, &mut chunk, request_id, metrics, total_timeout)?;
            let mut crlf = [0_u8; 2];
            read_exact_with_cancel(&mut reader, &mut crlf, request_id, metrics, total_timeout)?;
            let text = String::from_utf8(chunk).map_err(|_| {
                native_ollama_error(
                    "malformed_stream",
                    "Ollama stream chunk was not UTF-8.",
                    true,
                )
            })?;
            process_ollama_stream_text(window, request_id, &text, metrics, &mut buffer)?;
        }
    } else {
        let mut chunk = [0_u8; 4096];
        loop {
            check_native_ollama_cancelled(request_id)?;
            check_ollama_stream_deadline(metrics, total_timeout)?;
            match reader.read(&mut chunk) {
                Ok(0) => break,
                Ok(read) => {
                    let text = String::from_utf8_lossy(&chunk[..read]).to_string();
                    process_ollama_stream_text(window, request_id, &text, metrics, &mut buffer)?;
                }
                Err(error)
                    if error.kind() == std::io::ErrorKind::WouldBlock
                        || error.kind() == std::io::ErrorKind::TimedOut =>
                {
                    continue;
                }
                Err(error) => {
                    return Err(native_ollama_error(
                        "connection_lost",
                        format!("Ollama stream read failed: {error}"),
                        true,
                    ));
                }
            }
        }
    }

    if !buffer.trim().is_empty() {
        process_ollama_stream_line(window, request_id, buffer.trim(), metrics)?;
    }
    flush_ollama_pending_content(window, request_id, metrics)?;
    check_native_ollama_cancelled(request_id)?;
    if !metrics.saw_done {
        return Err(native_ollama_error(
            "connection_lost",
            "Ollama stream ended before a done event.",
            true,
        ));
    }
    Ok(())
}

fn build_ollama_stream_request(parsed: &ParsedHttpUrl, body: &str) -> String {
    format!(
        "POST {} HTTP/1.0\r\nHost: {}:{}\r\nContent-Type: application/json\r\nAccept: application/x-ndjson\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
        parsed.path,
        parsed.host,
        parsed.port,
        body.len(),
        body
    )
}

fn process_ollama_stream_text(
    window: &Window,
    request_id: &str,
    text: &str,
    metrics: &mut OllamaStreamMetrics,
    buffer: &mut String,
) -> Result<(), OllamaNativeError> {
    buffer.push_str(text);
    while let Some(index) = buffer.find('\n') {
        let line = buffer[..index].trim_end_matches('\r').to_string();
        let remainder = buffer[index + 1..].to_string();
        *buffer = remainder;
        process_ollama_stream_line(window, request_id, &line, metrics)?;
    }
    Ok(())
}

fn process_ollama_stream_line(
    window: &Window,
    request_id: &str,
    line: &str,
    metrics: &mut OllamaStreamMetrics,
) -> Result<(), OllamaNativeError> {
    check_native_ollama_cancelled(request_id)?;
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    let parsed: serde_json::Value = serde_json::from_str(trimmed).map_err(|_| {
        native_ollama_error(
            "malformed_stream",
            "Ollama stream returned a malformed JSON line.",
            true,
        )
    })?;
    if let Some(error) = parsed.get("error").and_then(|value| value.as_str()) {
        if !error.trim().is_empty() {
            return Err(map_native_ollama_provider_message(error, None));
        }
    }
    if parsed
        .get("done")
        .and_then(|value| value.as_bool())
        .unwrap_or(false)
    {
        flush_ollama_pending_content(window, request_id, metrics)?;
        metrics.saw_done = true;
        return Ok(());
    }
    let content = parsed
        .get("message")
        .and_then(|message| message.get("content"))
        .and_then(|value| value.as_str())
        .unwrap_or("");
    if content.is_empty() {
        return Ok(());
    }
    if metrics.first_token_latency_ms.is_none() {
        metrics.first_token_latency_ms = Some(metrics.started_at.elapsed().as_millis());
    }
    metrics.pending_content.push_str(content);
    if metrics.pending_content.len() >= OLLAMA_STREAM_MIN_EMIT_CHARS
        || metrics.last_emit_at.elapsed() >= OLLAMA_STREAM_MIN_EMIT_INTERVAL
        || is_ollama_cancelled(request_id)
    {
        flush_ollama_pending_content(window, request_id, metrics)?;
    }
    check_native_ollama_cancelled(request_id)
}

fn flush_ollama_pending_content(
    window: &Window,
    request_id: &str,
    metrics: &mut OllamaStreamMetrics,
) -> Result<(), OllamaNativeError> {
    if metrics.pending_content.is_empty() {
        return Ok(());
    }
    let content = std::mem::take(&mut metrics.pending_content);
    metrics.last_emit_at = std::time::Instant::now();
    emit_ollama_event(
        window,
        OllamaNativeStreamEvent {
            request_id: request_id.to_string(),
            event_type: "content".to_string(),
            content: Some(content),
            error_code: None,
            safe_message: None,
            diagnostic_summary: None,
            retryable: None,
        },
    )
}

fn emit_ollama_event(
    window: &Window,
    event: OllamaNativeStreamEvent,
) -> Result<(), OllamaNativeError> {
    window.emit(OLLAMA_STREAM_EVENT, event).map_err(|error| {
        native_ollama_error(
            "unknown_provider_error",
            format!("Could not emit Ollama stream event: {error}"),
            true,
        )
    })
}

fn read_line_with_cancel(
    reader: &mut std::io::BufReader<TcpStream>,
    request_id: &str,
    metrics: &OllamaStreamMetrics,
    total_timeout: Duration,
) -> Result<Option<String>, OllamaNativeError> {
    loop {
        check_native_ollama_cancelled(request_id)?;
        check_ollama_stream_deadline(metrics, total_timeout)?;
        let mut line = String::new();
        match std::io::BufRead::read_line(reader, &mut line) {
            Ok(0) => return Ok(None),
            Ok(_) => return Ok(Some(line)),
            Err(error)
                if error.kind() == std::io::ErrorKind::WouldBlock
                    || error.kind() == std::io::ErrorKind::TimedOut =>
            {
                continue;
            }
            Err(error) => {
                return Err(native_ollama_error(
                    "connection_lost",
                    format!("Ollama stream read failed: {error}"),
                    true,
                ));
            }
        }
    }
}

fn read_exact_with_cancel(
    reader: &mut std::io::BufReader<TcpStream>,
    bytes: &mut [u8],
    request_id: &str,
    metrics: &OllamaStreamMetrics,
    total_timeout: Duration,
) -> Result<(), OllamaNativeError> {
    let mut offset = 0;
    while offset < bytes.len() {
        check_native_ollama_cancelled(request_id)?;
        check_ollama_stream_deadline(metrics, total_timeout)?;
        match reader.read(&mut bytes[offset..]) {
            Ok(0) => {
                return Err(native_ollama_error(
                    "connection_lost",
                    "Ollama stream ended before the declared chunk size.",
                    true,
                ));
            }
            Ok(read) => offset += read,
            Err(error)
                if error.kind() == std::io::ErrorKind::WouldBlock
                    || error.kind() == std::io::ErrorKind::TimedOut =>
            {
                continue;
            }
            Err(error) => {
                return Err(native_ollama_error(
                    "connection_lost",
                    format!("Ollama stream read failed: {error}"),
                    true,
                ));
            }
        }
    }
    Ok(())
}

fn read_remaining_body(
    reader: &mut std::io::BufReader<TcpStream>,
    request_id: &str,
) -> Result<Option<String>, OllamaNativeError> {
    let mut body = String::new();
    let mut chunk = [0_u8; 4096];
    loop {
        check_native_ollama_cancelled(request_id)?;
        match reader.read(&mut chunk) {
            Ok(0) => break,
            Ok(read) => body.push_str(&String::from_utf8_lossy(&chunk[..read])),
            Err(error)
                if error.kind() == std::io::ErrorKind::WouldBlock
                    || error.kind() == std::io::ErrorKind::TimedOut =>
            {
                break;
            }
            Err(error) => {
                return Err(native_ollama_error(
                    "connection_lost",
                    format!("Ollama error body read failed: {error}"),
                    true,
                ));
            }
        }
    }
    Ok(Some(body))
}

fn check_native_ollama_cancelled(request_id: &str) -> Result<(), OllamaNativeError> {
    if is_ollama_cancelled(request_id) {
        return Err(native_ollama_error(
            "cancelled",
            "Ollama request was cancelled.",
            false,
        ));
    }
    Ok(())
}

fn bounded_total_timeout(total_timeout_ms: Option<u64>) -> Duration {
    total_timeout_ms
        .map(Duration::from_millis)
        .unwrap_or(OLLAMA_STREAM_DEFAULT_TOTAL_TIMEOUT)
        .clamp(
            OLLAMA_STREAM_MIN_TOTAL_TIMEOUT,
            OLLAMA_STREAM_MAX_TOTAL_TIMEOUT,
        )
}

fn check_ollama_stream_deadline(
    metrics: &OllamaStreamMetrics,
    total_timeout: Duration,
) -> Result<(), OllamaNativeError> {
    if metrics.started_at.elapsed() > total_timeout {
        return Err(native_ollama_error(
            "total_timeout",
            format!(
                "Ollama stream exceeded the configured total timeout of {} ms.",
                total_timeout.as_millis()
            ),
            true,
        ));
    }
    Ok(())
}

fn native_ollama_error(
    code: impl Into<String>,
    diagnostic_summary: impl Into<String>,
    retryable: bool,
) -> OllamaNativeError {
    let code = code.into();
    OllamaNativeError {
        safe_message: default_native_ollama_safe_message(&code).to_string(),
        code,
        diagnostic_summary: diagnostic_summary.into().replace(char::is_control, " "),
        retryable,
    }
}

fn map_native_ollama_provider_message(message: &str, status: Option<u16>) -> OllamaNativeError {
    let lower = message.to_ascii_lowercase();
    let code = if lower.contains("context")
        || lower.contains("num_ctx")
        || lower.contains("token")
        || lower.contains("too large")
        || lower.contains("maximum")
    {
        "context_limit_exceeded"
    } else if lower.contains("not found")
        || lower.contains("pull model")
        || lower.contains("missing")
        || status == Some(404)
    {
        "model_not_found"
    } else if lower.contains("load")
        || lower.contains("runner")
        || lower.contains("memory")
        || lower.contains("cuda")
        || lower.contains("vram")
    {
        "model_load_failed"
    } else if status.map(|value| value >= 500).unwrap_or(false) {
        "server_error"
    } else {
        "unknown_provider_error"
    };
    native_ollama_error(
        code,
        if let Some(status) = status {
            format!(
                "Ollama returned HTTP {status}: {}",
                message.chars().take(500).collect::<String>()
            )
        } else {
            message.chars().take(500).collect::<String>()
        },
        code != "model_not_found" && code != "context_limit_exceeded",
    )
}

fn default_native_ollama_safe_message(code: &str) -> &'static str {
    match code {
        "provider_unavailable" => "Ollama is not reachable on the configured local endpoint.",
        "model_not_found" => "The selected Ollama model is not installed.",
        "model_load_failed" => "Ollama could not load the selected model.",
        "first_token_timeout" => "The model did not produce an initial response in time.",
        "total_timeout" => "The model response exceeded the configured timeout.",
        "cancelled" => "The model response was cancelled.",
        "context_limit_exceeded" => "The request is too large for the selected model context.",
        "malformed_stream" => "Ollama returned a malformed streaming response.",
        "connection_lost" => "The Ollama connection ended before completion.",
        "server_error" => "Ollama returned a server error.",
        "unknown_provider_error" => "Ollama returned an unknown provider error.",
        _ => "Ollama returned an unknown provider error.",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn endpoint_policy_accepts_loopback_hosts() {
        for host in ["localhost", "127.0.0.1", "127.1.2.3", "::1", "[::1]"] {
            assert!(ensure_endpoint_allowed(host, false).is_ok(), "{host}");
        }
    }

    #[test]
    fn endpoint_policy_rejects_public_hosts_by_default() {
        let result = ensure_endpoint_allowed("api.example.com", false);
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("Blocked non-local"));
    }

    #[test]
    fn endpoint_policy_allows_non_local_only_when_explicit() {
        assert!(ensure_endpoint_allowed("192.168.1.20", true).is_ok());
        assert!(ensure_endpoint_allowed("api.example.com", true).is_ok());
    }

    #[test]
    fn parses_safe_http_chat_completion_url() {
        let parsed = parse_http_url("http://127.0.0.1:11434/v1/chat/completions").expect("parse");
        assert_eq!(parsed.host, "127.0.0.1");
        assert_eq!(parsed.port, 11434);
        assert_eq!(parsed.path, "/v1/chat/completions");
    }

    #[test]
    fn parses_ipv6_loopback_url() {
        let parsed = parse_http_url("http://[::1]:11434/v1/chat/completions").expect("parse");
        assert_eq!(parsed.host, "::1");
        assert_eq!(parsed.port, 11434);
    }

    #[test]
    fn rejects_https_proxy_urls_for_now() {
        let result = parse_http_url("https://api.example.com/v1/chat/completions");
        assert!(result.is_err());
    }

    #[test]
    fn extracts_openai_compatible_content() {
        let content =
            extract_assistant_content(r#"{"choices":[{"message":{"content":"CLUEX_LOCAL_OK"}}]}"#)
                .expect("content");
        assert_eq!(content, "CLUEX_LOCAL_OK");
    }

    #[test]
    fn decodes_chunked_http_response_body() {
        let raw = b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n7\r\n{\"ok\":1\r\n1\r\n}\r\n0\r\n\r\n";
        let body = parse_http_response(raw).expect("parse response");
        assert_eq!(body, "{\"ok\":1}");
    }

    #[test]
    fn ollama_stream_request_uses_http_10_close_for_plain_ndjson() {
        let parsed = parse_http_url("http://127.0.0.1:11434/api/chat").expect("parse");
        let request = build_ollama_stream_request(&parsed, "{\"stream\":true}");

        assert!(request.starts_with("POST /api/chat HTTP/1.0\r\n"));
        assert!(request.contains("Accept: application/x-ndjson\r\n"));
        assert!(request.contains("Connection: close\r\n"));
        assert!(request.contains("Content-Length: 15\r\n"));
    }

    #[test]
    fn native_stream_total_timeout_is_bounded_and_enforced() {
        assert_eq!(bounded_total_timeout(Some(1)).as_millis(), 5_000);
        assert_eq!(bounded_total_timeout(Some(601_000)).as_millis(), 600_000);
        assert_eq!(
            bounded_total_timeout(None).as_millis(),
            OLLAMA_STREAM_DEFAULT_TOTAL_TIMEOUT.as_millis()
        );

        let metrics = OllamaStreamMetrics {
            first_token_latency_ms: None,
            last_emit_at: std::time::Instant::now(),
            pending_content: String::new(),
            saw_done: false,
            started_at: std::time::Instant::now() - Duration::from_secs(10),
        };
        let error = check_ollama_stream_deadline(&metrics, Duration::from_secs(5))
            .expect_err("deadline should fail");
        assert_eq!(error.code, "total_timeout");
    }
}
