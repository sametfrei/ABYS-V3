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
Write-Output "4) Pencere kapalıyken çalışma"
# Sahte ERP kaydı (parolası çözülemez, bağlantı kurulmaz): yalnızca arka plan davranışını açar.
node -e @'
const fs = require("fs"), path = require("path"), dir = process.argv[1];
const ai = require("./desktop/ai-config.cjs"), erp = require("./desktop/erp-config.cjs");
const write = (name, value) => fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
write("ai-config.json", ai.buildStoredConfig({ provider: "demo" }, null));
write("erp-config.json", erp.buildStoredErpConfig({ method: "manual", host: "127.0.0.1", instance: null, port: 1, useInstanceName: false, database: "TEST", user: "abys_okuma" }, "AAAA"));
const state = path.join(dir, "desktop-state.json");
write("desktop-state.json", { ...JSON.parse(fs.readFileSync(state, "utf8")), backgroundExplained: true, lastUpdateCheckAt: new Date().toISOString() });
'@ $userData
if ($LASTEXITCODE -ne 0) { throw "Arka plan testi hazırlanamadı." }
function Get-Windowed { @(Get-AbysProcess | Where-Object { $_.MainWindowHandle -ne 0 }) }
function Test-Service {
  $ids = @(Get-AbysProcess | Where-Object { $_.ProcessName -eq "node" }).Id
  if (-not $ids) { return $false }
  $port = (Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.OwningProcess -in $ids } | Select-Object -First 1).LocalPort
  if (-not $port) { return $false }
  try { (Invoke-WebRequest "http://127.0.0.1:$port/api/health" -TimeoutSec 5).StatusCode -eq 200 } catch { $false }
}
Start-Process -FilePath (Get-AbysExe).FullName -ArgumentList "--hidden" | Out-Null
Wait-Until "Gizli açılışta hizmet" 180 { Test-Service }
Start-Sleep -Seconds 5
if (@(Get-Windowed).Count -ne 0) { Show-Log; throw "Gizli açılışta pencere göründü." }
$hiddenMb = [math]::Round(((Get-AbysProcess | Measure-Object WorkingSet64 -Sum).Sum) / 1MB)
Start-Process -FilePath (Get-AbysExe).FullName | Out-Null
Wait-Until "Simge durumundan pencerenin açılması" 60 { @(Get-Windowed).Count -gt 0 }
Start-Sleep -Seconds 5
# Hizmet çökerse (burada zorla öldürülür) pencere kapanmadan kendiliğinden yeniden açılmalı.
Get-AbysProcess | Where-Object { $_.ProcessName -eq "node" } | Stop-Process -Force
Start-Sleep -Seconds 1
Wait-Until "Çöken hizmetin yeniden açılması" 180 { Test-Service }
if (@(Get-Windowed).Count -eq 0) { Show-Log; throw "Hizmet çökünce pencere kapandı." }
Start-Sleep -Seconds 5
Get-Windowed | ForEach-Object { $_.CloseMainWindow() | Out-Null }
Wait-Until "Pencerenin kapanması" 30 { @(Get-Windowed).Count -eq 0 }
Start-Sleep -Seconds 5
if (-not (Test-Service)) { Show-Log; throw "Pencere kapanınca hizmet durdu." }
Stop-Abys
Write-Output "::notice title=ABYS arka plan testi::gizli acilis, pencere ac/kapat tamam; pencere yokken toplam bellek ${hiddenMb}MB"

Write-Output "5) Geri yükleme ortasında elektrik kesintisi"
$db = Join-Path $userData "data/abys-db"
Move-Item $db (Join-Path $userData "backups/abys-db-pre-restore-20991231T235959Z")
New-Item -ItemType Directory -Path "$db.restoring" | Out-Null
Start-Process -FilePath (Get-AbysExe).FullName -ArgumentList "--hidden" | Out-Null
Wait-Until "Kesintiden sonra açılış" 180 { Test-Service }
Stop-Abys
if (Test-Path "$db.restoring") { Show-Log; throw "Yarım geri yükleme temizlenmedi." }
Invoke-Db verify $userData
Write-Output "::notice title=ABYS dayaniklilik testi::coken hizmet yeniden acildi; yarida kalan geri yuklemede veri yerinde"

Write-Output "6) Kaldırınca veri kalmalı"
$uninstaller = Get-ChildItem (Get-AbysExe).DirectoryName -Filter "Uninstall*.exe" | Select-Object -First 1
Start-Process -FilePath $uninstaller.FullName -ArgumentList "/S" -Wait
Wait-Until "Uygulamanın kaldırılması" 120 { $null -eq (Get-AbysExe) }
Start-Sleep -Seconds 5
Invoke-Db verify $userData
if (@(Get-ChildItem (Join-Path $userData "backups") -Filter "abys-db-*.manifest.json").Count -lt 1) { throw "Kaldırınca yedekler silindi." }
Write-Output "::notice title=ABYS kaldirma testi::uygulama kaldirildi, veritabani ve yedekler yerinde"

Write-Output "::notice title=ABYS yukseltme testi::$OldVersion -> $NewVersion tamam: veri yerinde, yerel yedek ve ikinci konum kopyasi var"
