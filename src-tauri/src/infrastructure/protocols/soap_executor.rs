use std::sync::Arc;

use async_trait::async_trait;

use crate::application::var_extractor::{parse_xml, XmlNode};
use crate::domain::entities::request::{ApiRequest, SoapVersion};
use crate::domain::entities::response::{ApiResponse, SoapFault};
use crate::domain::errors::KronoResult;
use crate::domain::ports::protocol_executor::ProtocolExecutor;
use crate::infrastructure::http_client::{HttpBody, HttpClient};

pub struct SoapExecutor {
    pub http: Arc<HttpClient>,
}

#[async_trait]
impl ProtocolExecutor for SoapExecutor {
    async fn execute(&self, request: &ApiRequest) -> KronoResult<ApiResponse> {
        let options = request.soap.clone().unwrap_or_default();
        let mut request = request.clone();
        request.method = "POST".into();
        // SOAP 1.1 lleva la acción en un header propio; 1.2 dentro del Content-Type.
        let content_type = match options.version {
            SoapVersion::V11 => {
                if !request.has_header("SOAPAction") {
                    request.set_header("SOAPAction", format!("\"{}\"", options.action));
                }
                "text/xml; charset=utf-8".to_string()
            }
            SoapVersion::V12 => format!("application/soap+xml; charset=utf-8; action=\"{}\"", options.action),
        };
        let body = HttpBody::Text(request.body.text().to_string());
        let mut response = self.http.send(&request, body, &[("Content-Type", &content_type)]).await?;
        response.soap_fault = parse_soap_fault(&response.body);
        Ok(response)
    }
}

/// Lee `<soap:Fault>` en 1.1 (faultcode/faultstring) y 1.2 (Code/Value, Reason/Text).
pub fn parse_soap_fault(body: &str) -> Option<SoapFault> {
    if !body.contains("Fault") {
        return None;
    }
    let root = parse_xml(body).ok()?;
    let fault = root.child("Body")?.child("Fault")?;
    let text_of = |node: Option<&XmlNode>| node.map(|n| n.text.trim().to_string());
    let code = text_of(fault.child("faultcode"))
        .or_else(|| text_of(fault.child("Code")?.child("Value")))
        .unwrap_or_default();
    let reason = text_of(fault.child("faultstring"))
        .or_else(|| text_of(fault.child("Reason")?.child("Text")))
        .unwrap_or_default();
    let detail = fault.child("detail").or_else(|| fault.child("Detail")).map(XmlNode::deep_text).filter(|d| !d.is_empty());
    Some(SoapFault { code, reason, detail })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_soap_11_and_12_faults() {
        let v11 = r#"<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><soap:Fault>
            <faultcode>soap:Client</faultcode><faultstring>Entrada inválida</faultstring><detail><e>campo x</e></detail>
            </soap:Fault></soap:Body></soap:Envelope>"#;
        let fault = parse_soap_fault(v11).unwrap();
        assert_eq!((fault.code.as_str(), fault.reason.as_str()), ("soap:Client", "Entrada inválida"));
        assert_eq!(fault.detail.as_deref(), Some("campo x"));

        let v12 = r#"<env:Envelope xmlns:env="http://www.w3.org/2003/05/soap-envelope"><env:Body><env:Fault>
            <env:Code><env:Value>env:Sender</env:Value></env:Code><env:Reason><env:Text xml:lang="es">Falta token</env:Text></env:Reason>
            </env:Fault></env:Body></env:Envelope>"#;
        let fault = parse_soap_fault(v12).unwrap();
        assert_eq!((fault.code.as_str(), fault.reason.as_str()), ("env:Sender", "Falta token"));
        assert!(parse_soap_fault("<a><Body><ok/></Body></a>").is_none());
    }
}
