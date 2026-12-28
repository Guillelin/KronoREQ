use std::sync::Arc;

use async_trait::async_trait;

use crate::domain::entities::request::{ApiRequest, Body};
use crate::domain::entities::response::ApiResponse;
use crate::domain::errors::KronoResult;
use crate::domain::ports::protocol_executor::ProtocolExecutor;
use crate::infrastructure::http_client::{HttpBody, HttpClient};

pub struct RestExecutor {
    pub http: Arc<HttpClient>,
}

#[async_trait]
impl ProtocolExecutor for RestExecutor {
    async fn execute(&self, request: &ApiRequest) -> KronoResult<ApiResponse> {
        let (body, content_type) = match &request.body {
            Body::None => (HttpBody::Empty, None),
            Body::Json(t) => (HttpBody::Text(t.clone()), Some("application/json")),
            Body::Xml(t) => (HttpBody::Text(t.clone()), Some("application/xml")),
            Body::Raw(t) => (HttpBody::Text(t.clone()), Some("text/plain")),
            Body::Form(fields) => (
                HttpBody::Multipart(
                    fields.iter().filter(|f| f.enabled && !f.key.is_empty()).map(|f| (f.key.clone(), f.value.clone())).collect(),
                ),
                None, // reqwest pone el boundary del multipart
            ),
        };
        let defaults: Vec<_> = content_type.map(|ct| ("Content-Type", ct)).into_iter().collect();
        self.http.send(request, body, &defaults).await
    }
}
