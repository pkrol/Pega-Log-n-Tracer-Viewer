param(
    [string]$Lab = $env:PEGA_URL,   # e.g. https://<host>/prweb/app/<app>/
    [string]$Text,
    [string]$Status,
    [string]$Type,
    [int]$MinMs
)
if (-not $Lab) { throw 'Pass -Lab https://<host>/prweb/app/<app>/ or set $env:PEGA_URL' }
# 1. Start a separate Edge with a debug port (profile is kept, so you log in only once).
$port = 9222
$edgeUp = $false
try { Invoke-RestMethod "http://127.0.0.1:$port/json/version" -TimeoutSec 2 | Out-Null; $edgeUp = $true } catch {}
if (-not $edgeUp) {
    Start-Process "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" -ArgumentList "--remote-debugging-port=$port", "--user-data-dir=$env:LOCALAPPDATA\edge-pega-debug", $Lab
    Start-Sleep 5
}
py -m pip install websocket-client -q 2>$null

# 2. Wait until you are logged in and the Tracer (or Run window) is open in that Edge.
Read-Host "In the opened Edge: log in, open the Tracer (footer) or the Run window. Then press Enter"

# 3. Start the tool.
$env:PYTHONPATH = Join-Path $PSScriptRoot "src"
$a = @("-m", "pega_tracer", "--cdp", $port, "--base", $Lab)
if ($Text)   { $a += @("--text", $Text) }
if ($Status) { $a += @("--status", $Status) }
if ($Type)   { $a += @("--type", $Type) }
if ($MinMs)  { $a += @("--min-ms", $MinMs) }
py @a
