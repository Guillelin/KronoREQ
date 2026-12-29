//! Firmas de autenticación que se calculan sobre la request final: Digest, AWS Signature v4 y JWT (HMAC).
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use hmac::{Hmac, KeyInit, Mac};
use md5::Md5;
use sha2::{Digest as _, Sha256, Sha384, Sha512};
use url::Url;

use crate::domain::errors::{KronoError, KronoResult};

fn hex(bytes: impl AsRef<[u8]>) -> String {
    bytes.as_ref().iter().map(|b| format!("{b:02x}")).collect()
}

// ───────────── Digest (RFC 7616 / 2617) ─────────────

/// Parámetros de `WWW-Authenticate: Digest …` (claves en minúscula).
pub fn parse_digest_challenge(header: &str) -> Option<Vec<(String, String)>> {
    let rest = header.trim().strip_prefix("Digest").or_else(|| header.trim().strip_prefix("digest"))?;
    let mut params = Vec::new();
    let mut chars = rest.trim().chars().peekable();
    loop {
        while matches!(chars.peek(), Some(c) if *c == ',' || c.is_whitespace()) {
            chars.next();
        }
        let key: String = chars.by_ref().take_while(|c| *c != '=').collect();
        if key.is_empty() {
            break;
        }
        let value = if chars.peek() == Some(&'"') {
            chars.next();
            let mut v = String::new();
            while let Some(c) = chars.next() {
                match c {
                    '\\' => v.extend(chars.next()),
                    '"' => break,
                    c => v.push(c),
                }
            }
            v
        } else {
            chars.by_ref().take_while(|c| *c != ',').collect::<String>().trim().to_string()
        };
        params.push((key.trim().to_ascii_lowercase(), value));
    }
    Some(params)
}

