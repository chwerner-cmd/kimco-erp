<#
.SYNOPSIS
  Diagnóstico de lentitud / "No hay conexión con el servidor" en KIMCO ERP (se ejecuta EN EL SERVIDOR IIS).

.DESCRIPTION
  Solo lee: no cambia nada en IIS, en la base de datos ni en los otros sitios del servidor.
  Revisa:
    1. El pool de aplicaciones de KIMCO (estado, memoria, CPU, desde cuándo corre).
    2. Reinicios o caídas del proceso en los registros de Windows.
    3. La conexión a SQL Server (tiempo de red y de consulta), sin mostrar la contraseña.
    4. Los logs de IIS: cuánto tarda cada llamada a la API y cuántas conexiones se cortaron.
    5. Recursos del servidor (CPU, memoria, disco).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File C:\KimcoCRM\diagnostico-lentitud.ps1
  powershell -ExecutionPolicy Bypass -File C:\KimcoCRM\diagnostico-lentitud.ps1 -Dias 3
#>
param(
    [string]$NombreSitio = 'KimcoCRM',
    [string]$RutaApp = 'C:\KimcoCRM\app',
    [int]$Dias = 2
)

$ErrorActionPreference = 'Continue'
Import-Module WebAdministration -ErrorAction Stop
$desde = (Get-Date).AddDays(-$Dias)
function Titulo($t) { Write-Host ''; Write-Host "=== $t ===" -ForegroundColor Cyan }
function Ms($sw) { [math]::Round($sw.Elapsed.TotalMilliseconds) }

