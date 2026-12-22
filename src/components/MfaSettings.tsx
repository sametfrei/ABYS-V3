"use client";

import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { DEFAULT_LOCALE, readLocale, subscribeLocale, t, type ShellKey } from "@/lib/i18n";

/**
 * İki adımlı doğrulama: açma (parola → uygulamaya anahtar → ilk kod → kurtarma
 * kodları) ve kapatma. Anahtar ve kodlar yalnızca bileşen state'inde tutulur.
 */
const inputClass =
  "w-full rounded-xl border border-abys-cream-border bg-abys-cream px-4 py-3 text-abys-ink focus:outline-none focus:ring-2 focus:ring-abys-accent disabled:opacity-60";
const labelClass = "block text-xs tracking-widest text-abys-muted font-semibold mb-2";
const buttonClass =
  "rounded-full bg-abys-accent text-white text-sm px-5 py-2.5 hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-abys-accent disabled:opacity-50";

interface Status {
  available: boolean;
  enabled: boolean;
  required: boolean;
}

export function MfaSettings() {
  const locale = useSyncExternalStore(subscribeLocale, readLocale, () => DEFAULT_LOCALE);
  const tr = (key: ShellKey) => t(locale, key);
  const [status, setStatus] = useState<Status | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/mfa", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const data = (await res.json()) as Status;
        if (!cancelled) setStatus(data);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function send<T>(body: Record<string, string>): Promise<T | null> {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/mfa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as T & { error?: string };
      if (res.ok) return data;
      setError(data.error || tr("mfa.failed"));
    } catch {
      setError(tr("settings.password.network"));
    } finally {
      setBusy(false);
    }
    return null;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !status) return;
    if (status.enabled) {
      if (await send({ action: "disable", password, code })) {
        setStatus({ ...status, enabled: false });
        setPassword("");
        setCode("");
        setRecovery(null);
      }
    } else if (!setup) {
      const data = await send<{ secret: string; uri: string }>({ action: "setup", password });
      if (data) {
        setSetup(data);
        setPassword("");
      }
    } else {
      const data = await send<{ recoveryCodes: string[] }>({ action: "enable", code });
      if (data) {
        setRecovery(data.recoveryCodes);
        setSetup(null);
        setCode("");
        setStatus({ ...status, enabled: true });
      }
    }
  }

  // Şifreleme anahtarı olmayan (ör. masaüstü) kurulumda bölüm gösterilmez.
  if (status && !status.available) return null;

  const needsPassword = !setup;
  const needsCode = Boolean(setup) || Boolean(status?.enabled);

  return (
    <section className="px-4 sm:px-6 lg:px-10 pb-16 max-w-2xl" aria-labelledby="mfa-heading">
      <div className="rounded-xl border border-abys-cream-border bg-abys-cream p-5">
        <h2 id="mfa-heading" className="font-serif text-lg text-abys-navy mb-1">{tr("mfa.title")}</h2>
        <p className="text-xs text-abys-muted mb-4">{tr("mfa.help")}</p>

        {loadFailed && <p role="alert" className="text-sm text-abys-critical">{tr("mfa.failed")}</p>}

        {status && (
          <p role="status" className={`mb-4 text-sm ${status.enabled ? "text-abys-healthy" : "text-abys-muted"}`}>
            {tr(status.enabled ? "mfa.on" : "mfa.off")}
          </p>
        )}

        {recovery && (
          <div role="alert" className="mb-4 rounded-xl border border-abys-accent/40 bg-white/60 p-4 text-sm text-abys-ink">
            <p className="font-semibold">{tr("mfa.recoveryTitle")}</p>
            <p className="mt-1 text-xs text-abys-muted">{tr("mfa.recoveryBody")}</p>
            <ul className="mt-3 grid gap-1 font-mono text-xs sm:grid-cols-2">
              {recovery.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setRecovery(null)}
              className="mt-4 rounded-full border border-abys-cream-border px-4 py-1.5 text-xs font-semibold"
            >
              {tr("mfa.recoverySaved")}
            </button>
          </div>
        )}

        {status && !recovery && (
          <form onSubmit={submit} className="space-y-4">
            {setup && (
              <div className="rounded-xl border border-abys-cream-border bg-white/60 p-4 text-sm text-abys-ink">
                <p>{tr("mfa.setupBody")}</p>
                <p className="mt-3 select-all break-all font-mono text-base" data-testid="mfa-secret">
                  {setup.secret.match(/.{1,4}/g)?.join(" ")}
                </p>
                <a href={setup.uri} className="mt-3 inline-block text-xs text-abys-accent underline">
                  {tr("mfa.openApp")}
                </a>
              </div>
            )}
            {needsPassword && (
              <div>
                <label htmlFor="mfa-password" className={labelClass}>{tr("settings.password.current")}</label>
                <input
                  id="mfa-password"
                  type="password"
                  required
                  maxLength={200}
                  autoComplete="current-password"
                  disabled={busy}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputClass}
                />
              </div>
            )}
            {needsCode && (
              <div>
                <label htmlFor="mfa-code" className={labelClass}>{tr("mfa.code")}</label>
                <input
                  id="mfa-code"
                  type="text"
                  required
                  maxLength={40}
                  autoComplete="one-time-code"
                  autoCapitalize="characters"
                  spellCheck={false}
                  disabled={busy}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className={inputClass}
                />
              </div>
            )}
            {error && <p role="alert" className="text-sm text-abys-critical">{error}</p>}
            <button type="submit" disabled={busy} className={buttonClass}>
              {tr(status.enabled ? "mfa.disable" : setup ? "mfa.confirm" : "mfa.enable")}
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
