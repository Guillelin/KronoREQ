use std::collections::BTreeMap;

use crate::domain::entities::auth::{resolve_auth, ApiKeyLocation, Auth};
use crate::domain::entities::request::{ApiRequest, Assertion, Body, ExtractorSource, Protocol, SoapVersion};
use crate::application::run_stress_test::ABORT_WARMUP_SECS;
use crate::domain::entities::stress::{StressConfig, ThresholdMetric};
use crate::infrastructure::protocols::graphql_executor::graphql_body;

/// Genera un script k6 equivalente a la prueba configurada, listo para CI/CD.
pub fn export_k6(config: &StressConfig) -> String {
    let stages: String = config
        .stages()
        .iter()
        .map(|s| format!("    {{ duration: '{}s', target: {} }},\n", s.duration_secs, s.target_vus))
        .collect();
    let variables = used_variables(config);
    let env: String = variables
        .iter()
        .map(|v| match &v.default {
            Some(value) => format!("  {}: __ENV.{} || {},\n", js_string(&v.name), v.env, js_string(value)),
            None => format!("  {}: __ENV.{} || '', // secreto: no se escribe aquí\n", js_string(&v.name), v.env),
        })
        .collect();
    let secrets: String = variables
        .iter()
        .filter(|v| v.default.is_none())
        .map(|v| format!("  if (!vars[{name}]) throw new Error('Falta el secreto {env}: pásalo con k6 run -e {env}=... o como secreto del pipeline');\n", name = js_string(&v.name), env = v.env))
        .collect();

    let mut setup = secrets;
    if let Some(request) = &config.setup {
        let call = http_call(request, &config.inherited_auth, &mut setup, 0);
        setup.push_str(&format!("  const res = {call};\n"));
        setup.push_str("  check(res, { 'setup OK': (r) => r.status < 400 });\n");
        for e in request.extractors.iter().filter(|e| !e.variable.is_empty()) {
            setup.push_str(&format!("  vars[{}] = {};\n", js_string(&e.variable), extractor_js(e.source, &e.path)));
        }
    }
    let mut main_pre = String::new();
    let main_call = http_call(&config.request, &config.inherited_auth, &mut main_pre, config.request_timeout_ms);
    // Igual que en KronoREQ: sin «seguir ante caídas», la primera caída (status 0 = sin conexión o timeout) o 5xx detiene la prueba.
    let crash_check = if config.continue_on_error {
        String::new()
    } else {
        "  if (res.status === 0 || res.status >= 500) exec.test.abort(`Caída: ${res.status} ${res.error || ''}`);\n".to_string()
    };
    // El token OAuth se pide una sola vez, en setup(), igual que en KronoREQ.
    setup.push_str(&main_pre);

    format!(
        r#"// Generado por KronoREQ {version} — ejecuta con: k6 run script.js
// Cada variable se puede cambiar con una variable de entorno (k6 run -e NOMBRE=valor). Las secretas
// (tokens, claves, contraseñas) nunca se escriben en este archivo: llegan desde el entorno o el pipeline.
import http from 'k6/http';
import {{ check }} from 'k6';
import encoding from 'k6/encoding';
import {{ parseHTML }} from 'k6/html';
import exec from 'k6/execution';

const ENV = {{
{env}}};

export const options = {{
  stages: [
{stages}  ],
  thresholds: {thresholds},
}};

export function setup() {{
  const vars = Object.assign({{}}, ENV);
{setup}  return vars;
}}

export default function (vars) {{
  const res = {main_call};
{crash_check}  check(res, {{
{checks}  }});
}}
"#,
        version = env!("CARGO_PKG_VERSION"),
        thresholds = thresholds_js(config),
        checks = checks_js(&config.request.assertions),
    )
}

