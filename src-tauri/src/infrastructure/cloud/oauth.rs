//! OAuth 2.0 para apps de escritorio (RFC 8252): navegador del sistema + PKCE + redirección a 127.0.0.1.
//! KronoREQ nunca ve la contraseña; solo recibe un código que canjea por tokens.

use std::collections::HashMap;
use std::time::Duration;

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use reqwest::Url;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::Notify;

use crate::application::jwt_decoder::decode_jwt;
use crate::domain::entities::account::CloudProvider;
use crate::domain::errors::{KronoError, KronoResult};

/// Tiempo máximo esperando que el usuario autorice en el navegador.
const LOGIN_TIMEOUT: Duration = Duration::from_secs(300);

/// Registro OAuth de KronoREQ en un proveedor. Los client IDs se inyectan al compilar (ver docs/cuentas-oauth.md).
pub struct OAuthApp {
    auth_url: &'static str,
    token_url: &'static str,
    client_id: &'static str,
    /// Google lo exige también en apps de escritorio; para ellas no es un secreto real (lo dice su documentación).
    client_secret: Option<&'static str>,
    scopes: &'static str,
    extra: &'static [(&'static str, &'static str)],
    /// Microsoft pide los scopes otra vez al renovar el token; Google no.
    scope_on_refresh: bool,
}

/// En CI un secreto ausente llega como variable vacía: cuenta como no configurado.
fn configured(value: Option<&'static str>) -> Option<&'static str> {
    value.filter(|v| !v.trim().is_empty())
}

pub fn app(provider: CloudProvider) -> Option<OAuthApp> {
    match provider {
        CloudProvider::Google => Some(OAuthApp {
            auth_url: "https://accounts.google.com/o/oauth2/v2/auth",
            token_url: "https://oauth2.googleapis.com/token",
            client_id: configured(option_env!("KRONOREQ_GOOGLE_CLIENT_ID"))?,
            client_secret: configured(option_env!("KRONOREQ_GOOGLE_CLIENT_SECRET")),
            // drive.file: solo los archivos que crea KronoREQ, nunca el resto del Drive.
            scopes: "openid email https://www.googleapis.com/auth/drive.file",
            // offline + consent: Google entrega refresh token para no pedir login en cada inicio.
            extra: &[("access_type", "offline"), ("prompt", "consent")],
            scope_on_refresh: false,
        }),
        CloudProvider::Microsoft => Some(OAuthApp {
            // `common`: cuentas personales (Outlook, Hotmail) y de trabajo o estudio (Microsoft 365).
            auth_url: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
            token_url: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
            client_id: configured(option_env!("KRONOREQ_MICROSOFT_CLIENT_ID"))?,
            client_secret: None,
            // AppFolder: solo la carpeta Aplicaciones/KronoREQ del OneDrive.
            scopes: "openid email profile offline_access Files.ReadWrite.AppFolder",
            extra: &[("prompt", "select_account")],
            scope_on_refresh: true,
        }),
        CloudProvider::Custom => None,
    }
}

#[derive(Debug, Deserialize)]
pub struct Tokens {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub expires_in: Option<u64>,
    pub id_token: Option<String>,
}

fn random_token() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("generador aleatorio del sistema");
    URL_SAFE_NO_PAD.encode(bytes)
}

fn challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

fn authorize_url(app: &OAuthApp, redirect: &str, challenge: &str, state: &str) -> Url {
    let mut params = vec![
        ("client_id", app.client_id),
        ("response_type", "code"),
        ("redirect_uri", redirect),
        ("scope", app.scopes),
        ("code_challenge", challenge),
        ("code_challenge_method", "S256"),
        ("state", state),
    ];
    params.extend_from_slice(app.extra);
    Url::parse_with_params(app.auth_url, params).expect("URL de autorización válida")
}

/// `None` si la petición no es la redirección OAuth (p. ej. /favicon.ico).
fn parse_callback(target: &str, expected_state: &str) -> Option<KronoResult<String>> {
    let url = Url::parse(&format!("http://127.0.0.1{target}")).ok()?;
    let query: HashMap<String, String> = url.query_pairs().into_owned().collect();
    if let Some(error) = query.get("error") {
        let reason = query.get("error_description").unwrap_or(error);
        return Some(Err(KronoError::Auth(format!("el proveedor no autorizó el acceso: {reason}"))));
    }
    let code = query.get("code")?;
    // Protege contra respuestas que no inició esta app (CSRF).
    if query.get("state").map(String::as_str) != Some(expected_state) {
        return Some(Err(KronoError::Auth("la respuesta de inicio de sesión no corresponde a esta solicitud".into())));
    }
    Some(Ok(code.clone()))
}

const DONE_PAGE: &str = "<!doctype html><meta charset=utf-8><title>KronoREQ</title>\
<body style=\"font-family:system-ui;background:#0f1218;color:#e6e9ef;display:grid;place-items:center;height:100vh;margin:0\">\
<div style=\"text-align:center\"><h1 style=\"color:#5eead4\">KronoREQ ✓</h1>\
<p>Listo. Ya puedes cerrar esta pestaña y volver a KronoREQ.</p><p>Done. You can close this tab and return to KronoREQ.</p></div>";

