use std::collections::HashMap;
use std::sync::Arc;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use quick_xml::escape::escape;

use super::interpolate_vars::{interpolate_all, Variables};
use super::var_extractor::{extract_all, extract_from_body};
use crate::domain::entities::auth::{resolve_auth, ApiKeyLocation, Auth};
use crate::domain::entities::request::{ApiRequest, Assertion, Body, KeyValue, Protocol};
use crate::domain::entities::response::{ApiResponse, AssertionResult};
use crate::domain::errors::{KronoError, KronoResult};
use crate::domain::ports::protocol_executor::{ProtocolExecutor, TokenFetcher};

/// Pipeline común a todos los protocolos:
/// interpolar `{{vars}}` → resolver e inyectar auth → ejecutar → extraer variables → aserciones.
pub struct RequestPipeline {
    executors: HashMap<Protocol, Arc<dyn ProtocolExecutor>>,
    tokens: Arc<dyn TokenFetcher>,
}

impl RequestPipeline {
    pub fn new(executors: HashMap<Protocol, Arc<dyn ProtocolExecutor>>, tokens: Arc<dyn TokenFetcher>) -> Self {
        Self { executors, tokens }
    }

    pub async fn run(&self, request: &ApiRequest, inherited_auth: &[Auth], vars: &Variables) -> KronoResult<ApiResponse> {
        let prepared = self.prepare(request, inherited_auth, vars).await?;
        let mut response = self.send(&prepared).await?;
        response.extracted = extract_all(&prepared.extractors, &response);
        response.assertions = evaluate_assertions(&prepared.assertions, &response);
        Ok(response)
    }

    /// Deja la request lista para enviarse tal cual (lo reutiliza el motor de estrés).
    pub async fn prepare(&self, request: &ApiRequest, inherited_auth: &[Auth], vars: &Variables) -> KronoResult<ApiRequest> {
        let mut prepared = interpolate_all(request, vars)?;
        let ancestors = interpolate_all(&inherited_auth.to_vec(), vars)?;
        let auth = resolve_auth(&prepared.auth, &ancestors);
        self.apply_auth(&mut prepared, auth).await?;
        Ok(prepared)
    }

    pub async fn send(&self, prepared: &ApiRequest) -> KronoResult<ApiResponse> {
        let executor = self
            .executors
            .get(&prepared.protocol)
            .ok_or_else(|| KronoError::NotSupported(format!("Protocolo {:?} no registrado", prepared.protocol)))?;
        executor.execute(prepared).await
    }

    async fn apply_auth(&self, request: &mut ApiRequest, auth: Auth) -> KronoResult<()> {
        match auth {
            Auth::Inherit | Auth::None => {}
            Auth::Bearer { token } => request.set_header("Authorization", format!("Bearer {token}")),
            Auth::ApiKey { key, value, location: ApiKeyLocation::Header } => request.set_header(&key, value),
            Auth::ApiKey { key, value, location: ApiKeyLocation::Query } => request.query.push(KeyValue::new(key, value)),
            Auth::Basic { username, password } => {
                let encoded = STANDARD.encode(format!("{username}:{password}"));
                request.set_header("Authorization", format!("Basic {encoded}"));
            }
            Auth::OAuth2 { token_url, client_id, client_secret, scope } => {
                let token = self.tokens.client_credentials(&token_url, &client_id, &client_secret, &scope).await?;
                request.set_header("Authorization", format!("Bearer {token}"));
            }
            Auth::WsSecurity { username, password } => {
                let envelope = inject_ws_security(request.body.text(), &username, &password)?;
                request.body = Body::Xml(envelope);
            }
        }
        request.auth = Auth::None;
        Ok(())
    }
}

pub fn evaluate_assertions(assertions: &[Assertion], response: &ApiResponse) -> Vec<AssertionResult> {
    assertions.iter().map(|a| evaluate_assertion(a, response)).collect()
}

