<#
  NEXUS AI - go live from this laptop with Tailscale Funnel.

  Usage (from the project root):
      .\start-live.ps1              # build the website, then start
      .\start-live.ps1 -SkipBuild   # start quickly, reusing the last build

  Your public link is printed at the end. Press Ctrl+C to stop NEXUS.
  Nothing in backend\.env is changed: live settings apply to this window only.
#>
param(
    [switch]$SkipBuild,
    [int]$Port = 8000
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$backend = Join-Path $root 'backend'
$frontend = Join-Path $root 'frontend'
$python = Join-Path $backend 'venv\Scripts\python.exe'

function Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Fail($text) { Write-Host "`nERROR: $text" -ForegroundColor Red; exit 1 }

# ---------- 1. Checks ----------
Step 'Checking tools'
if (-not (Test-Path $python)) { Fail "Python venv not found at $python" }
if (-not (Get-Command tailscale -ErrorAction SilentlyContinue)) {
    # Installed but not on PATH yet (terminal opened before installing): use the default location.
    $tsExe = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
    if (Test-Path $tsExe) {
        Set-Alias -Name tailscale -Value $tsExe -Scope Script
    } else {
        Fail 'Tailscale is not installed. Install it from https://tailscale.com/download/windows and log in.'
    }
}
if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) { Fail 'Ollama is not installed.' }

# ---------- 2. Public address from Tailscale ----------
Step 'Reading your Tailscale address'
try {
    $status = tailscale status --json | ConvertFrom-Json
} catch {
    Fail 'Tailscale is not running or not logged in. Open the Tailscale app and log in.'
}
if ("$($status.BackendState)" -ne 'Running') {
    Fail "Tailscale is not connected (state: $($status.BackendState)). Open the Tailscale app, log in and connect."
}
$dnsName = "$($status.Self.DNSName)".TrimEnd('.')
if (-not $dnsName) { Fail 'No Tailscale DNS name. Enable MagicDNS in the Tailscale admin console (DNS page).' }
$publicUrl = "https://$dnsName"
Write-Host "Public address: $publicUrl"

# ---------- 3. Ollama ----------
Step 'Checking Ollama'
$ollamaUp = $false
try { Invoke-RestMethod -Uri 'http://localhost:11434/api/tags' -TimeoutSec 3 | Out-Null; $ollamaUp = $true } catch {}
if (-not $ollamaUp) {
    Write-Host 'Starting Ollama...'
    Start-Process -FilePath 'ollama' -ArgumentList 'serve' -WindowStyle Minimized
    for ($i = 0; $i -lt 20 -and -not $ollamaUp; $i++) {
        Start-Sleep -Seconds 1
        try { Invoke-RestMethod -Uri 'http://localhost:11434/api/tags' -TimeoutSec 2 | Out-Null; $ollamaUp = $true } catch {}
    }
    if (-not $ollamaUp) { Fail 'Ollama did not start. Run "ollama serve" in another window and try again.' }
}
Write-Host 'Ollama is running.'

# ---------- 4. Build the website ----------
if (-not $SkipBuild) {
    Step 'Building the website (about 1 minute)'
    Push-Location $frontend
    try {
        npx vite build --mode live
        if ($LASTEXITCODE -ne 0) { Fail 'Website build failed. Run "npx tsc -b" in the frontend folder to see the error.' }
    } finally { Pop-Location }
}
if (-not (Test-Path (Join-Path $frontend 'dist\index.html'))) { Fail 'No website build found. Run without -SkipBuild.' }

# ---------- 5. Public link ----------
Step 'Turning on Tailscale Funnel'
tailscale funnel --bg $Port | Out-Null
if ($LASTEXITCODE -ne 0) {
    Fail 'Funnel could not start. Run "tailscale funnel 8000" once and approve the browser prompt, then try again.'
}

# ---------- 6. Start NEXUS in live mode (this window only) ----------
$env:NEXUS_SERVE_FRONTEND = 'true'
$env:ENVIRONMENT = 'production'
$env:FRONTEND_BASE_URL = $publicUrl
$env:CORS_ORIGINS = "[""$publicUrl"",""http://localhost:$Port""]"

Write-Host ''
Write-Host '==================================================================' -ForegroundColor Green
Write-Host "  NEXUS AI is going live at:  $publicUrl" -ForegroundColor Green
Write-Host "  On this laptop you can also use:  http://localhost:$Port" -ForegroundColor Green
Write-Host '  Keep this window open. Press Ctrl+C to stop.' -ForegroundColor Green
Write-Host '==================================================================' -ForegroundColor Green

Push-Location $backend
try {
    & $python -m uvicorn app.main:app --host 127.0.0.1 --port $Port --proxy-headers --forwarded-allow-ips '127.0.0.1'
} finally {
    Pop-Location
}
