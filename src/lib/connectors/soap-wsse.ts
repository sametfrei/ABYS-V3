import { createHash, randomBytes as nodeRandomBytes } from "node:crypto";
import type { SoapConnectorConfig } from "./types";

/**
 * OASIS WSS UsernameToken Profile 1.1.1 — YALNIZCA PasswordDigest.
 *
 * Normatif kaynak: https://docs.oasis-open.org/wss-m/wss/v1.1.1/os/wss-UsernameTokenProfile-v1.1.1-os.html
 *
 *   Password_Digest = Base64( SHA-1( nonce + created + password ) )
 *
 * `nonce` Base64 metni değil, çözülmüş ham oktetlerdir; `created` ve `password`
 * UTF-8 olarak eklenir. Her iletim (her yeniden deneme dahil) yeni bir rastgele
 * Nonce ve yeni bir `wsu:Created` alır; başlık önceden hesaplanıp tekrar
 * kullanılmaz. PasswordText bilinçli olarak desteklenmez (parola telde açık
 * gider). XML Signature, XML Encryption, SAML, X.509/Kerberos jetonları,
 * `wsu:Timestamp` imzalama ve diğer WS-Security mekanizmaları kapsam dışıdır.
 */

export const WSSE_NS = "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd";
export const WSU_NS = "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd";
export const WSSE_PASSWORD_DIGEST_TYPE =
  "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest";
export const WSSE_BASE64_ENCODING_TYPE =
  "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary";

/** Profilin önerdiği gibi yeterince uzun, kriptografik rastgele nonce (16 oktet = 128 bit). */
export const WSSE_NONCE_BYTES = 16;
const MAX_USERNAME_LENGTH = 256;
const MAX_PASSWORD_LENGTH = 1024;

export type SoapWsSecurity = NonNullable<SoapConnectorConfig["wsSecurity"]>;

export interface UsernameTokenCredentials {
  username: string;
  password: string;
}

export interface UsernameTokenHeader {
  /** `<soap:Header>…</soap:Header>` parçası (zarfın `soap` önekini kullanır). */
  xml: string;
  /** Maskeleme için: bu iletimde üretilen Base64 nonce ve digest. */
  nonce: string;
  digest: string;
  created: string;
}

/** Profil formülü; bağımsız doğrulama için dışa açıktır. */
export function computePasswordDigest(nonce: Uint8Array, created: string, password: string): string {
  return createHash("sha1")
    .update(Buffer.concat([Buffer.from(nonce), Buffer.from(created, "utf8"), Buffer.from(password, "utf8")]))
    .digest("base64");
}

function escapeXmlText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** XML 1.0'da yazılamayan veya belirsiz karakterler (C0/C1 kontrol, eşleşmemiş vekil, U+FFFE/FFFF). */
function hasUnsafeXmlText(value: string): boolean {
  if (/[\u0000-\u001F\u007F-\u009F￾￿]/.test(value)) return true;
  return /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(value);
}

/**
 * Kimlik değerlerini çağrı anında `resolveSecret` ile çözer. Hata metinleri
 * yalnızca ortam değişkeni ADINI içerir; değer hiçbir zaman yazılmaz.
 */
export function resolveUsernameTokenCredentials(
  wsSecurity: SoapWsSecurity,
  resolveSecret: (envVarName: string) => string | undefined
): UsernameTokenCredentials {
  const username = resolveSecret(wsSecurity.usernameEnvVar);
  if (!username) {
    throw new Error(`WS-Security kullanıcı adı bulunamadı: ${wsSecurity.usernameEnvVar} ortam değişkeni ayarlanmamış.`);
  }
  const password = resolveSecret(wsSecurity.passwordEnvVar);
  if (!password) {
    throw new Error(`WS-Security parolası bulunamadı: ${wsSecurity.passwordEnvVar} ortam değişkeni ayarlanmamış.`);
  }
  if (username.length > MAX_USERNAME_LENGTH || hasUnsafeXmlText(username)) {
    throw new Error(`WS-Security kullanıcı adı (${wsSecurity.usernameEnvVar}) geçersiz karakter içeriyor veya çok uzun.`);
  }
  if (password.length > MAX_PASSWORD_LENGTH || hasUnsafeXmlText(password)) {
    throw new Error(`WS-Security parolası (${wsSecurity.passwordEnvVar}) geçersiz karakter içeriyor veya çok uzun.`);
  }
  return { username, password };
}

/**
 * Tek bir iletim için taze UsernameToken başlığı üretir. `mustUnderstand`
 * SOAP sürümüne göre zarf namespace'inde nitelenir: SOAP 1.1 `"1"`, SOAP 1.2
 * `"true"` (xs:boolean). Böylece başlığı işleyemeyen alıcı isteği Fault ile
 * reddeder; kimlik doğrulama sessizce atlanmaz.
 */
export function buildUsernameTokenHeader(
  soapVersion: SoapConnectorConfig["soapVersion"],
  credentials: UsernameTokenCredentials,
  now: Date,
  randomBytes: (size: number) => Uint8Array = nodeRandomBytes
): UsernameTokenHeader {
  const nonceBytes = randomBytes(WSSE_NONCE_BYTES);
  if (nonceBytes.length !== WSSE_NONCE_BYTES) throw new Error("WS-Security nonce üretilemedi.");
  const nonce = Buffer.from(nonceBytes).toString("base64");
  const created = now.toISOString();
  const digest = computePasswordDigest(nonceBytes, created, credentials.password);
  const mustUnderstand = soapVersion === "1.1" ? "1" : "true";
  const xml =
    `<soap:Header>` +
    `<wsse:Security xmlns:wsse="${WSSE_NS}" xmlns:wsu="${WSU_NS}" soap:mustUnderstand="${mustUnderstand}">` +
    `<wsse:UsernameToken>` +
    `<wsse:Username>${escapeXmlText(credentials.username)}</wsse:Username>` +
    `<wsse:Password Type="${WSSE_PASSWORD_DIGEST_TYPE}">${digest}</wsse:Password>` +
    `<wsse:Nonce EncodingType="${WSSE_BASE64_ENCODING_TYPE}">${nonce}</wsse:Nonce>` +
    `<wsu:Created>${created}</wsu:Created>` +
    `</wsse:UsernameToken>` +
    `</wsse:Security>` +
    `</soap:Header>`;
  return { xml, nonce, digest, created };
}
