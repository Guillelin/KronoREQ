use std::collections::BTreeMap;

use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::Value;

use crate::domain::errors::{KronoError, KronoResult};

pub type Variables = BTreeMap<String, String>;

/// Reemplaza cada `{{nombre}}` por su valor. Una variable inexistente es un error
/// explícito: enviar `{{token}}` literal al servidor confunde más de lo que ayuda.
pub fn interpolate(text: &str, vars: &Variables) -> KronoResult<String> {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find("{{") {
        out.push_str(&rest[..start]);
        let after = &rest[start + 2..];
        let Some(end) = after.find("}}") else {
            out.push_str(&rest[start..]);
            return Ok(out);
        };
        let name = after[..end].trim();
        let value = vars.get(name).ok_or_else(|| KronoError::MissingVariable(name.to_string()))?;
        out.push_str(value);
        rest = &after[end + 2..];
    }
    out.push_str(rest);
    Ok(out)
}

/// Interpola todos los textos de cualquier estructura serializable (request, auth…),
/// así un campo nuevo queda cubierto sin tocar este motor.
pub fn interpolate_all<T: Serialize + DeserializeOwned>(item: &T, vars: &Variables) -> KronoResult<T> {
    let mut value = serde_json::to_value(item)?;
    interpolate_value(&mut value, vars)?;
    Ok(serde_json::from_value(value)?)
}

fn interpolate_value(value: &mut Value, vars: &Variables) -> KronoResult<()> {
    match value {
        Value::String(text) if text.contains("{{") => *text = interpolate(text, vars)?,
        Value::Array(items) => items.iter_mut().try_for_each(|v| interpolate_value(v, vars))?,
        Value::Object(map) => map.values_mut().try_for_each(|v| interpolate_value(v, vars))?,
        _ => {}
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::entities::request::ApiRequest;

    fn vars() -> Variables {
        Variables::from([("host".into(), "api.test".into()), ("id".into(), "42".into())])
    }

    #[test]
    fn replaces_variables_with_spaces_and_keeps_text() {
        assert_eq!(interpolate("https://{{host}}/u/{{ id }}?x=1", &vars()).unwrap(), "https://api.test/u/42?x=1");
        assert_eq!(interpolate("sin cierre {{host", &vars()).unwrap(), "sin cierre {{host");
    }

    #[test]
    fn missing_variable_is_an_error() {
        assert!(matches!(interpolate("{{nope}}", &vars()), Err(KronoError::MissingVariable(n)) if n == "nope"));
    }

    #[test]
    fn interpolates_nested_request_fields() {
        let req = ApiRequest { url: "https://{{host}}".into(), ..Default::default() };
        assert_eq!(interpolate_all(&req, &vars()).unwrap().url, "https://api.test");
    }
}
