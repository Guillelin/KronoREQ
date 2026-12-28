use std::collections::BTreeMap;

use quick_xml::events::{BytesStart, Event};
use quick_xml::Reader;
use serde_json::Value;

use crate::domain::entities::request::{Extractor, ExtractorSource};
use crate::domain::entities::response::ApiResponse;
use crate::domain::errors::{KronoError, KronoResult};

/// Extrae todas las variables definidas; las que no se encuentran se omiten.
pub fn extract_all(extractors: &[Extractor], response: &ApiResponse) -> BTreeMap<String, String> {
    extractors
        .iter()
        .filter(|e| !e.variable.trim().is_empty())
        .filter_map(|e| extract(e, response).map(|v| (e.variable.trim().to_string(), v)))
        .collect()
}

pub fn extract(extractor: &Extractor, response: &ApiResponse) -> Option<String> {
    match extractor.source {
        ExtractorSource::Header => response.header(&extractor.path).map(str::to_string),
        ExtractorSource::JsonPath => json_field(&response.body, &extractor.path),
        ExtractorSource::XPath => xml_field(&response.body, &extractor.path),
    }
}

/// Elige JSONPath (`$...`) o XPath según el prefijo. Lo usan las aserciones.
pub fn extract_from_body(path: &str, body: &str) -> Option<String> {
    if path.trim_start().starts_with('$') {
        json_field(body, path)
    } else {
        xml_field(body, path)
    }
}

fn json_field(body: &str, path: &str) -> Option<String> {
    let root: Value = serde_json::from_str(body).ok()?;
    match json_path(&root, path)? {
        Value::Null => None,
        Value::String(s) => Some(s.clone()),
        other => Some(other.to_string()),
    }
}

fn xml_field(body: &str, path: &str) -> Option<String> {
    xpath(&parse_xml(body).ok()?, path)
}

/// Subconjunto de JSONPath: `$.a.b[0].c`, `$[1].x`.
pub fn json_path<'a>(root: &'a Value, path: &str) -> Option<&'a Value> {
    let mut current = root;
    for segment in path.trim().trim_start_matches('$').split('.').filter(|s| !s.is_empty()) {
        let (key, indexes) = match segment.split_once('[') {
            Some((key, rest)) => (key, Some(rest)),
            None => (segment, None),
        };
        if !key.is_empty() {
            current = current.get(key)?;
        }
        for index in indexes.into_iter().flat_map(|rest| rest.split('[')) {
            current = current.get(index.trim_end_matches(']').parse::<usize>().ok()?)?;
        }
    }
    Some(current)
}

/// Árbol XML mínimo con nombres locales (sin prefijo), reutilizado por WSDL y SOAP Fault.
#[derive(Debug, Default, Clone)]
pub struct XmlNode {
    pub name: String,
    pub prefix: String,
    /// Atributos con su nombre completo (`xmlns:tns`, `soapAction`…).
    pub attrs: Vec<(String, String)>,
    pub children: Vec<XmlNode>,
    pub text: String,
}

impl XmlNode {
    /// Busca un atributo por nombre local, ignorando declaraciones `xmlns`.
    pub fn attr(&self, local: &str) -> Option<&str> {
        self.attrs
            .iter()
            .find(|(k, _)| !k.starts_with("xmlns") && local_name(k) == local)
            .map(|(_, v)| v.as_str())
    }

    pub fn raw_attr(&self, key: &str) -> Option<&str> {
        self.attrs.iter().find(|(k, _)| k == key).map(|(_, v)| v.as_str())
    }

    pub fn children_named<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a XmlNode> + 'a {
        self.children.iter().filter(move |c| c.name == name)
    }

    pub fn child(&self, name: &str) -> Option<&XmlNode> {
        self.children.iter().find(|c| c.name == name)
    }

    /// Primer descendiente (incluido él mismo) con ese nombre local.
    pub fn find(&self, name: &str) -> Option<&XmlNode> {
        if self.name == name {
            return Some(self);
        }
        self.children.iter().find_map(|c| c.find(name))
    }

    pub fn find_all<'a>(&'a self, name: &str, out: &mut Vec<&'a XmlNode>) {
        if self.name == name {
            out.push(self);
        }
        self.children.iter().for_each(|c| c.find_all(name, out));
    }

    /// Texto propio más el de todos los descendientes.
    pub fn deep_text(&self) -> String {
        let mut parts = vec![self.text.clone()];
        parts.extend(self.children.iter().map(XmlNode::deep_text));
        parts.into_iter().filter(|p| !p.is_empty()).collect::<Vec<_>>().join(" ")
    }
}

pub fn local_name(qualified: &str) -> &str {
    qualified.rsplit(':').next().unwrap_or(qualified)
}

