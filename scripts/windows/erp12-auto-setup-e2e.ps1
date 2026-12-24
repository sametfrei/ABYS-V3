# ERP12 otomatik kurulumunun uçtan uca testi (yalnızca CI, temiz makine, sahte veri).
# Gerçek Windows + gerçek SQL Server hizmeti + kurulu ABYS: sunucuyu bulma, abys_okuma
# girişini açma, parolayı DPAPI ile saklama ve dört veri kaynağının ilk aktarımı.
param([Parameter(Mandatory)][string]$Installer)
$ErrorActionPreference = "Stop"
$userData = Join-Path $env:APPDATA "ABYS"
$usb = Join-Path $env:RUNNER_TEMP "usb-erp"
New-Item -ItemType Directory -Force -Path $usb | Out-Null

Write-Output "1) SQL Server hazırlanıyor"
choco install sql-server-express -y --no-progress | Select-Object -Last 5
$service = Get-Service -Name 'MSSQL$*' | Select-Object -First 1
if ($null -eq $service) { throw "SQL Server hizmeti kurulmadı." }
$instance = $service.Name.Substring(6)
# ERP12 kurulumlarındaki gibi: karma kimlik doğrulama ve TCP açık (dinamik port).
$id = (Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server\Instance Names\SQL").$instance
$key = "HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server\$id\MSSQLServer"
Set-ItemProperty $key -Name LoginMode -Value 2
Set-ItemProperty "$key\SuperSocketNetLib\Tcp" -Name Enabled -Value 1
Restart-Service $service.Name -Force
Start-Sleep -Seconds 5
function Invoke-Sql([string]$db, [string]$sql) {
  $out = $sql | sqlcmd -S ".\$instance" -d $db -E -C -b -h -1 -W
  if ($LASTEXITCODE -ne 0) { throw "SQL hatası: $out" }
  return $out
}
Invoke-Sql master "CREATE DATABASE ERP12_ESKI; CREATE DATABASE BASKA_PROGRAM; CREATE DATABASE ERP12_GUNCEL;`nGO"
foreach ($db in @(@{ n = "ERP12_ESKI"; back = 400 }, @{ n = "ERP12_GUNCEL"; back = 0 })) {
  Invoke-Sql $db.n @"
SET NOCOUNT ON;
CREATE TABLE dbo.STOK_GRUP (ID int PRIMARY KEY, AD nvarchar(60));
CREATE TABLE dbo.STOK (ID int PRIMARY KEY, AD nvarchar(80), KOD nvarchar(30), STOK_GRUP int, SON_ALIS_FIYAT decimal(18,4));
CREATE TABLE dbo.FIS_TURU (ID int PRIMARY KEY, IADE bit);
CREATE TABLE dbo.FIS (ID int IDENTITY PRIMARY KEY, FIS_TARIHI datetime, AKTIF bit, FIS_TURU int, FIS_STOK_HAREKETLERINI_ETKILER bit);
CREATE TABLE dbo.FIS_DETAY (ID int IDENTITY PRIMARY KEY, FIS int, STOK int, MIKTAR_GIRIS decimal(18,4), MIKTAR_CIKIS decimal(18,4), TOPLAM_KDV_MATRAHI decimal(18,4), BELGE_TARIHINDEKI_SON_ALIS_FIYATI decimal(18,4));
INSERT dbo.STOK_GRUP VALUES (1, N'Gida');
INSERT dbo.FIS_TURU VALUES (2,0),(4,1);
WITH n AS (SELECT TOP (200) ROW_NUMBER() OVER (ORDER BY (SELECT 1)) k FROM sys.all_objects) INSERT dbo.STOK SELECT k, CONCAT(N'Urun ', k), CONCAT('K', k), 1, 10 FROM n;
WITH n AS (SELECT TOP (300) ROW_NUMBER() OVER (ORDER BY (SELECT 1)) - 1 k FROM sys.all_objects) INSERT dbo.FIS SELECT DATEADD(day, -(k / 10) - $($db.back), GETDATE()), 1, 2, 1 FROM n;
INSERT dbo.FIS_DETAY SELECT f.ID, s.ID, 0, 1, 20, 10 FROM dbo.FIS f JOIN dbo.STOK s ON s.ID % 10 = f.ID % 10;
GO
"@
}
# Eski veritabanında yanlış girilmiş ileri tarihli fiş: "en güncel" sanılmamalı.
Invoke-Sql ERP12_ESKI "SET NOCOUNT ON; INSERT dbo.FIS VALUES ('20620101', 1, 2, 1);`nGO"
$checksum = "SET NOCOUNT ON; SELECT CONCAT((SELECT CHECKSUM_AGG(BINARY_CHECKSUM(*)) FROM dbo.FIS),'|',(SELECT CHECKSUM_AGG(BINARY_CHECKSUM(*)) FROM dbo.FIS_DETAY),'|',(SELECT CHECKSUM_AGG(BINARY_CHECKSUM(*)) FROM dbo.STOK),'|',(SELECT COUNT(*) FROM sys.objects WHERE is_ms_shipped = 0));`nGO"
$before = "$(Invoke-Sql ERP12_GUNCEL $checksum)"

Write-Output "2) ABYS kuruluyor"
Start-Process -FilePath $Installer -ArgumentList "/S" -Wait
$exe = Get-ChildItem -Path "$env:LOCALAPPDATA\Programs" -Recurse -Filter "ABYS.exe" -File | Select-Object -First 1
function Stop-Abys { Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($exe.DirectoryName) } | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 5 }
function Start-Qa([string]$mode, [int]$seconds) {
  $report = Join-Path $env:RUNNER_TEMP "abys-erp-$mode.json"
  $env:ABYS_DESKTOP_QA_FILE = $report
  $env:ABYS_DESKTOP_QA_MODE = $mode
  Start-Process -FilePath $exe.FullName | Out-Null
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while (-not (Test-Path $report) -and $sw.Elapsed.TotalSeconds -lt $seconds) { Start-Sleep -Milliseconds 500 }
  Remove-Item env:ABYS_DESKTOP_QA_FILE, env:ABYS_DESKTOP_QA_MODE
  if (-not (Test-Path $report)) { Get-Content (Join-Path $userData "logs/desktop.log") -Tail 60; throw "Rapor yok ($mode)" }
  Start-Sleep -Seconds 1
  return Get-Content $report -Raw | ConvertFrom-Json
}
Start-Qa "smoke" 300 | Out-Null
Stop-Abys
node scripts/qa/desktop-upgrade-db.mjs seed $userData $usb
if ($LASTEXITCODE -ne 0) { throw "Kurum oluşturulamadı" }

