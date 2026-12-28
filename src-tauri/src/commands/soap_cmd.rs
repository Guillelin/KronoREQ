use std::collections::BTreeMap;

use tauri::State;

use crate::domain::entities::request::SoapVersion;
use crate::domain::errors::{KronoError, KronoResult};
use crate::infrastructure::protocols::wsdl_parser::{build_envelope, parse_wsdl, WsdlInfo, WsdlOperation};
use crate::AppState;

/// `source` puede ser una URL http(s), el XML pegado o la ruta de un archivo .wsdl.
#[tauri::command]
pub async fn load_wsdl(state: State<'_, AppState>, source: String) -> KronoResult<WsdlInfo> {
    let source = source.trim();
    let xml = if source.starts_with("http://") || source.starts_with("https://") {
        state.http.get_text(source).await?
    } else if source.starts_with('<') {
        source.to_string()
    } else {
        std::fs::read_to_string(source).map_err(|e| KronoError::Storage(format!("no se pudo leer {source}: {e}")))?
    };
    parse_wsdl(&xml)
}

#[tauri::command]
pub fn build_soap_envelope(operation: WsdlOperation, version: SoapVersion, values: BTreeMap<String, String>) -> String {
    build_envelope(&operation, version, &values)
}