async fn wait_for_code(listener: &TcpListener, state: &str) -> KronoResult<String> {
    loop {
        let (mut socket, _) = listener.accept().await.map_err(|e| KronoError::Network(e.to_string()))?;
        let mut buffer = vec![0u8; 8192];
        let read = socket.read(&mut buffer).await.unwrap_or(0);
        let request = String::from_utf8_lossy(&buffer[..read]);
        let target = request.split_whitespace().nth(1).unwrap_or("/");
        let Some(result) = parse_callback(target, state) else {
            let _ = socket.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
            continue;
        };
        let response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{DONE_PAGE}",
            DONE_PAGE.len()
        );
        let _ = socket.write_all(response.as_bytes()).await;
        return result;
    }
}

async fn token_request(http: &reqwest::Client, app: &OAuthApp, mut form: Vec<(&str, &str)>) -> KronoResult<Tokens> {
    form.push(("client_id", app.client_id));
    if let Some(secret) = app.client_secret {
        form.push(("client_secret", secret));
    }
    let response = http.post(app.token_url).form(&form).send().await.map_err(|e| KronoError::Network(e.to_string()))?;
    if !response.status().is_success() {
        let status = response.status();
        let body: serde_json::Value = response.json().await.unwrap_or_default();
        let reason = body["error_description"].as_str().or(body["error"].as_str()).unwrap_or("sin detalle");
        return Err(KronoError::Auth(format!("el proveedor rechazó el token ({status}): {reason}")));
    }
    response.json().await.map_err(|e| KronoError::Parse(e.to_string()))
}

/// Abre el navegador, espera la autorización y canjea el código. `cancel` lo interrumpe desde la UI.
pub async fn authorize(http: &reqwest::Client, app: &OAuthApp, cancel: &Notify) -> KronoResult<Tokens> {
    let listener = TcpListener::bind("127.0.0.1:0").await.map_err(|e| KronoError::Network(e.to_string()))?;
    let port = listener.local_addr().map_err(|e| KronoError::Network(e.to_string()))?.port();
    let redirect = format!("http://127.0.0.1:{port}");
    let verifier = random_token();
    let state = random_token();
    let url = authorize_url(app, &redirect, &challenge(&verifier), &state);
    tauri_plugin_opener::open_url(url.as_str(), None::<&str>).map_err(|e| KronoError::Auth(format!("no se pudo abrir el navegador: {e}")))?;

    let code = tokio::select! {
        result = tokio::time::timeout(LOGIN_TIMEOUT, wait_for_code(&listener, &state)) => {
            result.map_err(|_| KronoError::Auth("no se completó el inicio de sesión en 5 minutos".into()))??
        }
        _ = cancel.notified() => return Err(KronoError::Auth("inicio de sesión cancelado".into())),
    };
    token_request(
        http,
        app,
        vec![("grant_type", "authorization_code"), ("code", &code), ("code_verifier", &verifier), ("redirect_uri", &redirect)],
    )
    .await
}

pub async fn refresh(http: &reqwest::Client, app: &OAuthApp, refresh_token: &str) -> KronoResult<Tokens> {
    let mut form = vec![("grant_type", "refresh_token"), ("refresh_token", refresh_token)];
    if app.scope_on_refresh {
        form.push(("scope", app.scopes));
    }
    token_request(http, app, form).await
}

/// Correo de la cuenta según el id_token (Google: `email`; Microsoft: `email` o `preferred_username`).
pub fn email_of(tokens: &Tokens) -> String {
    tokens
        .id_token
        .as_deref()
        .and_then(|jwt| decode_jwt(jwt, 0).ok())
        .and_then(|info| {
            let payload = info.payload;
            payload["email"].as_str().or(payload["preferred_username"].as_str()).map(str::to_owned)
        })
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_challenge_is_base64url_sha256() {
        // Valor calculado aparte con hashlib (sha256 + base64url sin relleno).
        assert_eq!(challenge("dBjftJeZ4CVP-1mB5n38ALg9NYhYUSzA6a0KzbgYp8o"), "qTahWo8R4b1hCAr-2fyDkh4ET7pPGS0xPhUEluMWlm4");
        assert_eq!(random_token().len(), 43);
        assert_ne!(random_token(), random_token());
    }

    #[test]
    fn callback_accepts_only_matching_state() {
        assert_eq!(parse_callback("/?code=abc&state=s1", "s1").unwrap().unwrap(), "abc");
        assert!(parse_callback("/?code=abc&state=otro", "s1").unwrap().is_err());
        assert!(parse_callback("/?error=access_denied&error_description=No%20quiso", "s1").unwrap().is_err());
        assert!(parse_callback("/favicon.ico", "s1").is_none());
    }

    #[test]
    fn authorize_url_carries_pkce_and_state() {
        let app = OAuthApp {
            auth_url: "https://auth.example.com/authorize",
            token_url: "",
            client_id: "id-1",
            client_secret: None,
            scopes: "openid email",
            extra: &[("prompt", "consent")],
            scope_on_refresh: false,
        };
        let url = authorize_url(&app, "http://127.0.0.1:5000", "ch", "st");
        let query: HashMap<String, String> = url.query_pairs().into_owned().collect();
        assert_eq!(query["code_challenge_method"], "S256");
        assert_eq!(query["redirect_uri"], "http://127.0.0.1:5000");
        assert_eq!(query["state"], "st");
        assert_eq!(query["prompt"], "consent");
    }

    #[test]
    fn email_comes_from_id_token() {
        let payload = URL_SAFE_NO_PAD.encode(r#"{"email":"ana@example.com"}"#);
        let tokens = Tokens { access_token: String::new(), refresh_token: None, expires_in: None, id_token: Some(format!("e30.{payload}.firma")) };
        assert_eq!(email_of(&tokens), "ana@example.com");
    }
}
