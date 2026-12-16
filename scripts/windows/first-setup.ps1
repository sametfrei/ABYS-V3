param(
  # YALNIZCA DEMO: eski TAIS gosterim verisini kurar. Varsayilan KAPALI.
  # Kullanmak icin .env.local icinde kendi TAIS_DEMO_ADMIN_EMAIL ve en az 16
  # karakterlik TAIS_DEMO_ADMIN_PASSWORD degerinizi tanimlayin.
  [switch]$TaisDemo
)

. (Join-Path $PSScriptRoot "_common.ps1")

function New-AbysRandomToken {
  $bytes = New-Object byte[] 32
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  return -join ($bytes | ForEach-Object { $_.ToString("x2") })
}

try {
  $root = Get-AbysRoot
  Assert-AbysNode
  Write-Host "ABYS proje klasoru: $root"

  $envFile = Join-Path $root ".env.local"
  if (-not (Test-Path -LiteralPath $envFile)) {
    if (-not (Test-Path -LiteralPath (Join-Path $root ".env.example"))) { throw ".env.example bulunamadi." }
    Copy-Item -LiteralPath (Join-Path $root ".env.example") -Destination $envFile
    Write-Host ".env.local .env.example uzerinden olusturuldu. Gercek secret eklenmedi."
  }

  # Demo bootstrap/reset varsayilan olarak kapali tutulur. Mevcut veri silinmez.
  $lines = @(Get-Content -LiteralPath $envFile)
  foreach ($flag in @("ALLOW_TAIS_DEMO_BOOTSTRAP", "ALLOW_TAIS_DEMO_RESET")) {
    if (-not ($lines -match "^\s*$flag\s*=")) { $lines += "$flag=false" }
    else { $lines = @($lines | ForEach-Object { if ($_ -match "^\s*$flag\s*=") { "$flag=false" } else { $_ } }) }
  }

  # Uretim sunucusu DEMO_DETERMINISTIC AI'yi ABYS_ALLOW_DEMO_AI=1 olmadan reddeder ve
  # hic acilmaz. Varsayilan .env.example demo AI ile geldigi icin izin burada acikca verilir.
  $demoAi = @($lines | Where-Object { $_ -match "^\s*AI_POLICY\s*=\s*DEMO_DETERMINISTIC\b" }).Count -gt 0
  $allowSet = @($lines | Where-Object { $_ -match "^\s*ABYS_ALLOW_DEMO_AI\s*=" }).Count -gt 0
  if ($demoAi -and -not $allowSet) {
    $lines += "ABYS_ALLOW_DEMO_AI=1"
    Write-Host "Demo AI saglayicisi icin ABYS_ALLOW_DEMO_AI=1 eklendi."
  }

  # Ilk kurum kurulumu (/setup) icin tek kullanimlik anahtar. Yalnizca bos
  # veritabaninda calisir; kurulum tamamlaninca etkisizdir.
  $newSetupToken = $null
  if (-not (Read-AbysEnvValue -Root $root -Name "ABYS_BOOTSTRAP_TOKEN")) {
    $newSetupToken = New-AbysRandomToken
    $lines = @($lines | Where-Object { $_ -notmatch "^\s*ABYS_BOOTSTRAP_TOKEN\s*=" })
    $lines += "ABYS_BOOTSTRAP_TOKEN=$newSetupToken"
  }
  Set-Content -LiteralPath $envFile -Value $lines -Encoding UTF8

  Push-Location $root
  try {
    Write-Host "[1/3] npm ci"
    & npm.cmd ci
    if ($LASTEXITCODE -ne 0) { throw "npm ci basarisiz oldu." }

    if ($TaisDemo) {
      Write-Host "[DEMO] Acik istek uzerine TAIS demo verisi kuruluyor (yalnizca gosterim)."
      $demoEmail = Read-AbysEnvValue -Root $root -Name "TAIS_DEMO_ADMIN_EMAIL"
      $demoPassword = Read-AbysEnvValue -Root $root -Name "TAIS_DEMO_ADMIN_PASSWORD"
      if (-not $demoEmail -or -not $demoPassword -or $demoPassword.Length -lt 16) {
        throw "TaisDemo icin .env.local icinde kendi TAIS_DEMO_ADMIN_EMAIL ve en az 16 karakterlik TAIS_DEMO_ADMIN_PASSWORD tanimlayin."
      }
      & npm.cmd run demo:tais:bootstrap
      if ($LASTEXITCODE -ne 0) { throw "TAIS demo bootstrap basarisiz oldu." }
    }

    Write-Host "[2/3] production build"
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw "production build basarisiz oldu." }
  } finally { Pop-Location }

  try {
    $desktop = [Environment]::GetFolderPath("Desktop")
    if (Test-Path -LiteralPath $desktop) {
      $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $desktop "ABYS.lnk"))
      $shortcut.TargetPath = Join-Path $root "ABYS-BASLAT.cmd"
      $shortcut.WorkingDirectory = $root
      $shortcut.Description = "ABYS baslat"
      $shortcut.Save()
      Write-Host "Masaustu kisayolu olusturuldu."
    }
  } catch { Write-Host "Masaustu kisayolu olusturulamadi; bu zorunlu degil." }

  Write-Host "[3/3] Kurulum tamamlandi. Hazir kullanici adi veya parola yoktur."
  Write-Host "ABYS-BASLAT.cmd ile baslatin. Veritabani bossa /setup ekraninda kendi kurumunuzu ve yonetici hesabinizi olusturun."
  if ($newSetupToken) {
    Write-Host "Tek kullanimlik kurulum anahtari (yalnizca bir kez gosterilir, .env.local icinde de saklanir):"
    Write-Host $newSetupToken
  } else {
    Write-Host "Kurulum anahtari .env.local icindeki ABYS_BOOTSTRAP_TOKEN degeridir."
  }
  exit 0
} catch {
  Write-Host "KURULUM BASARISIZ: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
