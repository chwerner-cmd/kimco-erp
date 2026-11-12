/* =============================================================================
   KIMCO ERP — Borrar todas las cotizaciones y partir de 0 (base CRMAPP)

   Borra: cotizaciones con sus líneas y materiales, ruedas registradas,
          movimientos de neumáticos, fotos/facturas/OC (registro), el historial
          y los seguimientos ligados a cotizaciones, y los agendamientos
          ligados a cotizaciones.
   NO borra: clientes, contactos, contactos web, vehículos, productos,
             usuarios, roles, ni el historial/seguimientos/agendamientos que
             no pertenecen a una cotización (por ejemplo, visitas comerciales).

   CÓMO USARLO
   1. Haz un respaldo o snapshot de CRMAPP antes de empezar.
   2. Ejecútalo tal cual (@Confirmar = 0): es una VISTA PREVIA. Muestra cuántos
      registros se borrarían y deshace todo; no cambia nada.
   3. Si los números calzan, cambia @Confirmar a 1 y ejecútalo de nuevo.
   4. Borra las fotos y facturas del disco (ver el final de este archivo).
   ============================================================================= */

USE CRMAPP;
SET NOCOUNT ON;
SET XACT_ABORT ON;   -- ante cualquier error se deshace todo

DECLARE @Confirmar             bit = 0;   -- 0 = solo vista previa · 1 = BORRAR DE VERDAD
DECLARE @BorrarTodaLaAgenda    bit = 0;   -- 1 = también borra agendamientos sin cotización
DECLARE @ReiniciarNumeracion   bit = 1;   -- 1 = la numeración parte de nuevo en @PrimerNumero
DECLARE @PrimerNumero          int = 1002; -- la próxima cotización será COT-001002

DECLARE @r TABLE (Orden int IDENTITY, Tabla sysname, Registros int);

BEGIN TRANSACTION;

-- Las cotizaciones apuntan a sus archivos (factura, OC) y los archivos a la cotización: se corta ese lazo primero.
UPDATE dbo.Quotes SET InvoiceFileId = NULL, CustomerDocFileId = NULL;

-- Todos los archivos (fotos de ruedas y movimientos, facturas, OC) pertenecen a cotizaciones.
DELETE FROM dbo.Files;                               INSERT @r VALUES ('Fotos, facturas y OC (registro)', @@ROWCOUNT);
DELETE FROM dbo.Activities WHERE QuoteId IS NOT NULL; INSERT @r VALUES ('Historial de cotizaciones',       @@ROWCOUNT);
DELETE FROM dbo.FollowUps  WHERE QuoteId IS NOT NULL; INSERT @r VALUES ('Seguimientos de cotizaciones',    @@ROWCOUNT);
DELETE FROM dbo.TireMovements;                       INSERT @r VALUES ('Movimientos de neumáticos',       @@ROWCOUNT);
DELETE FROM dbo.WheelRecords;                        INSERT @r VALUES ('Ruedas registradas',              @@ROWCOUNT);
IF @BorrarTodaLaAgenda = 1
    DELETE FROM dbo.Appointments;
ELSE
    DELETE FROM dbo.Appointments WHERE QuoteId IS NOT NULL;
INSERT @r VALUES ('Agendamientos', @@ROWCOUNT);
DELETE FROM dbo.QuoteLines;                          INSERT @r VALUES ('Líneas de cotización',            @@ROWCOUNT);
DELETE FROM dbo.QuoteMaterials;                      INSERT @r VALUES ('Materiales usados',               @@ROWCOUNT);
DELETE FROM dbo.Quotes;                              INSERT @r VALUES ('Cotizaciones',                    @@ROWCOUNT);

IF @ReiniciarNumeracion = 1
BEGIN
    DECLARE @sql nvarchar(200) = N'ALTER SEQUENCE dbo.QuoteNumbers RESTART WITH ' + CAST(@PrimerNumero AS nvarchar(12));
    EXEC (@sql);   -- RESTART WITH no acepta variables
END

SELECT Tabla, Registros FROM @r ORDER BY Orden;
SELECT (SELECT COUNT(*) FROM dbo.Clients)  AS [Clientes que se conservan],
       (SELECT COUNT(*) FROM dbo.Vehicles) AS [Vehículos que se conservan],
       (SELECT COUNT(*) FROM dbo.Products) AS [Productos que se conservan];

IF @Confirmar = 1
BEGIN
    COMMIT TRANSACTION;
    PRINT 'LISTO: cotizaciones eliminadas. Clientes, vehículos y productos se conservaron.';
END
ELSE
BEGIN
    ROLLBACK TRANSACTION;
    PRINT 'VISTA PREVIA: no se borró nada. Cambia @Confirmar = 1 para borrar de verdad.';
END

/* =============================================================================
   DESPUÉS DE BORRAR: archivos en el disco del servidor IIS
   Las fotos, facturas y OC están en C:\KimcoCRM\archivos. En PowerShell como
   administrador (borra su contenido, no la carpeta, para conservar los permisos):

     Get-ChildItem C:\KimcoCRM\archivos -Recurse -File | Remove-Item -Force
     Get-ChildItem C:\KimcoCRM\archivos -Directory | Remove-Item -Recurse -Force
   ============================================================================= */
