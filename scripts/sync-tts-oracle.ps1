param(
  [string]$RemoteHost = 'buzz-oracle',
  [string]$RemoteDir = '/home/ubuntu/buzz-famille',
  [switch]$DryRun
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Format-ByteSize {
  param([long]$Bytes)
  if ($Bytes -ge 1MB) {
    return ('{0:N2} Mo' -f ($Bytes / 1MB))
  }
  if ($Bytes -ge 1KB) {
    return ('{0:N1} Ko' -f ($Bytes / 1KB))
  }
  return "$Bytes octets"
}

function ConvertTo-ShellSingleQuoted {
  param([string]$Value)
  return "'" + ($Value -replace "'", "'\''") + "'"
}

$repoRoot = Split-Path -Parent $PSScriptRoot
$localTtsDir = Join-Path $repoRoot 'storage\tts'
if (-not (Test-Path -LiteralPath $localTtsDir -PathType Container)) {
  Write-Error "Dossier local introuvable : $localTtsDir. Lance la generation TTS avant de synchroniser."
  exit 1
}

if (-not (Get-Command ssh -ErrorAction SilentlyContinue)) {
  Write-Error "OpenSSH (ssh) est introuvable dans le PATH Windows."
  exit 1
}
if (-not (Get-Command scp -ErrorAction SilentlyContinue)) {
  Write-Error "OpenSSH (scp) est introuvable dans le PATH Windows."
  exit 1
}
if (-not (Get-Command tar -ErrorAction SilentlyContinue)) {
  Write-Error "tar est introuvable dans le PATH Windows."
  exit 1
}

Write-Host "Verification de la connexion SSH vers '$RemoteHost'..."
$sshTest = & ssh -o BatchMode=yes -o ConnectTimeout=10 $RemoteHost "echo OK" 2>&1
if ($LASTEXITCODE -ne 0 -or ($sshTest -join '').Trim() -ne 'OK') {
  Write-Error ("Connexion SSH impossible vers '$RemoteHost'. " +
    "Verifie que l'alias SSH '$RemoteHost' est bien configure dans ~/.ssh/config et que la cle privee est accessible.`n" +
    "Detail : $($sshTest -join ' ')")
  exit 1
}

$remoteTtsDir = ($RemoteDir.TrimEnd('/') + '/storage/tts')
$quotedRemoteTtsDir = ConvertTo-ShellSingleQuoted $remoteTtsDir

Write-Host "Inventaire des fichiers locaux dans ./storage/tts..."
$resolvedLocalRoot = (Resolve-Path -LiteralPath $localTtsDir).Path.TrimEnd('\', '/')
$localFiles = Get-ChildItem -LiteralPath $resolvedLocalRoot -Recurse -File
$localEntries = New-Object 'System.Collections.Generic.List[object]'
foreach ($file in $localFiles) {
  $rel = $file.FullName.Substring($resolvedLocalRoot.Length).TrimStart('\', '/') -replace '\\', '/'
  if ($rel.Length -gt 0) {
    $localEntries.Add([PSCustomObject]@{
        RelativePath = $rel
        Length       = [long]$file.Length
      })
  }
}

Write-Host "Inventaire des fichiers distants dans ${RemoteHost}:${remoteTtsDir}..."
$remoteListCmd = "mkdir -p $quotedRemoteTtsDir && find $quotedRemoteTtsDir -type f -printf '%P\n'"
$remoteOutput = & ssh -o BatchMode=yes $RemoteHost $remoteListCmd 2>&1
if ($LASTEXITCODE -ne 0) {
  Write-Error "Impossible de lister les fichiers distants dans $remoteTtsDir.`nDetail : $($remoteOutput -join "`n")"
  exit 1
}

$remoteSet = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::Ordinal)
foreach ($line in $remoteOutput) {
  $normalized = ($line -replace "`r", '').Trim() -replace '\\', '/'
  if ($normalized.Length -gt 0) {
    [void]$remoteSet.Add($normalized)
  }
}

$missingEntries = New-Object 'System.Collections.Generic.List[object]'
[long]$totalMissingBytes = 0
foreach ($entry in $localEntries) {
  if (-not $remoteSet.Contains($entry.RelativePath)) {
    $missingEntries.Add($entry)
    $totalMissingBytes += $entry.Length
  }
}

$missingEntries = $missingEntries | Sort-Object -Property RelativePath
$missingCount = @($missingEntries).Count

Write-Host "Local : $($localEntries.Count) fichiers | Distant : $($remoteSet.Count) fichiers | Manquants : $missingCount"

if ($missingCount -eq 0) {
  Write-Host "Deja synchronise : aucun fichier audio TTS manquant sur la VM."
  exit 0
}

$formattedSize = Format-ByteSize $totalMissingBytes
if ($DryRun) {
  Write-Host "[DRY-RUN] $missingCount fichier(s) seraient envoyes ($formattedSize) vers ${RemoteHost}:${remoteTtsDir}."
  Write-Host "Apercu des 20 premiers chemins :"
  $preview = $missingEntries | Select-Object -First 20
  foreach ($item in $preview) {
    Write-Host "  + $($item.RelativePath)"
  }
  if ($missingCount -gt 20) {
    Write-Host "  ... (+$($missingCount - 20) autre(s) fichier(s))"
  }
  exit 0
}

$runId = [Guid]::NewGuid().ToString('N')
$tempDir = [System.IO.Path]::GetTempPath()
$listFile = Join-Path $tempDir "buzz-tts-list-$runId.txt"
$localTar = Join-Path $tempDir "buzz-tts-sync-$runId.tar"
$remoteTar = "/tmp/buzz-tts-sync-$runId.tar"
$quotedRemoteTar = ConvertTo-ShellSingleQuoted $remoteTar

try {
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  $pathsContent = (($missingEntries | ForEach-Object { $_.RelativePath }) -join "`n") + "`n"
  [System.IO.File]::WriteAllText($listFile, $pathsContent, $utf8NoBom)

  Write-Host "Creation de l'archive temporaire ($missingCount fichiers, $formattedSize)..."
  & tar -C $resolvedLocalRoot -T $listFile -cf $localTar
  if ($LASTEXITCODE -ne 0) {
    throw "Echec de creation de l'archive tar locale (code $LASTEXITCODE)."
  }

  Write-Host "Transfert de l'archive vers ${RemoteHost}:${remoteTar}..."
  & scp -o BatchMode=yes $localTar "${RemoteHost}:${remoteTar}"
  if ($LASTEXITCODE -ne 0) {
    throw "Echec du transfert scp vers $RemoteHost (code $LASTEXITCODE)."
  }

  Write-Host "Extraction additive sur la VM (--skip-old-files)..."
  $extractCmd = "tar --skip-old-files -xf $quotedRemoteTar -C $quotedRemoteTtsDir && rm -f $quotedRemoteTar && find $quotedRemoteTtsDir -type f | wc -l"
  $remoteTotalRaw = & ssh -o BatchMode=yes $RemoteHost $extractCmd 2>&1
  if ($LASTEXITCODE -ne 0) {
    throw "Echec de l'extraction distante (code $LASTEXITCODE) : $($remoteTotalRaw -join ' ')"
  }

  $remoteTotal = ($remoteTotalRaw | Select-Object -Last 1).ToString().Trim()
  Write-Host "Synchronisation terminee : $missingCount fichier(s) envoye(s) ($formattedSize). Total sur la VM : $remoteTotal fichiers dans $remoteTtsDir."
}
finally {
  if (Test-Path -LiteralPath $listFile) {
    Remove-Item -LiteralPath $listFile -Force -ErrorAction SilentlyContinue
  }
  if (Test-Path -LiteralPath $localTar) {
    Remove-Item -LiteralPath $localTar -Force -ErrorAction SilentlyContinue
  }
  & ssh -o BatchMode=yes -o ConnectTimeout=5 $RemoteHost "rm -f $quotedRemoteTar" 2>$null | Out-Null
}
