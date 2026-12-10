param([string]$ListFile, [string]$OutFile, [double]$Scale = 1)
# Windows built-in OCR over a list of image paths (one path per line in -ListFile); writes one JSON line per image:
# {"p": full path, "w": width, "h": height, "a": deskew angle, "s": scale, "lines": [{"t": text, "b": [[word, x, y, w, h], ...]}]}
# An image it cannot read gets {"p": path, "err": reason} instead, and the script exits with code 1.
# Paths may be absolute or relative to the working folder, with \ or / (Git Bash's /c/... too). The list file may be
# UTF-8, UTF-16 with a byte-order mark, or the system's ANSI code page (what Windows PowerShell's Set-Content writes).
# -Scale 3 enlarges each image in memory first, so small scanner overlay text is read. Feed the output to redact_identifiers.py.
# Run it with Windows PowerShell (powershell.exe): PowerShell 7 (pwsh) cannot load the WinRT types it uses.
# Its output holds the identifier text it read: keep it out of the slides folder and any published repository.
# usage: powershell -NoProfile -ExecutionPolicy Bypass -File ocr_windows.ps1 -ListFile images.txt -OutFile ocr.jsonl -Scale 3
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Wait-WinRt($op, [Type]$type) {
    $t = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op))
    $t.Wait(-1) | Out-Null
    $t.Result
}
function Get-FullPath([string]$p) {
    # WinRT's GetFileFromPathAsync takes only absolute paths with backslashes.
    if ($p -match '^/([A-Za-z])/(.*)$') { $p = $Matches[1] + ':\' + $Matches[2] }
    [System.IO.Path]::GetFullPath($ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($p))
}
function Read-PathList([string]$path) {
    $bytes = [System.IO.File]::ReadAllBytes($path)
    $bom = ($bytes.Length -ge 2 -and $bytes[0] -eq 0xFF -and $bytes[1] -eq 0xFE) -or
           ($bytes.Length -ge 2 -and $bytes[0] -eq 0xFE -and $bytes[1] -eq 0xFF) -or
           ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
    if ($bom) {
        $reader = New-Object System.IO.StreamReader((New-Object System.IO.MemoryStream(, $bytes)), $true)
        $text = $reader.ReadToEnd(); $reader.Close()
    } else {
        try { $text = (New-Object System.Text.UTF8Encoding($false, $true)).GetString($bytes) }
        catch { $text = [System.Text.Encoding]::Default.GetString($bytes) }
    }
    $text -split "`r?`n" | ForEach-Object { $_.Trim([char]0xFEFF, ' ', "`t", '"') } | Where-Object { $_ }
}
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new('en-US'))
$sw = New-Object System.IO.StreamWriter((Get-FullPath $OutFile), $false, (New-Object System.Text.UTF8Encoding($false)))
$failed = 0; $total = 0
foreach ($p in (Read-PathList (Get-FullPath $ListFile))) {
    $total++
    try {
        $p = Get-FullPath $p
        $file = Wait-WinRt ([Windows.Storage.StorageFile]::GetFileFromPathAsync($p)) ([Windows.Storage.StorageFile])
        $stream = Wait-WinRt ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
        $dec = Wait-WinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        # Read the image upright, as viewers show it; redact_identifiers.py turns it upright the same way.
        # The scaled size is given in the stored frame.
        $tf = New-Object Windows.Graphics.Imaging.BitmapTransform
        $tf.ScaledWidth = [uint32]([math]::Round($dec.PixelWidth * $Scale))
        $tf.ScaledHeight = [uint32]([math]::Round($dec.PixelHeight * $Scale))
        $tf.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Fant
        $bmp = Wait-WinRt ($dec.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $tf, [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation, [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $res = Wait-WinRt ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
        $lines = @()
        foreach ($l in $res.Lines) {
            $b = @()
            foreach ($w in $l.Words) { $r = $w.BoundingRect; $b += , @($w.Text, [int]$r.X, [int]$r.Y, [int]$r.Width, [int]$r.Height) }
            $lines += , @{ t = $l.Text; b = $b }
        }
        $rec = @{ p = $p; w = $bmp.PixelWidth; h = $bmp.PixelHeight; a = $res.TextAngle; s = $Scale; lines = $lines }
        $stream.Dispose()
    } catch {
        $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }
        $rec = @{ p = $p; err = $e.Message }
        $failed++
    }
    $sw.WriteLine(($rec | ConvertTo-Json -Depth 8 -Compress))
}
$sw.Close()
if ($failed) {
    [Console]::Error.WriteLine("$failed of $total images could not be read; see the err records in $OutFile")
    exit 1
}
