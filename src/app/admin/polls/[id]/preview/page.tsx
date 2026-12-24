import { notFound, redirect } from "next/navigation";
import { APP_CONFIG } from "@/lib/config";
import { prisma } from "@/lib/db";
import { requireFullAdmin } from "@/lib/auth";
import { getPublicPollSnapshot } from "@/lib/polls";
import { VotingRoom } from "@/components/VotingRoom";

export const dynamic = "force-dynamic";

export default async function AdminPollPreviewPage(context: {
  params: Promise<{ id: string }>;
}) {
  const admin = await requireFullAdmin();
  if (!admin) redirect("/admin/login");

  const { id } = await context.params;
  const poll = await prisma.poll.findUnique({
    where: { id },
    select: { slug: true },
  });
  if (!poll) notFound();

  const snapshot = await getPublicPollSnapshot({
    slug: poll.slug,
    allowDraftPreview: true,
  });
  if (!snapshot) notFound();

  return (
    <VotingRoom
      initialSnapshot={snapshot}
      initialLocale="en"
      initialTheme="light"
      productName={APP_CONFIG.productName}
      canonicalBaseUrl={process.env.APP_URL || "http://localhost:3000"}
      isPreview
    />
  );
}
