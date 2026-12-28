//! Respaldo del workspace en la cuenta del usuario: Google Drive, OneDrive o un servidor propio
//! (este último es donde se conectará KronoREQ Cloud). Inactivo hasta que el usuario conecta una cuenta.

mod google_drive;
mod oauth;
mod onedrive;
mod vault;

use std::sync::Arc;
use std::time::{Duration, Instant};

use async_trait::async_trait;
use serde_json::Value;
use tokio::sync::{Mutex, Notify};

use crate::domain::entities::account::{Account, CloudProvider, ProviderStatus};
use crate::domain::errors::{KronoError, KronoResult};
use crate::domain::ports::sync_repo::SyncRepository;
use crate::infrastructure::http_client::HttpClient;
use vault::Credentials;

const FILE_NAME: &str = "kronoreq-workspace.json";
const FOLDER_NAME: &str = "KronoREQ";
/// Renueva el access token un poco antes de que expire.
const EXPIRY_MARGIN: Duration = Duration::from_secs(60);

/// Convierte una respuesta no exitosa en un error con el código y el motivo que dio el servicio.
async fn checked(result: Result<reqwest::Response, reqwest::Error>) -> KronoResult<reqwest::Response> {
    let response = result.map_err(|e| KronoError::Network(e.to_string()))?;
    if response.status().is_success() {
        return Ok(response);
    }
    let status = response.status();
    let body = response.text().await.unwrap_or_default();
    Err(KronoError::Network(format!("la nube respondió {status}: {}", body.chars().take(300).collect::<String>())))
}

struct Session {
    credentials: Credentials,
    access: Option<(String, Instant)>,
}

pub struct CloudSync {
    http: Arc<HttpClient>,
    session: Mutex<Option<Session>>,
    cancel: Notify,
}

impl CloudSync {
    /// Recupera la sesión guardada en el llavero para no pedir login en cada inicio.
    pub fn new(http: Arc<HttpClient>) -> Self {
        let session = vault::load().map(|credentials| Session { credentials, access: None });
        Self { http, session: Mutex::new(session), cancel: Notify::new() }
    }

    fn account_of(credentials: &Credentials) -> Account {
        match credentials {
            Credentials::OAuth { provider, email, .. } => Account { provider: *provider, email: email.clone() },
            Credentials::Server { endpoint, .. } => Account { provider: CloudProvider::Custom, email: endpoint.clone() },
        }
    }

    /// Token vigente para la sesión, renovándolo si expiró (Microsoft rota el refresh token: se vuelve a guardar).
    async fn access_token(&self, session: &mut Session) -> KronoResult<String> {
        let (provider, refresh_token, email) = match &session.credentials {
            Credentials::Server { token, .. } => return Ok(token.clone()),
            Credentials::OAuth { provider, refresh_token, email } => (*provider, refresh_token.clone(), email.clone()),
        };
        if let Some((token, expires)) = &session.access {
            if *expires > Instant::now() + EXPIRY_MARGIN {
                return Ok(token.clone());
            }
        }
        let app = oauth::app(provider).ok_or_else(|| KronoError::NotSupported("proveedor no configurado en esta compilación".into()))?;
        let tokens = oauth::refresh(self.http.inner(), &app, &refresh_token).await?;
        if let Some(rotated) = tokens.refresh_token.filter(|t| *t != refresh_token) {
            let credentials = Credentials::OAuth { provider, email, refresh_token: rotated };
            vault::save(&credentials)?;
            session.credentials = credentials;
        }
        let expires = Instant::now() + Duration::from_secs(tokens.expires_in.unwrap_or(3600));
        session.access = Some((tokens.access_token.clone(), expires));
        Ok(tokens.access_token)
    }

    async fn connect(&self, credentials: Credentials, access: Option<(String, Instant)>) -> KronoResult<Account> {
        vault::save(&credentials)?;
        let account = Self::account_of(&credentials);
        *self.session.lock().await = Some(Session { credentials, access });
        Ok(account)
    }
}

#[async_trait]
impl SyncRepository for CloudSync {
    fn providers(&self) -> Vec<ProviderStatus> {
        [CloudProvider::Google, CloudProvider::Microsoft, CloudProvider::Custom]
            .into_iter()
            .map(|provider| ProviderStatus { provider, configured: provider == CloudProvider::Custom || oauth::app(provider).is_some() })
            .collect()
    }

    async fn account(&self) -> Option<Account> {
        self.session.lock().await.as_ref().map(|s| Self::account_of(&s.credentials))
    }

    async fn sign_in(&self, provider: CloudProvider, server: Option<(String, String)>) -> KronoResult<Account> {
        if provider == CloudProvider::Custom {
            let (endpoint, token) = server.ok_or_else(|| KronoError::Auth("indica la URL del servidor y el token".into()))?;
            return self.connect(Credentials::Server { endpoint, token }, None).await;
        }
        let app = oauth::app(provider).ok_or_else(|| KronoError::NotSupported("esta compilación no trae el client ID de este proveedor (ver docs/cuentas-oauth.md)".into()))?;
        let tokens = oauth::authorize(self.http.inner(), &app, &self.cancel).await?;
        let refresh_token = tokens
            .refresh_token
            .clone()
            .ok_or_else(|| KronoError::Auth("el proveedor no entregó un token de renovación; vuelve a intentarlo".into()))?;
        let email = oauth::email_of(&tokens);
        let access = Some((tokens.access_token, Instant::now() + Duration::from_secs(tokens.expires_in.unwrap_or(3600))));
        self.connect(Credentials::OAuth { provider, email, refresh_token }, access).await
    }

    fn cancel_sign_in(&self) {
        self.cancel.notify_waiters();
    }

    async fn sign_out(&self) {
        vault::delete();
        *self.session.lock().await = None;
    }

    async fn push(&self, workspace: &Value) -> KronoResult<()> {
        let mut guard = self.session.lock().await;
        let session = guard.as_mut().ok_or_else(not_signed_in)?;
        let token = self.access_token(session).await?;
        let http = self.http.inner();
        let body = serde_json::to_vec_pretty(workspace).expect("workspace serializable");
        match &session.credentials {
            Credentials::OAuth { provider: CloudProvider::Google, .. } => google_drive::upload(http, &token, body).await,
            Credentials::OAuth { .. } => onedrive::upload(http, &token, body).await,
            Credentials::Server { endpoint, .. } => {
                checked(http.put(server_url(endpoint)).bearer_auth(&token).header("Content-Type", "application/json").body(body).send().await).await?;
                Ok(())
            }
        }
    }

    async fn pull(&self) -> KronoResult<Value> {
        let mut guard = self.session.lock().await;
        let session = guard.as_mut().ok_or_else(not_signed_in)?;
        let token = self.access_token(session).await?;
        let http = self.http.inner();
        match &session.credentials {
            Credentials::OAuth { provider: CloudProvider::Google, .. } => google_drive::download(http, &token).await,
            Credentials::OAuth { .. } => onedrive::download(http, &token).await,
            Credentials::Server { endpoint, .. } => {
                checked(http.get(server_url(endpoint)).bearer_auth(&token).send().await).await?.json().await.map_err(|e| KronoError::Parse(e.to_string()))
            }
        }
    }
}

fn not_signed_in() -> KronoError {
    KronoError::Auth("conecta una cuenta para usar la nube; sin cuenta todo sigue guardado en tu equipo".into())
}

/// Servidor propio: `{endpoint}/workspace` con PUT/GET y Bearer (contrato que seguirá KronoREQ Cloud).
fn server_url(endpoint: &str) -> String {
    format!("{}/workspace", endpoint.trim_end_matches('/'))
}