fn evaluate_assertion(assertion: &Assertion, response: &ApiResponse) -> AssertionResult {
    let (passed, actual) = match assertion {
        Assertion::StatusEquals { expected } => (response.status == *expected, response.status.to_string()),
        Assertion::TimeBelow { ms } => (response.timings.total_ms < *ms as f64, format!("{:.0} ms", response.timings.total_ms)),
        // Valores neutros: la UI los traduce (null → "no encontrado").
        Assertion::FieldNotNull { path } => match extract_from_body(path, &response.body) {
            Some(value) => (true, value),
            None => (false, "null".into()),
        },
        Assertion::BodyContains { text } => {
            let found = response.body.contains(text.as_str());
            (found, found.to_string())
        }
    };
    AssertionResult { assertion: assertion.clone(), passed, actual }
}

/// Inserta un `UsernameToken` (PasswordText) en el `<Header>` del sobre SOAP.
fn inject_ws_security(envelope: &str, username: &str, password: &str) -> KronoResult<String> {
    let security = format!(
        concat!(
            r#"<wsse:Security xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">"#,
            "<wsse:UsernameToken><wsse:Username>{}</wsse:Username>",
            r#"<wsse:Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordText">{}</wsse:Password>"#,
            "</wsse:UsernameToken></wsse:Security>"
        ),
        escape(username),
        escape(password)
    );
    if let Some(header) = find_tag(envelope, "Header") {
        let p = header.prefix;
        return Ok(if header.self_closing {
            format!("{}<{p}Header>{security}</{p}Header>{}", &envelope[..header.start], &envelope[header.end + 1..])
        } else {
            format!("{}{security}{}", &envelope[..=header.end], &envelope[header.end + 1..])
        });
    }
    let body = find_tag(envelope, "Body")
        .ok_or_else(|| KronoError::Parse("WS-Security necesita un sobre SOAP con <Body>".into()))?;
    let p = body.prefix;
    Ok(format!("{}<{p}Header>{security}</{p}Header>{}", &envelope[..body.start], &envelope[body.start..]))
}

struct TagPosition {
    start: usize,
    /// Índice del `>` que cierra la etiqueta de apertura.
    end: usize,
    /// Prefijo con `:` incluido, o vacío.
    prefix: String,
    self_closing: bool,
}

fn find_tag(xml: &str, local: &str) -> Option<TagPosition> {
    xml.match_indices('<').find_map(|(start, _)| {
        let name: String = xml[start + 1..].chars().take_while(|c| !c.is_whitespace() && *c != '>' && *c != '/').collect();
        let (prefix, tag) = name.rsplit_once(':').map_or(("", name.as_str()), |(p, t)| (p, t));
        if tag != local {
            return None;
        }
        let end = start + xml[start..].find('>')?;
        Some(TagPosition {
            start,
            end,
            prefix: if prefix.is_empty() { String::new() } else { format!("{prefix}:") },
            self_closing: xml[..end].ends_with('/'),
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::entities::response::Timings;

    #[test]
    fn ws_security_fills_self_closing_header_or_creates_one() {
        let with_header = r#"<soap:Envelope><soap:Header/><soap:Body><x/></soap:Body></soap:Envelope>"#;
        let out = inject_ws_security(with_header, "ana", "p&ss").unwrap();
        assert!(out.contains("<soap:Header><wsse:Security"), "{out}");
        assert!(out.contains("<wsse:Password Type=") && out.contains("p&amp;ss"), "{out}");
        assert!(out.ends_with("</soap:Header><soap:Body><x/></soap:Body></soap:Envelope>"), "{out}");

        let no_header = r#"<s:Envelope><s:Body/></s:Envelope>"#;
        let out = inject_ws_security(no_header, "a", "b").unwrap();
        assert!(out.starts_with("<s:Envelope><s:Header><wsse:Security"), "{out}");
        assert!(inject_ws_security("{}", "a", "b").is_err());
    }

    #[test]
    fn assertions_report_actual_values() {
        let response = ApiResponse {
            status: 201,
            body: r#"{"id":5}"#.into(),
            timings: Timings { total_ms: 120.0, ..Default::default() },
            ..Default::default()
        };
        let results = evaluate_assertions(
            &[
                Assertion::StatusEquals { expected: 200 },
                Assertion::TimeBelow { ms: 500 },
                Assertion::FieldNotNull { path: "$.id".into() },
                Assertion::BodyContains { text: "nope".into() },
            ],
            &response,
        );
        let passed: Vec<bool> = results.iter().map(|r| r.passed).collect();
        assert_eq!(passed, [false, true, true, false]);
        assert_eq!(results[0].actual, "201");
    }
}
