use super::execute_request::RequestPipeline;
use super::interpolate_vars::Variables;
use crate::domain::entities::flow::{Flow, FlowStepResult};

/// Ejecuta los pasos en orden; las variables extraídas en un paso alimentan a los siguientes.
pub async fn run_flow(
    pipeline: &RequestPipeline,
    flow: &Flow,
    mut vars: Variables,
    on_step: impl Fn(&FlowStepResult),
) -> Vec<FlowStepResult> {
    let mut results = Vec::with_capacity(flow.steps.len());
    for (index, step) in flow.steps.iter().enumerate() {
        if index > 0 && flow.delay_ms > 0 {
            tokio::time::sleep(std::time::Duration::from_millis(flow.delay_ms)).await;
        }
        let outcome = pipeline.run(&step.request, &step.inherited_auth, &vars).await;
        let result = match outcome {
            Ok(response) => {
                vars.extend(response.extracted.clone());
                FlowStepResult {
                    step_id: step.id.clone(),
                    index,
                    passed: response.passed(),
                    response: Some(response),
                    error: None,
                    variables: vars.clone(),
                }
            }
            Err(error) => FlowStepResult {
                step_id: step.id.clone(),
                index,
                passed: false,
                response: None,
                error: Some((&error).into()),
                variables: vars.clone(),
            },
        };
        on_step(&result);
        let stop = !result.passed && flow.stop_on_failure;
        results.push(result);
        if stop {
            break;
        }
    }
    results
}

#[cfg(test)]
pub(crate) mod tests {
    use std::collections::HashMap;
    use std::sync::Arc;

    use async_trait::async_trait;

    use super::*;
    use crate::domain::entities::auth::Auth;
    use crate::domain::entities::flow::FlowStep;
    use crate::domain::entities::request::{ApiRequest, Extractor, Protocol};
    use crate::domain::entities::response::ApiResponse;
    use crate::domain::errors::KronoResult;
    use crate::domain::ports::protocol_executor::{ProtocolExecutor, TokenFetcher};

    /// Devuelve un token en `/login` y hace eco de la URL y del header Authorization en el resto.
    pub struct EchoExecutor;

    #[async_trait]
    impl ProtocolExecutor for EchoExecutor {
        async fn execute(&self, request: &ApiRequest) -> KronoResult<ApiResponse> {
            let auth = request.headers.iter().find(|h| h.key == "Authorization").map(|h| h.value.clone());
            let body = if request.url.ends_with("/login") {
                r#"{"token":"abc"}"#.to_string()
            } else {
                serde_json::json!({ "url": request.url, "auth": auth }).to_string()
            };
            Ok(ApiResponse { status: 200, body, ..Default::default() })
        }
    }

    pub struct NoTokens;

    #[async_trait]
    impl TokenFetcher for NoTokens {
        async fn client_credentials(&self, _: &str, _: &str, _: &str, _: &str) -> KronoResult<String> {
            Ok("oauth".into())
        }
    }

    pub fn echo_pipeline() -> RequestPipeline {
        let executor: Arc<dyn ProtocolExecutor> = Arc::new(EchoExecutor);
        RequestPipeline::new(HashMap::from([(Protocol::Rest, executor)]), Arc::new(NoTokens))
    }

    #[tokio::test]
    async fn chains_extracted_variables_into_next_step() {
        let login = ApiRequest {
            url: "https://{{host}}/login".into(),
            extractors: vec![Extractor { variable: "jwt_token".into(), path: "$.token".into(), ..Default::default() }],
            ..Default::default()
        };
        let profile = ApiRequest { url: "https://{{host}}/me".into(), ..Default::default() };
        let flow = Flow {
            steps: vec![
                FlowStep { id: "1".into(), request: login, inherited_auth: vec![] },
                FlowStep {
                    id: "2".into(),
                    request: profile,
                    inherited_auth: vec![Auth::Bearer { token: "{{jwt_token}}".into() }],
                },
            ],
            stop_on_failure: true,
            ..Default::default()
        };
        let vars = Variables::from([("host".into(), "api.test".into())]);
        let results = run_flow(&echo_pipeline(), &flow, vars, |_| {}).await;

        assert_eq!(results.len(), 2);
        let body = &results[1].response.as_ref().unwrap().body;
        assert!(body.contains("Bearer abc"), "{body}");
        assert_eq!(results[1].variables.get("jwt_token").map(String::as_str), Some("abc"));
    }

    #[tokio::test]
    async fn stops_on_failure_when_asked() {
        let broken = ApiRequest { url: "{{missing}}".into(), ..Default::default() };
        let ok = ApiRequest { url: "https://x/ok".into(), ..Default::default() };
        let flow = Flow {
            steps: vec![
                FlowStep { id: "1".into(), request: broken, inherited_auth: vec![] },
                FlowStep { id: "2".into(), request: ok, inherited_auth: vec![] },
            ],
            stop_on_failure: true,
            ..Default::default()
        };
        let results = run_flow(&echo_pipeline(), &flow, Variables::new(), |_| {}).await;
        assert_eq!(results.len(), 1);
        let error = results[0].error.as_ref().unwrap();
        assert_eq!((error.kind.as_str(), error.detail.as_str()), ("missingVariable", "missing"));
    }
}
