use std::sync::Arc;

use async_trait::async_trait;
use serde_json::{json, Value};

use crate::domain::entities::request::{ApiRequest, GraphqlPayload};
use crate::domain::entities::response::ApiResponse;
use crate::domain::errors::{KronoError, KronoResult};
use crate::domain::ports::protocol_executor::ProtocolExecutor;
use crate::infrastructure::http_client::{HttpBody, HttpClient};

/// GraphQL viaja como POST JSON `{ query, variables }`. La introspección es una
/// query más (la UI la envía por este mismo executor, con auth y variables).
pub struct GraphqlExecutor {
    pub http: Arc<HttpClient>,
}

#[async_trait]
impl ProtocolExecutor for GraphqlExecutor {
    async fn execute(&self, request: &ApiRequest) -> KronoResult<ApiResponse> {
        let body = graphql_body(request.graphql.as_ref().unwrap_or(&GraphqlPayload::default()))?;
        let mut request = request.clone();
        if request.method.trim().is_empty() {
            request.method = "POST".into();
        }
        self.http.send(&request, HttpBody::Text(body), &[("Content-Type", "application/json")]).await
    }
}

pub fn graphql_body(payload: &GraphqlPayload) -> KronoResult<String> {
    let variables: Value = if payload.variables.trim().is_empty() {
        Value::Null
    } else {
        serde_json::from_str(&payload.variables)
            .map_err(|e| KronoError::Parse(format!("las variables GraphQL no son JSON válido ({e})")))?
    };
    Ok(json!({ "query": payload.query, "variables": variables }).to_string())
}
