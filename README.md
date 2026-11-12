# KIMCO ERP

Plataforma de gestión de KIMCO:

- **Usuarios** con roles y permisos.
- **CRM:** contactos web, clientes, visitas y seguimientos.
- **Ventas:** productos y cotizaciones. Cada cotización aprobada es un trabajo que se cierra adjuntando la factura emitida en el sistema de facturación.
- **Operaciones:** agenda de retiros, entregas y trabajos en terreno.
- **App de terreno** (`/terreno`, instalable en el celular): conteo y fotos de cada movimiento de neumáticos, y registro de cada rueda trabajada.
- **Reportes:** trabajo por cliente (ruedas trabajadas, monto aprobado y facturado).

| Capa | Tecnología |
|------|------------|
| Backend | .NET 10 · ASP.NET Core Web API · EF Core · JWT |
| Base de datos | SQL Server (EF Core, migraciones automáticas al arrancar) |
| Frontend | Angular 22 (standalone, signals, zoneless) · SCSS con design system propio |

## Estructura

```
backend/
  src/Kimco.Domain          Entidades y catálogo de permisos (Users/Permissions.cs)
  src/Kimco.Infrastructure  DbContext, migraciones, seed inicial
  src/Kimco.Api             Controladores, contratos (DTOs), autenticación
frontend/
  src/styles.scss           Design system (tokens, botones, tablas, formularios…)
  src/app/core              Modelos, servicios API, auth, formatos
  src/app/shared            Componentes base (icon, avatar, dialog, empty state)
  src/app/layout            Shell (sidebar + topbar)
  src/app/features          auth · dashboard · admin (usuarios, roles) · crm
```

## Cómo ejecutar (desarrollo)

Requisito: un SQL Server local. Por defecto usa `.\SQLEXPRESS` con autenticación de Windows y la base `CRMAPP_Dev`, que se crea sola; se cambia en `ConnectionStrings:Default` de `appsettings.Development.json`.

Terminal 1 — API en `http://localhost:5299` (crea la BD, aplica migraciones y carga datos demo):

```bash
cd backend/src/Kimco.Api && dotnet run --launch-profile http
```

Terminal 2 — Frontend en `http://localhost:4200` (redirige `/api` al backend):

```bash
cd frontend && npm install && npm start
```

El usuario administrador inicial y su contraseña de desarrollo están en `backend/src/Kimco.Api/appsettings.Development.json` (sección `Seed`). Cámbiala después de ingresar.

## Módulos

### Usuarios y roles
- Cada usuario tiene **un rol**; cada rol es un conjunto de **permisos** que se editan desde *Roles y permisos*.
- Para "ir acotando" roles a medida que crece la plataforma, se agregan permisos nuevos en `Kimco.Domain/Users/Permissions.cs` (y su espejo `Perm` en `frontend/src/app/core/auth.ts`). El rol **Administrador** (de sistema) los recibe automáticamente.
- `crm.viewall` controla la visibilidad: sin él, cada ejecutivo ve solo lo asignado a él (más los contactos web sin asignar).
- Protecciones: no se puede desactivar al último administrador ni a uno mismo; login con límite de intentos.

### CRM
- **Contactos web (leads)**: bandeja por estado (Nuevo → Contactado → Calificado → Convertido / Descartado), asignación, historial y conversión a cliente (nuevo o existente).
- **Clientes**: ficha con contactos, historial de actividad (notas, visitas, llamadas, correos, reuniones, WhatsApp) y seguimientos. Validación de RUT chileno.
- **Registrar visita**: en una sola pantalla se elige o crea el cliente, se agregan las personas con las que se habló, las notas y si requiere seguimiento (con fecha, responsable y prioridad).
- **Seguimientos**: agenda agrupada (Atrasados / Hoy / Mañana / Próximos 7 días / Más adelante). Al completar uno se registra el resultado y se puede agendar el siguiente paso.

### Cotizaciones y trabajos
Flujo: **Borrador → Enviada → Aprobada → En curso → Completada** (también *Rechazada* o *Anulada*).
- **Líneas:** productos del catálogo o líneas libres, con descuento por línea. Precios netos; el IVA de 19 % se calcula al final (configurable en `Sales:TaxRate`). Los productos con "cuenta ruedas" fijan cuántas ruedas se esperan.
- **Impresión:** *Imprimir / PDF* genera la cotización con el logo para enviarla al cliente.
- **Paso a "En curso":** ocurre solo, con el primer movimiento o la primera rueda registrada en terreno.
- **Cierre:** al **adjuntar la factura** (número, fecha, monto y PDF) el trabajo queda *Completada*. Si la factura se anula, se puede quitar y el trabajo se reabre.
- **Neumáticos con Kimco:** se calcula con los retiros y recepciones menos las entregas, para saber siempre cuántos neumáticos del cliente tiene Kimco.

