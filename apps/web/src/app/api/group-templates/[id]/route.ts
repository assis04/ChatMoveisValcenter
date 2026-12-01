import { NextRequest, NextResponse } from "next/server";
import { assertSameOrigin } from "@/lib/security/origin-guard";
import { requireGroupScope } from "@/lib/security/context-token";
import { groupsDb } from "@/lib/db/groups";
import { handleApiError } from "@/lib/api/errors";
import { templatesRepository } from "@/lib/templates/repository";
import { templateId, templatePatch } from "@/lib/templates/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Params) {
  const denied = assertSameOrigin(req);
  if (denied) return denied;

  const guard = requireGroupScope(req);
  if (!guard.ok) return guard.response;

  try {
    const id = templateId.parse((await params).id);
    const input = templatePatch.parse(await req.json());
    const template = await templatesRepository(groupsDb()).update(
      guard.scope.accountId,
      id,
      input,
    );
    return NextResponse.json({ template });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: NextRequest, { params }: Params) {
  const denied = assertSameOrigin(req);
  if (denied) return denied;

  const guard = requireGroupScope(req);
  if (!guard.ok) return guard.response;

  try {
    const id = templateId.parse((await params).id);
    await templatesRepository(groupsDb()).remove(guard.scope.accountId, id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
