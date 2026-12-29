// Genera el código equivalente a una request en varios lenguajes. Puro: sin stores ni i18n.
import type { ApiRequest, Auth } from './types';

interface Http {
  method: string;
  url: string;
  headers: [string, string][];
  /** Cuerpo de texto (JSON, XML, raw, GraphQL) o campos multipart. */
  body: { kind: 'none' } | { kind: 'text'; text: string } | { kind: 'form'; fields: [string, string][] };
}

export interface CodeTarget {
  id: string;
  label: string;
  /** Lenguaje del editor Monaco. */
  language: string;
  generate: (h: Http) => string;
}

/** Reemplaza `{{var}}`; las que no existen quedan tal cual para que se note qué falta. */
export function fillVariables(text: string, vars: Record<string, string>) {
  return text.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (all, name: string) => vars[name] ?? all);
}

/** Normaliza la request (auth resuelta, query en la URL, cuerpo por protocolo) a un modelo HTTP simple. */
export function toHttp(request: ApiRequest, auth: Auth, vars: Record<string, string> = {}): Http {
  const fill = (s: string) => fillVariables(s, vars);
  const headers: [string, string][] = request.headers.filter((h) => h.enabled && h.key).map((h) => [fill(h.key), fill(h.value)]);
  const query: [string, string][] = request.query.filter((q) => q.enabled && q.key).map((q) => [fill(q.key), fill(q.value)]);
  const has = (name: string) => headers.some(([k]) => k.toLowerCase() === name.toLowerCase());
  switch (auth.type) {
    case 'bearer': headers.push(['Authorization', `Bearer ${fill(auth.token)}`]); break;
    case 'basic': headers.push(['Authorization', `Basic ${base64(`${fill(auth.username)}:${fill(auth.password)}`)}`]); break;
    case 'apiKey': (auth.location === 'query' ? query : headers).push([fill(auth.key), fill(auth.value)]); break;
    // El token se pide aparte (client credentials); aquí queda indicado dónde va.
    case 'oauth2': headers.push(['Authorization', 'Bearer <ACCESS_TOKEN>']); break;
    // Se calculan por request (desafío, fecha, firma): se deja dónde va cada una.
    case 'jwt': headers.push(['Authorization', 'Bearer <JWT_FIRMADO>']); break;
    case 'digest': headers.push(['Authorization', 'Digest <RESPUESTA_AL_DESAFIO>']); break;
    case 'awsSigV4': headers.push(['Authorization', 'AWS4-HMAC-SHA256 <FIRMA_SIGV4>']); break;
  }
  let url = fill(request.url);
  if (query.length) url += (url.includes('?') ? '&' : '?') + query.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');

  let body: Http['body'] = { kind: 'none' };
  let method = request.method.toUpperCase() || 'GET';
  if (request.protocol === 'graphql') {
    method = 'POST';
    let variables: unknown = null;
    try {
      variables = JSON.parse(fill(request.graphql?.variables || 'null'));
    } catch {
      variables = null;
    }
    body = { kind: 'text', text: JSON.stringify({ query: fill(request.graphql?.query ?? ''), variables }) };
    if (!has('content-type')) headers.push(['Content-Type', 'application/json']);
  } else if (request.protocol === 'soap') {
    method = 'POST';
    const soap = request.soap ?? { action: '', version: '1.1' };
    body = { kind: 'text', text: fill(request.body.type === 'none' || request.body.type === 'form' ? '' : request.body.content) };
    if (soap.version === '1.2') headers.push(['Content-Type', `application/soap+xml; charset=utf-8; action="${soap.action}"`]);
    else headers.push(['Content-Type', 'text/xml; charset=utf-8'], ['SOAPAction', `"${soap.action}"`]);
  } else if (request.body.type === 'form') {
    body = { kind: 'form', fields: request.body.content.filter((f) => f.enabled && f.key).map((f) => [fill(f.key), f.file ? `@${f.value}` : fill(f.value)]) };
  } else if (request.body.type === 'file') {
    // shortcut: el archivo queda como marcador <archivo: ruta>; cada lenguaje lo lee a su manera (en cURL: --data-binary @ruta).
    body = { kind: 'text', text: `<archivo: ${request.body.content}>` };
    if (!has('content-type')) headers.push(['Content-Type', 'application/octet-stream']);
  } else if (request.body.type !== 'none') {
    body = { kind: 'text', text: fill(request.body.content) };
    const type = { json: 'application/json', xml: 'application/xml', raw: 'text/plain' }[request.body.type];
    if (!has('content-type')) headers.push(['Content-Type', type]);
  }
  return { method, url, headers, body };
}

