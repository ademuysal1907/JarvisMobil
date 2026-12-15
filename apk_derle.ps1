# JARVIS mobil APK'sını derler.  Kullanım:  powershell -ExecutionPolicy Bypass -File apk_derle.ps1
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$env:JAVA_HOME = 'C:\Users\Efe\Android\jdk21'
$env:ANDROID_HOME = 'C:\Users\Efe\Android\Sdk'
$env:Path = "$env:JAVA_HOME\bin;$env:Path"

if (-not (Test-Path "$env:ANDROID_HOME\licenses")) {
    throw "Android SDK lisansları kabul edilmemiş. Önce: & `"$env:ANDROID_HOME\cmdline-tools\latest\bin\sdkmanager.bat`" --licenses"
}
Set-Content "$root\android\local.properties" ("sdk.dir=" + ($env:ANDROID_HOME -replace '\\', '\\')) -Encoding ascii

Push-Location $root
try {
    npx cap sync android
    Push-Location android
    try { .\gradlew.bat assembleDebug --no-daemon } finally { Pop-Location }
    if ($LASTEXITCODE -ne 0) { throw "Gradle derlemesi başarısız ($LASTEXITCODE)" }
    $apk = Get-ChildItem "$root\android\app\build\outputs\apk\debug\*.apk" | Select-Object -First 1
    New-Item -ItemType Directory -Force "$root\cikti" | Out-Null
    $out = "$root\cikti\JARVIS.apk"
    Copy-Item $apk.FullName $out -Force
    "APK hazır: $out  ({0:N1} MB)" -f ((Get-Item $out).Length / 1MB)
} finally { Pop-Location }
