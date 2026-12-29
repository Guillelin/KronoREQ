use std::sync::Arc;

use async_trait::async_trait;

use crate::domain::entities::request::{ApiRequest, Body};
use crate::domain::entities::response::ApiResponse;
use crate::domain::errors::{KronoError, KronoResult};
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
            Body::File(path) => (HttpBody::Bytes(read_file(path).await?), Some("application/octet-stream")),
            Body::Form(fields) => {
                let mut parts = Vec::new();
                for f in fields.iter().filter(|f| f.enabled && !f.key.is_empty()) {
                    let file = match f.file {
                        true => Some((file_name(&f.value), read_file(&f.value).await?)),
                        false => None,
                    };
                    parts.push((f.key.clone(), f.value.clone(), file));
                }
                (HttpBody::Multipart(parts), None) // reqwest pone el boundary del multipart
            }
        };
        let defaults: Vec<_> = content_type.map(|ct| ("Content-Type", ct)).into_iter().collect();
        self.http.send(request, body, &defaults).await
    }
}

async fn read_file(path: &str) -> KronoResult<Vec<u8>> {
    tokio::fs::read(path).await.map_err(|e| KronoError::Storage(format!("no se pudo leer el archivo «{path}»: {e}")))
}

fn file_name(path: &str) -> String {
    std::path::Path::new(path).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.to_string())
}

#[cfg(test)]
mod tests {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    use super::*;
    use crate::domain::entities::request::KeyValue;

    /// Servidor HTTP mínimo: devuelve en el cuerpo de la respuesta los bytes que recibió.
    async fn mirror() -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut received = Vec::new();
            let mut buf = [0u8; 4096];
            // Lee hasta tener headers + Content-Length completo.
            loop {
                let n = socket.read(&mut buf).await.unwrap();
                received.extend_from_slice(&buf[..n]);
                let text = String::from_utf8_lossy(&received).to_string();
                if let Some(end) = text.find("\r\n\r\n") {
                    let len = text.lines().find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length: ").map(|v| v.trim().parse::<usize>().unwrap())).unwrap_or(0);
                    if received.len() >= end + 4 + len {
                        break;
                    }
                }
                if n == 0 {
                    break;
                }
            }
            let head = format!("HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", received.len());
            socket.write_all(head.as_bytes()).await.unwrap();
            socket.write_all(&received).await.unwrap();
        });
        format!("http://{addr}/upload")
    }

    #[tokio::test]
    async fn sends_files_as_body_and_as_multipart_fields() {
        let path = std::env::temp_dir().join(format!("kronoreq-upload-{}.txt", std::process::id()));
        std::fs::write(&path, "contenido-del-archivo").unwrap();
        let executor = RestExecutor { http: Arc::new(HttpClient::new()) };

        let request = ApiRequest { method: "POST".into(), url: mirror().await, body: Body::File(path.display().to_string()), ..Default::default() };
        let echoed = executor.execute(&request).await.unwrap().body;
        assert!(echoed.ends_with("\r\n\r\ncontenido-del-archivo"), "{echoed}");
        assert!(echoed.to_ascii_lowercase().contains("content-type: application/octet-stream"), "{echoed}");

        let file_field = KeyValue { file: true, ..KeyValue::new("doc", path.display().to_string()) };
        let request = ApiRequest { method: "POST".into(), url: mirror().await, body: Body::Form(vec![KeyValue::new("name", "ana"), file_field]), ..Default::default() };
        let echoed = executor.execute(&request).await.unwrap().body;
        std::fs::remove_file(&path).ok();
        let file_name = path.file_name().unwrap().to_string_lossy().to_string();
        assert!(echoed.contains(&format!(r#"name="doc"; filename="{file_name}""#)), "{echoed}");
        assert!(echoed.contains("contenido-del-archivo") && echoed.contains(r#"name="name""#), "{echoed}");

        let missing = ApiRequest { method: "POST".into(), url: "http://127.0.0.1:9/".into(), body: Body::File("/no/existe".into()), ..Default::default() };
        assert!(matches!(executor.execute(&missing).await, Err(KronoError::Storage(_))));
    }
}
