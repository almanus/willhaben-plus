# Registers updater\host.bat as a native messaging host for Chrome, Edge, Brave and Chromium
# (current user only, no admin needed). Run via "Install Auto-Update (Windows).bat".
# Undo: run that .bat with -Uninstall.
param([switch]$Uninstall)
$ErrorActionPreference = 'Stop'
$Dir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path.TrimEnd('\')
$manifest = Get-Content -Raw -Encoding UTF8 (Join-Path $Dir 'manifest.json') | ConvertFrom-Json
if ([string]$manifest.homepage_url -notmatch 'github\.com/([^/]+)/([^/#?]+)') { throw 'manifest.json has no GitHub homepage_url' }
$hostName = ("com.$($Matches[1]).$($Matches[2])".ToLower()) -replace '[^a-z0-9_.]', '_'

$browsers = @(
  @{ Name = 'Chrome';   Key = 'Software\Google\Chrome';                 Data = 'Google\Chrome\User Data' },
  @{ Name = 'Edge';     Key = 'Software\Microsoft\Edge';                Data = 'Microsoft\Edge\User Data' },
  @{ Name = 'Brave';    Key = 'Software\BraveSoftware\Brave-Browser';  Data = 'BraveSoftware\Brave-Browser\User Data' },
  @{ Name = 'Chromium'; Key = 'Software\Chromium';                      Data = 'Chromium\User Data' }
)

if ($Uninstall) {
  foreach ($b in $browsers) { & reg.exe delete "HKCU\$($b.Key)\NativeMessagingHosts\$hostName" /f 2>$null | Out-Null }
  Write-Host "Auto-update for $($manifest.name) removed."
  exit 0
}

# Extension IDs allowed to talk to the helper.
$ids = New-Object System.Collections.Generic.HashSet[string]
# 1) Computed: unpacked ID = SHA-256 of the folder path (Chrome lowercases ASCII A-Z on Windows,
#    then hashes the UTF-16LE bytes), first 32 hex chars mapped 0-f -> a-p.
$sha = [Security.Cryptography.SHA256]::Create()
$norm = -join ($Dir.ToCharArray() | ForEach-Object { if ($_ -cge 'A' -and $_ -cle 'Z') { [char]([int]$_ + 32) } else { $_ } })
$hex = -join ($sha.ComputeHash([Text.Encoding]::Unicode.GetBytes($norm)) | ForEach-Object { $_.ToString('x2') })
[void]$ids.Add((-join ($hex.Substring(0, 32).ToCharArray() | ForEach-Object { [char]([Convert]::ToInt32([string]$_, 16) + 97) })))
# 2) Read from the browsers' profiles: the extension whose "path" is this folder.
try { Add-Type -AssemblyName System.Web.Extensions } catch {}
foreach ($b in $browsers) {
  $root = Join-Path $env:LOCALAPPDATA $b.Data
  if (-not (Test-Path $root)) { continue }
  foreach ($f in Get-ChildItem -Path $root -Recurse -Depth 1 -File -Include 'Preferences', 'Secure Preferences' -ErrorAction SilentlyContinue) {
    try {
      $js = New-Object System.Web.Script.Serialization.JavaScriptSerializer
      $js.MaxJsonLength = [int]::MaxValue
      $prefs = $js.DeserializeObject([IO.File]::ReadAllText($f.FullName))
      $settings = $prefs['extensions']['settings']
      foreach ($id in $settings.Keys) {
        $path = [string]$settings[$id]['path']
        if ($path -and $path.TrimEnd('\') -ieq $Dir) { [void]$ids.Add($id) }
      }
    } catch {}
  }
}

$jsonPath = Join-Path $Dir 'updater\native-host.json'
$hostJson = [ordered]@{
  name            = $hostName
  description     = "$($manifest.name) updater"
  path            = (Join-Path $Dir 'updater\host.bat')
  type            = 'stdio'
  allowed_origins = @($ids | ForEach-Object { "chrome-extension://$_/" })
}
[IO.File]::WriteAllText($jsonPath, ($hostJson | ConvertTo-Json), (New-Object Text.UTF8Encoding($false)))
Get-ChildItem -Path $Dir -Recurse -File | Unblock-File -ErrorAction SilentlyContinue

foreach ($b in $browsers) {
  & reg.exe add "HKCU\$($b.Key)\NativeMessagingHosts\$hostName" /ve /t REG_SZ /d $jsonPath /f | Out-Null
  Write-Host "OK  $($b.Name)"
}
Write-Host ''
Write-Host "Auto-update for $($manifest.name) is set up."
Write-Host ("Allowed extension IDs: " + (($ids | Sort-Object) -join ', '))
Write-Host 'Do not move this folder; if you do, run the installer again.'
Write-Host 'Reload the extension once in chrome://extensions. You can close this window.'
