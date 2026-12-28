# Cuentas y respaldo en la nube (Google Drive / OneDrive)

El usuario pulsa **Continuar con Google** o **Continuar con Microsoft**, inicia sesión en la página del proveedor
(KronoREQ nunca ve su contraseña) y su workspace se guarda en **su propio** almacenamiento:

| Cuenta | Dónde queda el archivo `kronoreq-workspace.json` | Permiso que pide KronoREQ |
|---|---|---|
| Gmail / Google Workspace | Google Drive › KronoREQ | `drive.file`: solo archivos creados por KronoREQ |
| Outlook / Hotmail / Microsoft 365 | OneDrive › Aplicaciones › KronoREQ | `Files.ReadWrite.AppFolder`: solo su carpeta |

Para que esos botones funcionen, KronoREQ tiene que estar **registrado una vez** en cada proveedor. El resultado son
unos identificadores (client IDs) que se inyectan al compilar. Sin ellos la app funciona igual, pero los botones
aparecen deshabilitados con el aviso «Esta versión aún no tiene habilitado el acceso…».

## Cómo funciona (para revisar la seguridad)

- OAuth 2.0 para apps nativas (RFC 8252): se abre el **navegador del sistema** con PKCE (S256) y un `state` aleatorio.
- El proveedor redirige a `http://127.0.0.1:<puerto aleatorio>`, donde KronoREQ escucha solo mientras dura el inicio
  de sesión (máximo 5 minutos o hasta pulsar Cancelar).
- El correo se lee del `id_token`. El **refresh token** se guarda en el llavero del sistema (Llavero de macOS,
  Administrador de credenciales de Windows, Secret Service en Linux), nunca en SQLite ni en archivos. «Cerrar sesión» lo borra.
- Código: `src-tauri/src/infrastructure/cloud/` (`oauth.rs`, `google_drive.rs`, `onedrive.rs`, `vault.rs`).

## 1. Google (Gmail → Google Drive)

1. Entra a <https://console.cloud.google.com/> y crea un proyecto, por ejemplo «KronoREQ».
2. **APIs y servicios › Biblioteca**: habilita **Google Drive API**.
3. **Pantalla de consentimiento de OAuth** (Google Auth Platform):
   - Tipo de usuario: **Externo**. Nombre: KronoREQ, correo de soporte y, si quieres, el logo (`app-icon.svg`).
   - Permisos (scopes): `openid`, `.../auth/userinfo.email` y `.../auth/drive.file`.
4. **Clientes › Crear cliente › Tipo: App de escritorio**. Copia el **ID de cliente** y el **Secreto del cliente**.
   - En apps de escritorio Google no considera confidencial ese «secreto» (va dentro del instalador); la seguridad
     la da PKCE.
5. Mientras la app esté en modo **Prueba**, solo pueden entrar las cuentas que agregues como usuarios de prueba, y
   Google hace caducar sus sesiones a los pocos días. Para abrirla a todos, **publica** la app en la misma pantalla.
   Los permisos usados no están en la lista de «restringidos» de Google, así que la revisión debería ser la liviana
   (marca y dominio), pero revisa lo que pida la consola en ese momento.

## 2. Microsoft (Outlook / Hotmail / 365 → OneDrive)

1. Entra a <https://portal.azure.com/> › **Microsoft Entra ID › Registros de aplicaciones › Nuevo registro**.
2. Tipos de cuenta: **Cuentas en cualquier directorio organizativo y cuentas personales de Microsoft**
   (así funcionan tanto Outlook/Hotmail como cuentas de empresa).
3. URI de redirección: plataforma **Cliente público/nativo (móvil y escritorio)** con el valor `http://127.0.0.1`.
   Microsoft ignora el puerto en redirecciones de loopback, que es lo que usa KronoREQ. Si el portal no acepta la IP,
   registra `http://localhost` y avísame: es un cambio de una línea en `oauth.rs`.
4. **Autenticación › Permitir flujos de clientes públicos: Sí.**
5. **Permisos de API › Microsoft Graph › Delegados**: `Files.ReadWrite.AppFolder`, `offline_access`, `openid`,
   `email`, `profile`. No requieren consentimiento de administrador.
6. Copia el **Id. de aplicación (cliente)**. Microsoft no necesita secreto para apps de escritorio.

## 3. Compilar con los identificadores

En tu equipo (desarrollo):

```bash
export KRONOREQ_GOOGLE_CLIENT_ID="xxxx.apps.googleusercontent.com"
export KRONOREQ_GOOGLE_CLIENT_SECRET="GOCSPX-xxxx"
export KRONOREQ_MICROSOFT_CLIENT_ID="00000000-0000-0000-0000-000000000000"
npm run tauri dev
```

En GitHub (instaladores oficiales): **Settings › Secrets and variables › Actions › New repository secret**, con esos
mismos tres nombres. `.github/workflows/release.yml` ya los pasa al compilar.

## 4. Futuro: KronoREQ Cloud

La opción «Servidor propio (avanzado)» es el punto de entrada para nuestros servidores. Hoy un servidor compatible solo
necesita:

- `PUT  {servidor}/workspace` con `Authorization: Bearer <token>` y el workspace en JSON (el mismo formato de Exportar).
- `GET  {servidor}/workspace` con el mismo header, que devuelve ese JSON.

Cuando exista KronoREQ Cloud se agrega como un proveedor más en `CloudProvider` (por ejemplo, con su propio OAuth),
sin cambiar la interfaz ni el resto de la app.
