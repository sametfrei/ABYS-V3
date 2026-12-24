#!/usr/bin/env bash
# ABYS'i baştan sona çalıştırıp dener: geçici veritabanı + TAIS demo verisi +
# üretim derlemesi + HTTP duman testi + gerçek tarayıcı duman testi.
#
# Kullanım:
#   npm run verify:app                 # derle, başlat, HTTP + tarayıcı
#   VERIFY_BROWSER=0 npm run verify:app  # yalnızca HTTP
#   VERIFY_SKIP_BUILD=1 npm run verify:app # var olan .next derlemesini kullan
#   VERIFY_KEEP=1 npm run verify:app   # bitince sunucuyu açık bırak (elle deneme)
#
# Güvenlik: .data/ altındaki gerçek veritabanına ve .env.local'e dokunmaz. Parola
# her koşuda rastgele üretilir ve ekrana basılmaz. Ücretli AI çağrısı yapmaz.
set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${VERIFY_PORT:-3190}"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/abys-verify.XXXXXX")"
SHOTS="${SMOKE_SCREENSHOT_DIR:-$PWD/.data/verify-app}"
SERVER_PID=""

cleanup() {
  code=$?
  if [ "$code" -ne 0 ] && [ -f "$WORK/server.log" ]; then
    echo "== sunucu günlüğü (son 40 satır) ==" >&2
    tail -40 "$WORK/server.log" >&2
  fi
  if [ "${VERIFY_KEEP:-0}" = "1" ] && [ "$code" -eq 0 ]; then
    echo "Sunucu açık: http://127.0.0.1:$PORT (PID $SERVER_PID)"
    echo "Giriş bilgisi: $WORK/login.txt — bitince: kill $SERVER_PID && rm -rf $WORK"
    return
  fi
  if [ -n "$SERVER_PID" ]; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  rm -rf "$WORK"
}
trap cleanup EXIT

if node -e 'const s=require("net").connect(+process.argv[1],"127.0.0.1");s.on("connect",()=>process.exit(0));s.on("error",()=>process.exit(1))' "$PORT"; then
  echo "HATA: $PORT portu dolu. VERIFY_PORT ile başka port verin." >&2
  exit 3
fi

# .env.local'deki gerçek bağlantı ve anahtarlar bu koşuya karışmasın: süreçte
# tanımlı değişken dosyadakini ezer, boş değer "yapılandırılmamış" sayılır.
export ABYS_DB_BACKEND=pglite ABYS_DATABASE_URL="" DATABASE_URL=""
export ABYS_DB_DIR="$WORK/db"
export AI_POLICY=DEMO_DETERMINISTIC ABYS_ALLOW_DEMO_AI=1 ABYS_AI_PAID_CALLS=disabled
export AUTH_COOKIE_SECURE=false ABYS_INPROCESS_SCHEDULER=0 BITRIX24_MODE=demo
export ABYS_TRUSTED_ORIGINS="" ABYS_DOMAIN="" ABYS_REQUIRE_ADMIN_MFA=0
export NEXT_TELEMETRY_DISABLED=1
SMOKE_EMAIL="ceo@tais.demo"
SMOKE_PASSWORD="$(node -e 'process.stdout.write(require("crypto").randomBytes(24).toString("base64url"))')"
export SMOKE_EMAIL SMOKE_PASSWORD
(umask 077; printf '%s\n%s\n' "$SMOKE_EMAIL" "$SMOKE_PASSWORD" > "$WORK/login.txt")

# Bu klasörden çalışan bir ABYS sunucusu varsa (ör. 3100) burada derlemek onun .next dosyalarını değiştirir ve
# canlı ekranları bozar. O durumda derleme ve deneme geçici bir kopyada yapılır; .env.local ve .data kopyalanmaz.
served_from_here() {
  command -v lsof > /dev/null || return 1
  local pid
  for pid in $(lsof -a -c node -c next -iTCP -sTCP:LISTEN -t 2>/dev/null || true); do
    if [ "$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')" = "$(pwd -P)" ]; then return 0; fi
  done
  return 1
}
if [ "${VERIFY_SKIP_BUILD:-0}" != "1" ] && served_from_here; then
  echo "== bu klasörde çalışan sunucu var; geçici kopyada deneniyor =="
  mkdir "$WORK/app"
  tar -cf - --exclude ./node_modules --exclude ./.next --exclude ./.git --exclude ./.data --exclude './.env*' --exclude ./dist-desktop . | tar -xf - -C "$WORK/app"
  cp -Rc node_modules "$WORK/app/" 2>/dev/null || { rm -rf "$WORK/app/node_modules"; cp -R node_modules "$WORK/app/"; }
  cd "$WORK/app"
fi

if [ "${VERIFY_SKIP_BUILD:-0}" != "1" ]; then
  echo "== 1/4 üretim derlemesi =="
  npm run build
else
  echo "== 1/4 derleme atlandı =="
fi

echo "== 2/4 geçici veritabanı ve demo verisi =="
TAIS_DEMO_ADMIN_EMAIL="$SMOKE_EMAIL" TAIS_DEMO_ADMIN_PASSWORD="$SMOKE_PASSWORD" \
  npx tsx scripts/demo-tais-bootstrap.ts > "$WORK/bootstrap.log" 2>&1 \
  || { cat "$WORK/bootstrap.log" >&2; exit 1; }

node node_modules/next/dist/bin/next start -H 127.0.0.1 -p "$PORT" > "$WORK/server.log" 2>&1 &
SERVER_PID=$!
export BASE_URL="http://127.0.0.1:$PORT"
ready=0
for _ in $(seq 1 60); do
  if node -e 'fetch(process.argv[1]).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))' "$BASE_URL/api/health"; then ready=1; break; fi
  kill -0 "$SERVER_PID" 2>/dev/null || break
  sleep 1
done
[ "$ready" = 1 ] || { echo "HATA: sunucu hazır olmadı." >&2; exit 1; }

echo "== 3/4 HTTP duman testi =="
node scripts/smoke-e2e.mjs

if [ "${VERIFY_BROWSER:-1}" = "1" ]; then
  echo "== 4/4 tarayıcı duman testi =="
  SMOKE_SCREENSHOT_DIR="$SHOTS" node scripts/browser-smoke.mjs
else
  echo "== 4/4 tarayıcı atlandı =="
fi
echo "== uygulama doğrulaması tamam =="
