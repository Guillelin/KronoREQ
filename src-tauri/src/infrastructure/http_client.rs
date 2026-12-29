use base64::Engine;
use std::error::Error as _;
use std::time::{Duration, Instant};

use async_trait::async_trait;
use reqwest::multipart::{Form, Part};
use reqwest::{Client, Method, Url};
use serde_json::Value;

use crate::domain::entities::request::{ApiRequest, KeyValue};
use crate::domain::entities::response::{ApiResponse, Timings};
use crate::domain::errors::{KronoError, KronoResult};
use crate::domain::ports::protocol_executor::TokenFetcher;

pub enum HttpBody {
    Empty,
    Text(String),
    Bytes(Vec<u8>),
    /// (nombre, valor); si `file` trae bytes y nombre de archivo, el campo se adjunta como archivo.
    Multipart(Vec<(String, String, Option<(String, Vec<u8>)>)>),
}

/// Cliente reqwest compartido: un solo pool de conexiones para requests, flujos y VUs.
pub struct HttpClient {
    client: Client,
}

impl HttpClient {
    pub fn new() -> Self {
        let client = Client::builder()
            .timeout(Duration::from_secs(30))
            .user_agent(concat!("KronoREQ/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("configuración estática de reqwest");
        Self { client }
    }

    pub fn inner(&self) -> &Client {
        &self.client
    }

    /// Envía la request midiendo TTFB (hasta los headers) y descarga del cuerpo.
    /// `defaults` son headers que el usuario puede sobrescribir (p. ej. Content-Type).
    pub async fn send(&self, request: &ApiRequest, body: HttpBody, defaults: &[(&str, &str)]) -> KronoResult<ApiResponse> {
        let method = Method::from_bytes(request.method.trim().to_uppercase().as_bytes())
            .map_err(|_| KronoError::Parse(format!("Método HTTP inválido: «{}»", request.method)))?;
        let url = parse_url(&request.url)?;

        let mut builder = self.client.request(method, url).query(&enabled_pairs(&request.query));
        for (key, value) in defaults.iter().filter(|(k, _)| !request.has_header(k)) {
            builder = builder.header(*key, *value);
        }
        for (key, value) in enabled_pairs(&request.headers) {
            builder = builder.header(key, value);
        }
        builder = match body {
            HttpBody::Empty => builder,
            HttpBody::Text(text) => builder.body(text),
            HttpBody::Bytes(bytes) => builder.body(bytes),
            HttpBody::Multipart(fields) => builder.multipart(fields.into_iter().fold(Form::new(), |form, (key, value, file)| match file {
                Some((name, bytes)) => form.part(key, Part::bytes(bytes).file_name(name)),
                None => form.text(key, value),
            })),
        };

        let start = Instant::now();
        let response = builder.send().await.map_err(map_error)?;
        let ttfb = start.elapsed();
        let status = response.status();
        let content_type = response.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").to_ascii_lowercase();
        let headers = response
            .headers()
            .iter()
            .map(|(k, v)| KeyValue::new(k.as_str(), v.to_str().unwrap_or("<binario>")))
            .collect();
        let bytes = response.bytes().await.map_err(map_error)?;
        let total = start.elapsed();
        let binary = ["image/", "audio/", "video/", "application/pdf", "application/octet-stream"].iter().any(|t| content_type.starts_with(t))
            || std::str::from_utf8(&bytes).is_err();

        Ok(ApiResponse {
            status: status.as_u16(),
            status_text: status.canonical_reason().unwrap_or_default().to_string(),
            headers,
            body: String::from_utf8_lossy(&bytes).into_owned(),
            size_bytes: bytes.len(),
            timings: Timings { ttfb_ms: millis(ttfb), download_ms: millis(total - ttfb), total_ms: millis(total) },
            body_base64: binary.then(|| base64::engine::general_purpose::STANDARD.encode(&bytes)),
            ..Default::default()
        })
    }

    pub async fn get_text(&self, url: &str) -> KronoResult<String> {
        let response = self.client.get(parse_url(url)?).send().await.map_err(map_error)?;
        response.text().await.map_err(map_error)
    }
}

#[async_trait]
impl TokenFetcher for HttpClient {
    async fn client_credentials(&self, token_url: &str, client_id: &str, client_secret: &str, scope: &str) -> KronoResult<String> {
        let mut form = vec![("grant_type", "client_credentials"), ("client_id", client_id), ("client_secret", client_secret)];
        if !scope.trim().is_empty() {
            form.push(("scope", scope));
        }
        let response = self.client.post(parse_url(token_url)?).form(&form).send().await.map_err(map_error)?;
        let status = response.status();
        let body: Value = response
            .json()
            .await
            .map_err(|_| KronoError::Auth("el servidor OAuth no devolvió JSON".into()))?;
        if !status.is_success() {
            return Err(KronoError::Auth(format!("el servidor OAuth respondió {status}: {body}")));
        }
        body["access_token"]
            .as_str()
            .map(str::to_string)
            .ok_or_else(|| KronoError::Auth("la respuesta OAuth no contiene access_token".into()))
    }
}

fn parse_url(raw: &str) -> KronoResult<Url> {
    Url::parse(raw.trim()).map_err(|e| {
        let hint = if raw.contains("://") { "" } else { " — ¿falta http:// o https://?" };
        KronoError::InvalidUrl(format!("«{raw}» ({e}){hint}"))
    })
}

fn enabled_pairs(items: &[KeyValue]) -> Vec<(&str, &str)> {
    items
        .iter()
        .filter(|kv| kv.enabled && !kv.key.trim().is_empty())
        .map(|kv| (kv.key.trim(), kv.value.as_str()))
        .collect()
}

fn millis(d: Duration) -> f64 {
    d.as_secs_f64() * 1000.0
}

/// reqwest resume demasiado ("error sending request"): incluimos la causa raíz.
fn map_error(error: reqwest::Error) -> KronoError {
    if error.is_timeout() {
        return KronoError::Timeout;
    }
    let mut message = error.to_string();
    let mut source = error.source();
    while let Some(cause) = source {
        message = format!("{message}: {cause}");
        source = cause.source();
    }
    if error.is_builder() {
        KronoError::Parse(message)
    } else {
        KronoError::Network(message)
    }
}
