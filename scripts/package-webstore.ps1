$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$extensionDir = Split-Path -Parent $scriptDir
$manifestPath = Join-Path $extensionDir "manifest.json"
$distDir = Join-Path $extensionDir "dist"
$stageDir = Join-Path $distDir "package"

$manifest = Get-Content $manifestPath -Raw | ConvertFrom-Json
$version = $manifest.version
$zipPath = Join-Path $distDir "finddoctors-city-scan-extension-$version.zip"
$versionDir = Join-Path $distDir "finddoctors-city-scan-extension-$version"

New-Item -ItemType Directory -Force -Path $distDir | Out-Null
if (Test-Path $stageDir) {
  Remove-Item -Recurse -Force $stageDir
}
New-Item -ItemType Directory -Force -Path $stageDir | Out-Null

$include = @(
  "manifest.json",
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
  $destination = Join-Path $stageDir $item

  if (-not (Test-Path $source)) {
    throw "Missing required package item: $source"
  }

  if ((Get-Item $source) -is [System.IO.DirectoryInfo]) {
    New-Item -ItemType Directory -Force -Path $destination | Out-Null
    Copy-Item -Recurse -Force (Join-Path $source "*") $destination
  } else {
    Copy-Item -Force $source $destination
  }
}

$requiredIcons = @(
  "icons/icon16.png",
  "icons/icon32.png",
  "icons/icon48.png",
  "icons/icon128.png"
)

foreach ($icon in $requiredIcons) {
  $iconPath = Join-Path $stageDir $icon
  if (-not (Test-Path $iconPath)) {
    throw "Missing required icon file in package: $iconPath"
  }
}

if (Test-Path $versionDir) {
  Remove-Item -Recurse -Force $versionDir
}
Copy-Item -Recurse -Force $stageDir $versionDir

if (Test-Path $zipPath) {
  Remove-Item -Force $zipPath
}

Compress-Archive -Path (Join-Path $stageDir "*") -DestinationPath $zipPath -CompressionLevel Optimal

Write-Host "Created package: $zipPath"
Write-Host "Created unpacked package: $versionDir"
