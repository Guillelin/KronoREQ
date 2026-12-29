<p align="center">
  <img src="docs/img/banner.svg" alt="KronoREQ, con su mascota Krono" width="100%">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/versión-0.2.0-5eead4" alt="Versión 0.2.0">
  <img src="https://img.shields.io/badge/Tauri-2-24c8db" alt="Tauri 2">
  <img src="https://img.shields.io/badge/Rust-estable-e5b454" alt="Rust estable">
  <img src="https://img.shields.io/badge/React-19-4cc3e8" alt="React 19">
  <img src="https://img.shields.io/badge/TypeScript-7-3178c6" alt="TypeScript 7">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licencia-MIT-3ecf8e" alt="Licencia MIT"></a>
</p>

<p align="center">
  <a href="#qué-puedes-hacer">Qué puedes hacer</a> ·
  <a href="#pruebas-de-estrés">Pruebas de estrés</a> ·
  <a href="#instalación">Instalación</a> ·
  <a href="#desarrollo">Desarrollo</a> ·
  <a href="#arquitectura">Arquitectura</a> ·
  <a href="docs/MEMORIA.md">Memoria técnica</a>
</p>

KronoREQ es un cliente de APIs de escritorio para REST, GraphQL y SOAP, con flujos encadenados y un motor de pruebas de carga propio. Corre en tu equipo, sin cuentas ni servidores intermedios: tus colecciones viven en una base local y las pruebas de carga salen desde tu máquina.

![Inicio de KronoREQ: atajos, requests recientes y lo que requiere tu atención](docs/img/inicio.png)

## Qué puedes hacer

