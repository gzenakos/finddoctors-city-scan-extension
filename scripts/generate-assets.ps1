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

# The icon is a round retro radar screen with the monogram RR, for Rantevou
# Radar: a dark green disc with a bright rim. From 48 px up it also has range
# rings, cross hairs, a sweep and a small cross that the sweep has found. Smaller icons keep only the disc and
# the letters, which must stay readable in the browser toolbar.
function New-IconBitmap {
  param([int]$Size)

  $bitmap = New-Object System.Drawing.Bitmap($Size, $Size)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.Clear([System.Drawing.Color]::Transparent)

  $center = [float]($Size / 2)
  $rim = [float][Math]::Max(1, $Size * 0.045)
  $radius = [float](($Size / 2) - ($rim / 2) - ($Size * 0.01))
  $glow = [System.Drawing.ColorTranslator]::FromHtml("#4ADE80")
  $detailed = $Size -ge 48

  # The screen: lighter in the middle, almost black at the edge.
  $disc = New-Object System.Drawing.Drawing2D.GraphicsPath
  $disc.AddEllipse($center - $radius, $center - $radius, $radius * 2, $radius * 2)
  $screenBrush = New-Object System.Drawing.Drawing2D.PathGradientBrush($disc)
  $screenBrush.CenterColor = [System.Drawing.ColorTranslator]::FromHtml("#0F6B38")
  $screenBrush.SurroundColors = @([System.Drawing.ColorTranslator]::FromHtml("#04200F"))
  $graphics.FillPath($screenBrush, $disc)

  if ($detailed) {
    $graphics.SetClip($disc)

    # The sweep: a wedge that fades out behind its leading edge.
    $sweepEnd = -38
    $slices = 14
    $sliceAngle = 5
    for ($index = 0; $index -lt $slices; $index++) {
      $alpha = [int](8 + ($index * 9))
      $sliceBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb($alpha, $glow))
      $start = $sweepEnd - (($slices - $index) * $sliceAngle)
      $graphics.FillPie($sliceBrush, $center - $radius, $center - $radius, $radius * 2, $radius * 2, $start, $sliceAngle + 0.6)
      $sliceBrush.Dispose()
    }

    $linePen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(95, $glow), [float][Math]::Max(1, $Size * 0.012))
    foreach ($share in 0.36, 0.7) {
      $ring = [float]($radius * $share)
      $graphics.DrawEllipse($linePen, $center - $ring, $center - $ring, $ring * 2, $ring * 2)
    }
    $graphics.DrawLine($linePen, $center - $radius, $center, $center + $radius, $center)
    $graphics.DrawLine($linePen, $center, $center - $radius, $center, $center + $radius)
    $linePen.Dispose()

    $edgeAngle = [Math]::PI * $sweepEnd / 180
    $edgePen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(230, $glow), [float][Math]::Max(1, $Size * 0.02))
    $graphics.DrawLine($edgePen, $center, $center, [float]($center + ($radius * [Math]::Cos($edgeAngle))), [float]($center + ($radius * [Math]::Sin($edgeAngle))))
    $edgePen.Dispose()

    # What the sweep has just found: a small cross, the sign of a health
    # service, in place of a plain blip.
    $blipAngle = [Math]::PI * -66 / 180
    $blipX = [float]($center + ($radius * 0.66 * [Math]::Cos($blipAngle)))
    $blipY = [float]($center + ($radius * 0.66 * [Math]::Sin($blipAngle)))
    $crossLength = [float]($Size * 0.15)
    $crossThickness = [float]($Size * 0.052)
    $blipBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#DCFCE7"))
    $graphics.FillRectangle($blipBrush, $blipX - ($crossThickness / 2), $blipY - ($crossLength / 2), $crossThickness, $crossLength)
    $graphics.FillRectangle($blipBrush, $blipX - ($crossLength / 2), $blipY - ($crossThickness / 2), $crossLength, $crossThickness)
    $blipBrush.Dispose()

    $graphics.ResetClip()
  }

  $rimPen = New-Object System.Drawing.Pen($glow, $rim)
  $graphics.DrawEllipse($rimPen, $center - $radius, $center - $radius, $radius * 2, $radius * 2)
  $rimPen.Dispose()

  # The letters are drawn as a shape and then fitted to the disc, so they fill
  # the same share of it at every size.
  $letters = New-Object System.Drawing.Drawing2D.GraphicsPath
  $family = New-Object System.Drawing.FontFamily("Segoe UI")
  $format = New-Object System.Drawing.StringFormat
  $letters.AddString("RR", $family, [int][System.Drawing.FontStyle]::Bold, 100, (New-Object System.Drawing.PointF(0, 0)), $format)
  $bounds = $letters.GetBounds()

  $targetWidth = [float]($Size * $(if ($detailed) { 0.6 } else { 0.68 }))
  $targetHeight = [float]($Size * $(if ($detailed) { 0.36 } else { 0.46 }))
  $scale = [Math]::Min($targetWidth / $bounds.Width, $targetHeight / $bounds.Height)
  # With the sweep above, the letters sit a little below the middle.
  $lettersY = [float]($Size * $(if ($detailed) { 0.56 } else { 0.5 }))

  $matrix = New-Object System.Drawing.Drawing2D.Matrix
  $matrix.Translate($center - (($bounds.X + ($bounds.Width / 2)) * $scale), $lettersY - (($bounds.Y + ($bounds.Height / 2)) * $scale))
  $matrix.Scale($scale, $scale)
  $letters.Transform($matrix)

  $letterBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
  $graphics.FillPath($letterBrush, $letters)

  $letterBrush.Dispose()
  $matrix.Dispose()
  $format.Dispose()
  $family.Dispose()
  $letters.Dispose()
  $screenBrush.Dispose()
  $disc.Dispose()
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
  $heroBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#0B3D20"))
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
  $chipBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#DCFCE7"))
  $chipTextBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#166534"))

  $graphics.DrawString("Rantevou", $titleFont, $whiteBrush, 44, 165)
  $graphics.DrawString("Radar", $titleFont, $whiteBrush, 44, 188)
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
