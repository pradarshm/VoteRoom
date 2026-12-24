import { RATE_LIMITS } from "@/lib/config";
import { getRedis } from "@/lib/redis";
import { logger } from "@/lib/logger";

const BURST_LUA = `
local current = redis.call("INCR", KEYS[1])
if current == 1 then
  redis.call("EXPIRE", KEYS[1], ARGV[1])
end
return current
`;

export interface DeviceRiskAssessment {
  suspiciousBurst: boolean;
  recentNetworkCount: number;
  flaggedOnceInWindow: boolean;
}

/**
 * Privacy-aware, coarse, temporary risk check for shared-network bursts inside ONE room.
 * - Stores NO raw IP addresses, NO fingerprints (no canvas/audio/font data), and NO cross-room IDs.
 * - Uses expiring Redis keys (5-minute window).
 * - Strictly a monitoring signal — NEVER blocks or merges two separate genuine devices
 *   sharing a hostel/office/family Wi-Fi connection.
 */
export async function assessDeviceBurstRisk(params: {
  pollId: string;
  hashedIpKey: string;
}): Promise<DeviceRiskAssessment> {
  const { threshold, windowSeconds } = RATE_LIMITS.deviceBurstRisk;
  const counterKey = `vr:burst:${params.pollId}:${params.hashedIpKey}`;
  const flagKey = `vr:burst-flag:${params.pollId}:${params.hashedIpKey}`;

  try {
    const redis = getRedis();
    const count = Number(
      await redis.eval(BURST_LUA, 1, counterKey, String(windowSeconds))
    );
    const suspiciousBurst = count >= threshold;
    let flaggedOnceInWindow = false;
    if (suspiciousBurst) {
      // Flag once per window (NX) so a hostel event doesn't spam metric rows.
      const setRes = await redis.set(flagKey, "1", "EX", windowSeconds, "NX");
      flaggedOnceInWindow = setRes === "OK";
    }
    return {
      suspiciousBurst,
      recentNetworkCount: count,
      flaggedOnceInWindow,
    };
  } catch (err) {
    logger.warn("device_burst_risk_unavailable", {
      pollId: params.pollId,
      message: err instanceof Error ? err.message : "Redis unavailable",
    });
    return {
      suspiciousBurst: false,
      recentNetworkCount: 0,
      flaggedOnceInWindow: false,
    };
  }
}
