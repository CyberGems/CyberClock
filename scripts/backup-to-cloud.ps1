#!/usr/bin/env pwsh
# Mirror CyberClock's user data to a folder that a cloud client syncs.
#
# What survives a disk failure today: the automatic backups already go to
# `D:\_CiberCR\Backups & 2FA\CyberClock`, a different physical disk from C:.
# What that does not survive is the room, the machine or a ransomware sweep,
# because it never leaves the computer. This copies the two things the JSON
# backups cannot rebuild on their own:
#
#   - cyberclock-settings.json: every alarm, note, mix and preference.
#   - alarm-sounds: the copies of custom alarm files. The JSON stores a
#     `customPath` into this folder, so a restore without it leaves those
#     alarms silent. Built-in chimes need nothing.
#
# The destination must be a folder your cloud client already syncs; this script
# does not talk to any service. Point it at a Google Drive, Dropbox or OneDrive
# folder and the client handles the upload.
#
# With -Zip the snapshot is packed into a single archive instead of a folder,
# which is what you want for a manual copy: one file to drag to a USB stick or
# upload by hand.
#
# Usage:
#   pwsh -NoProfile -File scripts/backup-to-cloud.ps1 -Destination "C:\ruta\sincronizada\CyberClock"
#   pwsh -NoProfile -File scripts/backup-to-cloud.ps1 -Destination ... -Zip
#   pwsh -NoProfile -File scripts/backup-to-cloud.ps1 -Destination ... -WhatIf
param(
  [Parameter(Mandatory = $true)]
  [string]$Destination,
  # Keep this many dated snapshots. Older ones are removed after a new copy
  # lands, so a failed copy never deletes the last good one.
  [int]$Keep = 14,
  # Pack each snapshot into one .zip instead of leaving a folder behind.
  [switch]$Zip,
  [switch]$WhatIf
)

$ErrorActionPreference = 'Stop'

$settingsDir = Join-Path $env:APPDATA 'com.cybergems.cyberclock'
$settingsFile = Join-Path $settingsDir 'cyberclock-settings.json'
$soundsDir = Join-Path $settingsDir 'alarm-sounds'

if (-not (Test-Path $settingsFile)) {
  throw "No settings file at $settingsFile. Is CyberClock installed for this user?"
}

# A path that does not exist yet is fine (a fresh cloud folder), but the parent
# must, or a typo would silently create a tree in the current directory.
$parent = Split-Path -Parent $Destination
if ($parent -and -not (Test-Path $parent)) {
  throw "The parent folder does not exist: $parent. Check the destination."
}

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$snapshot = Join-Path $Destination "snapshot-$stamp"

Write-Host "Source settings : $settingsFile"
Write-Host "Source sounds   : $soundsDir"
Write-Host "Destination     : $snapshot"

$soundFiles = @()
if (Test-Path $soundsDir) {
  $soundFiles = Get-ChildItem -Path $soundsDir -File -ErrorAction SilentlyContinue
}
Write-Host ("Custom sounds   : {0} file(s)" -f $soundFiles.Count)

if ($WhatIf) {
  Write-Host 'WhatIf: nothing was written.'
  exit 0
}

New-Item -ItemType Directory -Path $snapshot -Force | Out-Null
Copy-Item -Path $settingsFile -Destination (Join-Path $snapshot 'cyberclock-settings.json')

# Only create the folder when there is something to put in it, so an install
# without custom sounds does not leave an empty directory behind.
if ($soundFiles.Count -gt 0) {
  $targetSounds = Join-Path $snapshot 'alarm-sounds'
  New-Item -ItemType Directory -Path $targetSounds -Force | Out-Null
  Copy-Item -Path (Join-Path $soundsDir '*') -Destination $targetSounds -Recurse -Force
}

# Verify what was written instead of assuming Copy-Item worked. A truncated or
# locked copy is exactly what a backup must not have.
$copied = Join-Path $snapshot 'cyberclock-settings.json'
if (-not (Test-Path $copied)) { throw "The settings copy is missing: $copied" }
$sourceBytes = (Get-Item $settingsFile).Length
$copiedBytes = (Get-Item $copied).Length
if ($sourceBytes -ne $copiedBytes) {
  throw "Size mismatch: source $sourceBytes bytes, copy $copiedBytes bytes."
}
try {
  $null = Get-Content $copied -Raw | ConvertFrom-Json
} catch {
  throw "The copied settings file is not valid JSON: $($_.Exception.Message)"
}
Write-Host ("Verified        : {0} bytes, valid JSON" -f $copiedBytes)

# Every custom sound must be present at the same size, because the settings
# file points into that folder by name.
foreach ($file in $soundFiles) {
  $copiedSound = Join-Path $snapshot (Join-Path 'alarm-sounds' $file.Name)
  if (-not (Test-Path $copiedSound)) { throw "Missing sound in the snapshot: $($file.Name)" }
  if ((Get-Item $copiedSound).Length -ne $file.Length) {
    throw "Sound size mismatch for $($file.Name)"
  }
}
if ($soundFiles.Count -gt 0) {
  Write-Host ("Verified        : {0} sound file(s)" -f $soundFiles.Count)
}

# With -Zip, pack the verified folder and drop it, so the destination holds one
# self-contained file per run. The archive replaces the folder only after it was
# written without error.
if ($Zip) {
  $archive = "$snapshot.zip"
  if (Test-Path $archive) { Remove-Item -Path $archive -Force }
  Compress-Archive -Path (Join-Path $snapshot '*') -DestinationPath $archive -CompressionLevel Optimal
  if (-not (Test-Path $archive)) { throw "The archive was not created: $archive" }
  # Re-read the archive's own bytes: a zero-length or tiny file is a failed pack.
  $archiveBytes = (Get-Item $archive).Length
  if ($archiveBytes -lt 100) { throw "The archive looks empty: $archive ($archiveBytes bytes)" }
  Remove-Item -Path $snapshot -Recurse -Force
  Write-Host ("Archive         : {0} ({1} bytes)" -f $archive, $archiveBytes)
}

# Rotate only after the new snapshot is verified. Dated names sort the same way
# as their timestamp, so the newest stay.
$snapshots = Get-ChildItem -Path $Destination -Filter 'snapshot-*' |
  Sort-Object Name -Descending
if ($snapshots.Count -gt $Keep) {
  $stale = $snapshots | Select-Object -Skip $Keep
  foreach ($old in $stale) {
    Remove-Item -Path $old.FullName -Recurse -Force
    Write-Host "Removed         : $($old.Name)"
  }
}

Write-Host 'Backup complete.'
