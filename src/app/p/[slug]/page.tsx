import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { APP_CONFIG } from "@/lib/config";
import { normalizeLocale } from "@/lib/i18n";
import { getPublicPollSnapshot } from "@/lib/polls";
import { readReceiptCookie, readVoterSessionId } from "@/lib/http";
import { prisma } from "@/lib/db";
import { VotingRoom } from "@/components/VotingRoom";

export const dynamic = "force-dynamic";

export async function generateMetadata(context: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await context.params;
  const poll = await prisma.poll.findUnique({
    where: { slug },
    select: { title: true, description: true, status: true },
  });
  if (!poll || poll.status === "DRAFT") {
    return { title: `Poll Unavailable — ${APP_CONFIG.productName}` };
  }
  return {
    title: `${poll.title} — ${APP_CONFIG.productName}`,
    description: poll.description || "Cast your vote live on VoteRoom.",
  };
}

export default async function PollPage(context: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await context.params;
  const cookieStore = await cookies();
  const locale = normalizeLocale(cookieStore.get(APP_CONFIG.langCookieName)?.value);
  const theme =
    cookieStore.get(APP_CONFIG.themeCookieName)?.value === "light" ? "light" : "dark";

  const pollMeta = await prisma.poll.findUnique({
    where: { slug },
    select: { id: true, status: true },
  });

  if (!pollMeta || pollMeta.status === "DRAFT") {
    notFound();
  }

  const receiptToken = await readReceiptCookie(pollMeta.id);
  const visitorSeed = await readVoterSessionId();
  const snapshot = await getPublicPollSnapshot({
    slug,
    rawReceiptToken: receiptToken,
    visitorSeed,
  });

  if (!snapshot) {
    notFound();
  }

  return (
    <VotingRoom
      initialSnapshot={snapshot}
      initialLocale={locale}
      initialTheme={theme}
      productName={APP_CONFIG.productName}
      canonicalBaseUrl={process.env.APP_URL || "http://localhost:3000"}
    />
  );
}
