# Auto-update helper (Windows) - Chrome native messaging host.
# Installed by "Install Auto-Update (Windows).bat". The extension asks it to update the
# extension folder it lives in: "git pull" for a git checkout, otherwise download this repo's
# GitHub release zip and copy it over the folder. Nothing may be written to stdout except
# protocol messages, so every other output is discarded.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$WarningPreference = 'SilentlyContinue'
$InformationPreference = 'SilentlyContinue'
$VerbosePreference = 'SilentlyContinue'
$DebugPreference = 'SilentlyContinue'
$Dir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$stdin = [Console]::OpenStandardInput()
$stdout = [Console]::OpenStandardOutput()

function Send-Msg($obj) {
  $bytes = [Text.Encoding]::UTF8.GetBytes(($obj | ConvertTo-Json -Compress))
  $stdout.Write([BitConverter]::GetBytes([int32]$bytes.Length), 0, 4)
  $stdout.Write($bytes, 0, $bytes.Length)
  $stdout.Flush()
}
function Fail($m) { Send-Msg @{ ok = $false; error = [string]$m }; exit 0 }
function Read-Exactly([int]$n) {
  $buf = New-Object byte[] $n
  $off = 0
  while ($off -lt $n) {
    $r = $stdin.Read($buf, $off, $n - $off)
    if ($r -le 0) { break }
    $off += $r
  }
  if ($off -lt $n) { return $null }
  return ,$buf
}

$lenBuf = Read-Exactly 4
if ($null -eq $lenBuf) { exit 0 }
$len = [BitConverter]::ToInt32($lenBuf, 0)
if ($len -lt 1 -or $len -gt 1MB) { Fail 'Invalid message length' }
try {
  $body = Read-Exactly $len
  if ($null -eq $body) { exit 0 }
  $msg = [Text.Encoding]::UTF8.GetString($body) | ConvertFrom-Json
} catch {
  Fail ('Invalid request: ' + $_.Exception.Message)
}

$manifest = Get-Content -Raw -Encoding UTF8 (Join-Path $Dir 'manifest.json') | ConvertFrom-Json
$repo = ([string]$manifest.homepage_url).TrimEnd('/')
$git = (Test-Path (Join-Path $Dir '.git')) -and [bool](Get-Command git -ErrorAction SilentlyContinue)
$mode = if ($git) { 'git' } else { 'zip' }

switch ([string]$msg.action) {
  'ping' { Send-Msg @{ ok = $true; mode = $mode; dir = $Dir } }
  'update' {
    if ($git) {
      # Windows PowerShell turns git's stderr into error records; don't let them abort the host.
      $code = 1
      try {
        $ErrorActionPreference = 'Continue'
        $out = & git -C $Dir pull --ff-only 2>&1 | Out-String
        $code = $LASTEXITCODE
      } catch {
        $out = $_.Exception.Message
      } finally {
        $ErrorActionPreference = 'Stop'
      }
      if ($code -ne 0) { Fail "git pull: $out" }
      Send-Msg @{ ok = $true; mode = 'git' }
      break
    }
    $url = [string]$msg.zipUrl
    if (-not $repo -or -not $url.StartsWith("$repo/releases/download/") -or -not $url.EndsWith('.zip') -or $url.Contains('..')) {
      Fail "Unexpected download address: $url"
    }
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ('alm-update-' + [guid]::NewGuid().ToString('N'))
    try {
      New-Item -ItemType Directory -Path $tmp | Out-Null
      [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
      Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile (Join-Path $tmp 'u.zip') | Out-Null
      Expand-Archive -Path (Join-Path $tmp 'u.zip') -DestinationPath (Join-Path $tmp 'x') -Force | Out-Null
      $src = Join-Path $tmp 'x'
      if (-not (Test-Path (Join-Path $src 'manifest.json'))) {
        $m = Get-ChildItem -Path $src -Filter manifest.json -Recurse | Select-Object -First 1
        if ($m) { $src = $m.DirectoryName }
      }
      if (-not (Test-Path (Join-Path $src 'manifest.json'))) { Fail 'No manifest.json in the download' }
      $new = Get-Content -Raw -Encoding UTF8 (Join-Path $src 'manifest.json') | ConvertFrom-Json
      if (([string]$new.homepage_url).TrimEnd('/') -ne $repo) { Fail 'Download does not belong to this extension' }
      & robocopy $src $Dir /E /R:2 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
      if ($LASTEXITCODE -ge 8) { Fail "Copy failed (robocopy $LASTEXITCODE)" }
      Get-ChildItem -Path $Dir -Recurse -File | Unblock-File -ErrorAction SilentlyContinue
      Send-Msg @{ ok = $true; mode = 'zip' }
    } catch {
      Fail ('Update failed: ' + $_.Exception.Message)
    } finally {
      Remove-Item -Path $tmp -Recurse -Force -ErrorAction SilentlyContinue
    }
  }
  default { Fail 'Unknown action' }
}
exit 0
