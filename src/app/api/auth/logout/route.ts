import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { destroySession } from "@/lib/auth/core";
import { SESSION_COOKIE } from "@/lib/auth/core";
import { PASSWORD_CHANGE_COOKIE } from "@/lib/auth/password-change-gate";

export async function POST() {
  const store = await cookies();
  const sid = store.get(SESSION_COOKIE)?.value;
  if (sid) await destroySession(sid);
  store.delete(SESSION_COOKIE);
  store.delete(PASSWORD_CHANGE_COOKIE);
  return NextResponse.json({ ok: true });
}