pub fn digest_authorization(challenge: &[(String, String)], method: &str, uri: &str, username: &str, password: &str, cnonce: &str) -> KronoResult<String> {
    let get = |k: &str| challenge.iter().find(|(key, _)| key == k).map(|(_, v)| v.as_str());
    let realm = get("realm").unwrap_or("");
    let nonce = get("nonce").ok_or_else(|| KronoError::Auth("el desafío Digest no trae nonce".into()))?;
    let algorithm = get("algorithm").unwrap_or("MD5");
    let hash = |s: String| -> KronoResult<String> {
        match algorithm.trim_end_matches("-sess").to_ascii_uppercase().as_str() {
            "MD5" => Ok(hex(Md5::digest(s.as_bytes()))),
            "SHA-256" => Ok(hex(Sha256::digest(s.as_bytes()))),
            other => Err(KronoError::Auth(format!("algoritmo Digest no soportado: {other}"))),
        }
    };
    let qop = get("qop").map(|q| q.split(',').map(str::trim).any(|q| q == "auth"));
    let nc = "00000001";
    let mut ha1 = hash(format!("{username}:{realm}:{password}"))?;
    if algorithm.to_ascii_lowercase().ends_with("-sess") {
        ha1 = hash(format!("{ha1}:{nonce}:{cnonce}"))?;
    }
    let ha2 = hash(format!("{method}:{uri}"))?;
    let response = match qop {
        Some(true) => hash(format!("{ha1}:{nonce}:{nc}:{cnonce}:auth:{ha2}"))?,
        Some(false) => return Err(KronoError::Auth("el servidor solo acepta Digest con qop=auth-int, que no está soportado".into())),
        None => hash(format!("{ha1}:{nonce}:{ha2}"))?,
    };
    let mut header = format!(r#"Digest username="{username}", realm="{realm}", nonce="{nonce}", uri="{uri}", algorithm={algorithm}, response="{response}""#);
    if qop.is_some() {
        header.push_str(&format!(r#", qop=auth, nc={nc}, cnonce="{cnonce}""#));
    }
    if let Some(opaque) = get("opaque") {
        header.push_str(&format!(r#", opaque="{opaque}""#));
    }
    Ok(header)
}

// ───────────── AWS Signature v4 ─────────────

pub struct AwsCredentials<'a> {
    pub access_key: &'a str,
    pub secret_key: &'a str,
    pub region: &'a str,
    pub service: &'a str,
}

fn hmac256(key: &[u8], data: &str) -> Vec<u8> {
    let mut mac = Hmac::<Sha256>::new_from_slice(key).expect("HMAC acepta cualquier largo de clave");
    mac.update(data.as_bytes());
    mac.finalize().into_bytes().to_vec()
}

/// Codificación de SigV4: todo menos A-Z a-z 0-9 - _ . ~ va como %XX en mayúsculas.
fn aws_encode(s: &str, keep_slash: bool) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            b'/' if keep_slash => "/".into(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// Devuelve el header Authorization. `headers` son los que se firman (nombre, valor); debe incluir host y x-amz-date.
pub fn aws_sigv4_authorization(method: &str, url: &Url, headers: &[(String, String)], payload_hash: &str, amz_date: &str, creds: &AwsCredentials) -> String {
    let date = &amz_date[..8];
    // Fuera de S3 la ruta se codifica de nuevo (doble codificación); S3 la usa tal cual.
    let path = if url.path().is_empty() { "/" } else { url.path() };
    let canonical_uri = if creds.service == "s3" { path.to_string() } else { aws_encode(path, true) };
    let mut query: Vec<(String, String)> = url.query_pairs().map(|(k, v)| (aws_encode(&k, false), aws_encode(&v, false))).collect();
    query.sort();
    let canonical_query = query.iter().map(|(k, v)| format!("{k}={v}")).collect::<Vec<_>>().join("&");
    let mut signed: Vec<(String, String)> = headers.iter().map(|(k, v)| (k.to_ascii_lowercase(), v.split_whitespace().collect::<Vec<_>>().join(" "))).collect();
    signed.sort();
    let canonical_headers: String = signed.iter().map(|(k, v)| format!("{k}:{v}\n")).collect();
    let signed_headers = signed.iter().map(|(k, _)| k.as_str()).collect::<Vec<_>>().join(";");
    let canonical = format!("{method}\n{canonical_uri}\n{canonical_query}\n{canonical_headers}\n{signed_headers}\n{payload_hash}");
    let scope = format!("{date}/{}/{}/aws4_request", creds.region, creds.service);
    let to_sign = format!("AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n{}", hex(Sha256::digest(canonical.as_bytes())));
    let key = [date, creds.region, creds.service, "aws4_request"]
        .iter()
        .fold(format!("AWS4{}", creds.secret_key).into_bytes(), |key, part| hmac256(&key, part));
    let signature = hex(hmac256(&key, &to_sign));
    format!("AWS4-HMAC-SHA256 Credential={}/{scope}, SignedHeaders={signed_headers}, Signature={signature}", creds.access_key)
}

pub fn sha256_hex(data: &[u8]) -> String {
    hex(Sha256::digest(data))
}

// ───────────── JWT firmado con HMAC ─────────────

/// Firma `payload` (JSON) con HS256/HS384/HS512.
pub fn sign_jwt(algorithm: &str, secret: &str, payload: &str) -> KronoResult<String> {
    let claims: serde_json::Value = serde_json::from_str(payload).map_err(|e| KronoError::Parse(format!("el payload del JWT no es JSON válido ({e})")))?;
    let alg = algorithm.to_ascii_uppercase();
    let header = serde_json::json!({ "alg": alg, "typ": "JWT" });
    let input = format!("{}.{}", URL_SAFE_NO_PAD.encode(header.to_string()), URL_SAFE_NO_PAD.encode(claims.to_string()));
    macro_rules! sign {
        ($h:ty) => {{
            let mut mac = Hmac::<$h>::new_from_slice(secret.as_bytes()).expect("HMAC acepta cualquier largo de clave");
            mac.update(input.as_bytes());
            mac.finalize().into_bytes().to_vec()
        }};
    }
    let signature = match alg.as_str() {
        "HS256" => sign!(Sha256),
        "HS384" => sign!(Sha384),
        "HS512" => sign!(Sha512),
        other => return Err(KronoError::Auth(format!("algoritmo JWT no soportado: {other} (usa HS256, HS384 o HS512)"))),
    };
    Ok(format!("{input}.{}", URL_SAFE_NO_PAD.encode(signature)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn digest_matches_rfc_2617_example() {
        let challenge = parse_digest_challenge(r#"Digest realm="testrealm@host.com", qop="auth,auth-int", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", opaque="5ccc069c403ebaf9f0171e9517f40e41""#).unwrap();
        let header = digest_authorization(&challenge, "GET", "/dir/index.html", "Mufasa", "Circle Of Life", "0a4f113b").unwrap();
        assert!(header.contains(r#"response="6629fae49393a05397450978507c4ef1""#), "{header}");
        assert!(header.contains(r#"opaque="5ccc069c403ebaf9f0171e9517f40e41""#));
    }

    #[test]
    fn sigv4_matches_aws_get_vanilla_vector() {
        let url = Url::parse("https://example.amazonaws.com/").unwrap();
        let headers = vec![("Host".to_string(), "example.amazonaws.com".to_string()), ("X-Amz-Date".to_string(), "20150830T123600Z".to_string())];
        let creds = AwsCredentials { access_key: "AKIDEXAMPLE", secret_key: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY", region: "us-east-1", service: "service" };
        let auth = aws_sigv4_authorization("GET", &url, &headers, &sha256_hex(b""), "20150830T123600Z", &creds);
        assert_eq!(
            auth,
            "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31"
        );
    }

    #[test]
    fn jwt_hs256_matches_an_independent_hmac() {
        // Calculado aparte con Python (hmac + base64url) para el mismo header y payload.
        assert_eq!(sign_jwt("HS256", "k", r#"{"a":1}"#).unwrap(), "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJhIjoxfQ.HYfzqBpLbCOo950TeHdytWxg8UHtAmEQCW7ITVky6Gc");
        assert!(sign_jwt("RS256", "x", "{}").is_err());
        assert!(sign_jwt("HS256", "x", "no json").is_err());
    }
}
