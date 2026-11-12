<#
.SYNOPSIS
  Instalación inicial de Kimco CRM en el servidor IIS (se ejecuta UNA vez, como Administrador, en el servidor).

.DESCRIPTION
  - Verifica IIS y el ASP.NET Core Hosting Bundle (.NET 10).
  - Prueba la conexión a SQL Server (la base de datos debe existir; las tablas se crean solas).
  - Crea C:\KimcoCRM\app y descomprime el paquete ahí.
  - Crea appsettings.Production.json con claves aleatorias nuevas (solo si no existe).
  - Crea el grupo de aplicaciones y el sitio IIS "KimcoCRM" con el dominio indicado (HTTP 80;
    el certificado HTTPS se agrega después con win-acme).
  - Da permisos de escritura a la identidad del sitio solo donde los necesita.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\2-instalar-en-servidor.ps1 -Zip C:\KimcoCRM\paquetes\KimcoCRM-20261025-2300.zip -Dominio crm.kimco.cl -SqlServidor kimco-sql.xxxxx.us-east-1.rds.amazonaws.com
  (la contraseña del usuario SQL se pide de forma oculta)
#>
param(
    [Parameter(Mandatory)] [string]$Zip,
    [Parameter(Mandatory)] [string]$Dominio,
    [string]$RutaBase = 'C:\KimcoCRM',
    [string]$NombreSitio = 'KimcoCRM',
    [string]$CorreoAdmin = 'admin@kimco.cl',
    # SQL Server: servidor (endpoint de RDS, IP o nombre\instancia), base de datos y usuario SQL de la aplicación.
    [Parameter(Mandatory)] [string]$SqlServidor,
    [string]$SqlBaseDatos = 'CRMAPP',
    [string]$SqlUsuario = 'kimco_app',
    [System.Security.SecureString]$SqlPassword
)

$ErrorActionPreference = 'Stop'

function Paso($texto) { Write-Host "`n>> $texto" -ForegroundColor Cyan }
function Secreto([int]$bytes = 48) {
    $b = New-Object byte[] $bytes
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
    return [Convert]::ToBase64String($b).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

# --- Requisitos ---------------------------------------------------------------
Paso 'Verificando requisitos'
$esAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $esAdmin) { throw 'Ejecuta este script en una consola de PowerShell abierta "Como administrador".' }
if (-not (Test-Path $Zip)) { throw "No se encontró el paquete: $Zip" }

if (-not (Get-Service W3SVC -ErrorAction SilentlyContinue)) {
    Write-Host 'IIS no está instalado. Instalando rol Web Server...'
    Install-WindowsFeature Web-Server, Web-Http-Redirect, Web-Mgmt-Console | Out-Null
}
$ancm = Join-Path $env:ProgramFiles 'IIS\Asp.Net Core Module\V2\aspnetcorev2.dll'
$runtime = (& dotnet --list-runtimes 2>$null) -match 'Microsoft\.AspNetCore\.App 10\.'
if (-not (Test-Path $ancm) -or -not $runtime) {
    throw @'
Falta el "ASP.NET Core Hosting Bundle" de .NET 10.
Descárgalo desde https://dotnet.microsoft.com/download/dotnet/10.0 (sección "ASP.NET Core Runtime" > Windows > "Hosting Bundle"),
instálalo (reinicia IIS unos segundos: si hay otros sitios, hazlo en un horario de poco uso)
y vuelve a correr este script. No hace falta ejecutar "iisreset".
'@
}
Write-Host 'IIS y .NET 10 Hosting Bundle: OK'

# --- SQL Server ----------------------------------------------------------------
Paso "Probando conexión a SQL Server ($SqlServidor / $SqlBaseDatos)"
if (-not $SqlPassword) { $SqlPassword = Read-Host "Contraseña del usuario SQL '$SqlUsuario'" -AsSecureString }
$plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($SqlPassword))
$csb = New-Object System.Data.SqlClient.SqlConnectionStringBuilder
$csb['Data Source'] = $SqlServidor
$csb['Initial Catalog'] = $SqlBaseDatos
$csb['User ID'] = $SqlUsuario
$csb['Password'] = $plain
$csb['Encrypt'] = $true
$csb['TrustServerCertificate'] = $true
$csb['Connect Timeout'] = 15
$cn = New-Object System.Data.SqlClient.SqlConnection $csb.ConnectionString
try {
    $cn.Open()
    $cmd = $cn.CreateCommand()
    $cmd.CommandText = "SELECT IS_ROLEMEMBER('db_owner')"
    if ([int]$cmd.ExecuteScalar() -ne 1) {
        Write-Host "Aviso: '$SqlUsuario' no es db_owner de $SqlBaseDatos; la aplicación necesita crear y modificar tablas (paso 5 de la guía)." -ForegroundColor Yellow
    }
    Write-Host 'Conexión a SQL Server: OK'
} catch {
    $detalle = $_.Exception.Message
    if ($_.Exception.InnerException) { $detalle = $_.Exception.InnerException.Message }
    throw "No se pudo conectar a SQL Server: $detalle`nRevisa el paso 5 de la guía (base, usuario, contraseña) y que el Security Group de SQL Server permita el puerto 1433 desde este servidor."
} finally {
    $cn.Dispose()
}
$connectionString = "Server=$SqlServidor;Database=$SqlBaseDatos;User Id=$SqlUsuario;Password=$plain;Encrypt=True;TrustServerCertificate=True"