| | |
|---|---|
| **Empezar en un segundo** | El **Inicio** retoma tus requests recientes, avisa de lo que falló y crea una request con solo pegar una URL o un comando cURL. |
| **Probar cualquier API** | REST, GraphQL (con introspección), SOAP (importa el WSDL y arma el sobre), WebSocket, Socket.IO y servidores MCP. |
| **Traer lo que ya tienes** | Importa colecciones de Postman (v1, v2.0, v2.1, entornos y exportación completa), OpenAPI 3, Swagger 2, HAR, Insomnia y Bruno, en JSON o YAML. |
| **Organizar sin repetirte** | Colecciones y carpetas con auth heredable: Bearer, API key, Basic, Digest, OAuth 2, JWT firmado (HS256/384/512), AWS Signature v4 y WS-Security. |
| **Variables que se llenan solas** | Entornos con `{{variables}}` y extractores por JSONPath, XPath o header que guardan valores de la respuesta. |
| **Validar sin código… o con código** | Aserciones visuales de status, tiempo, campos y contenido, o scripts en JavaScript antes y después de enviar con la API `pm.*` de Postman (`pm.test`, `pm.expect`, variables y consola). |
| **Ver cualquier respuesta** | JSON con filtro por ruta (`$.items[*].id`) y sin perder dígitos en números grandes; vista previa de HTML, imágenes, PDF, audio y video. |
| **Enviar archivos** | Un archivo como cuerpo o adjunto en campos form-data. |
| **Llevar la request a tu código** | Genera el código en 22 lenguajes y librerías: cURL, HTTPie, wget, PowerShell, fetch, axios, Python, Go, Java, Kotlin, C#, PHP, Ruby, Swift, Rust, Dart, C, R y HTTP. |
| **Encadenar pasos** | **Flujos** que pasan el token o el id de un paso al siguiente, con pausa entre pasos, datos desde CSV o JSON (una vuelta por fila), «Repetir fallidos» y resultados exportables. |
| **Ponerlas bajo carga** | Usuarios virtuales, metas en porcentaje, detención automática y qué hacer ante caídas o timeouts. [Más abajo](#pruebas-de-estrés). |
| **Llevarlo a CI/CD** | Exporta la prueba como script k6 o como pipeline de GitHub Actions o Azure DevOps. |
| **Ver cómo va todo** | **Reportes** del historial: envíos por día, % de éxito, promedio y p95 de cada request. |
| **Darle contexto a tu IA** | Genera un documento con tus APIs para Claude, Copilot u otro agente, con los secretos ocultos. |
| **Llevártelo a otro equipo** | **Exportar todo** a JSON o YAML, o una sola colección, flujo o prueba. Respaldo opcional en Google Drive, OneDrive o un servidor propio. |
| **Aprender mientras usas** | Ayuda animada, tutoriales de flujos y estrés, explicaciones junto a cada concepto y APIs públicas de ejemplo. |
| **Ponerlo a tu gusto** | Seis idiomas, tema claro u oscuro, alto contraste, paneles redimensionables y paleta de comandos (Ctrl K). |

Y te acompaña **Krono**, que envía tu request, celebra cuando todo sale bien y se entristece si algo falla.

![Una request REST con su respuesta, aserciones y variables extraídas](docs/img/request.png)

### Protocolos

| Protocolo | Enviar | Extras |
|---|:---:|---|
| REST | ✓ | JSON, XML, texto o form-data; árbol de la respuesta; tiempos por fase |
| GraphQL | ✓ | Introspección del esquema y variables |
| SOAP 1.1 y 1.2 | ✓ | Importa el WSDL, arma el sobre y muestra los SOAP Fault |
| WebSocket y Socket.IO | ✓ | Conexión en vivo, mensajes o eventos, y el tráfico con búsqueda |
| MCP (Streamable HTTP) | ✓ | Se conecta, lista las herramientas del servidor y las llama con argumentos JSON |
| gRPC | – | El editor ya captura `.proto`, servicio y mensaje; el envío llega en una próxima versión |

Los tokens JWT de las respuestas se pueden inspeccionar: encabezado, contenido y vencimiento.

## Pruebas de estrés

Elige la request, cuántos usuarios virtuales simular y cuándo se considera que la prueba falla. KronoREQ la ejecuta con su propio motor, con métricas en vivo cada segundo.

![Prueba de estrés: métricas en vivo, veredicto y configuración en tres pasos](docs/img/estres.png)

| Paso | Qué defines |
|---|---|
| **1. Qué probar** | La request y, si hace falta, un setup que se ejecuta una vez antes (por ejemplo, el login que entrega el token) |
| **2. Cuánta carga** | El perfil (Smoke, Load, Stress o Spike), el máximo de usuarios virtuales, la duración y la rampa |
| **3. Cuándo falla** | Metas como «el 95 % responde en menos de 500 ms», el promedio máximo y el límite de fallas en % |

Si activas **Detener y reprobar**, la prueba se corta sola en cuanto se incumple una meta y dice cuál fue. Desde el segundo 5 y con al menos 20 requests, para que un arranque lento no la haga fallar.

**Seguir la prueba ante caídas o timeouts** decide qué pasa si el servidor se cae (sin conexión o error 5xx) o una request supera el **tiempo máximo por request**:

| Casilla | Qué pasa |
|---|---|
| Activa (por defecto) | La caída se cuenta como falla y la prueba sigue hasta el final |
| Desactivada | La primera caída o timeout mata la prueba, que sale reprobada con el motivo |

El script k6 exportado hace lo mismo (`exec.test.abort()`).

### En tu pipeline

**Exportar para CI/CD…** genera uno de estos archivos:

| Archivo | Para qué |
|---|---|
| `kronoreq-load-test.js` | Script de [k6](https://k6.io) equivalente, con las mismas metas y la misma detención automática |
| `kronoreq-load-test.yml` | Workflow de GitHub Actions: guárdalo en `.github/workflows/` y corre la prueba en cada push a `main` |
| `azure-pipelines.yml` | Pipeline de Azure DevOps, en la raíz del repositorio |

Los pipelines llevan el script dentro y lo ejecutan con Docker (`grafana/k6`). Si no se cumple una meta, el pipeline falla.

## Más allá de las requests

<table>
  <tr>
    <td width="50%"><img src="docs/img/reportes.png" alt="Reportes: envíos por día y estadísticas por request"></td>
    <td width="50%"><img src="docs/img/agentes.png" alt="Contexto para agentes: documento Markdown con las APIs del workspace"></td>
  </tr>
  <tr>
    <td><strong>Reportes.</strong> Últimas 24 horas, 7 o 30 días: enviadas, éxito, promedio, p95 y fallidas, por día y por request.</td>
    <td><strong>Contexto para agentes.</strong> Un Markdown con endpoints, auth, variables y flujos. Guárdalo como <code>AGENTS.md</code> o <code>CLAUDE.md</code>.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/img/integraciones.png" alt="Integraciones: CI/CD, nube, archivos e IA"></td>
    <td width="50%"><img src="docs/img/flujos.png" alt="Flujos: pasos encadenados con variables"></td>
  </tr>
  <tr>
    <td><strong>Integraciones.</strong> GitHub Actions, Azure DevOps, k6, Google Drive, OneDrive, servidor propio y archivos.</td>
    <td><strong>Flujos.</strong> Cada paso usa las variables que extrajo el anterior.</td>
  </tr>
</table>

## Instalación

Descarga el archivo de tu sistema desde [Releases](https://github.com/Guillelin/KronoREQ/releases):

| Sistema | Archivo | Cómo instalar |
|---|---|---|
| Windows | `KronoREQ_…_x64-setup.exe` o `.msi` | Ábrelo y sigue el asistente |
| macOS (Intel y Apple) | `KronoREQ_…_universal.dmg` | Arrastra KronoREQ a Aplicaciones |
| Ubuntu y Debian | `.deb` | Doble clic |
| Fedora | `.rpm` | Doble clic |
| Otras distribuciones | `.AppImage` | Dale permiso de ejecución y ábrelo |

> [!NOTE]
> Los instaladores no están firmados con un certificado. En Windows, SmartScreen: **Más información → Ejecutar de todas formas**. En macOS: **Ajustes del Sistema → Privacidad y seguridad → Abrir igualmente**.

### Primeros pasos

1. En el **Inicio**, pulsa **APIs de ejemplo**: instala una colección con PokéAPI, JSONPlaceholder y más, lista para enviar.
2. Elige una request y pulsa **Enviar** (Ctrl Enter).
3. Abre **Estrés**, elige esa request y pulsa **Iniciar prueba**.

> [!TIP]
> El botón **?** abre la ayuda, con un recorrido por la app y los tutoriales de flujos y de estrés.

### Llevar tu trabajo a otro equipo

**Exportar todo** guarda colecciones, flujos, entornos y la prueba de estrés en un archivo JSON o YAML. En el otro equipo, **Importar** lo carga. También puedes exportar solo una colección (botón **⇩** en la barra lateral), un flujo o la prueba de estrés, que lleva consigo la colección de su request.

### Publicar una versión

Actualiza la versión en `package.json`, `src-tauri/tauri.conf.json` y `src-tauri/Cargo.toml`, haz commit y súbelo. Después crea la etiqueta y publícala:

```sh
git tag -a v0.2.0 -m "KronoREQ 0.2.0"
git push origin v0.2.0
```

GitHub Actions corre las pruebas, compila los instaladores de los tres sistemas y publica la release. La app instalada la detecta y avisa que hay una versión nueva.

## Desarrollo

**Requisitos**

- Node.js 22 o posterior
- [Rust estable](https://rustup.rs)
- **Windows:** Visual Studio o Build Tools con *Desarrollo para el escritorio con C++*
- **macOS:** `xcode-select --install`
- **Linux:** `libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `libssl-dev` y `libdbus-1-dev`

```sh
npm install
npm run tauri dev      # desarrollo con recarga en caliente
npm run tauri build    # ejecutable e instaladores del sistema actual
```

**Pruebas**

```sh
npm run typecheck      # tipos del frontend
npm run test:rust      # backend: motor de carga, k6, pipelines, SOAP, auth, WebSocket, archivos, almacenamiento
npm run test:core      # frontend: importadores, código generado, CSV, Socket.IO, visor JSON, scripts pm.* y MCP
```

**Respaldo en la nube.** Google Drive y OneDrive necesitan registrar la app una vez en cada proveedor. Los pasos están en [docs/cuentas-oauth.md](docs/cuentas-oauth.md). Sin ese registro, esos botones aparecen deshabilitados y todo lo demás funciona igual.

## Arquitectura

Arquitectura limpia en el backend: las dependencias apuntan siempre hacia el dominio. El frontend habla con él solo a través de un puente tipado.

```mermaid
flowchart LR
  subgraph F["Frontend · React"]
    UI["components"] --> ST["store · hooks"] --> CO["core"]
    ST --> API["services/tauriApi"]
  end
  subgraph B["Backend · Rust"]
    C["commands"] --> A["application"] --> D["domain"]
    I["infrastructure"] --> D
    C --> I
  end
  API -- "invoke()" --> C
  I --> X["HTTP · SQLite · llavero del sistema · k6"]
```

| Capa | Backend (`src-tauri/src`) | Frontend (`src`) |
|---|---|---|
| **Dominio** | Entidades (request, auth, flujo, estrés) y puertos | `core/`: tipos, árbol de colecciones, reportes y contexto para agentes |
| **Aplicación** | Ejecutar requests, flujos y pruebas de carga; variables y aserciones | `store/` y `hooks/` |
| **Infraestructura** | Protocolos, motor de carga en Tokio, SQLite, nube y llavero | `services/tauriApi.ts` |
| **Entrada** | `commands/` | `components/` |
| **Composición** | `lib.rs` | `App.tsx` |

El porqué de cada decisión está en la [memoria técnica](docs/MEMORIA.md).

### Privacidad y seguridad

- Tus colecciones, entornos e historial se guardan en una base SQLite local, en la carpeta de datos de la app.
- La sesión de la nube se guarda en el llavero del sistema (Llavero de macOS, Administrador de credenciales de Windows o Secret Service en Linux), nunca en archivos.
- KronoREQ no envía datos de uso. Solo se conecta a las APIs que tú pruebas, a tu nube si la conectas y a las releases públicas de GitHub para avisar de versiones nuevas. No descarga ni instala nada por su cuenta.
- El contexto para agentes reemplaza tokens, claves y contraseñas por `•••`. Los archivos de **Exportar** sí los incluyen tal como están: trátalos como datos sensibles.

## Licencia

KronoREQ se distribuye con la [licencia MIT](LICENSE): puedes usarlo, modificarlo y redistribuirlo si conservas el aviso de copyright.

---

<p align="center">
  Hecho por <strong>Guillermo Díaz Lucero</strong><br>
  © 2026 Guillermo Díaz Lucero
</p>
