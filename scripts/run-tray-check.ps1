#!/usr/bin/env pwsh
# Run the tray-row check against a local debug build.
#
# This is the maintainer path for the same job: the hosted CI runner starts
# WebView2 without the debugging port even though the app receives the variable,
# and a self-hosted runner is not registered yet. Locally the port opens and the
# check passes, so this script wraps the two steps into one command.
#
# It stops any running instance first, starts the dev build with the port, waits
# for the mini clock, runs the check, and reports the exit code. The app is left
# running so the next run reuses it.
param(
  [int]$Port = 9222,
  [switch]$StopAfter
)

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

function Stop-CyberClock {
  Get-Process -Name cyberclock -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep -Seconds 2
}

if (Get-Process -Name cyberclock -ErrorAction SilentlyContinue) {
  Write-Host 'Stopping the running instance...'
  Stop-CyberClock
}

$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=$Port"
Write-Host "Starting the debug build with the DevTools port $Port..."
# A wrapper .cmd carries the environment into `npm run dev`, and cmd /c detaches
# from this shell so the script can finish while the app keeps running. With
# -NoNewWindow Start-Process attached the child to this console and the script
# never returned.
Set-Content -Path start-tray-check.cmd -Encoding ascii -Value @"
@echo off
set WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=$Port
npm run dev
"@
Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'start-tray-check.cmd' `
  -RedirectStandardOutput dev.log -RedirectStandardError dev.err | Out-Null

$deadline = (Get-Date).AddMinutes(8)
$mini = $null
while ((Get-Date) -lt $deadline) {
  try {
    $targets = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/json/list" -TimeoutSec 2 -ErrorAction Stop
    $mini = $targets | Where-Object { $_.url -match '/mini/index\.html$' } | Select-Object -First 1
    if ($mini) { break }
  } catch {
    # The port is not listening yet; the build compiles first.
  }
  Start-Sleep -Seconds 3
}
if (-not $mini) {
  Write-Host '::error::The mini clock never appeared.'
  Get-Content dev.log -Tail 40 -ErrorAction SilentlyContinue
  Get-Content dev.err -Tail 40 -ErrorAction SilentlyContinue
  if ($StopAfter) { Stop-CyberClock }
  exit 1
}

Write-Host 'Mini clock is up; running the check...'
node scripts/check-tray-rows.mjs --port $Port
$code = $LASTEXITCODE

if ($StopAfter) {
  Stop-CyberClock
} else {
  Write-Host 'The app is still running; stop it before the next build.'
}
exit $code
