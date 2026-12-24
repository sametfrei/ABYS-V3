import { NextRequest, NextResponse } from "next/server";
import { denyUnlessDesktop } from "@/lib/desktop-auth";
import { logSafeServerError } from "@/lib/server-diagnostics";
import { Erp12InstallError, ensureErp12Connectors, resolveDesktopOrgId } from "@/lib/connectors/erp12-install";
import { approveErp12Source, recordSeparateErp12Source, reviewErp12Source } from "@/lib/connectors/erp12-source-guard";

export const dynamic = "force-dynamic";
const NO_STORE = { headers: { "Cache-Control": "no-store" } };

/** Bağlanılan ERP12 kaynağının onay durumu ve kullanıcı kararı (yalnızca masaüstü ana süreci). Kayıt aktarmaz. */
export async function GET(req: NextRequest) {
  const denied = denyUnlessDesktop(req);
  if (denied) return denied;
  return answer(async () => {
    const orgId = await resolveDesktopOrgId();
    await ensureErp12Connectors(orgId);
    return NextResponse.json({ review: await reviewErp12Source(orgId) }, NO_STORE);
  });
}

export async function POST(req: NextRequest) {
  const denied = denyUnlessDesktop(req);
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const [key, backup, actor] = [body?.key, body?.backup, body?.actor];
  const valid = (v: unknown, max: number): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= max;
  if (!valid(key, 64) || !valid(backup, 120) || !valid(actor, 120) || (body?.decision !== "continue" && body?.decision !== "separate")) {
    return NextResponse.json({ error: "invalid_decision" }, { status: 400 });
  }
  return answer(async () => {
    const orgId = await resolveDesktopOrgId();
    if (body.decision === "separate") {
      return (await recordSeparateErp12Source(orgId, { key, actor, backup })) ? NextResponse.json({ outcome: "separated" }, NO_STORE) : NextResponse.json({ error: "source_changed" }, { status: 409 });
    }
    const outcome = await approveErp12Source(orgId, { key, actor, backup });
    return outcome === "approved" || outcome === "already_trusted" ? NextResponse.json({ outcome }, NO_STORE) : NextResponse.json({ error: outcome }, { status: 409 });
  });
}

async function answer(work: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof Erp12InstallError) return NextResponse.json({ error: error.code }, { status: 400 });
    logSafeServerError("desktop-erp12-source", error);
    return NextResponse.json({ error: "erp12_source_failed" }, { status: 500 });
  }
}
