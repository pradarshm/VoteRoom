import { prisma } from "@/lib/db";
import { recordAuditLog, requireFullAdmin } from "@/lib/auth";
import {
  jsonNoStore,
  readBoundedJson,
  verifyRequestOrigin,
} from "@/lib/http";
import { candidateInputSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; candidateId: string }> }
) {
  if (!verifyRequestOrigin(request)) {
    return jsonNoStore({ error: "INVALID_ORIGIN" }, { status: 403 });
  }

  const admin = await requireFullAdmin(["OWNER", "ADMIN"]);
  if (!admin) {
    return jsonNoStore({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { id, candidateId } = await context.params;
  const poll = await prisma.poll.findUnique({ where: { id } });
  if (!poll) {
    return jsonNoStore({ error: "POLL_NOT_FOUND" }, { status: 404 });
  }
  if (poll.status !== "DRAFT") {
    return jsonNoStore({ error: "POLL_FROZEN_AFTER_PUBLISH" }, { status: 409 });
  }

  const body = await readBoundedJson(request, 12 * 1024);
  if (!body.ok) {
    return jsonNoStore({ error: body.error }, { status: body.status });
  }
  const parsed = candidateInputSchema.partial().safeParse(body.data);
  if (!parsed.success) {
    return jsonNoStore(
      { error: "VALIDATION_ERROR", issues: parsed.error.issues },
      { status: 400 }
    );
  }
  const data = parsed.data;

  const existing = await prisma.candidate.findUnique({
    where: { pollId_id: { pollId: id, id: candidateId } },
  });
  if (!existing) {
    return jsonNoStore({ error: "CANDIDATE_NOT_FOUND" }, { status: 404 });
  }

  const updated = await prisma.candidate.update({
    where: { pollId_id: { pollId: id, id: candidateId } },
    data: {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.nameHi !== undefined ? { nameHi: data.nameHi || null } : {}),
      ...(data.bio !== undefined ? { bio: data.bio || null } : {}),
      ...(data.bioHi !== undefined ? { bioHi: data.bioHi || null } : {}),
      // Each image upload receives a brand-new UUID key so live edits can never mutate old pictures.
      ...(data.photoKey !== undefined ? { photoKey: data.photoKey || null } : {}),
      ...(data.photoFocalX !== undefined ? { photoFocalX: data.photoFocalX } : {}),
      ...(data.photoFocalY !== undefined ? { photoFocalY: data.photoFocalY } : {}),
    },
  });

  await recordAuditLog({
    adminId: admin.adminId,
    pollId: id,
    action: "CANDIDATE_UPDATED",
    changes: { candidateId, name: updated.name, photoChanged: data.photoKey !== undefined },
  });

  return jsonNoStore({ ok: true, candidate: updated });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string; candidateId: string }> }
) {
  if (!verifyRequestOrigin(request)) {
    return jsonNoStore({ error: "INVALID_ORIGIN" }, { status: 403 });
  }

  const admin = await requireFullAdmin(["OWNER", "ADMIN"]);
  if (!admin) {
    return jsonNoStore({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { id, candidateId } = await context.params;
  const poll = await prisma.poll.findUnique({ where: { id } });
  if (!poll) {
    return jsonNoStore({ error: "POLL_NOT_FOUND" }, { status: 404 });
  }
  if (poll.status !== "DRAFT") {
    return jsonNoStore({ error: "POLL_FROZEN_AFTER_PUBLISH" }, { status: 409 });
  }

  const existing = await prisma.candidate.findUnique({
    where: { pollId_id: { pollId: id, id: candidateId } },
  });
  if (!existing) {
    return jsonNoStore({ error: "CANDIDATE_NOT_FOUND" }, { status: 404 });
  }

  await prisma.candidate.delete({
    where: { pollId_id: { pollId: id, id: candidateId } },
  });

  await recordAuditLog({
    adminId: admin.adminId,
    pollId: id,
    action: "CANDIDATE_REMOVED",
    changes: { candidateId, name: existing.name },
  });

  return jsonNoStore({ ok: true });
}
