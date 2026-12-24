import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

function loadEnvFile(): void {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvFile();

const prisma = new PrismaClient();

/**
 * Retention cleanup job:
 * Purges EligibilityClaim pseudonymous HMAC keys after a poll has permanently closed
 * and passed its configured retentionDeleteAfter date. Aggregate ballots and counts remain intact.
 */
async function main() {
  const now = new Date();
  const eligiblePolls = await prisma.poll.findMany({
    where: {
      status: { in: ["CLOSED", "ARCHIVED"] },
      eligibilityCleanedAt: null,
      retentionDeleteAfter: { lte: now },
    },
    select: { id: true, slug: true, retentionDeleteAfter: true },
  });

  if (eligiblePolls.length === 0) {
    console.log("[retention] No closed polls are due for eligibility key cleanup.");
    return;
  }

  for (const poll of eligiblePolls) {
    const result = await prisma.$transaction(async (tx) => {
      const deleted = await tx.eligibilityClaim.deleteMany({
        where: { pollId: poll.id },
      });
      await tx.poll.update({
        where: { id: poll.id },
        data: { eligibilityCleanedAt: now },
      });
      await tx.adminAuditLog.create({
        data: {
          pollId: poll.id,
          action: "RETENTION_ELIGIBILITY_CLEANUP",
          reason: "Automated cleanup after retention window",
          changesJson: { deletedEligibilityClaims: deleted.count },
        },
      });
      return deleted.count;
    });

    console.log(
      `[retention] Cleaned ${result} eligibility records for closed poll '${poll.slug}'. Vote totals preserved.`
    );
  }
}

main()
  .catch((err) => {
    console.error("[retention] Error:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