/// Devuelve la expresión `http.request(...)`; las líneas previas necesarias (OAuth) van a `pre`.
fn http_call(request: &ApiRequest, inherited: &[Auth], pre: &mut String, timeout_ms: u64) -> String {
    let mut headers: Vec<(String, String)> =
        request.headers.iter().filter(|h| h.enabled && !h.key.is_empty()).map(|h| (h.key.clone(), h.value.clone())).collect();
    let mut query: Vec<(String, String)> =
        request.query.iter().filter(|q| q.enabled && !q.key.is_empty()).map(|q| (q.key.clone(), q.value.clone())).collect();

    match resolve_auth(&request.auth, inherited) {
        Auth::Bearer { token } => headers.push(("Authorization".into(), format!("Bearer {token}"))),
        Auth::ApiKey { key, value, location: ApiKeyLocation::Header } => headers.push((key, value)),
        Auth::ApiKey { key, value, location: ApiKeyLocation::Query } => query.push((key, value)),
        Auth::Basic { username, password } => headers.push((
            "Authorization".into(),
            format!("Basic ${{encoding.b64encode({})}}", js_template(&format!("{username}:{password}"))),
        )),
        Auth::OAuth2 { token_url, client_id, client_secret, scope } => {
            pre.push_str(&format!(
                "  vars.__oauth_token = http.post({}, {{ grant_type: 'client_credentials', client_id: {}, client_secret: {}, scope: {} }}).json('access_token');\n",
                js_template(&token_url), js_template(&client_id), js_template(&client_secret), js_template(&scope)
            ));
            headers.push(("Authorization".into(), "Bearer {{__oauth_token}}".into()));
        }
        Auth::WsSecurity { .. } => pre.push_str("  // WS-Security: incluye el <wsse:Security> en el sobre SOAP del body.\n"),
        Auth::Digest { .. } | Auth::AwsSigV4 { .. } | Auth::Jwt { .. } => {
            pre.push_str("  // Auth Digest, AWS Signature v4 o JWT firmado: k6 no la arma sola; agrega el header Authorization con un valor válido.\n")
        }
        Auth::Inherit | Auth::None => {}
    }

    let mut url = request.url.clone();
    if !query.is_empty() {
        let joined: Vec<String> = query.iter().map(|(k, v)| format!("{k}={v}")).collect();
        url.push(if url.contains('?') { '&' } else { '?' });
        url.push_str(&joined.join("&"));
    }

    let (method, body) = match request.protocol {
        Protocol::Graphql => {
            headers.push(("Content-Type".into(), "application/json".into()));
            let payload = request.graphql.clone().unwrap_or_default();
            let body = graphql_body(&payload).unwrap_or_else(|_| "{}".into());
            ("POST".to_string(), js_template(&body))
        }
        Protocol::Soap => {
            let soap = request.soap.clone().unwrap_or_default();
            match soap.version {
                SoapVersion::V11 => {
                    headers.push(("Content-Type".into(), "text/xml; charset=utf-8".into()));
                    headers.push(("SOAPAction".into(), format!("\"{}\"", soap.action)));
                }
                SoapVersion::V12 => headers.push((
                    "Content-Type".into(),
                    format!("application/soap+xml; charset=utf-8; action=\"{}\"", soap.action),
                )),
            }
            ("POST".to_string(), js_template(request.body.text()))
        }
        _ => {
            let body = match &request.body {
                Body::None => "null".to_string(),
                // shortcut: k6 envía objetos como x-www-form-urlencoded; usar http.file + multipart si se necesita.
                Body::Form(fields) => {
                    let pairs: Vec<String> =
                        fields.iter().filter(|f| f.enabled).map(|f| format!("{}: {}", js_string(&f.key), js_template(&f.value))).collect();
                    format!("{{ {} }}", pairs.join(", "))
                }
                other => js_template(other.text()),
            };
            (request.method.to_uppercase(), body)
        }
    };

    let headers_js: Vec<String> = headers.iter().map(|(k, v)| format!("{}: {}", js_string(k), js_template(v))).collect();
    let timeout = if timeout_ms > 0 { format!(", timeout: '{timeout_ms}ms'") } else { String::new() };
    format!(
        "http.request({}, {}, {body}, {{ headers: {{ {} }}{timeout} }})",
        js_string(&method),
        js_template(&url),
        headers_js.join(", ")
    )
}

