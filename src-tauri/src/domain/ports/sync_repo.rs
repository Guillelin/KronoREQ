use async_trait::async_trait;
use serde_json::Value;

use crate::domain::entities::account::{Account, CloudProvider, ProviderStatus};
use crate::domain::errors::KronoResult;

/// Respaldo opcional en la nube (Drive, OneDrive o un servidor propio). La app funciona completa sin él.
#[async_trait]
pub trait SyncRepository: Send + Sync {
    fn providers(&self) -> Vec<ProviderStatus>;
    async fn account(&self) -> Option<Account>;
    /// OAuth abre el navegador; `server` solo se usa con `CloudProvider::Custom` (endpoint, token).
    async fn sign_in(&self, provider: CloudProvider, server: Option<(String, String)>) -> KronoResult<Account>;
    fn cancel_sign_in(&self);
    async fn sign_out(&self);
    async fn push(&self, workspace: &Value) -> KronoResult<()>;
    async fn pull(&self) -> KronoResult<Value>;
}
