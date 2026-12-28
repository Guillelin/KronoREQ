use std::collections::BTreeMap;

use quick_xml::escape::escape;
use serde::{Deserialize, Serialize};

use crate::application::var_extractor::{local_name, parse_xml, XmlNode};
use crate::domain::entities::request::SoapVersion;
use crate::domain::errors::{KronoError, KronoResult};

const WSDL_SOAP11: &str = "http://schemas.xmlsoap.org/wsdl/soap/";
const WSDL_SOAP12: &str = "http://schemas.xmlsoap.org/wsdl/soap12/";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WsdlInfo {
    pub target_namespace: String,
    pub service_name: String,
    pub endpoint: String,
    pub version: SoapVersion,
    pub operations: Vec<WsdlOperation>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WsdlOperation {
    pub name: String,
    pub soap_action: String,
    /// Elemento raíz dentro de `<soap:Body>`.
    pub input_element: String,
    pub namespace: String,
    /// `elementFormDefault="qualified"`: los campos hijos llevan prefijo.
    pub qualified: bool,
    pub fields: Vec<String>,
}

/// Lee un WSDL 1.1: puerto SOAP (prefiere 1.1), endpoint, operaciones, SOAPAction y campos de entrada.
pub fn parse_wsdl(xml: &str) -> KronoResult<WsdlInfo> {
    let root = parse_xml(xml)?;
    if root.name != "definitions" {
        return Err(KronoError::Parse("no parece un WSDL 1.1 (falta <definitions>)".into()));
    }
    let service = root.child("service").ok_or_else(|| KronoError::Parse("el WSDL no declara <service>".into()))?;
    let ports: Vec<(&XmlNode, SoapVersion, String)> = service
        .children_named("port")
        .filter_map(|port| {
            let address = port.child("address")?;
            Some((port, soap_version(&root, address)?, address.attr("location")?.to_string()))
        })
        .collect();
    let (port, version, endpoint) = ports
        .iter()
        .find(|(_, v, _)| *v == SoapVersion::V11)
        .or_else(|| ports.first())
        .ok_or_else(|| KronoError::Parse("el WSDL no tiene ningún puerto SOAP (solo HTTP)".into()))?;

    let binding_name = local_name(port.attr("binding").unwrap_or_default());
    let binding = root
        .children_named("binding")
        .find(|b| b.attr("name") == Some(binding_name))
        .ok_or_else(|| KronoError::Parse(format!("no se encontró el binding «{binding_name}»")))?;

    let target_namespace = root.attr("targetNamespace").unwrap_or_default().to_string();
    let operations = binding
        .children_named("operation")
        .map(|op| {
            let name = op.attr("name").unwrap_or_default().to_string();
            let soap_action = op.child("operation").and_then(|o| o.attr("soapAction")).unwrap_or_default().to_string();
            input_shape(&root, &name, &target_namespace, soap_action)
        })
        .collect();

    Ok(WsdlInfo {
        target_namespace,
        service_name: service.attr("name").unwrap_or_default().to_string(),
        endpoint: endpoint.clone(),
        version: *version,
        operations,
    })
}

// shortcut: solo resuelve prefijos declarados en <definitions> o en el propio nodo; ampliar si aparecen WSDLs que los declaran en nodos intermedios.
fn soap_version(root: &XmlNode, node: &XmlNode) -> Option<SoapVersion> {
    let key = format!("xmlns:{}", node.prefix);
    match node.raw_attr(&key).or_else(|| root.raw_attr(&key)) {
        Some(WSDL_SOAP11) => Some(SoapVersion::V11),
        Some(WSDL_SOAP12) => Some(SoapVersion::V12),
        _ => None,
    }
}

fn input_shape(root: &XmlNode, operation: &str, target_namespace: &str, soap_action: String) -> WsdlOperation {
    let rpc_style = || WsdlOperation {
        name: operation.to_string(),
        soap_action: soap_action.clone(),
        input_element: operation.to_string(),
        namespace: target_namespace.to_string(),
        qualified: false,
        fields: vec![],
    };
    let Some(message) = input_message(root, operation) else { return rpc_style() };
    let parts: Vec<&XmlNode> = message.children_named("part").collect();
    let element = parts.first().and_then(|p| p.attr("element")).map(local_name);
    match element.and_then(|el| schema_element(root, el)) {
        // document/literal: la estructura viene del XSD.
        Some((input_element, namespace, qualified, fields)) => {
            WsdlOperation { name: operation.to_string(), soap_action, input_element, namespace, qualified, fields }
        }
        // rpc: cada <part> es un parámetro.
        None => WsdlOperation {
            fields: parts.iter().filter_map(|p| p.attr("name")).map(str::to_string).collect(),
            ..rpc_style()
        },
    }
}

fn input_message<'a>(root: &'a XmlNode, operation: &str) -> Option<&'a XmlNode> {
    let op = root
        .children_named("portType")
        .flat_map(|pt| pt.children_named("operation"))
        .find(|o| o.attr("name") == Some(operation))?;
    let message_name = local_name(op.child("input")?.attr("message")?);
    root.children_named("message").find(|m| m.attr("name") == Some(message_name))
}

