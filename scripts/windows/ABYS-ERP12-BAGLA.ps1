& {
# ABYS <- ERP12 (SQL Server) tek seferlik baglanti kurulumu.
# - ABYS masaustu uygulamasi ACIK ve calisir durumda olmalidir.
# - ERP12 baglanti ayarlari (ABYS_CONN_ERP12 vb.) onceden Windows'a kaydedilmis olmalidir.
# - Yalnizca okur: ERP12'ye hicbir sey yazilmaz. Sifreler ekrana veya dosyaya yazilmaz.
# - Tekrar calistirmak guvenlidir: var olan baglantilar yeniden olusturulmaz.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Web -ErrorAction SilentlyContinue

function Say($text, $color = 'Gray') { Write-Host $text -ForegroundColor $color }
function NewSecret() {
  $b = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  return ([Convert]::ToBase64String($b) -replace '[^A-Za-z0-9]', '') + 'Ab7'
}
function Call($session, $method, $path, $body) {
  $req = @{ Uri = "$script:base$path"; Method = $method; WebSession = $session; UseBasicParsing = $true; TimeoutSec = 120 }
  if ($null -ne $body) {
    $req.Body = [Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Depth 8 -Compress))
    $req.ContentType = 'application/json; charset=utf-8'
  }
  try {
    $r = Invoke-WebRequest @req
    return @{ ok = $true; status = [int]$r.StatusCode; data = ($r.Content | ConvertFrom-Json) }
  } catch {
    $status = 0; if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
    $msg = $_.ErrorDetails.Message; if (-not $msg) { $msg = $_.Exception.Message }
    return @{ ok = $false; status = $status; error = $msg }
  }
}
function Login($email, $password) {
  $s = New-Object Microsoft.PowerShell.Commands.WebRequestSession
  $r = Call $s 'POST' '/api/auth/login' @{ email = $email; password = $password }
  if (-not $r.ok) {
    $detail = $r.error
    try { $detail = ($r.error | ConvertFrom-Json).error } catch { }
    Say "ABYS girisi reddetti (HTTP $($r.status)): $detail" Yellow
    return $null
  }
  return $s
}

# 1) Calisan ABYS'nin yerel portunu gunlukten bul.
$logs = @("$env:APPDATA\ABYS\logs\desktop.log", "$env:APPDATA\TAIS ABYS\logs\desktop.log") | Where-Object { Test-Path $_ }
$port = $null
foreach ($log in $logs) {
  $m = Select-String -Path $log -Pattern 'Local service started pid=\d+ port=(\d+)' | Select-Object -Last 1
  if ($m) { $port = $m.Matches[0].Groups[1].Value }
}
if (-not $port) { Say 'ABYS bulunamadi: once ABYS uygulamasini acin, sonra bu betigi yeniden calistirin.' Red; return }
$script:base = "http://127.0.0.1:$port"
$health = Call (New-Object Microsoft.PowerShell.Commands.WebRequestSession) 'GET' '/api/health' $null
if (-not $health.ok) { Say 'ABYS calismiyor gorunuyor: ABYS uygulamasini acin (giris ekrani gorunsun), sonra betigi yeniden calistirin.' Red; return }
if (-not $env:ABYS_CONN_ERP12 -and -not [Environment]::GetEnvironmentVariable('ABYS_CONN_ERP12', 'User')) {
  Say 'ERP12 baglanti ayari (ABYS_CONN_ERP12) bulunamadi; once SQL kullanici betigini calistirin.' Red; return
}
Say "ABYS bulundu (port $port)." Green

# 2) Yonetici girisi.
$email = (Read-Host 'ABYS giris e-postaniz').Trim()
$secure = Read-Host 'ABYS sifreniz' -AsSecureString
$plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
$admin = Login $email $plain
Remove-Variable plain
if (-not $admin) { Say "Giris basarisiz. Girilen e-posta: '$email'. Ayni bilgilerle ABYS penceresinden giris yapabildiginizi kontrol edin." Red; return }
$me = Call $admin 'GET' '/api/auth/me' $null
$role = $me.data.user.role
Say "Giris tamam: $($me.data.user.displayName) ($role)." Green

