# Publicar Kimco CRM en IIS (AWS) con SQL Server y certificado win-acme

Un solo sitio IIS (por ejemplo **https://crm.kimco.cl**) sirve todo, y los datos van a tu **SQL Server en AWS** (RDS o un SQL Server instalado en EC2):

| Ruta | Qué es |
|---|---|
| `https://crm.kimco.cl/` | El CRM (Angular) |
| `https://crm.kimco.cl/api/...` | La API |
| `https://crm.kimco.cl/web/kimco-crm.js` | El script que conecta el formulario del sitio web de Kimco |

En el servidor IIS queda así:

```
C:\KimcoCRM\
  app\         ← la aplicación (se reemplaza en cada actualización)
    appsettings.Production.json   ← cadena de conexión y claves (NO se toca al actualizar)
    logs\
  archivos\    ← fotos de terreno y PDF de facturas (incluir en los respaldos del servidor)
  versiones\   ← copia de las últimas 5 versiones, para volver atrás
  paquetes\    ← los .zip que vas subiendo
```

> Tiempo estimado la primera vez: 45–60 minutos. Las actualizaciones posteriores toman unos 2 minutos.

---

## Paso 1 · Elegir el dominio

Usaremos **`crm.kimco.cl`**. Si prefieres otro (por ejemplo `erp.kimco.cl`), reemplázalo en todos los pasos.

## Paso 2 · DNS: apuntar el dominio al servidor IIS

1. En AWS › **EC2** › instancia IIS, revisa que tenga una **Elastic IP**. Si la IP pública cambia al reiniciar, asígnale una en *Elastic IPs › Allocate › Associate*.
2. En el proveedor del dominio `kimco.cl` (NIC Chile, Cloudflare, Route 53…) crea:

   | Tipo | Nombre | Valor |
   |---|---|---|
   | A | `crm` | *la Elastic IP del servidor IIS* |

3. Comprueba desde tu PC:

   ```powershell
   nslookup crm.kimco.cl
   ```

## Paso 3 · AWS Security Groups

**Servidor IIS** (EC2 › instancia › *Security* › Security group › *Edit inbound rules*):

| Tipo | Puerto | Origen |
|---|---|---|
| HTTP | 80 | `0.0.0.0/0` (lo usa win-acme para validar y la app para redirigir a HTTPS) |
| HTTPS | 443 | `0.0.0.0/0` |
| RDP | 3389 | **Solo tu IP** (*My IP*) |

**SQL Server** (el Security Group de la instancia RDS o del EC2 donde está SQL Server):

| Tipo | Puerto | Origen |
|---|---|---|
| MSSQL | 1433 | **El Security Group del servidor IIS** (no `0.0.0.0/0`) |

> Si SQL Server está en la **misma** máquina que IIS, no hace falta abrir el 1433. En ese caso usa `localhost` (o `.\SQLEXPRESS`) como servidor en el paso 7.

En el servidor IIS, si el firewall de Windows está activo:

```powershell
New-NetFirewallRule -DisplayName "HTTP/HTTPS (IIS)" -Direction Inbound -Protocol TCP -LocalPort 80,443 -Action Allow
```

## Paso 4 · Instalar .NET 10 Hosting Bundle en el servidor IIS

> ⚠️ **Servidor compartido:** si el IIS atiende otros sitios, el instalador del Hosting Bundle reinicia IIS por unos segundos y los afecta a todos. Hazlo en un horario de poco uso. Después **no ejecutes `iisreset`**: reinicia todos los sitios del servidor. Para reiniciar solo el CRM usa `Restart-WebAppPool KimcoCRM`.

1. Conéctate por RDP.
2. Descarga **ASP.NET Core Runtime 10 › Windows › Hosting Bundle** desde
   https://dotnet.microsoft.com/download/dotnet/10.0 e instálalo. Si ya está instalado, puedes saltarte este paso.
3. En PowerShell **como administrador**, comprueba:

   ```powershell
   dotnet --list-runtimes    # debe aparecer "Microsoft.AspNetCore.App 10.x"
   ```

> Si instalaste el Hosting Bundle *antes* que IIS, ejecuta el instalador otra vez y elige **Repair**.

## Paso 5 · Preparar SQL Server: base de datos y usuario

Conéctate a tu SQL Server con **SQL Server Management Studio**, usando el usuario maestro de RDS o un administrador, y ejecuta (cambia la contraseña):

```sql
-- Collation en español, sin distinguir mayúsculas NI tildes:
-- buscar "maria" encuentra "María", buscar "concepcion" encuentra "Concepción".
CREATE DATABASE CRMAPP COLLATE Modern_Spanish_CI_AI;
GO
CREATE LOGIN kimco_app WITH PASSWORD = '<<Contraseña larga y única>>', CHECK_POLICY = ON;
GO
USE CRMAPP;
CREATE USER kimco_app FOR LOGIN kimco_app;
ALTER ROLE db_owner ADD MEMBER kimco_app;   -- solo en ESTA base; la app crea y actualiza sus tablas al arrancar
GO
```

- **No crees tablas:** la aplicación las crea sola la primera vez que arranca, y también aplica los cambios de cada versión nueva.
- **Servidor a usar en el paso 7:**
  - **RDS:** el *Endpoint* de la instancia (RDS › Databases › tu instancia › *Connectivity & security*), por ejemplo `kimco-sql.abc123.us-east-1.rds.amazonaws.com`.
  - **SQL Server en EC2:** la IP privada de esa máquina, o `nombre\instancia`.

## Paso 6 · Generar el paquete (en tu PC de desarrollo)

En la carpeta del proyecto (`D:\Christian Werner\Kimco\ERP App`):

```powershell
.\deploy\1-generar-paquete.ps1
```

Crea `deploy\paquetes\KimcoCRM-AAAAMMDD-HHMM.zip` con el CRM y la API compilados y los scripts del servidor. **No incluye claves ni la cadena de conexión.**
Cópialo al servidor IIS en `C:\KimcoCRM\paquetes\`, copiando y pegando por RDP o subiéndolo a S3.

## Paso 7 · Instalar en el servidor (solo la primera vez)

En el servidor IIS, PowerShell **como administrador**:

```powershell
cd C:\KimcoCRM\paquetes
$zip = (Get-ChildItem KimcoCRM-*.zip | Sort-Object LastWriteTime -Descending)[0].FullName
Unblock-File $zip
Expand-Archive $zip -DestinationPath .\instalador -Force
powershell -ExecutionPolicy Bypass -File .\instalador\2-instalar-en-servidor.ps1 -Zip $zip -Dominio crm.kimco.cl -SqlServidor <<ENDPOINT o IP del SQL Server>>
```

El script te pedirá **la contraseña de `kimco_app`** (no se ve al escribirla). Luego:
- verifica IIS y .NET 10;
- **prueba la conexión a SQL Server** y avisa si el usuario no es `db_owner`. Si falla, no continúa;
- deja la aplicación en `C:\KimcoCRM\app\`;
- crea `appsettings.Production.json` con la cadena de conexión y **claves aleatorias nuevas**, y lo protege para que solo lo lean los administradores y el sitio;
- crea el grupo de aplicaciones y el sitio IIS **KimcoCRM** en el puerto 80;
- arranca el sitio: en ese momento se crean las tablas en SQL Server y el usuario administrador.

Al final muestra **una sola vez**:

```
Usuario administrador : admin@kimco.cl
Contraseña inicial    : Kimco-xxxxxxxx
Clave del sitio web   : kimco-web-xxxxxxxxxxxxxxxxxxxxxxxx
```

👉 **Guárdalos en un gestor de contraseñas.** La clave del sitio web también la puedes ver después en el CRM, en *Configuración › Formulario web*.

Parámetros opcionales: `-SqlBaseDatos` (por defecto `CRMAPP`), `-SqlUsuario` (por defecto `kimco_app`) y `-CorreoAdmin` (por defecto `admin@kimco.cl`).

## Paso 8 · Revisar la configuración

Abre `C:\KimcoCRM\app\appsettings.Production.json` con el Bloc de notas **como administrador** y revisa:

```json
"WebLeads": {
  "AllowedOrigins": [ "https://www.kimco.cl", "https://kimco.cl" ],   ← dominios EXACTOS del sitio web de Kimco
  "ThankYouUrl": null,                                                ← o "https://www.kimco.cl/gracias.html"
  "PublicApiUrl": "https://crm.kimco.cl"
}
```

Si cambias algo:

```powershell
Restart-WebAppPool KimcoCRM
```

## Paso 9 · Certificado HTTPS con win-acme

1. En el servidor, ejecuta `wacs.exe` **como administrador**.
2. Elige **`N: Create certificate (default settings)`**.
3. Selecciona el sitio **KimcoCRM** y el dominio **crm.kimco.cl**.
4. Acepta los términos e ingresa un correo para avisos.

win-acme crea el binding **HTTPS 443** y una **tarea programada** que renueva el certificado sola (*Programador de tareas › win-acme renew*). La aplicación ya redirige `http://` a `https://`.

> **Servidor con varios sitios en el puerto 443:** el binding del CRM debe usar **SNI** (*Requerir indicación de nombre de servidor*), para no reemplazar el certificado de los otros sitios. Compruébalo con:
> ```powershell
> Get-WebBinding -Protocol https | Select-Object @{n='Sitio';e={$_.ItemXPath -replace '.*name=.([^'']+).*','$1'}}, bindingInformation, sslFlags
> ```
> En la fila de `crm.kimco.cl`, `sslFlags` debe ser **1** (o 3). Si es 0, ábrelo en el Administrador de IIS › sitio KimcoCRM › *Enlaces* › https, y marca **Requerir indicación de nombre de servidor**.

## Paso 10 · Probar

1. Abre **https://crm.kimco.cl**: debe aparecer el login con candado.
2. Ingresa con el administrador del paso 7 y **cambia la contraseña** (menú de usuario, abajo a la izquierda › *Cambiar contraseña*).
3. Crea los usuarios del equipo en *Administración › Usuarios*.
4. En *Configuración › Formulario web* presiona **Enviar prueba**: debe aparecer en *Contactos web*.

## Paso 11 · Conectar el formulario del sitio web de Kimco

En la página de contacto del sitio:

1. En el `<form>` actual, agrega los dos atributos (con la clave del paso 7):

   ```html
   <form ... data-kimco-crm data-kimco-key="kimco-web-xxxxxxxxxxxxxxxxxxxxxxxx">
   ```

2. Antes de `</body>`:

   ```html
   <script src="https://crm.kimco.cl/web/kimco-crm.js" defer></script>
   ```

3. Publica la página, envía un mensaje de prueba desde el sitio real y verifícalo en *CRM › Contactos web*.

---

## App de terreno en el celular

La app está en **https://crm.kimco.cl/terreno**. No se descarga de ninguna tienda:

- **Android (Chrome):** abre el enlace e inicia sesión; toca **Instalar** en la barra superior o en el menú ⋮ › *Instalar app*.
- **iPhone (Safari):** abre el enlace, toca **Compartir** › **Agregar a inicio**. El botón **Instalar** de la app muestra estos pasos.

Para los técnicos, crea usuarios con el rol **«Técnico de terreno»**: al ingresar llegan directo a la app. Ven su agenda, registran retiros y entregas con conteo y fotos, y registran cada rueda trabajada.

## Logo de KIMCO

Copia el logo oficial (PNG con fondo transparente) a `frontend/public/brand/` con estos nombres, en el PC de desarrollo y antes de generar el paquete:

- `kimco-logo.png`: versión para fondos claros (pantalla de ingreso y cotización impresa).
- `kimco-logo-dark.png`: versión para fondos oscuros (menú lateral y app de terreno).

Mientras no estén, el sistema muestra el nombre KIMCO en negro y naranja.

## Actualizar a una nueva versión

1. En tu PC: `.\deploy\1-generar-paquete.ps1` y copia el `.zip` a `C:\KimcoCRM\paquetes\` del servidor.
2. En el servidor, PowerShell como administrador:

   ```powershell
   cd C:\KimcoCRM\paquetes
   $zip = (Get-ChildItem KimcoCRM-*.zip | Sort-Object LastWriteTime -Descending)[0].FullName
   Unblock-File $zip
   Expand-Archive $zip -DestinationPath .\instalador -Force
   powershell -ExecutionPolicy Bypass -File .\instalador\3-actualizar-en-servidor.ps1 -Zip $zip
   ```

El script pone el sitio en mantenimiento unos segundos, respalda la versión actual en `C:\KimcoCRM\versiones` y copia la nueva **sin tocar** `appsettings.Production.json`, los logs ni las fotos. Si la instalación es anterior al módulo de cotizaciones, crea `C:\KimcoCRM\archivos` con sus permisos y lo agrega a la configuración. Si la versión trae cambios de base de datos, se aplican solos en SQL Server al arrancar.

> **Antes de actualizar**, toma un respaldo o snapshot de la base de datos (ver abajo). Si una versión cambió tablas, volver a la versión anterior de la app no deshace esos cambios: para eso se restaura el respaldo.

## Respaldos de la base de datos

- **Amazon RDS:** activa **Automated backups** (RDS › tu instancia › *Modify* › *Backup retention period*: 7–35 días). Permite restaurar a cualquier minuto dentro de ese período. Para un respaldo puntual antes de una actualización: *Actions › Take snapshot*.
- **SQL Server en EC2 (Standard/Enterprise):** crea un *Maintenance Plan* con respaldo completo diario, o usa **AWS Backup** sobre la instancia.
- **SQL Server Express en EC2** (no tiene SQL Agent): la propia aplicación puede hacer un respaldo diario. En `appsettings.Production.json`:

  ```json
  "Backup": { "Folder": "D:\\SQLBackups", "KeepDays": 30 }
  ```

  `Folder` es una carpeta **de la máquina de SQL Server** donde la cuenta del servicio de SQL Server pueda escribir. Ojo: en RDS esta opción no funciona; déjala vacía.

## Problemas frecuentes

| Síntoma | Causa probable | Solución |
|---|---|---|
| El instalador dice "No se pudo conectar a SQL Server" | Puerto 1433 cerrado, servidor mal escrito, contraseña o base incorrectas | Revisa el paso 3 (Security Group de SQL con origen = SG del IIS) y el paso 5. Desde el servidor IIS: `Test-NetConnection <servidor> -Port 1433` debe decir `TcpTestSucceeded : True` |
| **HTTP 500.30 / 502.5** (la app no arranca) | Error de conexión a SQL, falta de permisos (`db_owner`) o un error en `appsettings.Production.json` | En `C:\KimcoCRM\app\web.config` cambia `stdoutLogEnabled="true"`, recarga la página, lee `C:\KimcoCRM\app\logs\stdout_*.log` y vuelve a `false`. También: *Visor de eventos › Aplicación* |
| **HTTP 500.19** | IIS rechaza una sección del `web.config`, o falta el Hosting Bundle | Desde el servidor: `curl.exe -s -H "Host: crm.kimco.cl" http://localhost/` muestra la sección y la línea. Si es el Hosting Bundle: paso 4 (instalar o reparar) |
| **405** al editar o eliminar en el CRM (guardar un usuario, borrar un contacto) | El módulo WebDAV de IIS intercepta PUT/DELETE | Revisa si está instalado: `Get-WindowsFeature Web-DAV-Publishing`. Si dice *Installed* y **ningún otro sitio lo usa**, quítalo: `Uninstall-WindowsFeature Web-DAV-Publishing`. Afecta a todo el servidor: consúltalo antes si hay otros sitios |
| La búsqueda no encuentra "María" al escribir "maria" | La base se creó con una collation que distingue tildes | Créala con `COLLATE Modern_Spanish_CI_AI` (paso 5). Si ya tiene datos, consulta antes de cambiarla |
| win-acme no logra validar | DNS sin propagar, puerto 80 cerrado o binding sin el dominio | Paso 2 (`nslookup`), paso 3 y binding `http crm.kimco.cl:80` en el sitio |
| El formulario del sitio dice "Origen no autorizado" (403) | El dominio del sitio no está en `AllowedOrigins` | Agrégalo exacto (con `https://` y sin `/` final) y ejecuta `Restart-WebAppPool KimcoCRM` |
| Olvidé la contraseña del administrador | — | Otro usuario con permiso *Gestionar usuarios* puede restablecerla en *Usuarios › Contraseña* |
