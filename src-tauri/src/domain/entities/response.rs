use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::request::{Assertion, KeyValue};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Timings {
    /// Time To First Byte: hasta recibir los headers.
    pub ttfb_ms: f64,
    pub download_ms: f64,
    pub total_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SoapFault {
    pub code: String,
    pub reason: String,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AssertionResult {
    pub assertion: Assertion,
    pub passed: bool,
    pub actual: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct ApiResponse {
    pub status: u16,
    pub status_text: String,
    pub headers: Vec<KeyValue>,
    pub body: String,
    pub size_bytes: usize,
    pub timings: Timings,
    pub soap_fault: Option<SoapFault>,
    pub extracted: BTreeMap<String, String>,
    pub assertions: Vec<AssertionResult>,
    /// Cuerpo original en base64 cuando no es texto (imagen, PDF, audio…), para la vista previa.
    pub body_base64: Option<String>,
}

impl ApiResponse {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|h| h.key.eq_ignore_ascii_case(name)).map(|h| h.value.as_str())
    }

    /// Éxito = código < 400, sin SOAP Fault y todas las aserciones en verde.
    pub fn passed(&self) -> bool {
        self.status < 400 && self.soap_fault.is_none() && self.assertions.iter().all(|a| a.passed)
    }
}