# 3) Veri baglantisi 'data_admin' rolu ister. Gerekirse ayri bir veri yoneticisi hesabi acilir.
$worker = $admin
if ($role -ne 'data_admin') {
  if ($role -ne 'sys_admin') { Say "Bu hesabin ($role) kullanici acma yetkisi yok; kurum yoneticisi hesabiyla giris yapin." Red; return }
  $suffix = -join ((48..57) + (97..122) | Get-Random -Count 6 | ForEach-Object { [char]$_ })
  $dataEmail = "erp12-veri-$suffix@abys.local"
  $dataPassword = NewSecret
  $u = Call $admin 'POST' '/api/users' @{ email = $dataEmail; displayName = 'ERP12 veri aktarimi'; role = 'data_admin'; password = $dataPassword }
  if (-not $u.ok) { Say "Veri yoneticisi hesabi acilamadi (HTTP $($u.status)): $($u.error)" Red; return }
  $worker = Login $dataEmail $dataPassword
  Remove-Variable dataPassword
  if (-not $worker) { Say 'Veri yoneticisi hesabiyla giris yapilamadi.' Red; return }
  Say "Veri aktarimi icin ayri hesap acildi: $dataEmail (yalnizca veri iceri alir)." Green
}

# 4) Uc baglanti (salt okunur sorgular; config/erp12-sqlserver.json ile ayni).
$qProducts = @'
SELECT CAST(s.ID AS nvarchar(20)) AS id, s.AD AS name, s.KOD AS sku, g.AD AS category, s.SON_ALIS_FIYAT AS unit_cost, 'TRY' AS currency FROM dbo.STOK s LEFT JOIN dbo.STOK_GRUP g ON g.ID = s.STOK_GRUP
'@
$qSales = @'
SELECT TOP (4000) CONCAT(CAST(d.STOK AS nvarchar(20)), '-', CONVERT(char(8), CAST(f.FIS_TARIHI AS date), 112)) AS id, CAST(d.STOK AS nvarchar(20)) AS product_id, CAST(CAST(f.FIS_TARIHI AS date) AS datetime) AS order_date, SUM(d.MIKTAR_CIKIS - d.MIKTAR_GIRIS) AS quantity, SUM(CASE WHEN t.IADE = 1 THEN -d.TOPLAM_KDV_MATRAHI ELSE d.TOPLAM_KDV_MATRAHI END) AS line_amount, CASE WHEN SUM(d.MIKTAR_CIKIS - d.MIKTAR_GIRIS) <> 0 THEN SUM((d.MIKTAR_CIKIS - d.MIKTAR_GIRIS) * d.BELGE_TARIHINDEKI_SON_ALIS_FIYATI) / SUM(d.MIKTAR_CIKIS - d.MIKTAR_GIRIS) END AS unit_cost, 'TRY' AS currency FROM dbo.FIS_DETAY d JOIN dbo.FIS f ON f.ID = d.FIS JOIN dbo.FIS_TURU t ON t.ID = f.FIS_TURU WHERE f.AKTIF = 1 AND d.STOK IS NOT NULL AND f.FIS_TURU IN (2, 4, 11, 12, 20, 22, 35) AND f.FIS_TARIHI >= ISNULL(@p1, DATEADD(month, -12, GETDATE())) GROUP BY d.STOK, CAST(f.FIS_TARIHI AS date) ORDER BY CAST(f.FIS_TARIHI AS date)
'@
$qInventory = @'
SELECT CAST(d.STOK AS nvarchar(20)) AS id, CAST(d.STOK AS nvarchar(20)) AS product_id, SUM(d.MIKTAR_GIRIS - d.MIKTAR_CIKIS) AS quantity, MAX(s.SON_ALIS_FIYAT) AS unit_cost, 'TRY' AS currency FROM dbo.FIS_DETAY d JOIN dbo.FIS f ON f.ID = d.FIS JOIN dbo.STOK s ON s.ID = d.STOK WHERE f.AKTIF = 1 AND f.FIS_STOK_HAREKETLERINI_ETKILER = 1 GROUP BY d.STOK
'@
$defs = @(
  @{ key = 'products'; name = 'ERP12 urunler'; schedule = 1440; config = @{ kind = 'sql'; driver = 'mssql'; connectionStringEnvVar = 'ABYS_CONN_ERP12'; query = $qProducts.Trim(); checkpointParam = $false; entity = 'product'; idField = 'id'; fieldMap = @{ name = 'name'; sku = 'sku'; category = 'category'; unit_cost = 'unit_cost'; currency = 'currency' } } },
  @{ key = 'inventory'; name = 'ERP12 stok bakiyeleri'; schedule = 60; config = @{ kind = 'sql'; driver = 'mssql'; connectionStringEnvVar = 'ABYS_CONN_ERP12'; query = $qInventory.Trim(); checkpointParam = $false; entity = 'inventory'; idField = 'id'; fieldMap = @{ productId = 'product_id'; quantity = 'quantity'; unit_cost = 'unit_cost'; currency = 'currency' } } },
  @{ key = 'sales'; name = 'ERP12 gunluk urun satislari'; schedule = 30; config = @{ kind = 'sql'; driver = 'mssql'; connectionStringEnvVar = 'ABYS_CONN_ERP12'; query = $qSales.Trim(); checkpointParam = $true; entity = 'order_line'; idField = 'id'; updatedAtField = 'order_date'; fieldMap = @{ productId = 'product_id'; order_date = 'order_date'; quantity = 'quantity'; line_amount = 'line_amount'; unit_cost = 'unit_cost'; currency = 'currency' } } }
)
$existing = Call $worker 'GET' '/api/connectors' $null
if (-not $existing.ok) { Say "Baglanti listesi okunamadi (HTTP $($existing.status)): $($existing.error)" Red; return }
$ids = @{}
foreach ($d in $defs) {
  $found = $existing.data.configs | Where-Object { $_.name -eq $d.name } | Select-Object -First 1
  if ($found) { $ids[$d.key] = $found.id; Say "Zaten var: $($d.name)"; continue }
  $c = Call $worker 'POST' '/api/connectors' @{ connectorId = 'sqlserver'; name = $d.name; config = $d.config; scheduleIntervalMinutes = $d.schedule }
  if (-not $c.ok) { Say "$($d.name) eklenemedi (HTTP $($c.status)): $($c.error)" Red; return }
  $ids[$d.key] = $c.data.id
  Say "Eklendi: $($d.name)" Green
}

