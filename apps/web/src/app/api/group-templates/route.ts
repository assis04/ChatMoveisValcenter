import { NextRequest, NextResponse } from "next/server";
import { assertSameOrigin } from "@/lib/security/origin-guard";
import { requireGroupScope } from "@/lib/security/context-token";
import { groupsDb } from "@/lib/db/groups";
import { handleApiError } from "@/lib/api/errors";
import { templatesRepository } from "@/lib/templates/repository";
import { templateBody } from "@/lib/templates/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const denied = assertSameOrigin(req);
  if (denied) return denied;

  const guard = requireGroupScope(req);
  if (!guard.ok) return guard.response;

  try {
    const templates = await templatesRepository(groupsDb()).list(guard.scope.accountId);
    return NextResponse.json({ templates });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  const denied = assertSameOrigin(req);
  if (denied) return denied;

  const guard = requireGroupScope(req);
  if (!guard.ok) return guard.response;

  try {
    const input = templateBody.parse(await req.json());
    const template = await templatesRepository(groupsDb()).create(guard.scope.accountId, input);
    return NextResponse.json({ template }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
