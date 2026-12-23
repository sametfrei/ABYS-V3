"use strict";
/* eslint-disable @typescript-eslint/no-require-imports */

const { createHash } = require("node:crypto");
const { createWriteStream, mkdirSync, rmSync } = require("node:fs");
const path = require("node:path");
const { pipeline } = require("node:stream/promises");

/**
 * Masaüstü güncelleme denetimi — Electron'dan bağımsız, saf yardımcılar.
 *
 * Kaynak: GitHub "latest release" (package.json → build.abysUpdate.{owner,repo}).
 * Sürüm, `ABYS-Desktop-Setup-<sürüm>-x64.exe` ve aynı adlı `.sha256` dosyası
 * bulunduğunda geçerli sayılır. İndirilen dosyanın SHA-256 özeti eşleşmezse
 * kurulum başlatılmaz. Özet dosyası bütünlüğü (bozuk/yarım indirme) korur;
 * yayıncı doğrulaması için uygulama imzalıysa yeni kurulumun da aynı yayıncıyla
 * geçerli Authenticode imzası taşıması ayrıca şart koşulur (main.cjs).
 */

/**
 * Uygulama içinden başlatılan kurulumun parametreleri. `--updated`: kurulum
 * ABYS'nin kapanmasını bekler, "ABYS çalışıyor" sorusu çıkmaz; bitince ABYS açılır.
 */
const INSTALLER_ARGS = ["--updated"];
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

function parseVersion(text) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(text ?? "").trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** a > b ise 1, eşitse 0, küçükse -1; geçersiz sürüm null. */
function compareVersions(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  return 0;
}

function installerName(version, arch = "x64") {
  return `ABYS-Desktop-Setup-${version}-${arch}.exe`;
}

/**
 * GitHub release yanıtından kurulabilir güncellemeyi seçer. Taslak, ön sürüm,
 * daha eski/aynı sürüm veya eksik dosyalı sürüm için null döner.
 */
function pickUpdate(release, currentVersion, arch = "x64") {
  if (!release || typeof release !== "object" || release.draft || release.prerelease) return null;
  const version = String(release.tag_name ?? "").replace(/^v/, "");
  if (compareVersions(version, currentVersion) !== 1) return null;
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const name = installerName(version, arch);
  const installer = assets.find((a) => a?.name === name);
  const checksum = assets.find((a) => a?.name === `${name}.sha256`);
  const okUrl = (u) => typeof u === "string" && u.startsWith("https://");
  if (!installer || !checksum || !okUrl(installer.browser_download_url) || !okUrl(checksum.browser_download_url)) return null;
  const size = Number(installer.size);
  if (!Number.isFinite(size) || size <= 0 || size > 1024 * 1024 * 1024) return null;
  return {
    version,
    notes: typeof release.body === "string" ? release.body.slice(0, 1500) : "",
    installer: { name, url: installer.browser_download_url, size },
    checksumUrl: checksum.browser_download_url,
  };
}

/** `sha256sum` biçimi ("<hex>  <ad>") veya yalnız hex kabul edilir. */
function parseChecksum(text, expectedName) {
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const m = /^([a-fA-F0-9]{64})(?:\s+\*?(.+))?$/.exec(line.trim());
    if (!m) continue;
    if (m[2] && m[2].trim() !== expectedName) continue;
    return m[1].toLowerCase();
  }
  return null;
}

function shouldCheck(state, now, env = process.env) {
  if (env.ABYS_DESKTOP_DISABLE_UPDATE_CHECK === "1" || env.ABYS_DESKTOP_QA_FILE) return false;
  const last = Date.parse(state?.lastUpdateCheckAt ?? "");
  return !Number.isFinite(last) || now - last >= CHECK_INTERVAL_MS;
}

/** Kurulumu indirir; SHA-256 özeti tutmazsa dosyayı siler ve hata verir. */
async function downloadVerified(update, dir, fetchImpl) {
  const sumRes = await fetchImpl(update.checksumUrl, { headers: { "user-agent": "ABYS-Desktop" } });
  if (!sumRes.ok) throw new Error(`Özet dosyası indirilemedi (HTTP ${sumRes.status}).`);
  const expected = parseChecksum(await sumRes.text(), update.installer.name);
  if (!expected) throw new Error("Özet dosyası okunamadı.");
  mkdirSync(dir, { recursive: true });
  const target = path.join(dir, update.installer.name);
  const res = await fetchImpl(update.installer.url, { headers: { "user-agent": "ABYS-Desktop" } });
  if (!res.ok || !res.body) throw new Error(`Kurulum dosyası indirilemedi (HTTP ${res.status}).`);
  // Doğrudan diske akıtılır (eski bilgisayarda yüz MB'lık dosya belleğe alınmaz).
  const hash = createHash("sha256");
  const out = createWriteStream(target, { mode: 0o600 });
  let total = 0;
  try {
    // pipeline: ağ kopması ve disk hatası (dolu disk) burada yakalanır, dosya kapatılmadan silinmez.
    await pipeline(
      res.body,
      async function* (source) {
        for await (const chunk of source) {
          total += chunk.byteLength;
          if (total > update.installer.size + 1024) throw new Error("Kurulum dosyası beklenenden büyük.");
          hash.update(chunk);
          yield chunk;
        }
      },
      out
    );
    if (hash.digest("hex") !== expected) throw new Error("İndirilen dosyanın özeti eşleşmiyor; kurulum başlatılmadı.");
  } catch (error) {
    // Dosya hâlâ açılıyor/açık olabilir: kapanmadan silinirse Windows reddeder ya da dosya geri oluşur.
    if (!out.closed) await new Promise((resolve) => out.once("close", resolve));
    rmSync(target, { force: true });
    throw error;
  }
  return target;
}

function releaseApiUrl(config) {
  const owner = config?.owner;
  const repo = config?.repo;
  const safe = (s) => typeof s === "string" && /^[A-Za-z0-9_.-]{1,100}$/.test(s);
  return safe(owner) && safe(repo) ? `https://api.github.com/repos/${owner}/${repo}/releases/latest` : null;
}

module.exports = { CHECK_INTERVAL_MS, INSTALLER_ARGS, compareVersions, downloadVerified, installerName, parseChecksum, pickUpdate, releaseApiUrl, shouldCheck };