# 5) Ilk senkron: urunler -> stok -> satislar (12 ay; her turda ~4000 gun x urun satiri).
function Sync($key, $label) {
  $r = Call $worker 'POST' "/api/connectors/$($ids[$key])/sync" $null
  if (-not $r.ok) { Say "$label senkronu basarisiz (HTTP $($r.status)): $($r.error)" Red; return $null }
  Say ("{0}: okunan {1}, yazilan {2}, reddedilen {3}" -f $label, $r.data.readCount, $r.data.writtenCount, $r.data.rejectedCount) Green
  return $r.data
}
if (-not (Sync 'products' 'Urunler')) { return }
if (-not (Sync 'inventory' 'Stok bakiyeleri')) { return }
Say 'Satislar aktariliyor (12 ay; birkac dakika surebilir)...' Cyan
$previous = $null
for ($i = 1; $i -le 60; $i++) {
  $s = Sync 'sales' "Satislar tur $i"
  if (-not $s) { return }
  if ($s.readCount -lt 4000 -or $s.checkpoint -eq $previous) { break }
  $previous = $s.checkpoint
}

# 6) Otomatik guncelleme: ABYS bir sonraki acilista baglantilari zamanlanmis aralikla kendisi calistirir.
[Environment]::SetEnvironmentVariable('ABYS_INPROCESS_SCHEDULER', '1', 'User')
Say 'TAMAM: ERP12 verileri ABYS''ye aktarildi. Otomatik guncelleme icin ABYS''yi bir kez kapatip acin.' Green
}
