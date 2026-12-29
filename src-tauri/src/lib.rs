mod application;
mod commands;
mod domain;
mod infrastructure;

use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};

use tauri::Manager;

use application::check_update::UpdateInfo;
use application::execute_request::RequestPipeline;
use domain::entities::request::Protocol;
use domain::ports::load_runner::LoadRunner;
use domain::ports::protocol_executor::ProtocolExecutor;
use domain::ports::storage_repo::StorageRepository;
use domain::ports::sync_repo::SyncRepository;
use infrastructure::http_client::HttpClient;
use infrastructure::protocols::websocket::WebSocketHub;
use infrastructure::protocols::{graphql_executor::GraphqlExecutor, grpc_executor::GrpcExecutor, rest_executor::RestExecutor, soap_executor::SoapExecutor};
use infrastructure::cloud::CloudSync;
use infrastructure::storage::sqlite_repo::SqliteRepository;
use infrastructure::stress::tokio_runner::TokioLoadRunner;

/// Dependencias compartidas por los comandos (raíz de composición).
pub struct AppState {
    pub http: Arc<HttpClient>,
    pub pipeline: Arc<RequestPipeline>,
    pub storage: Arc<dyn StorageRepository>,
    pub sync: Arc<dyn SyncRepository>,
    pub runner: Arc<dyn LoadRunner>,
    pub stress_cancel: Mutex<Option<Arc<AtomicBool>>>,
    pub update: Mutex<Option<UpdateInfo>>,
    pub websockets: WebSocketHub,
}

fn build_state(storage: Arc<dyn StorageRepository>) -> AppState {
    let http = Arc::new(HttpClient::new());
    let executors: HashMap<Protocol, Arc<dyn ProtocolExecutor>> = HashMap::from([
        (Protocol::Rest, Arc::new(RestExecutor { http: http.clone() }) as Arc<dyn ProtocolExecutor>),
        (Protocol::Graphql, Arc::new(GraphqlExecutor { http: http.clone() })),
        (Protocol::Soap, Arc::new(SoapExecutor { http: http.clone() })),
        (Protocol::Grpc, Arc::new(GrpcExecutor)),
    ]);
    AppState {
        pipeline: Arc::new(RequestPipeline::new(executors, http.clone())),
        sync: Arc::new(CloudSync::new(http.clone())),
        runner: Arc::new(TokioLoadRunner),
        storage,
        http,
        stress_cancel: Mutex::new(None),
        update: Mutex::new(None),
        websockets: WebSocketHub::default(),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let storage = SqliteRepository::open(&data_dir.join("kronoreq.db"))?;
            app.manage(build_state(Arc::new(storage)));
            tauri::async_runtime::spawn(infrastructure::updater::watch(app.handle().clone()));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::request_cmd::execute_request,
            commands::soap_cmd::load_wsdl,
            commands::soap_cmd::build_soap_envelope,
            commands::flow_cmd::run_flow,
            commands::live_cmd::ws_connect,
            commands::live_cmd::ws_send,
            commands::live_cmd::ws_close,
            commands::stress_cmd::start_stress_test,
            commands::stress_cmd::stop_stress_test,
            commands::stress_cmd::preview_stages,
            commands::stress_cmd::export_k6_script,
            commands::stress_cmd::export_ci_pipeline,
            commands::storage_cmd::list_documents,
            commands::storage_cmd::save_document,
            commands::storage_cmd::delete_document,
            commands::storage_cmd::export_workspace,
            commands::storage_cmd::import_workspace,
            commands::storage_cmd::write_text_file,
            commands::storage_cmd::read_data_file,
            commands::storage_cmd::read_text_file,
            commands::auth_cmd::decode_jwt,
            commands::auth_cmd::cloud_providers,
            commands::auth_cmd::cloud_sign_in,
            commands::auth_cmd::cloud_cancel_sign_in,
            commands::auth_cmd::cloud_sign_out,
            commands::auth_cmd::cloud_status,
            commands::auth_cmd::cloud_push,
            commands::auth_cmd::cloud_pull,
            commands::update_cmd::get_update_status,
            commands::update_cmd::check_for_updates,
            commands::update_cmd::system_locale,
        ])
        .run(tauri::generate_context!())
        .expect("no se pudo iniciar KronoREQ");
}
