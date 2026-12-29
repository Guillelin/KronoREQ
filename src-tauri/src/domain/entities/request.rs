use serde::{Deserialize, Serialize};

use super::auth::Auth;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash, Default)]
#[serde(rename_all = "lowercase")]
pub enum Protocol {
    #[default]
    Rest,
    Graphql,
    Soap,
    Grpc,
    /// Conexión en vivo: no pasa por el pipeline de request/respuesta (ver commands::live_cmd).
    Websocket,
    /// Servidor MCP: la UI arma los mensajes JSON-RPC y los envía como requests REST.
    Mcp,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
pub struct KeyValue {
    pub key: String,
    pub value: String,
    #[serde(default = "enabled_by_default")]
    pub enabled: bool,
    /// Solo en form-data: `value` es la ruta de un archivo que se adjunta.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub file: bool,
}

fn enabled_by_default() -> bool {
    true
}

impl KeyValue {
    pub fn new(key: impl Into<String>, value: impl Into<String>) -> Self {
        Self { key: key.into(), value: value.into(), enabled: true, file: false }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(tag = "type", content = "content", rename_all = "lowercase")]
pub enum Body {
    #[default]
    None,
    Json(String),
    Xml(String),
    Raw(String),
    /// multipart/form-data con campos de texto o archivos.
    Form(Vec<KeyValue>),
    /// El contenido de un archivo, tal cual (la ruta va en `content`).
    File(String),
}

impl Body {
    pub fn text(&self) -> &str {
        match self {
            Body::Json(t) | Body::Xml(t) | Body::Raw(t) => t,
            Body::None | Body::Form(_) | Body::File(_) => "",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct GraphqlPayload {
    pub query: String,
    /// Texto JSON tal como lo escribe el usuario en el editor.
    pub variables: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
pub enum SoapVersion {
    #[default]
    #[serde(rename = "1.1")]
    V11,
    #[serde(rename = "1.2")]
    V12,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct SoapOptions {
    pub action: String,
    pub version: SoapVersion,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct GrpcOptions {
    pub service: String,
    pub method: String,
    pub message: String,
    pub proto: String,
    pub use_reflection: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum ExtractorSource {
    #[default]
    JsonPath,
    XPath,
    Header,
}

/// Guarda un valor de la respuesta en `{{variable}}` para los pasos siguientes.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Extractor {
    pub variable: String,
    pub source: ExtractorSource,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Assertion {
    StatusEquals { expected: u16 },
    TimeBelow { ms: u64 },
    /// `path` es JSONPath si empieza con `$`, si no XPath.
    FieldNotNull { path: String },
    BodyContains { text: String },
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ApiRequest {
    pub id: String,
    pub name: String,
    pub protocol: Protocol,
    pub method: String,
    pub url: String,
    pub headers: Vec<KeyValue>,
    pub query: Vec<KeyValue>,
    pub body: Body,
    pub auth: Auth,
    pub graphql: Option<GraphqlPayload>,
    pub soap: Option<SoapOptions>,
    pub grpc: Option<GrpcOptions>,
    pub extractors: Vec<Extractor>,
    pub assertions: Vec<Assertion>,
}

impl ApiRequest {
    /// Reemplaza un header (sin distinguir mayúsculas) o lo agrega.
    pub fn set_header(&mut self, key: &str, value: impl Into<String>) {
        self.headers.retain(|h| !h.key.eq_ignore_ascii_case(key));
        self.headers.push(KeyValue::new(key, value));
    }

    pub fn has_header(&self, key: &str) -> bool {
        self.headers.iter().any(|h| h.enabled && h.key.eq_ignore_ascii_case(key))
    }
}
