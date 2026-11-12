/* =============================================================================
   KIMCO ERP — Limpiar datos de prueba (base CRMAPP)

   Borra: clientes, contactos de clientes, contactos web, historial, seguimientos,
          cotizaciones (con sus líneas), vehículos, ruedas registradas,
          movimientos de neumáticos, agendamientos y el registro de fotos/facturas.
   NO borra: usuarios, roles ni permisos (puedes seguir ingresando igual).
   Opcional: productos (ver @BorrarProductos).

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

DECLARE @Confirmar           bit = 0;   -- 0 = solo vista previa · 1 = BORRAR DE VERDAD
DECLARE @BorrarProductos     bit = 0;   -- 1 = también borra el catálogo de productos
DECLARE @ReiniciarNumeracion bit = 1;   -- 1 = la próxima cotización vuelve a ser COT-000001

DECLARE @r TABLE (Orden int IDENTITY, Tabla sysname, Registros int);

BEGIN TRANSACTION;

-- El orden respeta las relaciones entre tablas: primero lo que depende de otras.
DELETE FROM dbo.Files;           INSERT @r VALUES ('Fotos y facturas (registro)', @@ROWCOUNT);
DELETE FROM dbo.Activities;      INSERT @r VALUES ('Historial (actividades)',     @@ROWCOUNT);
DELETE FROM dbo.FollowUps;       INSERT @r VALUES ('Seguimientos',                @@ROWCOUNT);
DELETE FROM dbo.TireMovements;   INSERT @r VALUES ('Movimientos de neumáticos',   @@ROWCOUNT);
DELETE FROM dbo.WheelRecords;    INSERT @r VALUES ('Ruedas registradas',          @@ROWCOUNT);
DELETE FROM dbo.Appointments;    INSERT @r VALUES ('Agendamientos',               @@ROWCOUNT);
DELETE FROM dbo.QuoteLines;      INSERT @r VALUES ('Líneas de cotización',        @@ROWCOUNT);
DELETE FROM dbo.QuoteMaterials;  INSERT @r VALUES ('Materiales usados',           @@ROWCOUNT);
DELETE FROM dbo.Quotes;          INSERT @r VALUES ('Cotizaciones',                @@ROWCOUNT);
DELETE FROM dbo.Vehicles;        INSERT @r VALUES ('Vehículos',                   @@ROWCOUNT);
DELETE FROM dbo.Leads;           INSERT @r VALUES ('Contactos web',               @@ROWCOUNT);
DELETE FROM dbo.ClientContacts;  INSERT @r VALUES ('Contactos de clientes',       @@ROWCOUNT);
DELETE FROM dbo.Clients;         INSERT @r VALUES ('Clientes',                    @@ROWCOUNT);

IF @BorrarProductos = 1
BEGIN
    DELETE FROM dbo.Products;    INSERT @r VALUES ('Productos',                   @@ROWCOUNT);
END

IF @ReiniciarNumeracion = 1
    ALTER SEQUENCE dbo.QuoteNumbers RESTART WITH 1;

SELECT Tabla, Registros FROM @r ORDER BY Orden;
SELECT COUNT(*) AS [Usuarios que se conservan] FROM dbo.Users;

IF @Confirmar = 1
BEGIN
    COMMIT TRANSACTION;
    PRINT 'LISTO: datos de prueba eliminados. Usuarios, roles y permisos se conservaron.';
END
ELSE
BEGIN
    ROLLBACK TRANSACTION;
    PRINT 'VISTA PREVIA: no se borró nada. Cambia @Confirmar = 1 para borrar de verdad.';
END

/* =============================================================================
   DESPUÉS DE BORRAR: archivos en el disco del servidor IIS
   Las fotos y facturas están en C:\KimcoCRM\archivos. En PowerShell como
   administrador (borra su contenido, no la carpeta, para conservar los permisos):

     Get-ChildItem C:\KimcoCRM\archivos -Recurse -File | Remove-Item -Force
     Get-ChildItem C:\KimcoCRM\archivos -Directory | Remove-Item -Recurse -Force
   ============================================================================= */