# ---------------------------------------------------------------- 1. Pool
Titulo "1. Pool de aplicaciones '$NombreSitio'"
$pool = Get-Item "IIS:\AppPools\$NombreSitio" -ErrorAction SilentlyContinue
if (-not $pool) { Write-Host "No existe el pool '$NombreSitio'. Usa -NombreSitio con el nombre correcto." -ForegroundColor Red }
else {
    Write-Host ("Estado: {0} · Inicio: {1} · Apagado por inactividad: {2} · Reciclaje periódico: {3}" -f
        $pool.state, $pool.startMode, $pool.processModel.idleTimeout, $pool.recycling.periodicRestart.time)
    $wp = Get-CimInstance Win32_Process -Filter "Name='w3wp.exe'" |
        Where-Object { $_.CommandLine -match "-ap `"$NombreSitio`"" }
    if (-not $wp) { Write-Host 'El proceso de KIMCO no está corriendo ahora (arranca con la primera visita).' -ForegroundColor Yellow }
    foreach ($p in $wp) {
        $proc = Get-Process -Id $p.ProcessId
        $edad = (Get-Date) - $proc.StartTime
        Write-Host ("Proceso {0}: memoria {1} MB · CPU acumulada {2} s · corriendo hace {3:%d}d {3:hh}h {3:mm}m · hilos {4}" -f
            $p.ProcessId, [math]::Round($proc.WorkingSet64 / 1MB), [math]::Round($proc.CPU), $edad, $proc.Threads.Count)
        if ($edad.TotalHours -lt 2) { Write-Host '  -> Se reinició hace poco. Revisa la sección 2.' -ForegroundColor Yellow }
        if ($proc.WorkingSet64 -gt 1.5GB) { Write-Host '  -> Usa mucha memoria.' -ForegroundColor Yellow }
    }
}

# ---------------------------------------------------------------- 2. Reinicios y errores
Titulo "2. Reinicios y errores (últimos $Dias días)"
$was = @(& { try { Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-WAS'; StartTime = $desde } -ErrorAction Stop } catch { } } |
    Where-Object { $_.Message -match [regex]::Escape($NombreSitio) })
if ($was.Count) {
    Write-Host "$($was.Count) eventos de IIS sobre el pool (caídas, reciclajes, protección contra fallos):" -ForegroundColor Yellow
    $was | Select-Object -First 10 | ForEach-Object { Write-Host ("  {0:dd-MM HH:mm}  [{1}] {2}" -f $_.TimeCreated, $_.Id, ($_.Message -split "`n")[0].Trim()) }
} else { Write-Host 'Sin caídas ni reciclajes del pool registrados.' -ForegroundColor Green }

$app = @(Get-WinEvent -FilterHashtable @{ LogName = 'Application'; Level = 1, 2, 3; StartTime = $desde } -ErrorAction SilentlyContinue |
    Where-Object { $_.ProviderName -match 'AspNetCore|\.NET Runtime|Application Error|Kimco' -and
                   ($_.Message -match 'Kimco|KimcoCRM' -or $_.ProviderName -match 'AspNetCore') })
if ($app.Count) {
    Write-Host "$($app.Count) errores/advertencias de la aplicación. Los más frecuentes:" -ForegroundColor Yellow
    $app | Group-Object { (($_.Message -split "`n" | Where-Object { $_.Trim() } | Select-Object -First 3) -join ' ').Trim() -replace '\s+', ' ' } |
        Sort-Object Count -Descending | Select-Object -First 8 | ForEach-Object {
            $m = $_.Name; if ($m.Length -gt 220) { $m = $m.Substring(0, 220) + '…' }
            Write-Host ("  x{0}  último {1:dd-MM HH:mm}  {2}" -f $_.Count, ($_.Group | Select-Object -First 1).TimeCreated, $m)
        }
} else { Write-Host 'Sin errores de la aplicación en el registro de Windows.' -ForegroundColor Green }

# ---------------------------------------------------------------- 3. SQL Server
Titulo '3. Conexión a SQL Server'
$cfgPath = Join-Path $RutaApp 'appsettings.Production.json'
try {
    $cs = (Get-Content $cfgPath -Raw -Encoding UTF8 | ConvertFrom-Json).ConnectionStrings.Default
    # PowerShell treats the builder as a dictionary: keywords go through the indexer, the full string via ToString().
    # Keywords only Microsoft.Data.SqlClient knows (e.g. Encrypt=Mandatory) are mapped or dropped for this test.
    $b = New-Object System.Data.SqlClient.SqlConnectionStringBuilder -ArgumentList ($cs -replace 'Encrypt\s*=\s*(Mandatory|Strict)', 'Encrypt=True' -replace 'Encrypt\s*=\s*Optional', 'Encrypt=False')
    $servidor = $b['Data Source'] -replace '^tcp:', ''
    $hostSql = ($servidor -split '[,\\]')[0]
    $puerto = if ($servidor -match ',(\d+)') { [int]$Matches[1] } else { 1433 }
    Write-Host "Servidor: $hostSql puerto $puerto · Base: $($b['Initial Catalog'])"

    # A named instance without a port (.\SQLEXPRESS) uses a dynamic port: the raw TCP test only makes sense with a known port.
    $red = @()
    if ($servidor -notmatch '\\' -or $servidor -match ',\d+') {
        $red = foreach ($i in 1..5) {
            $tcp = New-Object Net.Sockets.TcpClient
            $sw = [Diagnostics.Stopwatch]::StartNew()
            try { $tcp.Connect($hostSql, $puerto); Ms $sw } catch { -1 } finally { $tcp.Close() }
        }
        Write-Host ("Red (abrir conexión TCP, 5 intentos): {0} ms" -f ($red -join ', '))
    }

    $b['Pooling'] = $false   # cada intento mide una conexión nueva, como tras un corte
    $con = foreach ($i in 1..3) {
        $sw = [Diagnostics.Stopwatch]::StartNew()
        $c = New-Object System.Data.SqlClient.SqlConnection $b.ToString()
        try { $c.Open(); $cmd = $c.CreateCommand(); $cmd.CommandText = 'SELECT 1'; [void]$cmd.ExecuteScalar(); Ms $sw }
        catch { Write-Host "  Error: $($_.Exception.GetBaseException().Message)" -ForegroundColor Red; -1 }
        finally { $c.Dispose() }
    }
    Write-Host ("Conectar + consulta simple (3 intentos): {0} ms" -f ($con -join ', '))

    $c = New-Object System.Data.SqlClient.SqlConnection $b.ToString()
    $c.Open()
    $cmd = $c.CreateCommand()
    $cmd.CommandText = 'SELECT (SELECT COUNT(*) FROM dbo.Clients), (SELECT COUNT(*) FROM dbo.Quotes), (SELECT COUNT(*) FROM dbo.TireMovements), (SELECT COUNT(*) FROM dbo.Files)'
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $r = $cmd.ExecuteReader(); [void]$r.Read()
    Write-Host ("Consulta de conteo: {0} ms · clientes {1}, cotizaciones {2}, movimientos {3}, archivos {4}" -f (Ms $sw), $r[0], $r[1], $r[2], $r[3])
    $r.Close()
    $cmd.CommandText = "SELECT TOP 5 wait_type, wait_time_ms FROM sys.dm_db_wait_stats ORDER BY wait_time_ms DESC"
    try {
        $r = $cmd.ExecuteReader()
        $esperas = while ($r.Read()) { "{0} ({1} s)" -f $r[0], [math]::Round($r[1] / 1000) }
        $r.Close()
        Write-Host "Mayores esperas de la base: $($esperas -join ', ')"
    } catch { }
    $c.Dispose()

    $max = ($red + $con | Measure-Object -Maximum).Maximum
    if ($red -contains -1 -or $con -contains -1) { Write-Host '  -> Hubo intentos fallidos: la conexión a SQL Server es inestable.' -ForegroundColor Red }
    elseif ($max -gt 500) { Write-Host '  -> Conectar a SQL Server tarda mucho. Revisa que ambos estén en la misma región/VPC de AWS.' -ForegroundColor Yellow }
    else { Write-Host '  -> SQL Server responde bien.' -ForegroundColor Green }
} catch {
    Write-Host "No se pudo probar SQL Server: $($_.Exception.Message)" -ForegroundColor Red
}

# ---------------------------------------------------------------- 4. Logs de IIS
Titulo "4. Llamadas a la API según los logs de IIS (últimos $Dias días)"
$site = Get-Item "IIS:\Sites\$NombreSitio" -ErrorAction SilentlyContinue
if ($site) {
    $dir = Join-Path ([Environment]::ExpandEnvironmentVariables($site.logFile.directory)) "W3SVC$($site.id)"
    $archivos = Get-ChildItem $dir -Filter '*.log' -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -ge $desde }
    $filas = New-Object System.Collections.Generic.List[object]
    foreach ($f in $archivos) {
        $campos = $null
        foreach ($linea in [IO.File]::ReadLines($f.FullName)) {
            if ($linea.StartsWith('#Fields:')) { $campos = $linea.Substring(9).Split(' '); continue }
            if ($linea.StartsWith('#') -or -not $campos) { continue }
            $v = $linea.Split(' ')
            $h = @{}; for ($i = 0; $i -lt $campos.Count -and $i -lt $v.Count; $i++) { $h[$campos[$i]] = $v[$i] }
            if ($h['cs-uri-stem'] -notlike '/api/*') { continue }
            $filas.Add([pscustomobject]@{
                Hora = "$($h['date']) $($h['time'])"
                Ruta = ($h['cs-uri-stem'] -replace '[0-9a-fA-F]{8}-[0-9a-fA-F-]{27}', '{id}')
                Metodo = $h['cs-method']
                Estado = [int]$h['sc-status']
                Win32 = [int]$h['sc-win32-status']
                Ms = [int]$h['time-taken']
            })
        }
    }
    if (-not $filas.Count) { Write-Host "Sin llamadas a /api en $dir (¿el log está activado y tiene el campo time-taken?)." -ForegroundColor Yellow }
    else {
        $lentas = @($filas | Where-Object { $_.Ms -ge 3000 })
        $cortadas = @($filas | Where-Object { $_.Win32 -ne 0 })
        $errores = @($filas | Where-Object { $_.Estado -ge 500 })
        $prom = [math]::Round(($filas | Measure-Object Ms -Average).Average)
        Write-Host ("{0} llamadas · promedio {1} ms · lentas (≥3 s): {2} · conexiones cortadas: {3} · errores 5xx: {4}" -f
            $filas.Count, $prom, $lentas.Count, $cortadas.Count, $errores.Count)

        Write-Host 'Rutas más lentas (promedio / máximo):'
        $filas | Group-Object { "$($_.Metodo) $($_.Ruta)" } | ForEach-Object {
            [pscustomobject]@{ Ruta = $_.Name; N = $_.Count; Prom = [math]::Round(($_.Group | Measure-Object Ms -Average).Average); Max = ($_.Group | Measure-Object Ms -Maximum).Maximum }
        } | Sort-Object Prom -Descending | Select-Object -First 10 | Format-Table -AutoSize | Out-String | Write-Host

        if ($lentas.Count) {
            Write-Host '¿A qué hora fueron las llamadas lentas? (hora UTC del log)'
            $lentas | Group-Object { $_.Hora.Substring(0, 13) + ':00' } | Sort-Object Name | Select-Object -Last 12 |
                ForEach-Object { Write-Host ("  {0}  {1} lentas" -f $_.Name, $_.Count) }
        }
        if ($cortadas.Count) {
            Write-Host 'Conexiones cortadas por código (64/1236 = el navegador o la red cortó; 121 = tiempo de espera):'
            $cortadas | Group-Object Win32 | Sort-Object Count -Descending | ForEach-Object { Write-Host ("  código {0}: {1}" -f $_.Name, $_.Count) }
        }
        if ($errores.Count) {
            Write-Host 'Errores 5xx:'
            $errores | Group-Object { "$($_.Estado) $($_.Metodo) $($_.Ruta)" } | Sort-Object Count -Descending | Select-Object -First 8 |
                ForEach-Object { Write-Host ("  x{0}  {1}" -f $_.Count, $_.Name) }
        }
    }
} else { Write-Host "No existe el sitio '$NombreSitio'." -ForegroundColor Red }

# ---------------------------------------------------------------- 5. Servidor
Titulo '5. Recursos del servidor'
$os = Get-CimInstance Win32_OperatingSystem
$cpu = (Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average
$disco = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'"
Write-Host ("CPU ahora: {0}% · Memoria libre: {1} de {2} GB · Disco C: libre {3} GB" -f $cpu,
    [math]::Round($os.FreePhysicalMemory / 1MB, 1), [math]::Round($os.TotalVisibleMemorySize / 1MB, 1), [math]::Round($disco.FreeSpace / 1GB, 1))
Write-Host 'Procesos que más memoria usan:'
Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 6 | ForEach-Object {
    Write-Host ("  {0,-22} {1,6} MB" -f $_.ProcessName, [math]::Round($_.WorkingSet64 / 1MB))
}

Write-Host ''
Write-Host 'Listo. Copia todo el resultado y envíalo para revisarlo.' -ForegroundColor Green