# --- Carpetas y archivos -------------------------------------------------------
Paso "Creando carpetas en $RutaBase"
$app = Join-Path $RutaBase 'app'
$archivos = Join-Path $RutaBase 'archivos'   # fotos y facturas: fuera de app\ para que las actualizaciones no las toquen
foreach ($d in @($app, (Join-Path $app 'logs'), $archivos)) { New-Item -ItemType Directory -Force $d | Out-Null }

Paso 'Descomprimiendo paquete'
Expand-Archive -Path $Zip -DestinationPath $app -Force

$config = Join-Path $app 'appsettings.Production.json'
$adminPassword = $null
$siteKey = $null
if (Test-Path $config) {
    Write-Host 'appsettings.Production.json ya existe: se conserva sin cambios.'
} else {
    Paso 'Generando appsettings.Production.json con claves nuevas'
    $adminPassword = 'Kimco-' + (Secreto 9)
    $siteKey = 'kimco-web-' + (Secreto 18)
    $json = Get-Content (Join-Path $app 'appsettings.Production.ejemplo.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $json.ConnectionStrings.Default = $connectionString
    $json.Jwt.Key = Secreto 48
    $json.Storage.Folder = $archivos
    $json.Seed.AdminEmail = $CorreoAdmin
    $json.Seed.AdminPassword = $adminPassword
    $json.WebLeads.ApiKey = $siteKey
    $json.WebLeads.PublicApiUrl = "https://$Dominio"
    $json | ConvertTo-Json -Depth 10 | Set-Content $config -Encoding UTF8
}

# --- IIS -------------------------------------------------------------------------
Paso "Configurando IIS (sitio $NombreSitio)"
Import-Module WebAdministration

if (-not (Test-Path "IIS:\AppPools\$NombreSitio")) { New-WebAppPool -Name $NombreSitio | Out-Null }
$pool = "IIS:\AppPools\$NombreSitio"
Set-ItemProperty $pool -Name managedRuntimeVersion -Value ''            # "Sin código administrado" (requisito de .NET Core)
Set-ItemProperty $pool -Name startMode -Value 'AlwaysRunning'           # sin demora en la primera visita
Set-ItemProperty $pool -Name processModel.idleTimeout -Value '00:00:00' # que no se apague (respaldos diarios)
Set-ItemProperty $pool -Name recycling.periodicRestart.time -Value '00:00:00'

if (-not (Test-Path "IIS:\Sites\$NombreSitio")) {
    New-Website -Name $NombreSitio -PhysicalPath $app -ApplicationPool $NombreSitio -HostHeader $Dominio -Port 80 | Out-Null
} else {
    Set-ItemProperty "IIS:\Sites\$NombreSitio" -Name physicalPath -Value $app
}
Set-ItemProperty "IIS:\Sites\$NombreSitio" -Name applicationDefaults.preloadEnabled -Value $true

Paso 'Asignando permisos'
$identidad = "IIS AppPool\$NombreSitio"
icacls $app /grant "${identidad}:(OI)(CI)RX" /T /Q | Out-Null
icacls (Join-Path $app 'logs') /grant "${identidad}:(OI)(CI)M" /T /Q | Out-Null
icacls $archivos /grant "${identidad}:(OI)(CI)M" /T /Q | Out-Null
# appsettings.Production.json tiene las claves: solo administradores, SYSTEM y el sitio pueden leerlo.
# (SIDs en vez de nombres: en Windows en español el grupo se llama "Administradores".)
icacls $config /inheritance:r /grant:r '*S-1-5-32-544:F' '*S-1-5-18:F' "${identidad}:R" /Q | Out-Null

Start-WebAppPool -Name $NombreSitio -ErrorAction SilentlyContinue
Start-Website -Name $NombreSitio

# --- Prueba ------------------------------------------------------------------------
Paso 'Probando el sitio en este servidor'
Start-Sleep -Seconds 5
try {
    $r = Invoke-WebRequest "http://localhost/api/auth/me" -Headers @{ Host = $Dominio } -UseBasicParsing -MaximumRedirection 0 -ErrorAction Stop
    Write-Host "Respuesta inesperada: $($r.StatusCode)" -ForegroundColor Yellow
} catch {
    $code = $_.Exception.Response.StatusCode.value__
    if ($code -in 401, 307, 308) { Write-Host "La aplicación responde (HTTP $code): OK" -ForegroundColor Green }
    else { Write-Host "La aplicación no respondió como se esperaba (HTTP $code). Revisa la sección 'Problemas frecuentes' de la guía." -ForegroundColor Yellow }
}

Write-Host "`n================= INSTALACIÓN COMPLETA =================" -ForegroundColor Green
if ($adminPassword) {
    Write-Host 'GUARDA ESTOS DATOS EN UN LUGAR SEGURO (no se vuelven a mostrar):' -ForegroundColor Yellow
    Write-Host "  Usuario administrador : $CorreoAdmin"
    Write-Host "  Contraseña inicial    : $adminPassword   (cámbiala al primer ingreso)"
    Write-Host "  Clave del sitio web   : $siteKey"
}
Write-Host "Siguiente paso: certificado HTTPS con win-acme para $Dominio (paso 9 de la guía)."
