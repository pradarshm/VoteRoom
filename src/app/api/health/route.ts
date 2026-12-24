import { prisma } from "@/lib/db";
import { getRedis } from "@/lib/redis";
import { jsonNoStore } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  let dbOk = false;
  let redisOk = false;
  let serverTime: string | null = null;

  try {
    const rows = await prisma.$queryRaw<Array<{ now: Date }>>`SELECT NOW() AS now`;
    dbOk = Boolean(rows[0]?.now);
    serverTime = rows[0]?.now ? new Date(rows[0].now).toISOString() : null;
  } catch {
    dbOk = false;
  }

  try {
    const pong = await getRedis().ping();
    redisOk = pong === "PONG";
  } catch {
    redisOk = false;
  }

  const healthy = dbOk && redisOk;
  return jsonNoStore(
    {
      ok: healthy,
      db: dbOk ? "ok" : "error",
      redis: redisOk ? "ok" : "error",
      serverTime,
    },
    { status: healthy ? 200 : 503 }
  );
}