function Assert-Qa([string]$mode, [int]$seconds) {
  $r = Start-Qa $mode $seconds
  $r | ConvertTo-Json -Depth 6 | Out-Host
  if ($r.status -ne "passed") { Get-Content (Join-Path $userData "logs/desktop.log") -Tail 60 | Out-Host; throw "${mode}: $($r.error)" }
  Stop-Abys
}
Write-Output "3a) Aynı işletme: veritabanı yedekten aynı adla yeniden kurulur, pencereden onaylanır"
Assert-Qa "erp12-connect" 600
Invoke-Sql master "BACKUP DATABASE ERP12_GUNCEL TO DISK = 'abys_qa.bak' WITH INIT; ALTER DATABASE ERP12_GUNCEL SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE ERP12_GUNCEL; RESTORE DATABASE ERP12_GUNCEL FROM DISK = 'abys_qa.bak';`nGO" | Out-Host
Invoke-Sql ERP12_GUNCEL "SET NOCOUNT ON; INSERT dbo.FIS VALUES (GETDATE(), 1, 2, 1); INSERT dbo.FIS_DETAY VALUES (SCOPE_IDENTITY(), 1, 0, 1, 777, 10);`nGO"
$before = "$(Invoke-Sql ERP12_GUNCEL $checksum)"
Assert-Qa "erp12-approve" 900
node scripts/qa/desktop-source-switch-check.mjs $userData approved
if ($LASTEXITCODE -ne 0) { throw "Onaydan sonra veri denetimi başarısız." }

Write-Output "3b) Otomatik ERP12 kurulumu ve başka işletme"
$qa = Start-Qa "erp12-auto" 600
$qa | ConvertTo-Json -Depth 6
if ($qa.status -ne "passed") { Get-Content (Join-Path $userData "logs/desktop.log") -Tail 60; throw "Otomatik kurulum: $($qa.error)" }
if (-not $qa.wrongPassword.previousKept) { throw "Yanlış parola çalışan bağlantıyı bozdu." }
if ($qa.schema.tables -lt 5 -or -not (Test-Path $qa.schema.file)) { throw "ERP12 tablo listesi kaydedilmedi." }
if ((Get-Content $qa.schema.file -Raw) -match "Urun 1") { throw "Tablo listesinde kayıt içeriği var!" }
if ($qa.erp.database -ne "ERP12_GUNCEL") { throw "Yanlış veritabanı seçildi: $($qa.erp.database)" }
if ($qa.source.newDatabase -ne "ERP12_ESKI") { throw "Ayrı başlatmadan sonra bağlantı: $($qa.source.newDatabase)" }
$config = Get-Content (Join-Path $userData "erp-config.json") -Raw
if ($config -notmatch '"encryptedPassword"' -or $config -match '"password"') { throw "Parola saklama biçimi beklenen gibi değil." }
Stop-Abys
node scripts/qa/desktop-source-switch-check.mjs $userData
if ($LASTEXITCODE -ne 0) { throw "Kaynak değişikliğinden sonra veri denetimi başarısız." }

Write-Output "4) SQL Server tarafı"
if ("$(Invoke-Sql ERP12_GUNCEL $checksum)" -ne $before) { throw "ERP12 verisi veya şeması değişti!" }
$roles = "$(Invoke-Sql ERP12_GUNCEL "SET NOCOUNT ON; SELECT r.name FROM sys.database_role_members m JOIN sys.database_principals p ON p.principal_id = m.member_principal_id JOIN sys.database_principals r ON r.principal_id = m.role_principal_id WHERE p.name = 'abys_okuma';`nGO")".Trim()
if ($roles -ne "db_datareader") { throw "abys_okuma rolleri: $roles" }
$other = "$(Invoke-Sql BASKA_PROGRAM "SET NOCOUNT ON; SELECT COUNT(*) FROM sys.database_principals WHERE name = 'abys_okuma';`nGO")".Trim()
if ($other -ne "0") { throw "Başka programın veritabanına kullanıcı eklendi." }
Write-Output "::notice title=ABYS ERP12 otomatik kurulum testi::$instance bulundu, iki veritabani soruldu, dort kaynak aktarildi, yalnizca okuma yetkisi, ERP verisi degismedi, yanlis parola calisan baglantiyi bozmadi; ikinci veritabani onaysiz aktarilmadi, onayla ayri ve bos basladi, onceki veri ve yedek yerinde; ayni isletme pencereden onaylandi, vazgecince hicbir sey degismedi"
