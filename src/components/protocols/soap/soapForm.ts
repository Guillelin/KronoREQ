// Puente XML ↔ formulario usando el DOMParser del navegador (sin dependencias).

export interface SoapField {
  path: string;
  value: string;
}

function operationElement(doc: Document): Element | null {
  const body = Array.from(doc.getElementsByTagName('*')).find((el) => el.localName === 'Body');
  return body?.firstElementChild ?? null;
}

function leaves(el: Element, prefix: string, out: { path: string; el: Element }[]) {
  const children = Array.from(el.children);
  if (children.length === 0) out.push({ path: prefix, el });
  children.forEach((child) => leaves(child, `${prefix}/${child.localName}`, out));
}

function parse(xml: string): Document | null {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  return doc.getElementsByTagName('parsererror').length ? null : doc;
}

function collect(doc: Document) {
  const op = operationElement(doc);
  const out: { path: string; el: Element }[] = [];
  op && Array.from(op.children).forEach((child) => leaves(child, child.localName, out));
  return { op, out };
}

/** Campos hoja del elemento de operación dentro de <Body>; null si el XML no es válido. */
export function readSoapFields(xml: string): { operation: string; fields: SoapField[] } | null {
  const doc = parse(xml);
  if (!doc) return null;
  const { op, out } = collect(doc);
  return { operation: op?.localName ?? '', fields: out.map(({ path, el }) => ({ path, value: el.textContent ?? '' })) };
}

export function writeSoapField(xml: string, path: string, value: string): string {
  const doc = parse(xml);
  if (!doc) return xml;
  const target = collect(doc).out.find((f) => f.path === path);
  if (!target) return xml;
  target.el.textContent = value;
  const declaration = xml.trimStart().startsWith('<?xml') ? xml.slice(0, xml.indexOf('?>') + 2) + '\n' : '';
  return declaration + new XMLSerializer().serializeToString(doc.documentElement);
}
