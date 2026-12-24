import type {
  ActivityMode,
  OpinionMode,
  PollStatus,
  ResultVisibility,
  VotingMode,
} from "@prisma/client";
import { prisma } from "@/lib/db";
import { APP_CONFIG, DEMO_POLL_SLUGS, isDemoPollSlug } from "@/lib/config";
import { getShowDemoPolls } from "@/lib/settings";
import { hashReceiptToken } from "@/lib/crypto";
import { computeTally, getEffectivePollStatus, stableShuffle } from "@/lib/tally";
import { getPublicTurnstileConfig } from "@/lib/turnstile";

export async function getDbNow(): Promise<Date> {
  const rows = await prisma.$queryRaw<Array<{ now: Date }>>`SELECT NOW() AS now`;
  return rows[0]?.now ? new Date(rows[0].now) : new Date();
}

export async function getFeaturedPollSlug(): Promise<string | null> {
  const [now, showDemoPolls] = await Promise.all([
    getDbNow(),
    getShowDemoPolls(),
  ]);
  const excludeDemoFilter = showDemoPolls
    ? {}
    : { slug: { notIn: [...DEMO_POLL_SLUGS] } };

  // Prefer an explicitly featured non-draft, non-archived poll.
  const featured = await prisma.poll.findFirst({
    where: {
      isFeatured: true,
      status: { notIn: ["DRAFT", "ARCHIVED"] },
      ...excludeDemoFilter,
    },
    orderBy: [{ updatedAt: "desc" }],
    select: { slug: true, status: true, startsAt: true, endsAt: true },
  });

  if (featured) return featured.slug;

  // Otherwise pick the most recent LIVE poll (within time window).
  const livePolls = await prisma.poll.findMany({
    where: {
      status: { in: ["LIVE", "SCHEDULED", "PAUSED"] },
      ...excludeDemoFilter,
    },
    orderBy: [{ startsAt: "asc" }],
    select: { slug: true, status: true, startsAt: true, endsAt: true },
    take: 10,
  });

  const active = livePolls.find((p) => getEffectivePollStatus(p, now) === "LIVE");
  if (active) return active.slug;

  return livePolls[0]?.slug || null;
}

export interface PublicCandidateDTO {
  id: string;
  name: string;
  nameHi: string | null;
  bio: string | null;
  bioHi: string | null;
  photoKey: string | null;
  photoFocalX: number;
  photoFocalY: number;
  sortOrder: number;
  // Present ONLY when viewer is authorized to see results.
  votes?: number;
  percentage?: number;
  percentageLabel?: string;
  rank?: number;
  isTied?: boolean;
  isLeader?: boolean;
  isWinner?: boolean;
}

export interface PublicActivityItemDTO {
  displayKey: string;
  candidateId: string;
  candidateName: string;
  candidateNameHi: string | null;
  candidatePhotoKey: string | null;
  photoFocalX: number;
  photoFocalY: number;
  coarseBucket: string; // rounded timestamp only — NEVER exact acceptedAt
}

export interface PublicDelayedGroupDTO {
  windowStart: string;
  windowEnd: string;
  count: number;
}

export interface PublicOpinionDTO {
  id: string;
  body: string;
  timeBucket: string;
}

export interface PublicPollSnapshotDTO {
  poll: {
    id: string;
    slug: string;
    title: string;
    titleHi: string | null;
    description: string | null;
    descriptionHi: string | null;
    rules: string | null;
    rulesHi: string | null;
    bannerKey: string | null;
    status: PollStatus;
    effectiveStatus: PollStatus;
    votingMode: VotingMode;
    resultVisibility: ResultVisibility;
    activityMode: ActivityMode;
    opinionMode: OpinionMode;
    shuffleCandidates: boolean;
    startsAt: string;
    endsAt: string;
    closedAt: string | null;
    timezone: string;
    contactEmail: string | null;
    privacyNotice: string | null;
    privacyNoticeHi: string | null;
  };
  serverNow: string;
  snapshotVersion: string;
  hasValidReceipt: boolean;
  resultsVisible: boolean;
  resultsHiddenReason: "AFTER_VOTING" | "AFTER_CLOSE" | null;
  candidates: PublicCandidateDTO[];
  results: {
    totalVotes: number;
    hasVotes: boolean;
    leaderIds: string[];
    winnerIds: string[];
    isTieForLead: boolean;
    leadMargin: number;
    percentageSum: number;
    hasRoundingDifference: boolean;
    leaderboardOrder: string[]; // candidate IDs sorted by raw count desc
  } | null;
  activity: {
    mode: ActivityMode;
    visible: boolean;
    items: PublicActivityItemDTO[];
    delayedGroups: PublicDelayedGroupDTO[];
  };
  publicOpinions: PublicOpinionDTO[];
  turnstile: {
    enabled: boolean;
    mode: "disabled" | "test" | "live";
    siteKey: string | null;
  };
}

/**
 * Checks whether the supplied raw receipt token corresponds to a valid accepted
 * SubmissionReceipt for THIS exact poll. Never uses IP address matching!
 */
