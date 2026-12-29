# Memoria técnica de KronoREQ

Qué se ha construido, por qué se hizo así y qué falta. Dirigida a quien mantenga el proyecto.
Actualizada el 29 de diciembre de 2026, versión 0.2.0.

## Estado

| Área | Estado |
|---|---|
| App en macOS (Apple Silicon) | Funciona |
| App en Windows y Linux | Los compila GitHub Actions; sin probar a mano |
| Instaladores | NSIS, MSI, DMG universal, DEB, RPM y AppImage, publicados al subir una etiqueta `v*` |
| REST, GraphQL y SOAP | Funcionan |
| gRPC | Solo el editor; falta el transporte (ver [Límites](#límites-conocidos)) |
| Motor de carga y detención automática | Funcionan; con pruebas |
| Exportación a k6, GitHub Actions y Azure DevOps | Se genera y se valida en las pruebas; los pipelines no se han corrido en GitHub ni en Azure |
| Respaldo en Google Drive y OneDrive | Implementado; falta registrar la app en cada proveedor ([cuentas-oauth.md](cuentas-oauth.md)) |
| Servidor propio | Funciona |
| Pruebas automáticas | Backend (39), correctas en macOS. El frontend se valida con `tsc`; no tiene pruebas propias |

## Qué se aplicó

1. **Base.** App Tauri 2 con React 19: colecciones y carpetas, pestañas, editor Monaco, historial y paleta de comandos.
2. **Protocolos.** REST (JSON, XML, texto, form-data), GraphQL con introspección y SOAP 1.1/1.2 a partir del WSDL.
3. **Auth heredable.** Bearer, API key, Basic, OAuth 2 (client credentials) y WS-Security, definidas en la carpeta y heredadas por su contenido.
4. **Variables.** Entornos con `{{variables}}`, extractores por JSONPath, XPath y header, y variables de ejecución.
5. **Aserciones visuales.** Status, tiempo máximo, campo no nulo y contenido del cuerpo, con el valor real de cada una.
6. **Flujos.** Pasos encadenados que comparten variables y se detienen al primer fallo si se elige.
7. **Motor de carga.** Usuarios virtuales en Tokio con etapas al estilo k6 y perfiles Smoke, Load, Stress y Spike. Métricas en vivo cada segundo.
8. **Metas y detención automática.** Metas en percentil (cualquier %), promedio y límite de fallas. Si se incumple una, la prueba se detiene y sale reprobada.
9. **Exportación de la prueba.** Script k6 equivalente y pipelines de GitHub Actions y Azure DevOps con el script embebido.
10. **Inicio, Integraciones, Reportes y Contexto para agentes.** Panel de inicio con atajos, recientes y avisos; integraciones; estadísticas del historial; documento Markdown de las APIs para agentes de IA.
11. **Exportar e importar.** Todo el workspace en JSON o YAML, o un solo elemento (colección, flujo o prueba de estrés).
12. **Respaldo en la nube.** Google Drive, OneDrive o un servidor propio, con OAuth 2 + PKCE y la sesión en el llavero del sistema.
13. **Krono y la ayuda.** Mascota animada, recorrido por la app, tutoriales de flujos y estrés, explicaciones junto a cada concepto y APIs públicas de ejemplo.
14. **Accesibilidad e idiomas.** Español, inglés, portugués, francés, alemán e italiano; tema claro y oscuro, alto contraste, atajos de teclado y etiquetas para lectores de pantalla.
15. **Aviso de versiones nuevas.** Consulta las releases públicas del repositorio y abre la página de descarga.

Versión 0.1.1:

16. **Pantalla completa en cualquier resolución.** El Inicio, sus páginas y los flujos ya no tienen un ancho máximo: ocupan toda la ventana y la columna lateral crece en proporción.
17. **Versión en un solo lugar.** La barra de estado y el script k6 la leen de `package.json` y `Cargo.toml`.

Versión 0.2.0 (funciones de API Client, apic.puter.com):

18. **Seguir ante caídas o timeouts.** En estrés, una casilla decide si una caída (sin conexión, 5xx) o un timeout cuenta como falla y la prueba sigue, o si la mata. Tiempo máximo por request configurable. El k6 exportado usa `exec.test.abort()`.
19. **Importar de otras herramientas.** Postman v1/v2.0/v2.1, entornos y exportación completa; OpenAPI 3 y Swagger 2 (con `$ref`, ejemplos y seguridad); HAR; Insomnia v4; Bruno (JSON). Pegar un cURL en la barra de URL o en el Inicio arma la request.
20. **Generar código** en 22 lenguajes y librerías, con la auth y las variables resueltas (opcional).
21. **Flujos con datos.** Pausa entre pasos, una iteración por fila de un CSV o JSON, «Repetir fallidos» desde el primer paso fallido y resultados en CSV o JSON.
22. **WebSocket y Socket.IO.** Conexión en vivo desde Rust (`tokio-tungstenite`); Socket.IO (Engine.IO v4) se arma en la UI sobre el WebSocket. Registro con búsqueda.
23. **MCP.** Cliente de Model Context Protocol sobre Streamable HTTP: `initialize`, `tools/list` y `tools/call`, con respuestas JSON o SSE.
24. **Más auth.** Digest (MD5/SHA-256, pide el desafío con HEAD), AWS Signature v4 y JWT firmado HS256/384/512.
25. **Scripts `pm.*`.** JavaScript antes y después de enviar, compatible con lo más usado de Postman (`pm.test`, `pm.expect`, `pm.response`, `pm.request`, variables, `tests[...]`). Corren en un Web Worker con 5 s de límite.
26. **Archivos y vista previa.** Cuerpo desde un archivo y adjuntos en form-data; vista previa de HTML (sin scripts), imágenes, PDF, audio y video; filtro JSON por ruta y enteros grandes sin perder dígitos.

## Decisiones

### Un motor de carga propio en vez de ejecutar k6
Que la prueba corra sin instalar nada fue el requisito principal. El motor reparte usuarios virtuales en tareas de Tokio, sigue las mismas etapas que k6 y comparte el cliente HTTP con el resto de la app. Para CI/CD se exporta un script k6 equivalente, porque los pipelines ya saben ejecutarlo.

### Las metas se evalúan sobre todo lo acumulado
Cada segundo el motor calcula el percentil pedido con todas las latencias registradas, no solo con la última ventana: así el veredicto en vivo coincide con el final. La detención automática espera 5 segundos y 20 requests (`ABORT_WARMUP_SECS` y `ABORT_MIN_REQUESTS`), porque con pocas muestras la primera conexión TLS o un error aislado reprobarían la prueba sin motivo. El script k6 hace lo mismo con `abortOnFail` y `delayAbortEval`.

### Los pipelines llevan el script dentro
Un solo archivo que se copia al repositorio y funciona, sin rutas que mantener sincronizadas. Se ejecuta con la imagen Docker `grafana/k6`, que está en los agentes Ubuntu de GitHub y Azure, en lugar de una acción de terceros con versión propia. Como `${{` es una expresión en los dos formatos de YAML, se escribe `${\{`, que en JavaScript es el mismo texto.

### Documentos JSON en una sola tabla SQLite
Colecciones, flujos, entornos, historial y la prueba de estrés se guardan como documentos JSON en la tabla `documents`, por tipo e id. El esquema de las entidades vive en el frontend y puede evolucionar sin migraciones. El historial guarda las últimas 200 entradas.

### Un solo formato para exportar todo o una parte
El archivo de un elemento suelto tiene el mismo formato que el del workspace completo, solo que con menos listas. Por eso **Importar** sirve para los dos y reemplaza por id, sin duplicar. La prueba de estrés exportada lleva las colecciones de su request y de su setup, para que funcione sola en otro equipo.

### Los entornos no viajan en los archivos de un elemento
Los entornos suelen tener claves reales. Solo se incluyen en **Exportar todo**, que el usuario elige a propósito.

### El contexto para agentes oculta los secretos
Tokens, claves, contraseñas y headers sensibles se reemplazan por `•••`. Las referencias `{{variable}}` se mantienen porque no exponen el valor, y un cuerpo que menciona campos sensibles se omite entero. La lógica está en `src/core/agentContext.ts`.

### La sesión de la nube, en el llavero del sistema
El refresh token nunca toca SQLite ni archivos. En Linux se usa Secret Service (GNOME Keyring o KWallet) por D-Bus; sin esa función activada, `keyring` usaría un almacén en memoria y la sesión se perdería al cerrar la app.

### Avisar de actualizaciones, no instalarlas
El plugin de actualización de Tauri exige firmar cada versión con una clave propia. Mientras los instaladores no estén firmados, la app solo consulta las releases de GitHub y abre la página de descarga, igual que KronoGit. Por eso el workflow publica las releases sin borrador.

### Licencia MIT
La misma de KronoGit, para facilitar que otros usen y adapten KronoREQ conservando la autoría.

## Errores encontrados y su lección

| Síntoma | Causa | Solución |
|---|---|---|
| La prueba de detención automática no se detenía | La etapa subía de 0 a 1 VU en 30 s, así que el primer usuario aparecía recién a los 15 s | Una etapa corta para llegar al VU y otra sostenida |
| Con errores inmediatos el motor dejaba de medir | Una iteración que falla sin esperar nada no cede el hilo y acapara el runtime | `tokio::task::yield_now()` después de cada iteración |
| Un valor `${{ … }}` en una variable rompería el pipeline exportado | GitHub y Azure evalúan `${{` en todo el YAML | Se escribe `${\{`, que JavaScript lee igual |
| En Linux no se generaba ningún instalador | `bundle.targets` listaba solo formatos de Windows y macOS | `"targets": "all"` |
| La pantalla de WebSocket se colgaba al abrirla | El selector del store devolvía un `[]` nuevo en cada lectura y React re-renderizaba sin fin | Una constante para la lista vacía |
| El editor de scripts JavaScript llenaba la consola de errores | Monaco no tenía el worker de TypeScript que usa para JavaScript | Se registra `ts.worker` para `javascript` y `typescript` |

## Límites conocidos

- **gRPC no envía.** El editor captura `.proto`, servicio, método y mensaje, pero `grpc_executor.rs` no tiene transporte. El camino previsto es `tonic` con `prost-reflect` (mensaje dinámico desde el `.proto` o Server Reflection).
- **Instaladores sin firmar.** SmartScreen y Gatekeeper piden confirmación la primera vez.
- **Una sola configuración de estrés.** Importar una reemplaza la que haya.
- **El resultado de la última prueba de estrés no se guarda.** Se pierde al cerrar la app y no aparece en Reportes de otra sesión.
- **Los Reportes cubren solo este equipo.** El historial no viaja en el export ni en la nube.
- **El contexto para agentes se genera en español**, sea cual sea el idioma de la app.
- **Azure DevOps reemplaza `$(variable)`** en el script embebido si existe una variable del pipeline con ese nombre.
- **Los archivos exportados incluyen los secretos** de las requests tal como están.
- **Los scripts `pm.*` corren solo al enviar desde el editor**, no en flujos ni en pruebas de estrés. No hay `pm.sendRequest` ni `require()`.
- **Digest, AWS v4 y JWT se firman una vez por request preparada**: en estrés, todos los VUs reusan la misma firma (un nonce Digest de un solo uso fallará).
- **MQTT no está.** Tampoco el jar de cookies persistente ni el autocompletado de `{{variables}}`.

## Pendiente

1. Transporte gRPC (`tonic` + `prost-reflect`) y MQTT (`rumqttc`).
2. Scripts `pm.*` también en flujos; jar de cookies; autocompletado de `{{variables}}`.
3. Registrar la app en Google y Microsoft y cargar los client IDs como secretos del repositorio ([cuentas-oauth.md](cuentas-oauth.md)).
4. Probar los instaladores de Windows y Linux, y correr los pipelines exportados en GitHub y Azure.
5. Sumar `core/reports.ts` y `core/agentContext.ts` a `npm run test:core` (hoy cubre importadores, generación de código, CSV, Socket.IO, visor JSON, scripts y MCP).
6. Guardar los resultados de las pruebas de estrés para verlos en Reportes.
7. Firmar los instaladores y pasar al plugin de actualización de Tauri.

## Guía para cambios frecuentes

**Agregar un texto a la interfaz.** Agrégalo en `src/i18n/locales/es.ts`, que define el tipo `Dict`, y en los otros cinco idiomas. `tsc` falla si falta alguno o si el código usa una clave que no existe.

**Agregar un tipo de documento guardado.** Súmalo a `DocKind` en `src-tauri/src/domain/ports/storage_repo.rs` y, si debe viajar en el export y en la nube, a `DocKind::WORKSPACE`. En el frontend, a `DocKind` en `src/services/tauriApi.ts` y a `loadWorkspace` en `src/hooks/useWorkspace.ts`.

**Agregar un comando de Rust.** Escríbelo en `src-tauri/src/commands/`, regístralo en `lib.rs` y expónlo en `src/services/tauriApi.ts`, que es el único lugar del frontend que llama a `invoke`.

**Cambiar las metas de estrés.** El dominio está en `src-tauri/src/domain/entities/stress.rs`, la detención en `application/run_stress_test.rs` y la traducción a k6 en `infrastructure/stress/k6_exporter.rs`. Las tres tienen pruebas.

**Publicar una versión.** Sube la versión en `package.json`, `tauri.conf.json` y `Cargo.toml`, haz commit y publica una etiqueta `v…`. El workflow `release.yml` hace el resto.