fn thresholds_js(config: &StressConfig) -> String {
    let mut grouped: BTreeMap<&str, Vec<serde_json::Value>> = BTreeMap::new();
    for t in &config.thresholds {
        let (metric, rule) = match t.metric {
            ThresholdMetric::Latency => ("http_req_duration", format!("p({})<{}", t.percent, t.max)),
            ThresholdMetric::AvgMs => ("http_req_duration", format!("avg<{}", t.max)),
            ThresholdMetric::ErrorRate => ("http_req_failed", format!("rate<{}", t.max)),
        };
        // Misma detención automática que en KronoREQ: k6 corta la prueba y termina con código de error.
        let rule = if config.abort_on_fail {
            serde_json::json!({ "threshold": rule, "abortOnFail": true, "delayAbortEval": format!("{}s", ABORT_WARMUP_SECS) })
        } else {
            serde_json::json!(rule)
        };
        grouped.entry(metric).or_default().push(rule);
    }
    serde_json::to_string(&grouped).unwrap_or_else(|_| "{}".into())
}

fn checks_js(assertions: &[Assertion]) -> String {
    let checks: Vec<(String, String)> = assertions
        .iter()
        .map(|a| match a {
            Assertion::StatusEquals { expected } => (format!("status == {expected}"), format!("(r) => r.status === {expected}")),
            Assertion::TimeBelow { ms } => (format!("tiempo < {ms}ms"), format!("(r) => r.timings.duration < {ms}")),
            Assertion::FieldNotNull { path } => (format!("{path} no nulo"), field_check_js(path)),
            Assertion::BodyContains { text } => (format!("contiene {text}"), format!("(r) => String(r.body).includes({})", js_string(text))),
        })
        .collect();
    let checks = if checks.is_empty() { vec![("status < 400".to_string(), "(r) => r.status < 400".to_string())] } else { checks };
    checks.iter().map(|(name, f)| format!("    {}: {f},\n", js_string(name))).collect()
}

fn field_check_js(path: &str) -> String {
    let source = if path.trim_start().starts_with('$') { ExtractorSource::JsonPath } else { ExtractorSource::XPath };
    format!("(r) => {{ try {{ const v = {}; return v !== null && v !== undefined && v !== ''; }} catch (_) {{ return false; }} }}", extractor_js_for(source, path, "r"))
}

fn extractor_js(source: ExtractorSource, path: &str) -> String {
    extractor_js_for(source, path, "res")
}

fn extractor_js_for(source: ExtractorSource, path: &str, res: &str) -> String {
    match source {
        ExtractorSource::JsonPath => format!("{res}.json({})", js_string(&to_gjson(path))),
        ExtractorSource::Header => format!("{res}.headers[{}]", js_string(path)),
        // shortcut: k6 no tiene XPath; se busca por el último nombre local con parseHTML.
        ExtractorSource::XPath => {
            let last = path.rsplit('/').find(|p| !p.is_empty() && !p.starts_with('@')).unwrap_or(path);
            let local = last.rsplit(':').next().unwrap_or(last);
            format!("parseHTML(String({res}.body)).find({}).first().text()", js_string(local))
        }
    }
}

/// `$.data.items[0].id` → `data.items.0.id` (sintaxis GJSON de k6).
fn to_gjson(path: &str) -> String {
    path.trim().trim_start_matches('$').replace('[', ".").replace(']', "").trim_start_matches('.').to_string()
}

/// Variable del entorno de KronoREQ que usa la prueba. `default: None` = secreta (no se escribe en archivos).
pub struct ExportedVariable {
    pub name: String,
    /// Nombre como variable de entorno: `base_url` → `BASE_URL`.
    pub env: String,
    pub default: Option<String>,
}

