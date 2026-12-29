use std::collections::HashMap;
use std::sync::Arc;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use quick_xml::escape::escape;

use super::auth_signers::{aws_sigv4_authorization, digest_authorization, parse_digest_challenge, sha256_hex, sign_jwt, AwsCredentials};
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

    /// Pide el desafío Digest con una request sin credenciales: primero HEAD (no tiene efectos), luego el método real.
    async fn digest_challenge(&self, request: &ApiRequest) -> KronoResult<Vec<(String, String)>> {
        let mut probe = request.clone();
        probe.protocol = Protocol::Rest;
        for method in ["HEAD", request.method.as_str()] {
            probe.method = method.to_string();
            let response = self.send(&probe).await?;
            if let Some(challenge) = response.header("www-authenticate").filter(|_| response.status == 401).and_then(parse_digest_challenge) {
                return Ok(challenge);
            }
        }
        Err(KronoError::Auth("el servidor no pidió autenticación Digest (no respondió 401 con WWW-Authenticate: Digest)".into()))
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
            Auth::Jwt { algorithm, secret, payload } => {
                let token = sign_jwt(&algorithm, &secret, &payload)?;
                request.set_header("Authorization", format!("Bearer {token}"));
            }
            Auth::AwsSigV4 { access_key, secret_key, session_token, region, service } => {
                // La query se fija en la URL con la codificación de AWS: lo que se firma es exactamente lo que se envía.
                let mut url = final_url(request)?;
                let pairs: Vec<(String, String)> = url.query_pairs().map(|(k, v)| (k.into_owned(), v.into_owned())).collect();
                let query: Vec<String> = pairs.iter().map(|(k, v)| format!("{}={}", aws_query_encode(k), aws_query_encode(v))).collect();
                url.set_query((!query.is_empty()).then(|| query.join("&")).as_deref());
                request.url = url.to_string();
                request.query.clear();
                let amz_date = chrono::Utc::now().format("%Y%m%dT%H%M%SZ").to_string();
                let payload_hash = match &request.body {
                    Body::Form(_) => "UNSIGNED-PAYLOAD".to_string(),
                    body => sha256_hex(body.text().as_bytes()),
                };
                let host = url.host_str().unwrap_or_default().to_string() + &url.port().map(|p| format!(":{p}")).unwrap_or_default();
                let mut signed = vec![("host".to_string(), host), ("x-amz-content-sha256".to_string(), payload_hash.clone()), ("x-amz-date".to_string(), amz_date.clone())];
                if !session_token.is_empty() {
                    signed.push(("x-amz-security-token".to_string(), session_token.clone()));
                }
                let creds = AwsCredentials { access_key: &access_key, secret_key: &secret_key, region: &region, service: &service };
                let authorization = aws_sigv4_authorization(&request.method.to_uppercase(), &url, &signed, &payload_hash, &amz_date, &creds);
                for (k, v) in signed.into_iter().filter(|(k, _)| k != "host") {
                    request.set_header(&k, v);
                }
                request.set_header("Authorization", authorization);
            }
            Auth::Digest { username, password } => {
                let challenge = self.digest_challenge(request).await?;
                let url = final_url(request)?;
                let uri = match url.query() {
                    Some(q) => format!("{}?{q}", url.path()),
                    None => url.path().to_string(),
                };
                let cnonce = format!("{:016x}", rand_u64());
                let header = digest_authorization(&challenge, &request.method.to_uppercase(), &uri, &username, &password, &cnonce)?;
                request.set_header("Authorization", header);
            }
        }
        request.auth = Auth::None;
        Ok(())
    }
}

/// URL con la query de la pestaña Params incluida, igual que la arma el cliente HTTP al enviar.
fn final_url(request: &ApiRequest) -> KronoResult<url::Url> {
    let mut url = url::Url::parse(request.url.trim()).map_err(|e| KronoError::InvalidUrl(format!("«{}» ({e})", request.url)))?;
    let pairs: Vec<(&str, &str)> = request.query.iter().filter(|q| q.enabled && !q.key.trim().is_empty()).map(|q| (q.key.trim(), q.value.as_str())).collect();
    if !pairs.is_empty() {
        url.query_pairs_mut().extend_pairs(pairs);
    }
    Ok(url)
}

fn aws_query_encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

fn rand_u64() -> u64 {
    let mut bytes = [0u8; 8];
    getrandom::fill(&mut bytes).expect("generador aleatorio del sistema");
    u64::from_le_bytes(bytes)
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

    /// Servidor Digest falso: 401 con desafío sin Authorization; 200 si llega un Digest con el nonce correcto.
    struct DigestServer(std::sync::Mutex<Vec<(String, Option<String>)>>);

    #[async_trait::async_trait]
    impl ProtocolExecutor for DigestServer {
        async fn execute(&self, request: &ApiRequest) -> KronoResult<ApiResponse> {
            let auth = request.headers.iter().find(|h| h.key == "Authorization").map(|h| h.value.clone());
            self.0.lock().unwrap().push((request.method.clone(), auth.clone()));
            Ok(match auth {
                Some(a) if a.contains(r#"nonce="n1""#) && a.contains(r#"uri="/x?q=1""#) => ApiResponse { status: 200, ..Default::default() },
                _ => ApiResponse {
                    status: 401,
                    headers: vec![KeyValue::new("WWW-Authenticate", r#"Digest realm="r", qop="auth", nonce="n1""#)],
                    ..Default::default()
                },
            })
        }
    }

    struct NoTokens;
    #[async_trait::async_trait]
    impl TokenFetcher for NoTokens {
        async fn client_credentials(&self, _: &str, _: &str, _: &str, _: &str) -> KronoResult<String> {
            Ok(String::new())
        }
    }

    #[tokio::test]
    async fn digest_asks_for_the_challenge_with_head_then_signs() {
        let server = Arc::new(DigestServer(Default::default()));
        let pipeline = RequestPipeline::new(HashMap::from([(Protocol::Rest, server.clone() as Arc<dyn ProtocolExecutor>)]), Arc::new(NoTokens));
        let request = ApiRequest {
            method: "POST".into(),
            url: "https://api.test/x".into(),
            query: vec![KeyValue::new("q", "1")],
            auth: Auth::Digest { username: "ana".into(), password: "p".into() },
            ..Default::default()
        };
        let response = pipeline.run(&request, &[], &Variables::new()).await.unwrap();
        assert_eq!(response.status, 200);
        let calls = server.0.lock().unwrap().clone();
        assert_eq!(calls.len(), 2, "un HEAD de prueba y el POST real: {calls:?}");
        assert_eq!(calls[0], ("HEAD".to_string(), None));
        assert_eq!(calls[1].0, "POST");
    }
}
