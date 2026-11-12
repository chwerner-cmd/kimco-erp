<#
.SYNOPSIS
  Publica una nueva versión de Kimco CRM sobre una instalación existente (en el servidor, como Administrador).

.DESCRIPTION
  1. Pone el sitio en mantenimiento (app_offline.htm) para liberar los archivos.
  2. Guarda una copia de la versión actual en C:\KimcoCRM\versiones (para volver atrás).
  3. Copia la nueva versión conservando appsettings.Production.json y los logs.
  4. Quita el mantenimiento. La base de datos se actualiza sola al arrancar (migraciones).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\3-actualizar-en-servidor.ps1 -Zip C:\KimcoCRM\paquetes\KimcoCRM-20261101-1800.zip
#>
param(
    [Parameter(Mandatory)] [string]$Zip,
    [string]$RutaBase = 'C:\KimcoCRM',
    [string]$NombreSitio = 'KimcoCRM'
)

$ErrorActionPreference = 'Stop'
$app = Join-Path $RutaBase 'app'
$fecha = Get-Date -Format 'yyyyMMdd-HHmm'
$nueva = Join-Path $env:TEMP "KimcoCRM-$fecha"
$respaldo = Join-Path $RutaBase "versiones\app-$fecha"
$offline = Join-Path $app 'app_offline.htm'

if (-not (Test-Path $Zip)) { throw "No se encontró el paquete: $Zip" }
$config = Join-Path $app 'appsettings.Production.json'
if (-not (Test-Path $config)) { throw "No hay una instalación en $app. Usa 2-instalar-en-servidor.ps1." }

# Instalaciones anteriores al módulo de cotizaciones no tienen carpeta de archivos (fotos y facturas).
# Se crea fuera de app\ (robocopy /MIR borraría lo que esté dentro) y se agrega a la configuración una sola vez.
$archivos = Join-Path $RutaBase 'archivos'
if (-not (Test-Path $archivos)) {
    New-Item -ItemType Directory -Force $archivos | Out-Null
    # PowerShell 5.1 turns a native tool's stderr into a terminating error under 'Stop'; we only want a warning here.
    $ErrorActionPreference = 'Continue'
    icacls $archivos /grant "IIS AppPool\${NombreSitio}:(OI)(CI)M" /T /Q 2>&1 | Out-Null
    $ErrorActionPreference = 'Stop'
    if ($LASTEXITCODE) { Write-Warning "No se pudo dar permiso de escritura a 'IIS AppPool\$NombreSitio' sobre $archivos. Dáselo manualmente (Modificar)." }
}
$json = Get-Content $config -Raw -Encoding UTF8 | ConvertFrom-Json
if (-not $json.PSObject.Properties['Storage'] -or -not $json.Storage.Folder) {
    Write-Host "Configurando carpeta de archivos: $archivos" -ForegroundColor Cyan
    $json | Add-Member -NotePropertyName Storage -NotePropertyValue ([pscustomobject]@{ Folder = $archivos }) -Force
    $json | ConvertTo-Json -Depth 10 | Set-Content $config -Encoding UTF8
}

Write-Host '1/4 Descomprimiendo nueva versión...' -ForegroundColor Cyan
Expand-Archive -Path $Zip -DestinationPath $nueva -Force

Write-Host '2/4 Sitio en mantenimiento y respaldo de la versión actual...' -ForegroundColor Cyan
@'
<!doctype html><html lang="es"><meta charset="utf-8"><title>Kimco CRM</title>
<body style="font-family:system-ui;display:grid;place-items:center;min-height:100vh;margin:0;background:#f5f7fb">
<div style="text-align:center"><h1>Estamos actualizando Kimco CRM</h1><p>Vuelve a intentar en un minuto.</p></div></body></html>
'@ | Set-Content $offline -Encoding UTF8
Start-Sleep -Seconds 5   # deja que IIS detenga la aplicación y libere los archivos
robocopy $app $respaldo /E /XD logs /XF app_offline.htm /NFL /NDL /NJH /NJS | Out-Null
if ($LASTEXITCODE -ge 8) { throw 'No se pudo respaldar la versión actual.' }

try {
    Write-Host '3/4 Copiando archivos nuevos...' -ForegroundColor Cyan
    robocopy $nueva $app /MIR /XD logs App_Data /XF appsettings.Production.json app_offline.htm /NFL /NDL /NJH /NJS | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy falló (código $LASTEXITCODE)" }
} catch {
    Write-Host "Error al copiar: $_. Restaurando la versión anterior..." -ForegroundColor Red
    robocopy $respaldo $app /MIR /XD logs /XF app_offline.htm /NFL /NDL /NJH /NJS | Out-Null
    throw
} finally {
    Write-Host '4/4 Quitando mantenimiento...' -ForegroundColor Cyan
    Remove-Item $offline -ErrorAction SilentlyContinue
    Remove-Item $nueva -Recurse -Force -ErrorAction SilentlyContinue
}

# Conserva solo las últimas 5 versiones guardadas.
Get-ChildItem (Join-Path $RutaBase 'versiones') -Directory | Sort-Object Name -Descending | Select-Object -Skip 5 |
    ForEach-Object { Remove-Item $_.FullName -Recurse -Force }

Write-Host "`nActualización lista. Versión anterior guardada en $respaldo" -ForegroundColor Green
Write-Host "Para volver atrás: robocopy `"$respaldo`" `"$app`" /MIR /XD logs /XF appsettings.Production.json"
exit 0   # robocopy deja códigos 1-7 que significan éxito; no confundir a quien lo ejecute