pub fn is_secret(name: &str) -> bool {
    let name = name.to_lowercase();
    ["token", "secret", "pass", "pwd", "key", "auth", "credential", "cookie", "session"].iter().any(|word| name.contains(word))
}

pub fn env_name(name: &str) -> String {
    let upper: String = name.chars().map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_uppercase() } else { '_' }).collect();
    if upper.starts_with(|c: char| c.is_ascii_digit()) { format!("_{upper}") } else { upper }
}

/// Solo las variables que la prueba realmente usa: el resto del entorno no sale del equipo.
pub fn used_variables(config: &StressConfig) -> Vec<ExportedVariable> {
    let used = serde_json::to_string(&(&config.request, &config.setup, &config.inherited_auth)).unwrap_or_default();
    config
        .variables
        .iter()
        .filter(|(name, _)| used.contains(&format!("{{{{{name}}}}}")))
        .map(|(name, value)| ExportedVariable {
            name: name.clone(),
            env: env_name(name),
            default: (!is_secret(name)).then(|| value.clone()),
        })
        .collect()
}

fn js_string(text: &str) -> String {
    serde_json::to_string(text).unwrap_or_else(|_| "''".into())
}

/// Template literal JS donde `{{var}}` pasa a `${vars["var"]}`.
fn js_template(text: &str) -> String {
    let escaped = text.replace('\\', "\\\\").replace('`', "\\`").replace("${", "\\${");
    let mut out = String::from("`");
    let mut rest = escaped.as_str();
    while let Some(start) = rest.find("{{") {
        let Some(end) = rest[start..].find("}}") else { break };
        out.push_str(&rest[..start]);
        let name = rest[start + 2..start + end].trim();
        out.push_str(&format!("${{vars[{}]}}", js_string(name)));
        rest = &rest[start + end + 2..];
    }
    out.push_str(rest);
    out.push('`');
    out
}

#[derive(Debug, Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CiPlatform {
    Github,
    Azure,
}

