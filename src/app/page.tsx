import { cookies } from "next/headers";
import { APP_CONFIG } from "@/lib/config";
import { normalizeLocale } from "@/lib/i18n";
import { getFeaturedPollSlug, getPublicPollSnapshot } from "@/lib/polls";
import { readReceiptCookie, readVoterSessionId } from "@/lib/http";
import { prisma } from "@/lib/db";
import { VotingRoom } from "@/components/VotingRoom";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const cookieStore = await cookies();
  const locale = normalizeLocale(cookieStore.get(APP_CONFIG.langCookieName)?.value);
  const theme =
    cookieStore.get(APP_CONFIG.themeCookieName)?.value === "light" ? "light" : "dark";

  const featuredSlug = await getFeaturedPollSlug();
  let snapshot = null;

  if (featuredSlug) {
    const pollMeta = await prisma.poll.findUnique({
      where: { slug: featuredSlug },
      select: { id: true },
    });
    const receiptToken = pollMeta ? await readReceiptCookie(pollMeta.id) : null;
    const visitorSeed = await readVoterSessionId();
    snapshot = await getPublicPollSnapshot({
      slug: featuredSlug,
      rawReceiptToken: receiptToken,
      visitorSeed,
    });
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
