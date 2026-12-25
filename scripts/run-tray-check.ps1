#!/usr/bin/env pwsh
# Run the tray-row check against a local debug build.
#
# Mirrors .github/workflows/tray-rows.yml: sets CYBERCLOCK_TEST_WEBVIEW2_ARGS so
# the debug builder hook passes WebView2 the DevTools port (hosted runners and
# some local setups ignore WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS), and sets the
# environment variable too so both paths carry identical browser arguments.
#
# It stops running instances first, launches `npm run dev` detached with logs in
# a per-run directory under the OS temp folder (no wrapper files or logs in the
# repository root), waits for the mini clock on $Port, runs the check and exits
# with its code. The app stays running unless -StopAfter is passed; a failed
# check or an early exit cleans up the dev process tree it started.
param(
  [int]$Port = 9222,
  [switch]$StopAfter
)

$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $repoRoot

function Stop-CyberClock {
  # CyberClock holds one single-instance mutex per app identity, so any running
  # instance prevents a new one from creating its windows.
  Get-Process -Name cyberclock -ErrorAction SilentlyContinue |
    Stop-Process -Force -ErrorAction SilentlyContinue
  # WebView2 processes on the app profile can outlive a forced parent stop and
  # keep the user-data directory locked. Only touch this app's profile.
  Get-CimInstance Win32_Process -Filter "Name = 'msedgewebview2.exe'" -ErrorAction SilentlyContinue |
    Where-Object {
      $_.CommandLine -and
      $_.CommandLine.IndexOf('com.cybergems.cyberclock', [System.StringComparison]::OrdinalIgnoreCase) -ge 0
    } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Start-Sleep -Seconds 2
}

function Stop-CheckoutWatchers {
  # Kill only leftover tauri dev / npm launchers from this checkout and their
  # process trees, never Node or Cargo processes belonging to other apps.
  $root = $repoRoot.TrimEnd('\')
  Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
    Where-Object {
      $_.ProcessId -ne $PID -and $_.CommandLine -and
      $_.CommandLine.IndexOf($root, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -and
      $_.CommandLine.IndexOf('@tauri-apps', [System.StringComparison]::OrdinalIgnoreCase) -ge 0
    } |
    ForEach-Object { & taskkill.exe /PID $_.ProcessId /T /F 2>$null | Out-Null }
}

function Remove-LogDir([string]$Path) {
  if ($Path -and (Test-Path $Path)) {
    try { [System.IO.Directory]::Delete($Path, $true) } catch { }
  }
}

if ((Get-Process -Name cyberclock -ErrorAction SilentlyContinue) -or
    (Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue | Where-Object {
      $_.CommandLine -and
      $_.CommandLine.IndexOf($repoRoot, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -and
      $_.CommandLine.IndexOf('@tauri-apps', [System.StringComparison]::OrdinalIgnoreCase) -ge 0
    })) {
  Write-Host 'Stopping running CyberClock instances and leftover dev watchers...'
  Stop-CheckoutWatchers
  Stop-CyberClock
}

$env:CYBERCLOCK_TEST_WEBVIEW2_ARGS = "--remote-debugging-port=$Port"
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=$Port"

$logDir = Join-Path ([System.IO.Path]::GetTempPath()) ('cyberclock-tray-check-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
[void][System.IO.Directory]::CreateDirectory($logDir)
$outLog = Join-Path $logDir 'dev.log'
$errLog = Join-Path $logDir 'dev.err'

Write-Host "Starting the debug build with the DevTools port $Port..."
# Parent environment variables propagate to Start-Process children, so no
# wrapper .cmd is needed. Without -NoNewWindow and without -Wait, Start-Process
# returns immediately while the child console stays detached from this script.
$devProc = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'npm run dev' `
  -WorkingDirectory $repoRoot -RedirectStandardOutput $outLog -RedirectStandardError $errLog `
  -WindowStyle Hidden -PassThru

$code = 0
$mini = $null
try {
  $deadline = (Get-Date).AddMinutes(8)
  while ((Get-Date) -lt $deadline) {
    if ($devProc.HasExited) {
      Write-Host '::error::The dev process exited before the mini clock appeared.'
      break
    }
    try {
      $targets = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/list" -TimeoutSec 2 -UseBasicParsing -ErrorAction Stop
      $mini = $targets | Where-Object { $_.url -match '/mini/index\.html$' } | Select-Object -First 1
      if ($mini) { break }
    } catch {
      # The port is not listening yet; the build compiles first.
    }
    Start-Sleep -Seconds 3
  }

  if (-not $mini) {
    Write-Host '::error::The mini clock never appeared.'
    Get-Content $outLog -Tail 40 -ErrorAction SilentlyContinue
    Get-Content $errLog -Tail 40 -ErrorAction SilentlyContinue
    $code = 1
  } else {
    Write-Host 'Mini clock is up; running the check...'
    node scripts/check-tray-rows.mjs --port $Port
    $code = $LASTEXITCODE
  }
} catch {
  Write-Host "::error::Tray check failed: $($_.Exception.Message)"
  $code = 1
}

if ($code -ne 0) {
  Write-Host "Dev log tails ($logDir):"
  Get-Content $outLog -Tail 40 -ErrorAction SilentlyContinue
  Get-Content $errLog -Tail 40 -ErrorAction SilentlyContinue
}

if ($StopAfter -or $code -ne 0) {
  if ($devProc -and -not $devProc.HasExited) {
    & taskkill.exe /PID $devProc.Id /T /F 2>$null | Out-Null
  }
  Stop-CyberClock
  Remove-LogDir $logDir
} else {
  Write-Host 'The app is still running; stop it before the next build.'
  Write-Host "Dev logs: $logDir"
}
exit $code
