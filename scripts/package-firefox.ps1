# Builds a separate package for Firefox, desktop and Android, in dist/.
#
# The files are the same as in the Chrome package. Only the manifest differs,
# and the manifest in the repository is left as it is:
#   - Firefox does not run a background service worker, so the same file is
#     also listed as a background script.
#   - Mozilla's store needs an extension id, and a statement about the data
#     the extension collects.
#   - An (empty) Android block marks the extension as fit for Firefox for
#     Android.
#
# The package was installed as a temporary add-on in desktop Firefox 162. It has
# not been tried in Firefox for Android.

$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$extensionDir = Split-Path -Parent $scriptDir
$distDir = Join-Path $extensionDir "dist"
$stageDir = Join-Path $distDir "package-firefox"

# The id must stay the same in every version sent to Mozilla's store.
$extensionId = "{7d8fff58-b2c7-4047-9f6a-59fed57056e5}"
# The first Firefox versions that show the user, at install, both the site the
# extension works on and its statement about data: 140 on desktop and 142 on
# Android. Older ones would install it without access to the site (before 127)
# or without showing the statement.
$minimumFirefox = "140.0"
$minimumFirefoxAndroid = "142.0"

$manifestText = [System.IO.File]::ReadAllText((Join-Path $extensionDir "manifest.json"), [System.Text.Encoding]::UTF8)
$manifest = $manifestText | ConvertFrom-Json
$version = $manifest.version
$zipPath = Join-Path $distDir "finddoctors-city-scan-extension-firefox-$version.zip"

$manifest.background | Add-Member -NotePropertyName "scripts" -NotePropertyValue @($manifest.background.service_worker)
$manifest | Add-Member -NotePropertyName "browser_specific_settings" -NotePropertyValue ([ordered]@{
  gecko = [ordered]@{
    id = $extensionId
    strict_min_version = $minimumFirefox
    # The extension sends nothing to its author or to third parties. Check
    # this against Mozilla's definitions before the first submission.
    data_collection_permissions = [ordered]@{ required = @("none") }
  }
  gecko_android = [ordered]@{ strict_min_version = $minimumFirefoxAndroid }
})

New-Item -ItemType Directory -Force -Path $distDir | Out-Null
if (Test-Path $stageDir) {
  Remove-Item -Recurse -Force $stageDir
}
New-Item -ItemType Directory -Force -Path $stageDir | Out-Null

$include = @(
  "background.js",
  "content.js",
  "site-navigator.js",
  "content.css",
  "page-bridge.js",
  "popup.html",
  "popup.css",
  "popup.js",
  "map-view.js",
  "icons"
)

foreach ($item in $include) {
  $source = Join-Path $extensionDir $item
  if (-not (Test-Path $source)) {
    throw "Missing required package item: $source"
  }
  Copy-Item -Recurse -Force $source (Join-Path $stageDir $item)
}

# Written without a byte order mark, which Firefox does not accept in JSON.
$manifestJson = $manifest | ConvertTo-Json -Depth 10
[System.IO.File]::WriteAllText(
  (Join-Path $stageDir "manifest.json"),
  $manifestJson,
  (New-Object System.Text.UTF8Encoding($false))
)

if (Test-Path $zipPath) {
  Remove-Item -Force $zipPath
}

# Compress-Archive writes folder names with backslashes, which Mozilla's store
# rejects, so the archive is written entry by entry with forward slashes.
$zip = [System.IO.Compression.ZipFile]::Open($zipPath, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($file in Get-ChildItem -Path $stageDir -Recurse -File) {
    $entryName = $file.FullName.Substring($stageDir.Length + 1).Replace("\", "/")
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
      $zip,
      $file.FullName,
      $entryName,
      [System.IO.Compression.CompressionLevel]::Optimal
    ) | Out-Null
  }
}
finally {
  $zip.Dispose()
}

Write-Host "Created Firefox package: $zipPath"
Write-Host "Created unpacked Firefox package: $stageDir"