export async function verifyPollReceipt(
  pollId: string,
  rawReceiptToken: string | null | undefined
): Promise<boolean> {
  if (!rawReceiptToken || rawReceiptToken.length < 16) return false;
  const tokenHash = hashReceiptToken(rawReceiptToken);
  const receipt = await prisma.submissionReceipt.findFirst({
    where: {
      pollId,
      receiptTokenHash: tokenHash,
      status: "ACCEPTED",
    },
    select: { id: true },
  });
  return Boolean(receipt);
}

/**
 * Builds the authoritative public snapshot strictly enforcing server-side
 * result visibility, activity privacy, and no-leakage guarantees.
 */
export async function getPublicPollSnapshot(params: {
  slug: string;
  rawReceiptToken?: string | null;
  visitorSeed?: string | null;
  allowDraftPreview?: boolean;
}): Promise<PublicPollSnapshotDTO | null> {
  const poll = await prisma.poll.findUnique({
    where: { slug: params.slug },
    include: {
      candidates: {
        orderBy: { sortOrder: "asc" },
      },
    },
  });

  if (!poll) return null;
  if (poll.status === "DRAFT" && !params.allowDraftPreview) return null;
  if (!params.allowDraftPreview && isDemoPollSlug(poll.slug)) {
    const showDemoPolls = await getShowDemoPolls();
    if (!showDemoPolls) return null;
  }

  const dbNow = await getDbNow();
  const effectiveStatus = getEffectivePollStatus(poll, dbNow);
  const isClosed = effectiveStatus === "CLOSED" || effectiveStatus === "ARCHIVED";

  const hasValidReceipt =
    poll.status === "DRAFT"
      ? false
      : await verifyPollReceipt(poll.id, params.rawReceiptToken);

  // Enforce result visibility policy strictly on the server.
  let resultsVisible = false;
  let resultsHiddenReason: "AFTER_VOTING" | "AFTER_CLOSE" | null = null;

  if (poll.resultVisibility === "LIVE") {
    resultsVisible = true;
  } else if (poll.resultVisibility === "AFTER_VOTING") {
    if (hasValidReceipt || isClosed) {
      resultsVisible = true;
    } else {
      resultsVisible = false;
      resultsHiddenReason = "AFTER_VOTING";
    }
  } else if (poll.resultVisibility === "AFTER_CLOSE") {
    if (isClosed) {
      resultsVisible = true;
    } else {
      resultsVisible = false;
      resultsHiddenReason = "AFTER_CLOSE";
    }
  }

  // Deterministic ballot order per visitor when shuffle is enabled (never shifts on live update!).
  const orderedCandidates =
    poll.shuffleCandidates && params.visitorSeed
      ? stableShuffle(poll.candidates, `${poll.id}:${params.visitorSeed}`)
      : poll.candidates;

  let resultsBlock: PublicPollSnapshotDTO["results"] = null;
  let candidatesDTO: PublicCandidateDTO[];
  let snapshotVersion = `${poll.updatedAt.getTime()}:hidden`;

  let activityItems: PublicActivityItemDTO[] = [];
  let delayedGroups: PublicDelayedGroupDTO[] = [];

  if (resultsVisible) {
    const groupedCounts = await prisma.ballot.groupBy({
      by: ["candidateId"],
      where: { pollId: poll.id },
      _count: { id: true },
    });

    const countMap = new Map<string, number>();
    for (const row of groupedCounts) {
      countMap.set(row.candidateId, row._count.id);
    }

    const tally = computeTally(
      poll.candidates.map((c) => ({
        id: c.id,
        name: c.name,
        votes: countMap.get(c.id) || 0,
        sortOrder: c.sortOrder,
      })),
      { isClosed }
    );

    snapshotVersion = `${poll.updatedAt.getTime()}:${tally.totalVotes}:${effectiveStatus}`;

    candidatesDTO = orderedCandidates.map((c) => {
      const r = tally.byCandidateId[c.id];
      return {
        id: c.id,
        name: c.name,
        nameHi: c.nameHi,
        bio: c.bio,
        bioHi: c.bioHi,
        photoKey: c.photoKey,
        photoFocalX: c.photoFocalX,
        photoFocalY: c.photoFocalY,
        sortOrder: c.sortOrder,
        votes: r?.votes ?? 0,
        percentage: r?.percentage ?? 0,
        percentageLabel: r?.percentageLabel ?? "0.0%",
        rank: r?.rank ?? 0,
        isTied: r?.isTied ?? false,
        isLeader: r?.isLeader ?? false,
        isWinner: r?.isWinner ?? false,
      };
    });

    resultsBlock = {
      totalVotes: tally.totalVotes,
      hasVotes: tally.hasVotes,
      leaderIds: tally.leaderIds,
      winnerIds: tally.winnerIds,
      isTieForLead: tally.isTieForLead,
      leadMargin: tally.leadMargin,
      percentageSum: tally.percentageSum,
      hasRoundingDifference: tally.hasRoundingDifference,
      leaderboardOrder: tally.leaderboard.map((row) => row.id),
    };

    // Candidate-level activity is ONLY exposed when results are visible!
    if (poll.activityMode === "LIVE_20") {
      const latest = await prisma.ballot.findMany({
        where: { pollId: poll.id },
        orderBy: [{ acceptedAt: "desc" }, { displayKey: "asc" }],
        take: APP_CONFIG.latestActivityCount,
        select: {
          displayKey: true,
          candidateId: true,
          coarseBucket: true,
          candidate: {
            select: {
              name: true,
              nameHi: true,
              photoKey: true,
              photoFocalX: true,
              photoFocalY: true,
            },
          },
        },
      });

      activityItems = latest.map((b) => ({
        displayKey: b.displayKey,
        candidateId: b.candidateId,
        candidateName: b.candidate.name,
        candidateNameHi: b.candidate.nameHi,
        candidatePhotoKey: b.candidate.photoKey,
        photoFocalX: b.candidate.photoFocalX,
        photoFocalY: b.candidate.photoFocalY,
        coarseBucket: b.coarseBucket.toISOString(),
      }));
    } else if (poll.activityMode === "DELAYED_GROUPED") {
      const windowMs = APP_CONFIG.delayedActivityWindowMinutes * 60_000;
      const cutoff = new Date(Math.floor((dbNow.getTime() - windowMs) / windowMs) * windowMs);

      const rows = await prisma.$queryRaw<
        Array<{ window_start: Date; cnt: bigint }>
      >`
        SELECT
          date_trunc('hour', "coarseBucket") +
            (floor(extract(minute FROM "coarseBucket") / 10) * interval '10 minutes') AS window_start,
          COUNT(*)::bigint AS cnt
        FROM "Ballot"
        WHERE "pollId" = ${poll.id}
          AND "coarseBucket" < ${cutoff}
        GROUP BY window_start
        ORDER BY window_start DESC
        LIMIT 12
      `;

      delayedGroups = rows.map((row) => {
        const start = new Date(row.window_start);
        const end = new Date(start.getTime() + windowMs);
        return {
          windowStart: start.toISOString(),
          windowEnd: end.toISOString(),
          count: Number(row.cnt),
        };
      });
    }
  } else {
    // STRICT NO-LEAK: omit ALL counts, percentages, ranks, totals, and activity items.
    candidatesDTO = orderedCandidates.map((c) => ({
      id: c.id,
      name: c.name,
      nameHi: c.nameHi,
      bio: c.bio,
      bioHi: c.bioHi,
      photoKey: c.photoKey,
      photoFocalX: c.photoFocalX,
      photoFocalY: c.photoFocalY,
      sortOrder: c.sortOrder,
    }));
  }

  let publicOpinions: PublicOpinionDTO[] = [];
  if (poll.opinionMode === "MODERATED_PUBLIC") {
    const approved = await prisma.opinion.findMany({
      where: {
        pollId: poll.id,
        publicConsent: true,
        moderationState: "APPROVED",
      },
      orderBy: [{ createdAt: "desc" }],
      take: 30,
      select: {
        id: true,
        body: true,
        timeBucket: true,
      },
    });
    publicOpinions = approved.map((o) => ({
      id: o.id,
      body: o.body,
      timeBucket: o.timeBucket.toISOString(),
    }));
  }

  const turnstile = getPublicTurnstileConfig();

  return {
    poll: {
      id: poll.id,
      slug: poll.slug,
      title: poll.title,
      titleHi: poll.titleHi,
      description: poll.description,
      descriptionHi: poll.descriptionHi,
      rules: poll.rules,
      rulesHi: poll.rulesHi,
      bannerKey: poll.bannerKey,
      status: poll.status,
      effectiveStatus,
      votingMode: poll.votingMode,
      resultVisibility: poll.resultVisibility,
      activityMode: poll.activityMode,
      opinionMode: poll.opinionMode,
      shuffleCandidates: poll.shuffleCandidates,
      startsAt: poll.startsAt.toISOString(),
      endsAt: poll.endsAt.toISOString(),
      closedAt: poll.closedAt ? poll.closedAt.toISOString() : null,
      timezone: poll.timezone,
      contactEmail: poll.contactEmail || APP_CONFIG.contactEmail || null,
      privacyNotice: poll.privacyNotice,
      privacyNoticeHi: poll.privacyNoticeHi,
    },
    serverNow: dbNow.toISOString(),
    snapshotVersion,
    hasValidReceipt,
    resultsVisible,
    resultsHiddenReason,
    candidates: candidatesDTO,
    results: resultsBlock,
    activity: {
      mode: poll.activityMode,
      visible: resultsVisible && poll.activityMode !== "OFF",
      items: activityItems,
      delayedGroups,
    },
    publicOpinions,
    turnstile: {
      enabled: turnstile.enabled,
      mode: turnstile.mode,
      siteKey: turnstile.siteKey,
    },
  };
}
