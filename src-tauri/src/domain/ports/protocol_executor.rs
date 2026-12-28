use async_trait::async_trait;

use crate::domain::entities::request::ApiRequest;
use crate::domain::entities::response::ApiResponse;
use crate::domain::errors::KronoResult;

/// Estrategia por protocolo. Recibe la request ya interpolada y con la auth aplicada.
#[async_trait]
pub trait ProtocolExecutor: Send + Sync {
    async fn execute(&self, request: &ApiRequest) -> KronoResult<ApiResponse>;
}

/// Obtiene tokens OAuth 2.0 (Client Credentials) para la auth heredable.
#[async_trait]
pub trait TokenFetcher: Send + Sync {
    async fn client_credentials(
        &self,
        token_url: &str,
        client_id: &str,
        client_secret: &str,
        scope: &str,
    ) -> KronoResult<String>;
}
