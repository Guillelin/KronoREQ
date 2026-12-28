use async_trait::async_trait;

use crate::domain::entities::request::ApiRequest;
use crate::domain::entities::response::ApiResponse;
use crate::domain::errors::{KronoError, KronoResult};
use crate::domain::ports::protocol_executor::ProtocolExecutor;

/// Punto de enchufe para gRPC. La UI ya captura `.proto`, servicio, método y mensaje
/// (`GrpcOptions`); falta el transporte dinámico.
// shortcut: sin transporte gRPC; implementar con `tonic` + `prost-reflect` (DynamicMessage
// desde el .proto o Server Reflection) cuando se priorice este protocolo.
pub struct GrpcExecutor;

#[async_trait]
impl ProtocolExecutor for GrpcExecutor {
    async fn execute(&self, request: &ApiRequest) -> KronoResult<ApiResponse> {
        let target = request.grpc.as_ref().map(|g| format!("{}/{}", g.service, g.method)).unwrap_or_default();
        Err(KronoError::NotSupported(format!(
            "gRPC ({target}) todavía no está disponible en esta versión. El adaptador está preparado para tonic + prost-reflect."
        )))
    }
}
