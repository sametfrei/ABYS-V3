# Yayındaki ABYS sürümünden yeni kuruluma gerçek geçiş testi (yalnızca CI, temiz makine).
# Eski sürüm açıkken yeni kurulum, uygulama içi güncellemenin kullandığı parametrelerle başlatılır.
param(
  [Parameter(Mandatory)][string]$OldInstaller,
  [Parameter(Mandatory)][string]$NewInstaller,
  [Parameter(Mandatory)][string]$OldVersion,
  [Parameter(Mandatory)][string]$NewVersion
)
$ErrorActionPreference = "Stop"
$userData = Join-Path $env:APPDATA "ABYS"
$usb = Join-Path $env:RUNNER_TEMP "usb"
New-Item -ItemType Directory -Force -Path $usb | Out-Null

function Get-AbysExe {
  Get-ChildItem -Path "$env:LOCALAPPDATA\Programs" -Recurse -Filter "ABYS.exe" -File -ErrorAction SilentlyContinue | Select-Object -First 1
}
function Get-AbysProcess { $exe = Get-AbysExe; if ($exe) { Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($exe.DirectoryName) } } }
function Stop-Abys { Get-AbysProcess | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 5 }
function Show-Log { Get-ChildItem $userData -Recurse -Filter "desktop.log" -ErrorAction SilentlyContinue | ForEach-Object { Get-Content $_.FullName -Tail 60 } }
function Wait-Until([string]$what, [int]$seconds, [scriptblock]$test) {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while (-not (& $test)) {
    if ($sw.Elapsed.TotalSeconds -gt $seconds) { Show-Log; throw "$what ($seconds sn içinde olmadı)" }
    Start-Sleep -Milliseconds 500
  }
}
function Assert-Version([string]$expected) {
  $actual = (Get-AbysExe).VersionInfo.ProductVersion
  if (-not $actual.StartsWith($expected)) { throw "Kurulu sürüm $actual, beklenen $expected" }
}
function Start-Abys([string]$label) {
  $report = Join-Path $env:RUNNER_TEMP "abys-upgrade-$label.json"
  $env:ABYS_DESKTOP_QA_FILE = $report
  $env:ABYS_DESKTOP_QA_MODE = "smoke"
  Start-Process -FilePath (Get-AbysExe).FullName | Out-Null
  Wait-Until "Uygulama ($label) açılışı" 300 { Test-Path $report }
  Remove-Item env:ABYS_DESKTOP_QA_FILE, env:ABYS_DESKTOP_QA_MODE
  Start-Sleep -Seconds 1
  $qa = Get-Content $report -Raw | ConvertFrom-Json
  if ($qa.status -ne "passed") { Show-Log; throw "QA durumu ($label): $($qa.status)" }
  return $qa
}
function Invoke-Db { node scripts/qa/desktop-upgrade-db.mjs @args; if ($LASTEXITCODE -ne 0) { throw "Veritabanı adımı başarısız: $($args[0])" } }

Write-Output "1) Eski sürüm $OldVersion kuruluyor, veri yazılıyor"
Start-Process -FilePath $OldInstaller -ArgumentList "/S" -Wait
Assert-Version $OldVersion
Start-Abys "eski-ilk" | Out-Null
Stop-Abys
Invoke-Db seed $userData $usb

Write-Output "2) Eski sürüm açıkken yeni kurulum başlatılıyor"
Start-Abys "eski" | Out-Null
$installerArgs = node -p "require('./desktop/update.cjs').INSTALLER_ARGS.join(' ')"
$setup = Start-Process -FilePath $NewInstaller -ArgumentList $installerArgs -PassThru
Get-AbysProcess | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { $_.CloseMainWindow() | Out-Null }
if (-not $setup.WaitForExit(300000)) { throw "Kurulum 300 sn içinde bitmedi (beklenmedik pencere olabilir)." }
if ($setup.ExitCode -ne 0) { throw "Kurulum çıkış kodu: $($setup.ExitCode)" }
Assert-Version $NewVersion
Wait-Until "Kurulumdan sonra ABYS'nin kendiliğinden açılması" 60 { @(Get-AbysProcess).Count -gt 0 }
Start-Sleep -Seconds 10
Stop-Abys

Write-Output "3) Yeni sürüm $NewVersion doğrulanıyor"
$qa = Start-Abys "yeni"
if ($qa.initialWindow.version -ne $NewVersion) { throw "Açılan sürüm $($qa.initialWindow.version)" }
if (@($qa.initialWindow.backups).Count -lt 1) { throw "Yerel yedek yok." }
Wait-Until "İkinci konuma yedek kopyası" 90 { @(Get-ChildItem (Join-Path $usb "ABYS-Yedekler") -Recurse -Filter "abys-db-*.manifest.json" -ErrorAction SilentlyContinue).Count -gt 0 }
Stop-Abys
Invoke-Db verify $userData
Write-Output "::notice title=ABYS yukseltme testi::$OldVersion -> $NewVersion tamam: veri yerinde, yerel yedek ve ikinci konum kopyasi var"
