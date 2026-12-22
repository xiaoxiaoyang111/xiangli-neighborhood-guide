param([string]$Config = "", [string]$Maven = "", [string]$Java = "")

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (!$Config) {
    $Config = Join-Path $root 'deploy/.env'
    if (!(Test-Path -LiteralPath $Config)) { $Config = Join-Path $root 'deploy/.env.example' }
}
$Config = (Resolve-Path -LiteralPath $Config).Path
foreach ($line in Get-Content -LiteralPath $Config) {
    if ($line -match '^([A-Z][A-Z0-9_]+)=(.*)$' -and $Matches[1].StartsWith('XIANGLI_')) {
        [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], 'Process')
    }
}
if (!$Maven) {
    $mvnCommand = Get-Command mvn -ErrorAction SilentlyContinue
    if ($mvnCommand) { $Maven = $mvnCommand.Source }
    else {
        $cachedMaven = Get-ChildItem -LiteralPath (Join-Path $env:USERPROFILE '.m2/wrapper/dists') -Recurse -Filter mvn.cmd -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if ($cachedMaven) { $Maven = $cachedMaven.FullName }
    }
}
if (!$Maven) { throw 'Install Maven 3.9+ or pass -Maven.' }
if (!$Java -and $env:JAVA_HOME) { $Java = Join-Path $env:JAVA_HOME 'bin/java.exe' }
if (!$Java) { $Java = (Get-Command java -ErrorAction Stop).Source }
$Java = (Resolve-Path -LiteralPath $Java).Path
$version = ((& $Java --version) | Select-Object -First 1)
if ($version -notmatch '\s(\d+)(?:\.|\s)' -or [int]$Matches[1] -lt 21) { throw 'Pass a JDK 21+ executable with -Java.' }
$env:JAVA_HOME = Split-Path -Parent (Split-Path -Parent $Java)
$apiPort = if ($env:XIANGLI_PORT) { $env:XIANGLI_PORT } else { 18082 }
$agentPort = if ($env:XIANGLI_AGENT_PORT) { $env:XIANGLI_AGENT_PORT } else { 18083 }
$h5Port = if ($env:XIANGLI_H5_PORT) { $env:XIANGLI_H5_PORT } else { 5175 }
foreach ($port in @($apiPort, $agentPort, $h5Port)) {
    if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) {
        throw "Port $port is already in use."
    }
}

$env:XIANGLI_API_ORIGIN = "http://127.0.0.1:$apiPort"
$env:XIANGLI_API_URL = $env:XIANGLI_API_ORIGIN
$env:XIANGLI_AGENT_URL = "http://127.0.0.1:$agentPort"
$logDir = New-Item -ItemType Directory -Force (Join-Path $env:LOCALAPPDATA 'XiangliGuide/demo')
$h5Root = Join-Path $root 'h5'
$agentRoot = Join-Path $root 'agent'
$node = (Get-Command node -ErrorAction Stop).Source
$python = Join-Path $agentRoot '.venv/Scripts/python.exe'

function Check-NativeResult([string]$Step) {
    if ($LASTEXITCODE -ne 0) { throw "$Step failed with exit code $LASTEXITCODE." }
}

docker compose --env-file $Config -f (Join-Path $root 'deploy/compose.yml') up -d --wait
Check-NativeResult 'Docker Compose'
& $Maven -B -ntp -f (Join-Path $root 'server/pom.xml') verify
Check-NativeResult 'Maven'
Push-Location $h5Root
try {
    npm ci
    Check-NativeResult 'npm ci'
    npm run build
    Check-NativeResult 'H5 build'
} finally { Pop-Location }
if (!(Test-Path -LiteralPath $python)) {
    py -3.12 -m venv (Join-Path $agentRoot '.venv')
    Check-NativeResult 'Python virtual environment'
}
& $python -m pip install --disable-pip-version-check -r (Join-Path $agentRoot 'requirements.txt')
Check-NativeResult 'Agent dependencies'

function Start-LocalProcess($Name, $Executable, $Arguments, $Directory) {
    $options = @{
        FilePath=$Executable; ArgumentList=$Arguments; WorkingDirectory=$Directory; WindowStyle='Hidden'
        RedirectStandardOutput=(Join-Path $logDir "$Name.log")
        RedirectStandardError=(Join-Path $logDir "$Name-error.log")
        PassThru=$true
    }
    $proc = Start-Process @options
    Set-Content -LiteralPath (Join-Path $logDir "$Name.pid") $proc.Id
    return $proc
}

function Wait-Http($Process, $Uri) {
    $deadline = [DateTime]::UtcNow.AddSeconds(40)
    while ([DateTime]::UtcNow -lt $deadline) {
        if ($Process.HasExited) { throw "Process stopped before $Uri was ready. See $logDir." }
        try {
            if ((Invoke-WebRequest -Uri $Uri -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200) { return }
        } catch { Start-Sleep -Milliseconds 400 }
    }
    throw "Timed out waiting for $Uri. See $logDir."
}

$jar = Join-Path $root 'server/target/xiangli-server-0.1.0-SNAPSHOT.jar'
$serverJar = Join-Path $logDir 'xiangli-server.jar'
Copy-Item -LiteralPath $jar -Destination $serverJar -Force
$server = Start-LocalProcess 'server' $Java @('-jar', ('"' + $serverJar + '"')) $root
Wait-Http $server "$env:XIANGLI_API_ORIGIN/actuator/health"
$agent = Start-LocalProcess 'agent' $python @('-m','uvicorn','app:app','--host','127.0.0.1','--port',$agentPort) $agentRoot
Wait-Http $agent "$env:XIANGLI_AGENT_URL/health"
$h5 = Start-LocalProcess 'h5' $node @('node_modules/vite/bin/vite.js','preview','--port',$h5Port) $h5Root
Wait-Http $h5 "http://127.0.0.1:$h5Port/"
Write-Output "H5 http://127.0.0.1:$h5Port/"
Write-Output "API $env:XIANGLI_API_ORIGIN/swagger-ui.html"
Write-Output "Logs $logDir"