pub fn parse_xml(xml: &str) -> KronoResult<XmlNode> {
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(true);
    let mut stack = vec![XmlNode::default()];
    let err = |e: &dyn std::fmt::Display| KronoError::Parse(format!("XML inválido: {e}"));
    loop {
        match reader.read_event().map_err(|e| err(&e))? {
            Event::Start(tag) => stack.push(node_from(&tag)?),
            Event::Empty(tag) => {
                let node = node_from(&tag)?;
                stack.last_mut().expect("raíz sintética").children.push(node);
            }
            Event::End(_) => {
                let node = stack.pop().expect("quick-xml valida el cierre");
                stack.last_mut().ok_or_else(|| err(&"cierre inesperado"))?.children.push(node);
            }
            Event::Text(text) => {
                let text = text.unescape().map_err(|e| err(&e))?;
                stack.last_mut().expect("raíz sintética").text.push_str(&text);
            }
            Event::CData(data) => {
                stack.last_mut().expect("raíz sintética").text.push_str(&String::from_utf8_lossy(&data));
            }
            Event::Eof => break,
            _ => {}
        }
    }
    if stack.len() != 1 {
        return Err(err(&"hay etiquetas sin cerrar"));
    }
    stack.pop().and_then(|root| root.children.into_iter().next()).ok_or_else(|| err(&"documento vacío"))
}

fn node_from(tag: &BytesStart) -> KronoResult<XmlNode> {
    let qualified = String::from_utf8_lossy(tag.name().as_ref()).to_string();
    let (prefix, name) = match qualified.split_once(':') {
        Some((p, n)) => (p.to_string(), n.to_string()),
        None => (String::new(), qualified),
    };
    let attrs = tag
        .attributes()
        .flatten()
        .map(|a| {
            let key = String::from_utf8_lossy(a.key.as_ref()).to_string();
            let value = a.unescape_value().map(|v| v.to_string()).unwrap_or_default();
            (key, value)
        })
        .collect();
    Ok(XmlNode { name, prefix, attrs, ..Default::default() })
}

/// Subconjunto de XPath: `//nombre`, `//a/b`, `/Envelope/Body/x`, y `/@atributo` final.
/// Los prefijos (`soap:`) se ignoran: se compara por nombre local.
pub fn xpath(root: &XmlNode, path: &str) -> Option<String> {
    let path = path.trim().trim_end_matches("/text()");
    let (node_path, attr) = match path.rsplit_once("/@") {
        Some((p, a)) => (p, Some(a)),
        None => (path, None),
    };
    let node = if let Some(rest) = node_path.strip_prefix("//") {
        let mut parts = rest.split('/');
        let first = root.find(local_name(parts.next()?))?;
        walk(first, parts)?
    } else {
        let mut parts = node_path.trim_start_matches('/').split('/');
        if local_name(parts.next()?) != root.name {
            return None;
        }
        walk(root, parts)?
    };
    match attr {
        Some(a) => node.attr(local_name(a)).map(str::to_string),
        None => Some(node.text.clone()),
    }
}

fn walk<'a, 'p>(start: &'a XmlNode, parts: impl Iterator<Item = &'p str>) -> Option<&'a XmlNode> {
    parts.filter(|p| !p.is_empty()).try_fold(start, |node, part| node.child(local_name(part)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn json_path_supports_keys_and_indexes() {
        let v: Value = serde_json::from_str(r#"{"data":{"items":[{"id":7},{"id":8}]},"list":[[1,2]]}"#).unwrap();
        assert_eq!(json_path(&v, "$.data.items[1].id"), Some(&Value::from(8)));
        assert_eq!(json_path(&v, "$.list[0][1]"), Some(&Value::from(2)));
        assert_eq!(json_path(&v, "$.missing"), None);
    }

    #[test]
    fn xpath_handles_prefixes_descendants_and_attributes() {
        let xml = r#"<soap:Envelope xmlns:soap="x"><soap:Body><r:Login xmlns:r="y"><r:Token kind="jwt">abc&amp;1</r:Token></r:Login></soap:Body></soap:Envelope>"#;
        let root = parse_xml(xml).unwrap();
        assert_eq!(xpath(&root, "//Token").as_deref(), Some("abc&1"));
        assert_eq!(xpath(&root, "/soap:Envelope/soap:Body/Login/Token").as_deref(), Some("abc&1"));
        assert_eq!(xpath(&root, "//Login/Token/@kind").as_deref(), Some("jwt"));
        assert_eq!(xpath(&root, "/Otro/Body"), None);
    }

    #[test]
    fn extracts_from_response_sources() {
        let response = ApiResponse {
            body: r#"{"token":"t1","n":null}"#.into(),
            headers: vec![crate::domain::entities::request::KeyValue::new("X-Api-Key", "k")],
            ..Default::default()
        };
        let ex = |variable: &str, source, path: &str| Extractor { variable: variable.into(), source, path: path.into() };
        let vars = extract_all(
            &[
                ex("jwt", ExtractorSource::JsonPath, "$.token"),
                ex("key", ExtractorSource::Header, "x-api-key"),
                ex("none", ExtractorSource::JsonPath, "$.n"),
            ],
            &response,
        );
        assert_eq!(vars.get("jwt").map(String::as_str), Some("t1"));
        assert_eq!(vars.get("key").map(String::as_str), Some("k"));
        assert!(!vars.contains_key("none"));
    }

    #[test]
    fn rejects_unclosed_xml() {
        assert!(parse_xml("<a><b></b>").is_err());
    }
}
