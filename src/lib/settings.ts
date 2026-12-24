import { prisma } from "@/lib/db";

const SHOW_DEMO_POLLS_KEY = "show_demo_polls";

/**
 * Reads whether seeded demo polls are publicly visible on / and /p/[demo-slug].
 * Defaults to true in development/test and false in production when not explicitly set.
 */
export async function getShowDemoPolls(): Promise<boolean> {
  try {
    const row = await prisma.siteSetting.findUnique({
      where: { key: SHOW_DEMO_POLLS_KEY },
      select: { valueJson: true },
    });
    if (!row) {
      return process.env.NODE_ENV !== "production";
    }
    const val = row.valueJson as { enabled?: unknown } | boolean | null;
    if (typeof val === "boolean") return val;
    if (val && typeof val === "object" && typeof val.enabled === "boolean") {
      return val.enabled;
    }
    return process.env.NODE_ENV !== "production";
  } catch {
    return process.env.NODE_ENV !== "production";
  }
}

export async function setShowDemoPolls(
  enabled: boolean,
  adminId: string
): Promise<boolean> {
  await prisma.siteSetting.upsert({
    where: { key: SHOW_DEMO_POLLS_KEY },
    create: {
      key: SHOW_DEMO_POLLS_KEY,
      valueJson: { enabled },
      updatedById: adminId,
    },
    update: {
      valueJson: { enabled },
      updatedById: adminId,
    },
  });
  return enabled;
}
