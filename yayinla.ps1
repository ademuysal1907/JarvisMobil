# JARVIS mobil güncellemesini hazırlar.  Kullanım:  powershell -ExecutionPolicy Bypass -File yayinla.ps1
# 1. APK'yı derler (apk_derle.ps1).  2. Drive bağlantısı ~7 MB'tan büyük dosya yükleyemediği için 6,5 MB'lık parçalara böler.
# 3. "JARVIS surum" belgesine (1qK_mX04PPYaFVwXq5A6_AHXFAu4WK5O8BC2s2bhJJSY) konacak "android" bilgisini yazdırır.
# Parçalar herkese açık "JARVIS Guncelleme" Drive klasörüne (16KuCDmxIq03LdZZN_f18BjJbrsT83g1d) yüklenir,
# Drive kimlikleri "parts" listesine yazılır. Telefondaki JARVIS açılışta bunu görüp kendini günceller.
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
& "$root\apk_derle.ps1"

$gradle = Get-Content "$root\android\app\build.gradle" -Raw
$code = [int]([regex]::Match($gradle, 'versionCode (\d+)').Groups[1].Value)
$name = [regex]::Match($gradle, 'versionName "([^"]+)"').Groups[1].Value

$apk = "$root\cikti\JARVIS.apk"
$bytes = [IO.File]::ReadAllBytes($apk)
$out = "$root\cikti\parcalar"
New-Item -ItemType Directory -Force $out | Out-Null
Get-ChildItem $out -Filter 'JARVIS_mobil_*' | Remove-Item -Force
$step = 6500000
$sha = [Security.Cryptography.SHA256]::Create()
$parts = @()
for ($i = 0; $i -lt $bytes.Length; $i += $step) {
    $n = [Math]::Min($step, $bytes.Length - $i)
    $chunk = New-Object byte[] $n
    [Array]::Copy($bytes, $i, $chunk, 0, $n)
    $p = Join-Path $out ("JARVIS_mobil_{0}.part{1}" -f $name, ($i / $step + 1))
    [IO.File]::WriteAllBytes($p, $chunk)
    $parts += [ordered]@{ path = ($p -replace '\\', '/'); sha256 = (-join ($sha.ComputeHash($chunk) | ForEach-Object { $_.ToString('x2') })) }
}
[ordered]@{
    versionCode = $code; version = $name; size = $bytes.Length
    sha256 = (-join ($sha.ComputeHash($bytes) | ForEach-Object { $_.ToString('x2') }))
    parts = $parts
} | ConvertTo-Json -Depth 4
