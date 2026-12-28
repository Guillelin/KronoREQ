use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::DateTime;
use serde::Serialize;
use serde_json::Value;

use crate::domain::errors::{KronoError, KronoResult};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JwtInfo {
    pub header: Value,
    pub payload: Value,
    pub issued_at: Option<String>,
    pub expires_at: Option<String>,
    /// Unix seconds de `exp`, para que la UI haga la cuenta regresiva en vivo.
    pub exp: Option<i64>,
    pub seconds_remaining: Option<i64>,
    pub expired: bool,
}

/// Decodifica localmente (sin verificar firma: solo inspección, nada sale del equipo).
pub fn decode_jwt(token: &str, now_unix: i64) -> KronoResult<JwtInfo> {
    let token = token.trim().trim_start_matches("Bearer ").trim();
    let parts: Vec<&str> = token.split('.').collect();
    if parts.len() != 3 {
        return Err(KronoError::Parse(format!(
            "Un JWT tiene 3 partes separadas por puntos (header.payload.firma); este tiene {}",
            parts.len()
        )));
    }
    let header = decode_part(parts[0], "header")?;
    let payload = decode_part(parts[1], "payload")?;
    let exp = payload.get("exp").and_then(Value::as_i64);
    let iat = payload.get("iat").and_then(Value::as_i64);
    Ok(JwtInfo {
        header,
        issued_at: iat.and_then(to_iso),
        expires_at: exp.and_then(to_iso),
        exp,
        seconds_remaining: exp.map(|e| e - now_unix),
        expired: exp.is_some_and(|e| e <= now_unix),
        payload,
    })
}

fn decode_part(part: &str, name: &str) -> KronoResult<Value> {
    let bytes = URL_SAFE_NO_PAD
        .decode(part.trim_end_matches('='))
        .map_err(|_| KronoError::Parse(format!("El {name} del JWT no es Base64URL válido")))?;
    serde_json::from_slice(&bytes).map_err(|_| KronoError::Parse(format!("El {name} del JWT no es JSON")))
}

fn to_iso(unix: i64) -> Option<String> {
    DateTime::from_timestamp(unix, 0).map(|d| d.to_rfc3339())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn token(payload: &str) -> String {
        let enc = |s: &str| URL_SAFE_NO_PAD.encode(s);
        format!("{}.{}.firma", enc(r#"{"alg":"HS256","typ":"JWT"}"#), enc(payload))
    }

    #[test]
    fn decodes_and_computes_expiry() {
        let info = decode_jwt(&format!("Bearer {}", token(r#"{"sub":"1","exp":1000}"#)), 400).unwrap();
        assert_eq!(info.header["alg"], "HS256");
        assert_eq!(info.payload["sub"], "1");
        assert_eq!(info.seconds_remaining, Some(600));
        assert!(!info.expired);
        assert!(decode_jwt(&token(r#"{"exp":1000}"#), 1000).unwrap().expired);
    }

    #[test]
    fn rejects_malformed_tokens() {
        assert!(decode_jwt("abc.def", 0).is_err());
        assert!(decode_jwt("@@@.@@@.x", 0).is_err());
    }
}
