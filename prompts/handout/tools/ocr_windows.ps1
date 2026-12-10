param([string]$ListFile, [string]$OutFile, [double]$Scale = 1)
# Windows built-in OCR over a list of image paths (one path per line in -ListFile); writes one JSON line per image:
# {"p": path, "w": width, "h": height, "a": deskew angle, "s": scale, "lines": [{"t": text, "b": [[word, x, y, w, h], ...]}]}
# -Scale 3 enlarges each image in memory first, so small scanner overlay text is read. Feed the output to redact_identifiers.py.
# usage: powershell -NoProfile -ExecutionPolicy Bypass -File ocr_windows.ps1 -ListFile images.txt -OutFile ocr.jsonl -Scale 3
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
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new('en-US'))
$sw = New-Object System.IO.StreamWriter($OutFile, $false, (New-Object System.Text.UTF8Encoding($false)))
foreach ($p in [System.IO.File]::ReadAllLines($ListFile, [System.Text.Encoding]::UTF8)) {
    if (-not $p) { continue }
    try {
        $file = Wait-WinRt ([Windows.Storage.StorageFile]::GetFileFromPathAsync($p)) ([Windows.Storage.StorageFile])
        $stream = Wait-WinRt ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
        $dec = Wait-WinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        if ($Scale -ne 1) {
            $tf = New-Object Windows.Graphics.Imaging.BitmapTransform
            $tf.ScaledWidth = [uint32]([math]::Round($dec.PixelWidth * $Scale))
            $tf.ScaledHeight = [uint32]([math]::Round($dec.PixelHeight * $Scale))
            $tf.InterpolationMode = [Windows.Graphics.Imaging.BitmapInterpolationMode]::Fant
            $bmp = Wait-WinRt ($dec.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $tf, [Windows.Graphics.Imaging.ExifOrientationMode]::IgnoreExifOrientation, [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
        } else {
            $bmp = Wait-WinRt ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        }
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
        $rec = @{ p = $p; err = $_.Exception.Message }
    }
    $sw.WriteLine(($rec | ConvertTo-Json -Depth 8 -Compress))
}
$sw.Close()