function base64(text: string) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)));
}

// Literales de cadena por familia de lenguaje.
const dq = (s: string) => JSON.stringify(s);
/** Kotlin y Dart interpolan con $ dentro de comillas dobles. */
const dqNoDollar = (s: string) => JSON.stringify(s).replace(/\$/g, '\\$');
const sq = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const sh = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
const ps = (s: string) => `'${s.replace(/'/g, "''")}'`;
const hasBody = (h: Http) => h.body.kind !== 'none';
const text = (h: Http) => (h.body.kind === 'text' ? h.body.text : '');
const fields = (h: Http) => (h.body.kind === 'form' ? h.body.fields : []);
/** En multipart el Content-Type lo arma la librería (lleva el boundary). */
const headersFor = (h: Http) => (h.body.kind === 'form' ? h.headers.filter(([k]) => k.toLowerCase() !== 'content-type') : h.headers);

export const CODE_TARGETS: CodeTarget[] = [
  {
    id: 'curl', label: 'cURL', language: 'shell',
    generate: (h) => [
      `curl -X ${h.method} ${sh(h.url)}`,
      ...headersFor(h).map(([k, v]) => `  -H ${sh(`${k}: ${v}`)}`),
      ...(h.body.kind === 'text' ? [`  --data-raw ${sh(h.body.text)}`] : []),
      ...fields(h).map(([k, v]) => `  -F ${sh(`${k}=${v}`)}`),
    ].join(' \\\n'),
  },
  {
    id: 'httpie', label: 'HTTPie', language: 'shell',
    generate: (h) => [
      ...(h.body.kind === 'text' ? [`printf '%s' ${sh(h.body.text)} | `] : []),
      `http ${h.body.kind === 'form' ? '--multipart ' : ''}${h.method} ${sh(h.url)}`,
      ...headersFor(h).map(([k, v]) => ` ${sh(`${k}:${v}`)}`),
      ...fields(h).map(([k, v]) => ` ${sh(`${k}=${v}`)}`),
    ].join(''),
  },
  {
    id: 'wget', label: 'wget', language: 'shell',
    generate: (h) => [
      `wget --quiet --method ${h.method} -O - ${sh(h.url)}`,
      ...headersFor(h).map(([k, v]) => `  --header ${sh(`${k}: ${v}`)}`),
      ...(h.body.kind === 'text' ? [`  --body-data ${sh(h.body.text)}`] : []),
      ...(h.body.kind === 'form' ? [`  --body-data ${sh(fields(h).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&'))}`] : []),
    ].join(' \\\n'),
  },
  {
    id: 'powershell', label: 'PowerShell', language: 'powershell',
    generate: (h) => [
      '$headers = @{',
      ...headersFor(h).map(([k, v]) => `  ${ps(k)} = ${ps(v)}`),
      '}',
      ...(h.body.kind === 'form' ? ['$form = @{', ...fields(h).map(([k, v]) => `  ${ps(k)} = ${ps(v)}`), '}'] : []),
      `$response = Invoke-RestMethod -Uri ${ps(h.url)} -Method ${h.method} -Headers $headers${h.body.kind === 'text' ? ` -Body ${ps(text(h))}` : h.body.kind === 'form' ? ' -Form $form' : ''}`,
      '$response | ConvertTo-Json -Depth 10',
    ].join('\n'),
  },
  {
    id: 'fetch', label: 'JavaScript — fetch', language: 'javascript',
    generate: (h) => [
      ...(h.body.kind === 'form' ? ['const body = new FormData();', ...fields(h).map(([k, v]) => `body.append(${dq(k)}, ${dq(v)});`), ''] : []),
      `const response = await fetch(${dq(h.url)}, {`,
      `  method: ${dq(h.method)},`,
      '  headers: {',
      ...headersFor(h).map(([k, v]) => `    ${dq(k)}: ${dq(v)},`),
      '  },',
      ...(h.body.kind === 'text' ? [`  body: ${dq(text(h))},`] : h.body.kind === 'form' ? ['  body,'] : []),
      '});',
      'console.log(response.status, await response.text());',
    ].join('\n'),
  },
  {
    id: 'axios', label: 'JavaScript — axios', language: 'javascript',
    generate: (h) => [
      "import axios from 'axios';",
      '',
      ...(h.body.kind === 'form' ? ['const data = new FormData();', ...fields(h).map(([k, v]) => `data.append(${dq(k)}, ${dq(v)});`), ''] : []),
      'const response = await axios.request({',
      `  method: ${dq(h.method.toLowerCase())},`,
      `  url: ${dq(h.url)},`,
      '  headers: {',
      ...headersFor(h).map(([k, v]) => `    ${dq(k)}: ${dq(v)},`),
      '  },',
      ...(h.body.kind === 'text' ? [`  data: ${dq(text(h))},`] : h.body.kind === 'form' ? ['  data,'] : []),
      '});',
      'console.log(response.status, response.data);',
    ].join('\n'),
  },
  {
    id: 'python', label: 'Python — requests', language: 'python',
    generate: (h) => [
      'import requests',
      '',
      `url = ${dq(h.url)}`,
      'headers = {',
      ...headersFor(h).map(([k, v]) => `    ${dq(k)}: ${dq(v)},`),
      '}',
      ...(h.body.kind === 'text' ? [`payload = ${dq(text(h))}`] : []),
      ...(h.body.kind === 'form' ? ['files = {', ...fields(h).map(([k, v]) => `    ${dq(k)}: (None, ${dq(v)}),`), '}'] : []),
      '',
      `response = requests.request(${dq(h.method)}, url, headers=headers${h.body.kind === 'text' ? ', data=payload.encode("utf-8")' : h.body.kind === 'form' ? ', files=files' : ''})`,
      'print(response.status_code, response.text)',
    ].join('\n'),
  },
  {
    id: 'python-http', label: 'Python — http.client', language: 'python',
    generate: (h) => {
      const u = new URL(h.url.match(/^[a-z]+:\/\//i) ? h.url : `http://${h.url}`);
      const secure = u.protocol === 'https:';
      return [
        'import http.client',
        '',
        `conn = http.client.${secure ? 'HTTPSConnection' : 'HTTPConnection'}(${dq(u.host)})`,
        'headers = {',
        ...headersFor(h).map(([k, v]) => `    ${dq(k)}: ${dq(v)},`),
        '}',
        `conn.request(${dq(h.method)}, ${dq(u.pathname + u.search)}, ${h.body.kind === 'text' ? `${dq(text(h))}.encode("utf-8")` : 'None'}, headers)`,
        'response = conn.getresponse()',
        'print(response.status, response.read().decode("utf-8"))',
        ...(h.body.kind === 'form' ? ['# Multipart: usa la librería requests (files=…) para enviar los campos del formulario.'] : []),
      ].join('\n');
    },
  },
  {
    id: 'go', label: 'Go — net/http', language: 'go',
    generate: (h) => [
      'package main',
      '',
      'import (',
      '\t"fmt"',
      '\t"io"',
      '\t"net/http"',
      ...(h.body.kind === 'text' ? ['\t"strings"'] : h.body.kind === 'form' ? ['\t"bytes"', '\t"mime/multipart"'] : []),
      ')',
      '',
      'func main() {',
      ...(h.body.kind === 'text' ? [`\tbody := strings.NewReader(${dq(text(h))})`] : []),
      ...(h.body.kind === 'form' ? ['\tbody := &bytes.Buffer{}', '\twriter := multipart.NewWriter(body)', ...fields(h).map(([k, v]) => `\twriter.WriteField(${dq(k)}, ${dq(v)})`), '\twriter.Close()'] : []),
      `\treq, err := http.NewRequest(${dq(h.method)}, ${dq(h.url)}, ${hasBody(h) ? 'body' : 'nil'})`,
      '\tif err != nil {',
      '\t\tpanic(err)',
      '\t}',
      ...headersFor(h).map(([k, v]) => `\treq.Header.Set(${dq(k)}, ${dq(v)})`),
      ...(h.body.kind === 'form' ? ['\treq.Header.Set("Content-Type", writer.FormDataContentType())'] : []),
      '\tres, err := http.DefaultClient.Do(req)',
      '\tif err != nil {',
      '\t\tpanic(err)',
      '\t}',
      '\tdefer res.Body.Close()',
      '\tdata, _ := io.ReadAll(res.Body)',
      '\tfmt.Println(res.Status, string(data))',
      '}',
    ].join('\n'),
  },
  {
    id: 'java', label: 'Java — HttpClient', language: 'java',
    generate: (h) => [
      'import java.net.URI;',
      'import java.net.http.HttpClient;',
      'import java.net.http.HttpRequest;',
      'import java.net.http.HttpResponse;',
      '',
      'HttpRequest request = HttpRequest.newBuilder()',
      `    .uri(URI.create(${dq(h.url)}))`,
      ...headersFor(h).map(([k, v]) => `    .header(${dq(k)}, ${dq(v)})`),
      `    .method(${dq(h.method)}, ${h.body.kind === 'text' ? `HttpRequest.BodyPublishers.ofString(${dq(text(h))})` : 'HttpRequest.BodyPublishers.noBody()'})`,
      '    .build();',
      'HttpResponse<String> response = HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());',
      'System.out.println(response.statusCode() + " " + response.body());',
      ...(h.body.kind === 'form' ? ['// Multipart: HttpClient no lo arma solo; usa OkHttp (MultipartBody) para enviar los campos.'] : []),
    ].join('\n'),
  },
  {
    id: 'okhttp', label: 'Java — OkHttp', language: 'java',
    generate: (h) => [
      'OkHttpClient client = new OkHttpClient();',
      ...(h.body.kind === 'text' ? [`RequestBody body = RequestBody.create(${dq(text(h))}, MediaType.parse(${dq(h.headers.find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? 'text/plain')}));`] : []),
      ...(h.body.kind === 'form' ? ['RequestBody body = new MultipartBody.Builder().setType(MultipartBody.FORM)', ...fields(h).map(([k, v]) => `    .addFormDataPart(${dq(k)}, ${dq(v)})`), '    .build();'] : []),
      'Request request = new Request.Builder()',
      `    .url(${dq(h.url)})`,
      `    .method(${dq(h.method)}, ${hasBody(h) ? 'body' : 'null'})`,
      ...headersFor(h).map(([k, v]) => `    .addHeader(${dq(k)}, ${dq(v)})`),
      '    .build();',
      'try (Response response = client.newCall(request).execute()) {',
      '    System.out.println(response.code() + " " + response.body().string());',
      '}',
    ].join('\n'),
  },
  {
    id: 'kotlin', label: 'Kotlin — OkHttp', language: 'kotlin',
    generate: (h) => [
      'val client = OkHttpClient()',
      ...(h.body.kind === 'text' ? [`val body = ${dqNoDollar(text(h))}.toRequestBody(${dqNoDollar(h.headers.find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? 'text/plain')}.toMediaType())`] : []),
      ...(h.body.kind === 'form' ? ['val body = MultipartBody.Builder().setType(MultipartBody.FORM)', ...fields(h).map(([k, v]) => `    .addFormDataPart(${dqNoDollar(k)}, ${dqNoDollar(v)})`), '    .build()'] : []),
      'val request = Request.Builder()',
      `    .url(${dqNoDollar(h.url)})`,
      `    .method(${dqNoDollar(h.method)}, ${hasBody(h) ? 'body' : 'null'})`,
      ...headersFor(h).map(([k, v]) => `    .addHeader(${dqNoDollar(k)}, ${dqNoDollar(v)})`),
      '    .build()',
      'client.newCall(request).execute().use { println("${it.code} ${it.body?.string()}") }',
    ].join('\n'),
  },
  {
    id: 'csharp', label: 'C# — HttpClient', language: 'csharp',
    generate: (h) => [
      'using var client = new HttpClient();',
      `using var request = new HttpRequestMessage(new HttpMethod(${dq(h.method)}), ${dq(h.url)});`,
      ...headersFor(h).filter(([k]) => k.toLowerCase() !== 'content-type').map(([k, v]) => `request.Headers.TryAddWithoutValidation(${dq(k)}, ${dq(v)});`),
      ...(h.body.kind === 'text' ? [`request.Content = new StringContent(${dq(text(h))});`, ...h.headers.filter(([k]) => k.toLowerCase() === 'content-type').map(([, v]) => `request.Content.Headers.ContentType = System.Net.Http.Headers.MediaTypeHeaderValue.Parse(${dq(v)});`)] : []),
      ...(h.body.kind === 'form' ? ['var form = new MultipartFormDataContent();', ...fields(h).map(([k, v]) => `form.Add(new StringContent(${dq(v)}), ${dq(k)});`), 'request.Content = form;'] : []),
      'using var response = await client.SendAsync(request);',
      'Console.WriteLine($"{(int)response.StatusCode} {await response.Content.ReadAsStringAsync()}");',
    ].join('\n'),
  },
  {
    id: 'php', label: 'PHP — cURL', language: 'php',
    generate: (h) => [
      '<?php',
      '$curl = curl_init();',
      'curl_setopt_array($curl, [',
      `    CURLOPT_URL => ${sq(h.url)},`,
      '    CURLOPT_RETURNTRANSFER => true,',
      `    CURLOPT_CUSTOMREQUEST => ${sq(h.method)},`,
      '    CURLOPT_HTTPHEADER => [',
      ...headersFor(h).map(([k, v]) => `        ${sq(`${k}: ${v}`)},`),
      '    ],',
      ...(h.body.kind === 'text' ? [`    CURLOPT_POSTFIELDS => ${sq(text(h))},`] : []),
      ...(h.body.kind === 'form' ? ['    CURLOPT_POSTFIELDS => [', ...fields(h).map(([k, v]) => `        ${sq(k)} => ${sq(v)},`), '    ],'] : []),
      ']);',
      '$response = curl_exec($curl);',
      'echo curl_getinfo($curl, CURLINFO_HTTP_CODE) . " " . $response;',
      'curl_close($curl);',
    ].join('\n'),
  },
  {
    id: 'guzzle', label: 'PHP — Guzzle', language: 'php',
    generate: (h) => [
      '<?php',
      '$client = new \\GuzzleHttp\\Client();',
      `$response = $client->request(${sq(h.method)}, ${sq(h.url)}, [`,
      '    \'headers\' => [',
      ...headersFor(h).map(([k, v]) => `        ${sq(k)} => ${sq(v)},`),
      '    ],',
      ...(h.body.kind === 'text' ? [`    'body' => ${sq(text(h))},`] : []),
      ...(h.body.kind === 'form' ? ["    'multipart' => [", ...fields(h).map(([k, v]) => `        ['name' => ${sq(k)}, 'contents' => ${sq(v)}],`), '    ],'] : []),
      ']);',
      'echo $response->getStatusCode() . " " . $response->getBody();',
    ].join('\n'),
  },
  {
    id: 'ruby', label: 'Ruby — Net::HTTP', language: 'ruby',
    generate: (h) => [
      "require 'net/http'",
      "require 'uri'",
      '',
      `uri = URI(${sq(h.url)})`,
      `request = Net::HTTPGenericRequest.new(${sq(h.method)}, ${hasBody(h) ? 'true' : 'false'}, true, uri.request_uri)`,
      ...headersFor(h).map(([k, v]) => `request[${sq(k)}] = ${sq(v)}`),
      ...(h.body.kind === 'text' ? [`request.body = ${sq(text(h))}`] : []),
      ...(h.body.kind === 'form' ? [`request.set_form([${fields(h).map(([k, v]) => `[${sq(k)}, ${sq(v)}]`).join(', ')}], 'multipart/form-data')`] : []),
      "response = Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == 'https') { |http| http.request(request) }",
      'puts "#{response.code} #{response.body}"',
    ].join('\n'),
  },
  {
    id: 'swift', label: 'Swift — URLSession', language: 'swift',
    generate: (h) => [
      'import Foundation',
      '',
      `var request = URLRequest(url: URL(string: ${dq(h.url)})!)`,
      `request.httpMethod = ${dq(h.method)}`,
      ...headersFor(h).map(([k, v]) => `request.setValue(${dq(v)}, forHTTPHeaderField: ${dq(k)})`),
      ...(h.body.kind === 'text' ? [`request.httpBody = ${dq(text(h))}.data(using: .utf8)`] : []),
      ...(h.body.kind === 'form' ? ['// Multipart: arma el cuerpo con un boundary o usa una librería como Alamofire.'] : []),
      'let (data, response) = try await URLSession.shared.data(for: request)',
      'print((response as! HTTPURLResponse).statusCode, String(decoding: data, as: UTF8.self))',
    ].join('\n'),
  },
  {
    id: 'rust', label: 'Rust — reqwest', language: 'rust',
    generate: (h) => [
      '// Cargo.toml: reqwest = { version = "0.12", features = ["multipart"] }, tokio = { version = "1", features = ["full"] }',
      '#[tokio::main]',
      'async fn main() -> Result<(), reqwest::Error> {',
      ...(h.body.kind === 'form' ? ['    let form = reqwest::multipart::Form::new()', ...fields(h).map(([k, v]) => `        .text(${dq(k)}, ${dq(v)})`), '        ;'] : []),
      '    let response = reqwest::Client::new()',
      `        .request(reqwest::Method::from_bytes(b${dq(h.method)}).unwrap(), ${dq(h.url)})`,
      ...headersFor(h).map(([k, v]) => `        .header(${dq(k)}, ${dq(v)})`),
      ...(h.body.kind === 'text' ? [`        .body(${dq(text(h))})`] : h.body.kind === 'form' ? ['        .multipart(form)'] : []),
      '        .send()',
      '        .await?;',
      '    println!("{} {}", response.status(), response.text().await?);',
      '    Ok(())',
      '}',
    ].join('\n'),
  },
  {
    id: 'dart', label: 'Dart — http', language: 'dart',
    generate: (h) => [
      "import 'package:http/http.dart' as http;",
      '',
      'Future<void> main() async {',
      ...(h.body.kind === 'form'
        ? [`  final request = http.MultipartRequest(${dqNoDollar(h.method)}, Uri.parse(${dqNoDollar(h.url)}));`, ...fields(h).map(([k, v]) => `  request.fields[${dqNoDollar(k)}] = ${dqNoDollar(v)};`)]
        : [`  final request = http.Request(${dqNoDollar(h.method)}, Uri.parse(${dqNoDollar(h.url)}));`, ...(h.body.kind === 'text' ? [`  request.body = ${dqNoDollar(text(h))};`] : [])]),
      ...headersFor(h).map(([k, v]) => `  request.headers[${dqNoDollar(k)}] = ${dqNoDollar(v)};`),
      '  final response = await http.Response.fromStream(await request.send());',
      "  print('${response.statusCode} ${response.body}');",
      '}',
    ].join('\n'),
  },
  {
    id: 'libcurl', label: 'C — libcurl', language: 'c',
    generate: (h) => [
      '#include <curl/curl.h>',
      '',
      'int main(void) {',
      '  CURL *curl = curl_easy_init();',
      '  struct curl_slist *headers = NULL;',
      `  curl_easy_setopt(curl, CURLOPT_CUSTOMREQUEST, ${dq(h.method)});`,
      `  curl_easy_setopt(curl, CURLOPT_URL, ${dq(h.url)});`,
      ...headersFor(h).map(([k, v]) => `  headers = curl_slist_append(headers, ${dq(`${k}: ${v}`)});`),
      '  curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);',
      ...(h.body.kind === 'text' ? [`  curl_easy_setopt(curl, CURLOPT_POSTFIELDS, ${dq(text(h))});`] : []),
      ...(h.body.kind === 'form'
        ? ['  curl_mime *mime = curl_mime_init(curl);', ...fields(h).flatMap(([k, v]) => ['  {', '    curl_mimepart *part = curl_mime_addpart(mime);', `    curl_mime_name(part, ${dq(k)});`, `    curl_mime_data(part, ${dq(v)}, CURL_ZERO_TERMINATED);`, '  }']), '  curl_easy_setopt(curl, CURLOPT_MIMEPOST, mime);']
        : []),
      '  CURLcode res = curl_easy_perform(curl);',
      '  curl_slist_free_all(headers);',
      '  curl_easy_cleanup(curl);',
      '  return (int)res;',
      '}',
    ].join('\n'),
  },
  {
    id: 'r', label: 'R — httr', language: 'r',
    generate: (h) => [
      'library(httr)',
      '',
      `response <- VERB(${dq(h.method)}, url = ${dq(h.url)},`,
      `  add_headers(${headersFor(h).map(([k, v]) => `${dq(k)} = ${dq(v)}`).join(', ')})${hasBody(h) ? ',' : ''}`,
      ...(h.body.kind === 'text' ? [`  body = ${dq(text(h))}`] : []),
      ...(h.body.kind === 'form' ? [`  body = list(${fields(h).map(([k, v]) => `${dq(k)} = ${dq(v)}`).join(', ')}), encode = "multipart"`] : []),
      ')',
      'cat(status_code(response), content(response, "text"))',
    ].join('\n'),
  },
  {
    id: 'http', label: 'HTTP (texto)', language: 'plaintext',
    generate: (h) => {
      const u = new URL(h.url.match(/^[a-z]+:\/\//i) ? h.url : `http://${h.url}`);
      const boundary = 'KronoREQBoundary';
      const form = fields(h).map(([k, v]) => `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`).join('') + (h.body.kind === 'form' ? `--${boundary}--` : '');
      return [
        `${h.method} ${u.pathname}${u.search} HTTP/1.1`,
        `Host: ${u.host}`,
        ...headersFor(h).map(([k, v]) => `${k}: ${v}`),
        ...(h.body.kind === 'form' ? [`Content-Type: multipart/form-data; boundary=${boundary}`] : []),
        '',
        h.body.kind === 'form' ? form.replace(/\r\n/g, '\n') : text(h),
      ].join('\n');
    },
  },
];

export const generateCode = (targetId: string, http: Http) => (CODE_TARGETS.find((t) => t.id === targetId) ?? CODE_TARGETS[0]).generate(http);
