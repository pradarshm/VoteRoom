import { prisma } from "@/lib/db";
import { APP_CONFIG } from "@/lib/config";
import { recordAuditLog, requireFullAdmin } from "@/lib/auth";
import {
  jsonNoStore,
  readBoundedJson,
  verifyRequestOrigin,
} from "@/lib/http";
import { candidateInputSchema, candidateReorderSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!verifyRequestOrigin(request)) {
    return jsonNoStore({ error: "INVALID_ORIGIN" }, { status: 403 });
  }

  const admin = await requireFullAdmin(["OWNER", "ADMIN"]);
  if (!admin) {
    return jsonNoStore({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { id } = await context.params;
  const poll = await prisma.poll.findUnique({
    where: { id },
    include: { _count: { select: { candidates: true } } },
  });

  if (!poll) {
    return jsonNoStore({ error: "POLL_NOT_FOUND" }, { status: 404 });
  }
  if (poll.status !== "DRAFT") {
    return jsonNoStore({ error: "POLL_FROZEN_AFTER_PUBLISH" }, { status: 409 });
  }
  if (poll._count.candidates >= APP_CONFIG.maxCandidates) {
    return jsonNoStore({ error: "MAX_CANDIDATES_REACHED" }, { status: 400 });
  }

  const body = await readBoundedJson(request, 12 * 1024);
  if (!body.ok) {
    return jsonNoStore({ error: body.error }, { status: body.status });
  }
  const parsed = candidateInputSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonNoStore(
      { error: "VALIDATION_ERROR", issues: parsed.error.issues },
      { status: 400 }
    );
  }
  const data = parsed.data;

  const candidate = await prisma.candidate.create({
    data: {
      pollId: id,
      name: data.name,
      nameHi: data.nameHi || null,
      bio: data.bio || null,
      bioHi: data.bioHi || null,
      photoKey: data.photoKey || null,
      photoFocalX: data.photoFocalX,
      photoFocalY: data.photoFocalY,
      sortOrder: data.sortOrder ?? poll._count.candidates,
    },
  });

  await recordAuditLog({
    adminId: admin.adminId,
    pollId: id,
    action: "CANDIDATE_ADDED",
    changes: { candidateId: candidate.id, name: candidate.name },
  });

  return jsonNoStore({ ok: true, candidate }, { status: 201 });
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!verifyRequestOrigin(request)) {
    return jsonNoStore({ error: "INVALID_ORIGIN" }, { status: 403 });
  }

  const admin = await requireFullAdmin(["OWNER", "ADMIN"]);
  if (!admin) {
    return jsonNoStore({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { id } = await context.params;
  const poll = await prisma.poll.findUnique({
    where: { id },
    include: { candidates: { select: { id: true } } },
  });
  if (!poll) {
    return jsonNoStore({ error: "POLL_NOT_FOUND" }, { status: 404 });
  }
  if (poll.status !== "DRAFT") {
    return jsonNoStore({ error: "POLL_FROZEN_AFTER_PUBLISH" }, { status: 409 });
  }

  const body = await readBoundedJson(request, 8 * 1024);
  if (!body.ok) {
    return jsonNoStore({ error: body.error }, { status: body.status });
  }
  const parsed = candidateReorderSchema.safeParse(body.data);
  if (!parsed.success) {
    return jsonNoStore({ error: "INVALID_ORDER" }, { status: 400 });
  }

  const existingIds = new Set(poll.candidates.map((c) => c.id));
  if (
    parsed.data.orderedIds.length !== existingIds.size ||
    !parsed.data.orderedIds.every((cid) => existingIds.has(cid))
  ) {
    return jsonNoStore({ error: "ORDER_MISMATCH" }, { status: 400 });
  }

  await prisma.$transaction(
    parsed.data.orderedIds.map((candidateId, index) =>
      prisma.candidate.update({
        where: { pollId_id: { pollId: id, id: candidateId } },
        data: { sortOrder: index },
      })
    )
  );

  await recordAuditLog({
    adminId: admin.adminId,
    pollId: id,
    action: "CANDIDATES_REORDERED",
    changes: { count: parsed.data.orderedIds.length },
  });

  return jsonNoStore({ ok: true });
}
