import type { PollStatus } from "@prisma/client";

export interface PollTimeWindow {
  status: PollStatus;
  startsAt: Date;
  endsAt: Date;
}

/**
 * Authoritative effective poll status derived from DB status and DB wall-clock time.
 * Automatically enforces start and end boundaries even if no scheduled job ran.
 * Pausing NEVER extends endsAt; once now >= endsAt, a scheduled/live/paused poll acts as CLOSED.
 */
export function getEffectivePollStatus(
  poll: PollTimeWindow,
  dbNow: Date
): PollStatus {
  if (poll.status === "ARCHIVED") return "ARCHIVED";
  if (poll.status === "DRAFT") return "DRAFT";
  if (poll.status === "CLOSED") return "CLOSED";

  const nowMs = dbNow.getTime();
  const startMs = poll.startsAt.getTime();
  const endMs = poll.endsAt.getTime();

  if (nowMs >= endMs) return "CLOSED";
  if (poll.status === "PAUSED") return "PAUSED";
  if (nowMs < startMs) return "SCHEDULED";
  return "LIVE";
}

export interface CandidateCountInput {
  id: string;
  name: string;
  votes: number;
  sortOrder: number;
}

export interface RankedCandidateResult {
  id: string;
  votes: number;
  percentage: number; // 0..100 rounded to 1 decimal place
  percentageLabel: string; // e.g. "50.0%"
  rank: number; // shared competition rank for ties (1, 1, 3)
  isTied: boolean;
  isLeader: boolean;
  isWinner: boolean; // only true when closed and totalVotes > 0
}

export interface PollTallySummary {
  totalVotes: number;
  hasVotes: boolean;
  leaderIds: string[];
  winnerIds: string[];
  isTieForLead: boolean;
  leadMargin: number; // raw vote margin between 1st and 2nd; 0 when tied or zero votes
  percentageSum: number;
  hasRoundingDifference: boolean;
  byCandidateId: Record<string, RankedCandidateResult>;
  leaderboard: RankedCandidateResult[];
}

/**
 * Computes exact authoritative standings from raw ballot counts.
 * - Zero votes: 0.0% for everyone, no leader, no winner.
 * - Ties share the same competition rank (1, 1, 3).
 * - Percentages: 100 * candidateVotes / total, rounded to 1 decimal place.
 * - Detects rounding difference so the UI can explain why totals may sum to 99.9% or 100.1%.
 */
export function computeTally(
  candidates: CandidateCountInput[],
  options: { isClosed: boolean }
): PollTallySummary {
  const totalVotes = candidates.reduce((sum, c) => sum + Math.max(0, c.votes), 0);
  const hasVotes = totalVotes > 0;

  // Sort strictly by raw vote count desc, then deterministic sortOrder asc.
  const sorted = [...candidates].sort((a, b) => {
    if (b.votes !== a.votes) return b.votes - a.votes;
    return a.sortOrder - b.sortOrder;
  });

  // Count occurrences of each vote total to flag ties.
  const countFreq = new Map<number, number>();
  for (const c of sorted) {
    countFreq.set(c.votes, (countFreq.get(c.votes) || 0) + 1);
  }

  let currentRank = 0;
  let prevVotes = -1;

  const leaderboard: RankedCandidateResult[] = sorted.map((c, index) => {
    const rawVotes = Math.max(0, c.votes);
    if (rawVotes !== prevVotes) {
      currentRank = index + 1;
      prevVotes = rawVotes;
    }

    const percentage = hasVotes
      ? Math.round(((100 * rawVotes) / totalVotes) * 10) / 10
      : 0;
    const isTied = hasVotes && (countFreq.get(rawVotes) || 0) > 1;
    const isLeader = hasVotes && currentRank === 1;
    const isWinner = options.isClosed && isLeader;

    return {
      id: c.id,
      votes: rawVotes,
      percentage,
      percentageLabel: `${percentage.toFixed(1)}%`,
      rank: hasVotes ? currentRank : 0,
      isTied,
      isLeader,
      isWinner,
    };
  });

  const leaderIds = leaderboard.filter((c) => c.isLeader).map((c) => c.id);
  const winnerIds = leaderboard.filter((c) => c.isWinner).map((c) => c.id);
  const isTieForLead = hasVotes && leaderIds.length > 1;

  let leadMargin = 0;
  if (hasVotes && !isTieForLead && leaderboard.length >= 2) {
    leadMargin = leaderboard[0].votes - leaderboard[1].votes;
  } else if (hasVotes && leaderboard.length === 1) {
    leadMargin = leaderboard[0].votes;
  }

  const percentageSum =
    Math.round(leaderboard.reduce((sum, c) => sum + c.percentage, 0) * 10) / 10;
  const hasRoundingDifference = hasVotes && Math.abs(percentageSum - 100) > 0.001;

  const byCandidateId: Record<string, RankedCandidateResult> = {};
  for (const row of leaderboard) {
    byCandidateId[row.id] = row;
  }

  return {
    totalVotes,
    hasVotes,
    leaderIds,
    winnerIds,
    isTieForLead,
    leadMargin,
    percentageSum,
    hasRoundingDifference,
    byCandidateId,
    leaderboard,
  };
}

/**
 * Deterministic per-session shuffle using a lightweight string hash PRNG (Mulberry32)
 * so ballot order stays stable across live updates and refreshes within a visitor's session.
 */
export function stableShuffle<T extends { id: string }>(
  items: T[],
  seed: string
): T[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const rng = () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