// shortcut: aplana los elementos anidados del XSD en una sola lista de campos; generar
// estructura anidada si se usan servicios con tipos complejos profundos.
fn schema_element(root: &XmlNode, name: &str) -> Option<(String, String, bool, Vec<String>)> {
    let schemas: Vec<&XmlNode> = root.child("types")?.children_named("schema").collect();
    let (schema, element) = schemas
        .iter()
        .find_map(|s| s.children_named("element").find(|e| e.attr("name") == Some(name)).map(|e| (*s, e)))?;
    let complex = element.child("complexType").or_else(|| {
        let type_name = local_name(element.attr("type")?);
        schemas.iter().find_map(|s| s.children_named("complexType").find(|c| c.attr("name") == Some(type_name)))
    });
    let mut nested = Vec::new();
    if let Some(complex) = complex {
        complex.find_all("element", &mut nested);
    }
    let fields = nested
        .iter()
        .filter_map(|e| e.attr("name").or_else(|| e.attr("ref").map(local_name)))
        .map(str::to_string)
        .collect();
    Some((
        name.to_string(),
        schema.attr("targetNamespace").unwrap_or_default().to_string(),
        schema.attr("elementFormDefault") == Some("qualified"),
        fields,
    ))
}

/// Genera el `<soap:Envelope>` de la operación; los campos sin valor llevan `?` (como SoapUI).
pub fn build_envelope(operation: &WsdlOperation, version: SoapVersion, values: &BTreeMap<String, String>) -> String {
    let envelope_ns = match version {
        SoapVersion::V11 => "http://schemas.xmlsoap.org/soap/envelope/",
        SoapVersion::V12 => "http://www.w3.org/2003/05/soap-envelope",
    };
    let p = if operation.qualified { "tns:" } else { "" };
    let fields: String = operation
        .fields
        .iter()
        .map(|f| {
            let value = values.get(f).map(|v| escape(v.as_str()).into_owned()).unwrap_or_else(|| "?".into());
            format!("      <{p}{f}>{value}</{p}{f}>\n")
        })
        .collect();
    let (el, ns) = (&operation.input_element, &operation.namespace);
    format!(
        "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<soap:Envelope xmlns:soap=\"{envelope_ns}\" xmlns:tns=\"{ns}\">\n  <soap:Header/>\n  <soap:Body>\n    <tns:{el}>\n{fields}    </tns:{el}>\n  </soap:Body>\n</soap:Envelope>\n"
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const CALCULATOR: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<wsdl:definitions xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/" xmlns:soap12="http://schemas.xmlsoap.org/wsdl/soap12/"
  xmlns:tns="http://tempuri.org/" xmlns:s="http://www.w3.org/2001/XMLSchema" targetNamespace="http://tempuri.org/"
  xmlns:wsdl="http://schemas.xmlsoap.org/wsdl/">
  <wsdl:types>
    <s:schema elementFormDefault="qualified" targetNamespace="http://tempuri.org/">
      <s:element name="Add"><s:complexType><s:sequence>
        <s:element minOccurs="1" maxOccurs="1" name="intA" type="s:int" />
        <s:element minOccurs="1" maxOccurs="1" name="intB" type="s:int" />
      </s:sequence></s:complexType></s:element>
    </s:schema>
  </wsdl:types>
  <wsdl:message name="AddSoapIn"><wsdl:part name="parameters" element="tns:Add" /></wsdl:message>
  <wsdl:portType name="CalculatorSoap"><wsdl:operation name="Add"><wsdl:input message="tns:AddSoapIn" /></wsdl:operation></wsdl:portType>
  <wsdl:binding name="CalculatorSoap" type="tns:CalculatorSoap">
    <soap:binding transport="http://schemas.xmlsoap.org/soap/http" />
    <wsdl:operation name="Add"><soap:operation soapAction="http://tempuri.org/Add" style="document" /></wsdl:operation>
  </wsdl:binding>
  <wsdl:binding name="CalculatorSoap12" type="tns:CalculatorSoap">
    <soap12:binding transport="http://schemas.xmlsoap.org/soap/http" />
    <wsdl:operation name="Add"><soap12:operation soapAction="http://tempuri.org/Add" style="document" /></wsdl:operation>
  </wsdl:binding>
  <wsdl:service name="Calculator">
    <wsdl:port name="CalculatorSoap12" binding="tns:CalculatorSoap12"><soap12:address location="http://www.dneonline.com/calculator.asmx" /></wsdl:port>
    <wsdl:port name="CalculatorSoap" binding="tns:CalculatorSoap"><soap:address location="http://www.dneonline.com/calculator.asmx" /></wsdl:port>
  </wsdl:service>
</wsdl:definitions>"#;

    #[test]
    fn parses_operations_and_builds_envelope() {
        let info = parse_wsdl(CALCULATOR).unwrap();
        assert_eq!(info.version, SoapVersion::V11, "prefiere el puerto SOAP 1.1");
        assert_eq!(info.endpoint, "http://www.dneonline.com/calculator.asmx");
        let add = &info.operations[0];
        assert_eq!(add.soap_action, "http://tempuri.org/Add");
        assert_eq!(add.fields, ["intA", "intB"]);
        assert!(add.qualified);

        let envelope = build_envelope(add, SoapVersion::V11, &BTreeMap::from([("intA".into(), "2".into())]));
        assert!(envelope.contains("<tns:Add>") && envelope.contains("<tns:intA>2</tns:intA>") && envelope.contains("<tns:intB>?</tns:intB>"));
        assert!(parse_xml(&envelope).is_ok(), "el sobre generado debe ser XML válido");
    }

    #[test]
    fn rejects_non_wsdl() {
        assert!(parse_wsdl("<html></html>").is_err());
    }
}
