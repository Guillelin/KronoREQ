use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum ApiKeyLocation {
    #[default]
    Header,
    Query,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Auth {
    /// Hereda de la carpeta o colección padre.
    #[default]
    Inherit,
    None,
    Bearer { token: String },
    ApiKey { key: String, value: String, location: ApiKeyLocation },
    Basic { username: String, password: String },
    #[serde(rename = "oauth2")]
    OAuth2 { token_url: String, client_id: String, client_secret: String, scope: String },
    WsSecurity { username: String, password: String },
    /// Se calcula con el desafío del servidor (una request previa sin credenciales).
    Digest { username: String, password: String },
    /// AWS Signature v4: firma método, URL, headers y cuerpo.
    #[serde(rename = "awsSigV4")]
    AwsSigV4 { access_key: String, secret_key: String, session_token: String, region: String, service: String },
    /// Genera y firma un JWT (HS256/384/512) con el payload dado y lo envía como Bearer.
    Jwt { algorithm: String, secret: String, payload: String },
}

/// Resuelve la herencia: la propia auth gana; si es `Inherit`, sube por los
/// ancestros (`ancestors` va del más cercano a la colección raíz).
pub fn resolve_auth(own: &Auth, ancestors: &[Auth]) -> Auth {
    std::iter::once(own)
        .chain(ancestors)
        .find(|auth| **auth != Auth::Inherit)
        .cloned()
        .unwrap_or(Auth::None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inherits_from_closest_explicit_ancestor() {
        let folder = Auth::Bearer { token: "folder".into() };
        let collection = Auth::Bearer { token: "collection".into() };
        assert_eq!(resolve_auth(&Auth::Inherit, &[Auth::Inherit, folder.clone(), collection]), folder);
        assert_eq!(resolve_auth(&Auth::None, &[folder]), Auth::None);
        assert_eq!(resolve_auth(&Auth::Inherit, &[]), Auth::None);
    }

    #[test]
    fn serializes_with_ui_tags() {
        let json = serde_json::to_value(Auth::OAuth2 {
            token_url: "u".into(),
            client_id: "c".into(),
            client_secret: "s".into(),
            scope: String::new(),
        })
        .unwrap();
        assert_eq!(json["type"], "oauth2");
        assert_eq!(json["tokenUrl"], "u");
    }
}
