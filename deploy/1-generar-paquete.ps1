<#
.SYNOPSIS
  Genera el paquete para publicar Kimco CRM en IIS (se ejecuta en el PC de desarrollo).

.DESCRIPTION
  Compila el frontend Angular y la API .NET en modo Release y deja todo junto en un .zip:
  la API sirve el CRM (wwwroot), la API (/api) y el script del sitio web (/web/kimco-crm.js).
  El paquete NO incluye appsettings.Production.json: esa configuración vive solo en el servidor.

.EXAMPLE
  .\deploy\1-generar-paquete.ps1
#>
param(
    [string]$Salida = (Join-Path $PSScriptRoot 'paquetes')
)

$ErrorActionPreference = 'Stop'
$raiz = Split-Path $PSScriptRoot -Parent
$fecha = Get-Date -Format 'yyyyMMdd-HHmm'
$temp = Join-Path $Salida "KimcoCRM-$fecha"

Write-Host '1/4 Compilando frontend (Angular)...' -ForegroundColor Cyan
Push-Location (Join-Path $raiz 'frontend')
try {
    if (-not (Test-Path 'node_modules')) { npm ci; if ($LASTEXITCODE) { throw 'npm ci falló' } }
    # La versión que muestra la app (menú lateral y terreno) es la misma fecha del nombre del paquete.
    npx ng build --configuration production --define "APP_VERSION='$fecha'"
    if ($LASTEXITCODE) { throw 'La compilación de Angular falló' }
} finally { Pop-Location }

Write-Host '2/4 Compilando API (.NET, Release)...' -ForegroundColor Cyan
dotnet publish (Join-Path $raiz 'backend\src\Kimco.Api\Kimco.Api.csproj') -c Release -o $temp --nologo
if ($LASTEXITCODE) { throw 'La compilación de .NET falló' }

Write-Host '3/4 Armando paquete...' -ForegroundColor Cyan
Copy-Item (Join-Path $raiz 'frontend\dist\frontend\browser') (Join-Path $temp 'wwwroot') -Recurse
# Solo los logos optimizados que usa la app; los originales de alta resolución se quedan en el proyecto.
Get-ChildItem (Join-Path $temp 'wwwroot\brand') -File -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -notin 'kimco-logo.png', 'kimco-logo-dark.png' } | Remove-Item -Force
# Configuración de desarrollo (claves de prueba) nunca va al servidor.
Remove-Item (Join-Path $temp 'appsettings.Development.json') -ErrorAction SilentlyContinue
Copy-Item (Join-Path $PSScriptRoot 'appsettings.Production.ejemplo.json') $temp
Copy-Item (Join-Path $PSScriptRoot '2-instalar-en-servidor.ps1') $temp
Copy-Item (Join-Path $PSScriptRoot '3-actualizar-en-servidor.ps1') $temp
Copy-Item (Join-Path $PSScriptRoot 'diagnostico-lentitud.ps1') $temp

Write-Host '4/4 Comprimiendo...' -ForegroundColor Cyan
$zip = "$temp.zip"
Compress-Archive -Path (Join-Path $temp '*') -DestinationPath $zip -Force
Remove-Item $temp -Recurse -Force

Write-Host ''
Write-Host "Paquete listo: $zip" -ForegroundColor Green
Write-Host 'Cópialo al servidor (por ejemplo a C:\KimcoCRM\paquetes) y sigue la guía deploy\PUBLICAR-IIS.md.'