/// Pipeline de CI/CD con el script k6 embebido, corrido con Docker (viene en los agentes Ubuntu de
/// GitHub y Azure). k6 termina con error si se incumple una meta, así que el pipeline falla solo.
pub fn export_ci(config: &StressConfig, platform: CiPlatform) -> String {
    // `${{` es una expresión en ambos YAML; `\{` es `{` en JS, así el script no cambia.
    // shortcut: Azure también reemplaza `$(variable)` si esa variable existe en el pipeline; no se escapa.
    let script = export_k6(config).replace("${{", "${\\{");
    let (head, indent) = match platform {
        CiPlatform::Github => (
            "name: KronoREQ load test\non:\n  workflow_dispatch:\n  push:\n    branches: [main]\njobs:\n  load-test:\n    runs-on: ubuntu-latest\n    steps:\n      - name: Prueba de carga (k6)\n        run: |\n",
            "          ",
        ),
        CiPlatform::Azure => ("trigger:\n  - main\npool:\n  vmImage: ubuntu-latest\nsteps:\n  - displayName: Prueba de carga (k6)\n    script: |\n", "      "),
    };
    let body: String = script.lines().map(|l| if l.is_empty() { "\n".to_string() } else { format!("{indent}{l}\n") }).collect();
    format!("# Generado por KronoREQ: el pipeline falla si la prueba no cumple sus metas.\n{head}{indent}docker run --rm -i grafana/k6 run - <<'KRONOREQ_K6'\n{body}{indent}KRONOREQ_K6\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::entities::request::{Extractor, KeyValue};
    use crate::domain::entities::stress::{StressProfile, Threshold};

    #[test]
    fn templates_variables_and_escapes_js() {
        assert_eq!(js_template("https://{{host}}/a`b${x}"), r#"`https://${vars["host"]}/a\`b\${x}`"#);
        assert_eq!(to_gjson("$.data.items[0].id"), "data.items.0.id");
    }

    #[test]
    fn exports_stages_thresholds_setup_and_checks() {
        let config = StressConfig {
            request: ApiRequest {
                method: "get".into(),
                url: "https://{{host}}/me".into(),
                assertions: vec![Assertion::StatusEquals { expected: 200 }],
                ..Default::default()
            },
            inherited_auth: vec![Auth::Bearer { token: "{{jwt}}".into() }],
            setup: Some(ApiRequest {
                method: "POST".into(),
                url: "https://{{host}}/login".into(),
                auth: Auth::None,
                extractors: vec![Extractor { variable: "jwt".into(), source: ExtractorSource::JsonPath, path: "$.token".into() }],
                ..Default::default()
            }),
            profile: StressProfile::Load,
            vus: 10,
            duration_secs: 30,
            ramp_up_secs: 5,
            thresholds: vec![Threshold { metric: ThresholdMetric::Latency, max: 500.0, percent: 95.0 }],
            abort_on_fail: true,
            continue_on_error: false,
            request_timeout_ms: 5000,
            variables: BTreeMap::from([
                ("host".into(), "api.test".into()),
                ("api_token".into(), "s3cr3t".into()),
                ("unused".into(), "x".into()),
            ]),
        };
        let mut config = config;
        config.request.headers.push(KeyValue::new("X-Key", "{{api_token}}"));
        let script = export_k6(&config);
        assert!(script.contains(r#""host": __ENV.HOST || "api.test","#), "{script}");
        assert!(script.contains(r#""api_token": __ENV.API_TOKEN || ''"#), "{script}");
        assert!(!script.contains("s3cr3t"), "un secreto no debe quedar en el script");
        assert!(!script.contains("unused"), "solo las variables que usa la prueba");
        assert!(script.contains("Falta el secreto API_TOKEN"), "{script}");
        assert!(script.contains("{ duration: '5s', target: 10 }"), "{script}");
        assert!(script.contains(r#""http_req_duration":[{"abortOnFail":true,"delayAbortEval":"5s","threshold":"p(95)<500"}]"#), "{script}");
        assert!(script.contains(r#"vars["jwt"] = res.json("token")"#), "{script}");
        assert!(script.contains(r#""Authorization": `Bearer ${vars["jwt"]}`"#), "{script}");
        assert!(script.contains("r.status === 200"), "{script}");
        assert!(script.contains(r#"http.request("GET""#), "{script}");
        assert!(script.contains("timeout: '5000ms' })"), "{script}");
        assert!(script.contains("exec.test.abort("), "{script}");
    }

    #[test]
    fn ci_pipelines_embed_the_script_unchanged_for_the_shell() {
        let config = StressConfig {
            request: ApiRequest { method: "POST".into(), url: "https://{{host}}/a".into(), ..Default::default() },
            inherited_auth: vec![],
            setup: None,
            profile: StressProfile::Smoke,
            vus: 2,
            duration_secs: 10,
            ramp_up_secs: 1,
            thresholds: vec![],
            abort_on_fail: false,
            continue_on_error: true,
            request_timeout_ms: 0,
            variables: BTreeMap::from([("x".into(), "${{ secrets.X }}".into())]),
        };
        for (platform, path) in [(CiPlatform::Github, "jobs.load-test.steps.0.run"), (CiPlatform::Azure, "steps.0.script")] {
            let yaml = export_ci(&config, platform);
            assert!(!yaml.contains("${{"), "{yaml}");
            let doc: serde_yaml::Value = serde_yaml::from_str(&yaml).expect("YAML válido");
            let run = path.split('.').fold(&doc, |v, k| k.parse::<usize>().map_or(&v[k], |i| &v[i])).as_str().expect(path);
            let expected = format!("docker run --rm -i grafana/k6 run - <<'KRONOREQ_K6'\n{}KRONOREQ_K6\n", export_k6(&config).replace("${{", "${\\{"));
            assert_eq!(run, expected);
        }
    }
}
