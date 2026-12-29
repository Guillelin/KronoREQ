use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde::Serialize;
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::Message;

use crate::domain::entities::request::KeyValue;
use crate::domain::errors::{KronoError, KronoResult};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);

/// Lo que pasa en una conexión en vivo, tal como lo muestra el registro de mensajes.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LiveEvent {
    pub id: String,
    /// open | in | out | close | error
    pub kind: &'static str,
    pub data: String,
    pub binary: bool,
    /// Milisegundos desde 1970 (para ordenar y mostrar la hora).
    pub at: i64,
}

impl LiveEvent {
    fn new(id: &str, kind: &'static str, data: impl Into<String>, binary: bool) -> Self {
        Self { id: id.to_string(), kind, data: data.into(), binary, at: chrono::Utc::now().timestamp_millis() }
    }
}

pub type LiveSink = Arc<dyn Fn(LiveEvent) + Send + Sync>;

/// Conexiones WebSocket abiertas, por id de request. Socket.IO va sobre esto desde la UI.
#[derive(Default)]
pub struct WebSocketHub {
    open: Mutex<HashMap<String, mpsc::UnboundedSender<Message>>>,
}

impl WebSocketHub {
    pub async fn connect(&self, id: &str, url: &str, headers: &[KeyValue], sink: LiveSink) -> KronoResult<()> {
        self.close(id);
        let mut request = url.into_client_request().map_err(|e| KronoError::InvalidUrl(e.to_string()))?;
        for h in headers.iter().filter(|h| h.enabled && !h.key.is_empty()) {
            let value = HeaderValue::from_str(&h.value).map_err(|e| KronoError::Parse(format!("header {}: {e}", h.key)))?;
            let name: tokio_tungstenite::tungstenite::http::HeaderName =
                h.key.parse().map_err(|e| KronoError::Parse(format!("header {}: {e}", h.key)))?;
            request.headers_mut().insert(name, value);
        }
        let (stream, response) = tokio::time::timeout(CONNECT_TIMEOUT, tokio_tungstenite::connect_async(request))
            .await
            .map_err(|_| KronoError::Timeout)?
            .map_err(|e| KronoError::Network(e.to_string()))?;
        let (mut write, mut read) = stream.split();
        let (tx, mut rx) = mpsc::unbounded_channel::<Message>();
        self.open.lock().expect("conexiones").insert(id.to_string(), tx);
        sink(LiveEvent::new(id, "open", format!("{} {}", response.status().as_u16(), response.status().canonical_reason().unwrap_or("")), false));

        let writer_sink = sink.clone();
        let writer_id = id.to_string();
        tokio::spawn(async move {
            while let Some(message) = rx.recv().await {
                let closing = matches!(message, Message::Close(_));
                if let Err(e) = write.send(message).await {
                    writer_sink(LiveEvent::new(&writer_id, "error", e.to_string(), false));
                    break;
                }
                if closing {
                    break;
                }
            }
        });

        let id = id.to_string();
        tokio::spawn(async move {
            let reason = loop {
                match read.next().await {
                    Some(Ok(Message::Text(text))) => sink(LiveEvent::new(&id, "in", text.as_str(), false)),
                    Some(Ok(Message::Binary(bytes))) => sink(LiveEvent::new(&id, "in", hex(&bytes), true)),
                    Some(Ok(Message::Close(frame))) => break frame.map(|f| format!("{} {}", u16::from(f.code), f.reason)).unwrap_or_default(),
                    Some(Ok(_)) => {} // ping/pong los responde tungstenite
                    Some(Err(e)) => break e.to_string(),
                    None => break String::new(),
                }
            };
            sink(LiveEvent::new(&id, "close", reason, false));
        });
        Ok(())
    }

    pub fn send(&self, id: &str, text: String) -> KronoResult<()> {
        let open = self.open.lock().expect("conexiones");
        let tx = open.get(id).ok_or_else(|| KronoError::NotSupported("la conexión no está abierta".into()))?;
        tx.send(Message::Text(text.into())).map_err(|_| KronoError::Network("la conexión se cerró".into()))
    }

    pub fn close(&self, id: &str) {
        if let Some(tx) = self.open.lock().expect("conexiones").remove(id) {
            let _ = tx.send(Message::Close(None));
        }
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::TcpListener;

    /// Servidor eco local: lo que llega se devuelve con el prefijo «eco:».
    async fn echo_server() -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let (socket, _) = listener.accept().await.unwrap();
            let mut ws = tokio_tungstenite::accept_async(socket).await.unwrap();
            while let Some(Ok(Message::Text(text))) = ws.next().await {
                ws.send(Message::Text(format!("eco:{}", text.as_str()).into())).await.unwrap();
            }
        });
        format!("ws://{addr}")
    }

    #[tokio::test]
    async fn connects_sends_receives_and_closes() {
        let url = echo_server().await;
        let events = Arc::new(Mutex::new(Vec::<LiveEvent>::new()));
        let seen = events.clone();
        let hub = WebSocketHub::default();
        let sink: LiveSink = Arc::new(move |e| seen.lock().unwrap().push(e));
        hub.connect("a", &url, &[KeyValue::new("X-Test", "1")], sink).await.unwrap();
        hub.send("a", "hola".into()).unwrap();
        for _ in 0..50 {
            if events.lock().unwrap().iter().any(|e| e.kind == "in") {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        hub.close("a");
        tokio::time::sleep(Duration::from_millis(100)).await;
        let kinds: Vec<(&str, String)> = events.lock().unwrap().iter().map(|e| (e.kind, e.data.clone())).collect();
        assert_eq!(kinds[0].0, "open");
        assert!(kinds.contains(&("in", "eco:hola".into())), "{kinds:?}");
        assert_eq!(kinds.last().unwrap().0, "close", "{kinds:?}");
        assert!(hub.send("a", "x".into()).is_err());
    }
}
