# -IconsOnly writes just the extension icons and leaves the promo image alone.
# This file is saved as UTF-8 with a byte order mark, because Windows
# PowerShell reads the Greek text in it correctly only then.
param([switch]$IconsOnly)

Add-Type -AssemblyName System.Drawing

$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$extensionDir = Split-Path -Parent $scriptDir
$iconsDir = Join-Path $extensionDir "icons"
$assetsDir = Join-Path $extensionDir "webstore-assets"

New-Item -ItemType Directory -Force -Path $iconsDir | Out-Null
New-Item -ItemType Directory -Force -Path $assetsDir | Out-Null

function New-RoundedRectPath {
  param(
    [float]$X,
    [float]$Y,
    [float]$Width,
    [float]$Height,
    [float]$Radius
  )

  $diameter = $Radius * 2
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddArc($X, $Y, $diameter, $diameter, 180, 90)
  $path.AddArc($X + $Width - $diameter, $Y, $diameter, $diameter, 270, 90)
  $path.AddArc($X + $Width - $diameter, $Y + $Height - $diameter, $diameter, $diameter, 0, 90)
  $path.AddArc($X, $Y + $Height - $diameter, $diameter, $diameter, 90, 90)
  $path.CloseFigure()
  return $path
}

function Save-Png {
  param(
    [System.Drawing.Bitmap]$Bitmap,
    [string]$Path
  )

  $Bitmap.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
  $Bitmap.Dispose()
}

# The icon is a white cross on green, the usual sign for health services.
# A red cross on white is not used: that emblem is protected by law.
function New-IconBitmap {
  param([int]$Size)

  $bitmap = New-Object System.Drawing.Bitmap($Size, $Size)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.Clear([System.Drawing.Color]::Transparent)

  $pad = [float]($Size * 0.0625)
  $box = [float]($Size - ($pad * 2))
  $radius = [float]($Size * 0.19)

  $path = New-RoundedRectPath -X $pad -Y $pad -Width $box -Height $box -Radius $radius
  $fillBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#0E9F4F"))
  $graphics.FillPath($fillBrush, $path)

  # Two bars of the same size make the cross. Even widths centred on the icon
  # put every edge on a whole pixel, which keeps the 16 px icon sharp.
  $thickness = [float](2 * [Math]::Round($Size * 0.11))
  $length = [float](2 * [Math]::Round($Size * 0.29))
  $center = [float]($Size / 2)
  $crossBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)

  if ($Size -le 16) {
    # Rounded corners would only blur a cross this small.
    $graphics.FillRectangle($crossBrush, $center - ($thickness / 2), $center - ($length / 2), $thickness, $length)
    $graphics.FillRectangle($crossBrush, $center - ($length / 2), $center - ($thickness / 2), $length, $thickness)
  } else {
    $barRadius = [float]($Size * 0.035)
    $vertical = New-RoundedRectPath -X ($center - ($thickness / 2)) -Y ($center - ($length / 2)) -Width $thickness -Height $length -Radius $barRadius
    $horizontal = New-RoundedRectPath -X ($center - ($length / 2)) -Y ($center - ($thickness / 2)) -Width $length -Height $thickness -Radius $barRadius
    $graphics.FillPath($crossBrush, $vertical)
    $graphics.FillPath($crossBrush, $horizontal)
    $horizontal.Dispose()
    $vertical.Dispose()
  }

  $crossBrush.Dispose()
  $fillBrush.Dispose()
  $path.Dispose()
  $graphics.Dispose()

  return $bitmap
}

function New-PromoBitmap {
  $width = 440
  $height = 280
  $bitmap = New-Object System.Drawing.Bitmap($width, $height)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $graphics.Clear([System.Drawing.ColorTranslator]::FromHtml("#F8FAFC"))

  $panelPath = New-RoundedRectPath -X 12 -Y 12 -Width 416 -Height 256 -Radius 20
  $panelBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
  $graphics.FillPath($panelBrush, $panelPath)
  $panelPen = New-Object System.Drawing.Pen([System.Drawing.ColorTranslator]::FromHtml("#D7E0EA"), 1.5)
  $graphics.DrawPath($panelPen, $panelPath)

  $heroPath = New-RoundedRectPath -X 26 -Y 28 -Width 168 -Height 224 -Radius 18
  $heroBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#0F62FE"))
  $graphics.FillPath($heroBrush, $heroPath)

  $icon128 = New-IconBitmap 128
  $graphics.DrawImage($icon128, 46, 48, 104, 104)

  $titleFont = New-Object System.Drawing.Font("Segoe UI", 17, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $subtitleFont = New-Object System.Drawing.Font("Segoe UI", 11, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
  $bodyFont = New-Object System.Drawing.Font("Segoe UI", 13, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $smallFont = New-Object System.Drawing.Font("Segoe UI", 11, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)

  $whiteBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
  $inkBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#0F172A"))
  $mutedBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#475569"))
  $chipBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#E8F0FF"))
  $chipTextBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#0F3CA6"))

  $graphics.DrawString("Πού έχει", $titleFont, $whiteBrush, 44, 165)
  $graphics.DrawString("ραντεβού;", $titleFont, $whiteBrush, 44, 188)
  $graphics.DrawString("finddoctors.gov.gr", $subtitleFont, $whiteBrush, 44, 219)

  $graphics.DrawString("Free appointments by city", $bodyFont, $inkBrush, 220, 44)
  $graphics.DrawString("Speciality, prefecture, time range", $smallFont, $mutedBrush, 220, 69)

  $chipRects = @(
    @{ X = 220; Y = 104; W = 85; H = 28; Text = "Speciality" },
    @{ X = 314; Y = 104; W = 88; H = 28; Text = "Prefecture" },
    @{ X = 220; Y = 140; W = 90; H = 28; Text = "Providers" },
    @{ X = 320; Y = 140; W = 88; H = 28; Text = "Time range" }
  )

  foreach ($chip in $chipRects) {
    $chipPath = New-RoundedRectPath -X $chip.X -Y $chip.Y -Width $chip.W -Height $chip.H -Radius 14
    $graphics.FillPath($chipBrush, $chipPath)
    $graphics.DrawString($chip.Text, $smallFont, $chipTextBrush, $chip.X + 11, $chip.Y + 6)
    $chipPath.Dispose()
  }

  $graphics.DrawString("Opens the result in the site", $bodyFont, $inkBrush, 220, 188)
  $graphics.DrawString("Runs inside the live FindDoctors session", $smallFont, $mutedBrush, 220, 214)

  $icon128.Dispose()
  $chipTextBrush.Dispose()
  $chipBrush.Dispose()
  $mutedBrush.Dispose()
  $inkBrush.Dispose()
  $whiteBrush.Dispose()
  $smallFont.Dispose()
  $bodyFont.Dispose()
  $subtitleFont.Dispose()
  $titleFont.Dispose()
  $heroBrush.Dispose()
  $heroPath.Dispose()
  $panelPen.Dispose()
  $panelBrush.Dispose()
  $panelPath.Dispose()
  $graphics.Dispose()

  return $bitmap
}

$iconSizes = 16, 32, 48, 128
foreach ($size in $iconSizes) {
  Save-Png -Bitmap (New-IconBitmap -Size $size) -Path (Join-Path $iconsDir "icon$size.png")
}

if ($IconsOnly) {
  Write-Host "Generated icons in $iconsDir"
  return
}

# The screenshots in webstore-assets are pictures of the real window and are
# not drawn here.
Save-Png -Bitmap (New-PromoBitmap) -Path (Join-Path $assetsDir "small-promo-440x280.png")

Write-Host "Generated icons and the promo image in $extensionDir"
