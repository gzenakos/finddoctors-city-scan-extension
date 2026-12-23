# Takes the three Chrome Web Store screenshots from the test harness in
# tests/harness: the real window of the extension, showing sample data.
#
# Needs Python (to serve the repository), Edge or Chrome (to take the
# pictures) and a network connection for the map. The browser runs hidden,
# with a throwaway profile.
#
# -Only takes just the named pictures, for example: -Only open,form
param(
  [int]$Port = 8795,
  [ValidateSet("open", "form", "map")]
  [string[]]$Only = @("open", "form", "map")
)

$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$extensionDir = Split-Path -Parent $scriptDir
$assetsDir = Join-Path $extensionDir "webstore-assets"

$browser = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $browser) {
  throw "Edge or Chrome was not found."
}

# What the harness shows -> the file it becomes.
$shots = [ordered]@{
  "open" = "screenshot-1280x800.png"
  "form" = "screenshot-search-1280x800.png"
  "map" = "screenshot-map-1280x800.png"
}

$profileDir = Join-Path ([System.IO.Path]::GetTempPath()) ("fd-screenshots-" + [guid]::NewGuid())
$server = Start-Process -FilePath "python" -PassThru -WindowStyle Hidden -ArgumentList @(
  "-m", "http.server", $Port, "--bind", "127.0.0.1", "--directory", "`"$extensionDir`""
)

try {
  Start-Sleep -Seconds 1

  foreach ($mode in ($shots.Keys | Where-Object { $Only -contains $_ })) {
    $target = Join-Path $assetsDir $shots[$mode]
    Remove-Item $target -ErrorAction SilentlyContinue

    # The time budget lets the sample scan finish before the picture is taken.
    Start-Process -FilePath $browser -Wait -ArgumentList @(
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--hide-scrollbars",
      "--window-size=1280,800",
      "--virtual-time-budget=20000",
      "--user-data-dir=`"$profileDir`"",
      "--screenshot=`"$target`"",
      "http://127.0.0.1:$Port/tests/harness/?latency=120&demo=$mode"
    )

    if (-not (Test-Path $target)) {
      throw "The screenshot was not written: $target"
    }
    Write-Host "Wrote $target"
  }
}
finally {
  Stop-Process -Id $server.Id -ErrorAction SilentlyContinue
  Remove-Item $profileDir -Recurse -Force -ErrorAction SilentlyContinue
}
