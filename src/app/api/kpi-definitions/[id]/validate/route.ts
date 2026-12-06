import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSession, SESSION_COOKIE } from "@/lib/auth/core";
import { hasPermission } from "@/lib/auth/permissions";
import { validateDefinition } from "@/lib/db/repos/kpi-registry";
import { permissionDenied, apiErrorText, publicErrorText } from "@/lib/api-i18n";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const store = await cookies();
  const session = await getSession(store.get(SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ error: await apiErrorText("api.auth.sessionRequired") }, { status: 401 });
  if (!hasPermission(session.role, "validate_kpi_definition")) {
    return await permissionDenied("validate_kpi_definition");
  }
  const { id } = await params;
  try {
    const validated = await validateDefinition({
      orgId: session.orgId,
      id,
      userId: session.userId,
      displayName: session.displayName,
      role: session.role,
    });
    return validated
      ? NextResponse.json({ validated: true })
      : NextResponse.json({ error: await apiErrorText("api.err.definitionNotFound") }, { status: 404 });
  } catch (error) {
    return NextResponse.json(
      { error: await publicErrorText(error, "api.err.kpiValidationFailed") },
      { status: 422 }
    );
  }
}
