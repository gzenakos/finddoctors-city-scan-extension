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

function New-IconBitmap {
  param([int]$Size)

  $bitmap = New-Object System.Drawing.Bitmap($Size, $Size)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $graphics.Clear([System.Drawing.Color]::Transparent)

  $pad = [float]($Size * 0.125)
  $box = [float]($Size - ($pad * 2))
  $radius = [float]($Size * 0.15)

  $path = New-RoundedRectPath -X $pad -Y $pad -Width $box -Height $box -Radius $radius
  $fillBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#0F62FE"))
  $graphics.FillPath($fillBrush, $path)

  $highlightBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(44, 255, 255, 255))
  $graphics.FillEllipse($highlightBrush, $pad + ($box * 0.12), $pad + ($box * 0.1), $box * 0.76, $box * 0.34)

  $fontSize = [float]($Size * 0.30)
  $font = New-Object System.Drawing.Font("Segoe UI", $fontSize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $textBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
  $format = New-Object System.Drawing.StringFormat
  $format.Alignment = [System.Drawing.StringAlignment]::Center
  $format.LineAlignment = [System.Drawing.StringAlignment]::Center
  $rect = New-Object System.Drawing.RectangleF -ArgumentList $pad, ($pad + ($box * 0.02)), $box, $box
  $graphics.DrawString("FD", $font, $textBrush, $rect, $format)

  $accentBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#7DD3FC"))
  $accentSize = [float]($Size * 0.11)
  $graphics.FillEllipse($accentBrush, $pad + $box - ($accentSize * 1.45), $pad + $box - ($accentSize * 1.55), $accentSize, $accentSize)

  $accentBorder = New-Object System.Drawing.Pen([System.Drawing.Color]::White, [float][Math]::Max(1, $Size * 0.018))
  $graphics.DrawEllipse($accentBorder, $pad + $box - ($accentSize * 1.45), $pad + $box - ($accentSize * 1.55), $accentSize, $accentSize)

  $accentBorder.Dispose()
  $accentBrush.Dispose()
  $format.Dispose()
  $textBrush.Dispose()
  $font.Dispose()
  $highlightBrush.Dispose()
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

  $graphics.DrawString("FindDoctors", $titleFont, $whiteBrush, 44, 165)
  $graphics.DrawString("City Sweep", $titleFont, $whiteBrush, 44, 188)
  $graphics.DrawString("Find available cities", $subtitleFont, $whiteBrush, 44, 219)

  $graphics.DrawString("Appointment search in 3 steps", $bodyFont, $inkBrush, 220, 44)
  $graphics.DrawString("Speciality, prefecture, groupName", $smallFont, $mutedBrush, 220, 69)

  $chipRects = @(
    @{ X = 220; Y = 104; W = 85; H = 28; Text = "Speciality" },
    @{ X = 314; Y = 104; W = 88; H = 28; Text = "Prefecture" },
    @{ X = 220; Y = 140; W = 90; H = 28; Text = "Providers" },
    @{ X = 320; Y = 140; W = 88; H = 28; Text = "groupName" }
  )

  foreach ($chip in $chipRects) {
    $chipPath = New-RoundedRectPath -X $chip.X -Y $chip.Y -Width $chip.W -Height $chip.H -Radius 14
    $graphics.FillPath($chipBrush, $chipPath)
    $graphics.DrawString($chip.Text, $smallFont, $chipTextBrush, $chip.X + 11, $chip.Y + 6)
    $chipPath.Dispose()
  }

  $graphics.DrawString("CSV export and nearby sorting", $bodyFont, $inkBrush, 220, 188)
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

function New-ScreenshotBitmap {
  $width = 1280
  $height = 800
  $bitmap = New-Object System.Drawing.Bitmap($width, $height)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $graphics.Clear([System.Drawing.ColorTranslator]::FromHtml("#EAF1F8"))

  $browserPath = New-RoundedRectPath -X 36 -Y 32 -Width 1208 -Height 736 -Radius 24
  $browserBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
  $browserPen = New-Object System.Drawing.Pen([System.Drawing.ColorTranslator]::FromHtml("#CBD5E1"), 1.5)
  $graphics.FillPath($browserBrush, $browserPath)
  $graphics.DrawPath($browserPen, $browserPath)

  $toolbarBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#F8FAFC"))
  $graphics.FillRectangle($toolbarBrush, 36, 32, 1208, 62)
  $addressPath = New-RoundedRectPath -X 120 -Y 47 -Width 640 -Height 30 -Radius 15
  $addressBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
  $addressPen = New-Object System.Drawing.Pen([System.Drawing.ColorTranslator]::FromHtml("#D7E0EA"), 1)
  $graphics.FillPath($addressBrush, $addressPath)
  $graphics.DrawPath($addressPen, $addressPath)

  $titleFont = New-Object System.Drawing.Font("Segoe UI", 16, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $bodyFont = New-Object System.Drawing.Font("Segoe UI", 12, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
  $smallFont = New-Object System.Drawing.Font("Segoe UI", 11, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
  $inkBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#0F172A"))
  $mutedBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#475569"))
  $panelBlue = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#0F62FE"))
  $panelLight = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#F8FAFC"))
  $chipBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#E8F0FF"))
  $chipTextBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#0F3CA6"))
  $greenBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#DCFCE7"))
  $greenTextBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#166534"))
  $whiteBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)

  $redBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#FF5F57"))
  $yellowBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#FEBC2E"))
  $greenDotBrush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml("#28C840"))
  $graphics.FillEllipse($redBrush, 58, 52, 12, 12)
  $graphics.FillEllipse($yellowBrush, 78, 52, 12, 12)
  $graphics.FillEllipse($greenDotBrush, 98, 52, 12, 12)
  $graphics.DrawString("https://www.finddoctors.gov.gr/p-appointment/#/patients/search-appointment", $smallFont, $mutedBrush, 136, 55)

  $graphics.DrawString("FindDoctors City Sweep", $titleFont, $inkBrush, 74, 124)
  $graphics.DrawString("Available-city search in the user's live session.", $bodyFont, $mutedBrush, 74, 152)

  $pagePath = New-RoundedRectPath -X 72 -Y 188 -Width 670 -Height 524 -Radius 18
  $graphics.FillPath($panelLight, $pagePath)
  $pageGridPen = New-Object System.Drawing.Pen([System.Drawing.ColorTranslator]::FromHtml("#DCE7F3"), 1)
  for ($y = 228; $y -lt 680; $y += 64) {
    $graphics.DrawLine($pageGridPen, 102, $y, 704, $y)
  }
  for ($x = 102; $x -lt 700; $x += 100) {
    $graphics.DrawLine($pageGridPen, $x, 214, $x, 680)
  }
  $graphics.DrawString("finddoctors.gov.gr", $bodyFont, $inkBrush, 100, 210)
  $graphics.DrawString("Live signed-in page session", $smallFont, $mutedBrush, 100, 232)

  $popupPath = New-RoundedRectPath -X 768 -Y 122 -Width 426 -Height 592 -Radius 18
  $popupPen = New-Object System.Drawing.Pen([System.Drawing.ColorTranslator]::FromHtml("#D7E0EA"), 1.5)
  $graphics.FillPath($browserBrush, $popupPath)
  $graphics.DrawPath($popupPen, $popupPath)

  $graphics.DrawString("FindDoctors City Sweep", $titleFont, $inkBrush, 792, 148)
  $graphics.DrawString("3 steps, filters and groupName", $smallFont, $mutedBrush, 792, 175)

  $stepCircleFont = New-Object System.Drawing.Font("Segoe UI", 12, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  for ($index = 0; $index -lt 3; $index += 1) {
    $top = 222 + ($index * 128)
    $graphics.FillEllipse($panelBlue, 792, $top, 28, 28)
    $graphics.DrawString([string]($index + 1), $stepCircleFont, $whiteBrush, 801, $top + 5)
    $graphics.DrawString(@("Speciality", "Prefecture", "groupName and cities")[$index], $bodyFont, $inkBrush, 834, $top + 4)
  }

  $fieldPen = New-Object System.Drawing.Pen([System.Drawing.ColorTranslator]::FromHtml("#CBD5E1"), 1)
  $fieldBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)

  $field1 = New-RoundedRectPath -X 792 -Y 260 -Width 370 -Height 38 -Radius 8
  $field2 = New-RoundedRectPath -X 792 -Y 388 -Width 370 -Height 38 -Radius 8
  $field3 = New-RoundedRectPath -X 792 -Y 516 -Width 370 -Height 38 -Radius 8
  $graphics.FillPath($fieldBrush, $field1)
  $graphics.FillPath($fieldBrush, $field2)
  $graphics.FillPath($fieldBrush, $field3)
  $graphics.DrawPath($fieldPen, $field1)
  $graphics.DrawPath($fieldPen, $field2)
  $graphics.DrawPath($fieldPen, $field3)
  $graphics.DrawString("Ophthalmologist", $bodyFont, $inkBrush, 806, 271)
  $graphics.DrawString("Attica", $bodyFont, $inkBrush, 806, 399)
  $graphics.DrawString("Morning", $bodyFont, $inkBrush, 806, 527)

  $chipData = @(
    @{ X = 792; Y = 314; W = 120; Text = "ESY" },
    @{ X = 920; Y = 314; W = 116; Text = "PHY" },
    @{ X = 1044; Y = 314; W = 118; Text = "Private" }
  )
  foreach ($chip in $chipData) {
    $chipPath = New-RoundedRectPath -X $chip.X -Y $chip.Y -Width $chip.W -Height 28 -Radius 14
    $graphics.FillPath($chipBrush, $chipPath)
    $graphics.DrawString($chip.Text, $smallFont, $chipTextBrush, $chip.X + 14, $chip.Y + 6)
    $chipPath.Dispose()
  }

  $runPath = New-RoundedRectPath -X 792 -Y 570 -Width 192 -Height 38 -Radius 8
  $graphics.FillPath($panelBlue, $runPath)
  $graphics.DrawString("Load groupName", $bodyFont, $whiteBrush, 820, 581)

  $tagPath = New-RoundedRectPath -X 998 -Y 570 -Width 164 -Height 38 -Radius 8
  $graphics.FillPath($panelLight, $tagPath)
  $graphics.DrawPath($fieldPen, $tagPath)
  $graphics.DrawString("Sort near me", $smallFont, $inkBrush, 1034, 582)

  $tablePath = New-RoundedRectPath -X 792 -Y 624 -Width 370 -Height 70 -Radius 10
  $graphics.FillPath($panelLight, $tablePath)
  $graphics.DrawString("Athens   3.8 km   Morning, Afternoon", $smallFont, $inkBrush, 808, 640)
  $graphics.DrawString("Piraeus  8.6 km   Morning", $smallFont, $mutedBrush, 808, 664)

  $badgePath = New-RoundedRectPath -X 618 -Y 146 -Width 108 -Height 28 -Radius 14
  $graphics.FillPath($greenBrush, $badgePath)
  $graphics.DrawString("CSV export", $smallFont, $greenTextBrush, 645, 153)

  $field1.Dispose()
  $field2.Dispose()
  $field3.Dispose()
  $runPath.Dispose()
  $tagPath.Dispose()
  $tablePath.Dispose()
  $badgePath.Dispose()
  $fieldBrush.Dispose()
  $fieldPen.Dispose()
  $stepCircleFont.Dispose()
  $whiteBrush.Dispose()
  $greenDotBrush.Dispose()
  $yellowBrush.Dispose()
  $redBrush.Dispose()
  $greenTextBrush.Dispose()
  $greenBrush.Dispose()
  $chipTextBrush.Dispose()
  $chipBrush.Dispose()
  $panelLight.Dispose()
  $panelBlue.Dispose()
  $mutedBrush.Dispose()
  $inkBrush.Dispose()
  $smallFont.Dispose()
  $bodyFont.Dispose()
  $titleFont.Dispose()
  $addressPen.Dispose()
  $addressBrush.Dispose()
  $addressPath.Dispose()
  $toolbarBrush.Dispose()
  $popupPen.Dispose()
  $popupPath.Dispose()
  $pageGridPen.Dispose()
  $pagePath.Dispose()
  $browserPen.Dispose()
  $browserBrush.Dispose()
  $browserPath.Dispose()
  $graphics.Dispose()

  return $bitmap
}

$iconSizes = 16, 32, 48, 128
foreach ($size in $iconSizes) {
  Save-Png -Bitmap (New-IconBitmap -Size $size) -Path (Join-Path $iconsDir "icon$size.png")
}

Save-Png -Bitmap (New-PromoBitmap) -Path (Join-Path $assetsDir "small-promo-440x280.png")
Save-Png -Bitmap (New-ScreenshotBitmap) -Path (Join-Path $assetsDir "screenshot-1280x800.png")

Write-Host "Generated icons and web store assets in $extensionDir"
