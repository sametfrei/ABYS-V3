import { getDb } from "@/lib/db/client";
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { getSession, hashPassword, type SessionInfo } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { parseBody } from "@/lib/validation";
import { serverPasswordSchema as passwordSchema } from "@/lib/auth/server-password-schema";
import { roleSchema } from "@/lib/data/route-schemas";
import {
  countActiveSysAdmins,
  getUser,
  setUserPassword,
  updateUser,
} from "@/lib/db/repos/users";
import { removeMfa } from "@/lib/db/repos/mfa";
import { recordAuditEvent } from "@/lib/db/repos/audit";
import { localizedError, permissionDenied } from "@/lib/api-i18n";

/**
 * Tek kullanıcı güncelleme — yalnızca `manage_users` (sys_admin).
 * Rol ve durum değiştirilebilir; parola bu uçtan değiştirilmez.
 * Son aktif sys_admin'in düşürülmesi/devre dışı bırakılması engellenir
 * (yönetim kilitlenmesini önler).
 */

const updateUserSchema = z
  .object({
    role: roleSchema.optional(),
    status: z.enum(["active", "disabled"], "durum active veya disabled olmalı").optional(),
    // Yönetici geçici parola sıfırlayabilir; parola audit'e asla yazılmaz.
    password: passwordSchema.optional(),
    // Telefonunu kaybeden kullanıcı için iki adımlı doğrulamayı kaldırır.
    resetMfa: z.literal(true).optional(),
  })
  .refine(
    (v) => v.role !== undefined || v.status !== undefined || v.password !== undefined || v.resetMfa,
    { message: "en az bir alan (role, status, password veya resetMfa) gerekli" }
  );

async function requireManageUsers(req?: NextRequest): Promise<
  { ok: true; session: SessionInfo } | { ok: false; response: NextResponse }
> {
  const localeRequest = req ?? new NextRequest("http://localhost/api/users");
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) {
    return {
      ok: false,
      response: localizedError(localeRequest, "api.auth.sessionRequired", 401),
    };
  }
  if (!hasPermission(session.role, "manage_users")) {
    return {
      ok: false,
      response: await permissionDenied("manage_users"),
    };
  }
  return { ok: true, session };
}

/** PATCH /api/users/[id] — rol ve/veya durum güncellemesi. */
export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const auth = await requireManageUsers(req);
  if (!auth.ok) return auth.response;

  const { id } = await ctx.params;
  const target = await getUser(auth.session.orgId, id);
  if (!target) {
    return localizedError(req, "api.auth.userNotFound", 404);
  }

  const parsed = await parseBody(req, updateUserSchema);
  if (!parsed.ok) return parsed.response;
  const { role, status, password, resetMfa } = parsed.data;

  // Kullanıcı yönetebilen son aktif hesap (sys_admin veya owner) bu yetkiyi kaybedemez.
  const isAdminRole = (value: string) => value === "sys_admin" || value === "owner";
  const losesAdmin =
    isAdminRole(target.role) &&
    target.status === "active" &&
    ((role !== undefined && !isAdminRole(role)) || status === "disabled");
  if (losesAdmin) {
    const activeAdmins = await countActiveSysAdmins(auth.session.orgId);
    if (activeAdmins <= 1) {
      return localizedError(req, "api.users.lastAdminProtected", 400);
    }
  }

  let updated = target;
  if (role !== undefined || status !== undefined) {
    const result = await updateUser({ orgId: auth.session.orgId, id, role, status });
    if (!result) {
      return localizedError(req, "api.auth.userNotFound", 404);
    }
    updated = result;
    // P0.9: devre dışı bırakılan kullanıcının oturumları silinir; yeniden etkinleştirmede dirilmez.
    if (status === "disabled") {
      await getDb().query("DELETE FROM sessions WHERE user_id = $1 AND org_id = $2", [id, auth.session.orgId]);
    }
  }

  if (password !== undefined) {
    const result = await setUserPassword({
      orgId: auth.session.orgId,
      id,
      passwordHash: hashPassword(password),
    });
    if (!result) {
      return localizedError(req, "api.auth.userNotFound", 404);
    }
    updated = result;
    // P0.9: yönetici parolayı sıfırladığında hedef kullanıcının TÜM oturumları kapanır
    // (ele geçirilmiş bir oturum sıfırlamadan sonra geçerli kalmasın).
    await getDb().query("DELETE FROM sessions WHERE user_id = $1 AND org_id = $2", [id, auth.session.orgId]);
  }

  if (resetMfa) {
    await removeMfa(auth.session.orgId, id);
    await getDb().query("DELETE FROM sessions WHERE user_id = $1 AND org_id = $2", [id, auth.session.orgId]);
  }

  const changes = [
    role !== undefined && role !== target.role ? `rol: ${target.role} → ${role}` : null,
    status !== undefined && status !== target.status ? `durum: ${target.status} → ${status}` : null,
    // Parola değeri asla audit'e yazılmaz.
    password !== undefined ? "parola sıfırlandı" : null,
    resetMfa ? "iki adımlı doğrulama sıfırlandı" : null,
  ].filter(Boolean);

  await recordAuditEvent({
    orgId: auth.session.orgId,
    actor: auth.session.displayName,
    type: "user_updated",
    summary: `Kullanıcı güncellendi: ${updated.email}${changes.length ? ` (${changes.join(", ")})` : ""}`,
    detail: updated.id,
  });

  return NextResponse.json({ user: updated });
}