### Agenda y app de terreno
- **Agenda semanal:** retiros, entregas, trabajos en terreno y recepciones en taller, con responsable, dirección y neumáticos esperados.
- **App en el celular (`/terreno`):** muestra al técnico sus agendamientos y trabajos activos. Cada trabajo indica su etapa en terreno (*Por comenzar → En trabajo → Por entregar → Terreno listo*) y el siguiente paso; los que están en *Terreno listo* quedan aparte esperando que administración adjunte la factura. El técnico no cierra trabajos. Al registrar el retiro o la entrega, con conteo, quién entrega o recibe, y fotos, la cita se marca como realizada.
- **Cada rueda:** patente (si es nueva, el vehículo se crea en la ficha del cliente), posición, marca, medida, DOT, producto y fotos. *Guardar y siguiente* conserva el vehículo y el neumático y pasa a la siguiente posición libre.
- **Fotos:** se comprimen en el celular (≈40 KB) y se guardan en `Storage:Folder`. Se ven mediante enlaces firmados que vencen en 4 horas.

## Recibir contactos desde la web (formulario del sitio Kimco)

Cada envío del formulario del sitio llega a **CRM › Contactos web** como contacto *Nuevo*.

- **En el CRM:** *Configuración › Formulario web* muestra la URL, la clave del sitio, los sitios autorizados, el código listo para copiar (JavaScript, HTML puro o PHP) y un botón para enviar una prueba.
- **Conectar el formulario que el sitio ya tiene (recomendado para el sitio HTML de Kimco):** agregar `data-kimco-crm data-kimco-key="<clave>"` al `<form>` y antes de `</body>` la línea `<script src="https://<api>/web/kimco-crm.js" defer></script>`. El script ([integracion-web/kimco-crm.js](integracion-web/kimco-crm.js)) reconoce campos en español o inglés (nombre, apellido, correo, telefono, empresa, asunto, mensaje…), agrega cualquier otro campo al mensaje, inserta la trampa anti-spam y muestra el resultado. Opcionales: `data-kimco-redirect="/gracias.html"` y `data-kimco-subject="…"`. Ejemplo: [integracion-web/ejemplo-sitio-existente.html](integracion-web/ejemplo-sitio-existente.html) (en desarrollo: http://localhost:5299/demo/ejemplo-sitio-existente.html).
- **Formulario nuevo listo para usar:** [integracion-web/formulario-kimco.html](integracion-web/formulario-kimco.html), con diseño, validaciones, mensajes de éxito/error y captura de campañas (`utm_*`). En desarrollo se abre en http://localhost:5299/demo/formulario-kimco.html.

Endpoint: `POST /api/public/leads`

| Formato | Clave del sitio | Respuesta |
|---|---|---|
| JSON (`fetch`) | cabecera `X-Api-Key` | `202` con `{ ok, message }`, o `400` con `errors` en español |
| Formulario HTML (`application/x-www-form-urlencoded`) | campo oculto `_key` | redirige a `WebLeads:ThankYouUrl` o muestra una página de gracias |

Campos: `name` (obligatorio), `email` o `phone` (al menos uno), `company`, `subject`, `message`, `page`, `utmSource`, `utmMedium`, `utmCampaign` y `website` (trampa anti-spam, siempre vacío).

Comportamiento:
- **Sin duplicados:** si la misma persona (mismo correo) vuelve a escribir y su contacto sigue abierto, el mensaje se agrega a su historial como *Nuevo mensaje desde la web* en vez de crear otro contacto.
- **Seguridad:** solo los sitios en `WebLeads:AllowedOrigins` pueden enviar desde el navegador (CORS + validación de `Origin`); límite de 20 envíos cada 10 minutos por IP; los envíos de bots que llenan el campo trampa se descartan en silencio.
- La clave queda visible en el código de la página: identifica al formulario, no es un secreto. Si el sitio procesa el formulario en su propio servidor, conviene reenviarlo desde ahí (ejemplo PHP en el CRM).

Configuración (`appsettings` o variables de entorno, sección `WebLeads`):

```json
"WebLeads": {
  "ApiKey": "<clave larga y aleatoria>",
  "AllowedOrigins": [ "https://www.kimco.cl", "https://kimco.cl" ],
  "ThankYouUrl": "https://www.kimco.cl/gracias",
  "PublicApiUrl": "https://api.kimco.cl"
}
```

## Publicar en producción (IIS en AWS + win-acme)

Guía paso a paso: **[deploy/PUBLICAR-IIS.md](deploy/PUBLICAR-IIS.md)**. Resumen:

1. `.\deploy\1-generar-paquete.ps1` (en el PC) → genera un `.zip` con el CRM y la API compilados.
2. `2-instalar-en-servidor.ps1` (en el servidor, la primera vez) → crea el sitio IIS, las carpetas, los permisos y las claves aleatorias.
3. win-acme → certificado HTTPS con renovación automática.
4. `3-actualizar-en-servidor.ps1` → cada nueva versión, con respaldo de la anterior.

En producción un solo sitio sirve el CRM, la API y `/web/kimco-crm.js`. Los datos van a SQL Server en AWS (RDS o EC2). La cadena de conexión y las claves viven solo en el `appsettings.Production.json` del servidor. Respaldos: los automáticos de RDS, o `Backup:Folder` para SQL Express en EC2.

Para agregar cambios de base de datos en el futuro:

```bash
cd backend && dotnet ef migrations add NombreDelCambio -p src/Kimco.Infrastructure -s src/Kimco.Api -o Data/Migrations
```
