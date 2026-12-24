import { prisma } from "@/lib/db";
import { isDemoPollSlug } from "@/lib/config";
import { getShowDemoPolls } from "@/lib/settings";
import { verifyPollReceipt } from "@/lib/polls";
import { jsonNoStore, readReceiptCookie } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Checks ONLY whether this browser holds a valid poll-scoped receipt cookie.
 * Never uses IP matching to prove participation (shared Wi-Fi privacy protection).
 * Never reveals which candidate was selected.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const poll = await prisma.poll.findUnique({
    where: { slug },
    select: { id: true, status: true },
  });

  if (!poll || poll.status === "DRAFT") {
    return jsonNoStore({ error: "POLL_NOT_FOUND" }, { status: 404 });
  }
  if (isDemoPollSlug(slug) && !(await getShowDemoPolls())) {
    return jsonNoStore({ error: "POLL_NOT_FOUND" }, { status: 404 });
  }

  const receiptToken = await readReceiptCookie(poll.id);
  const hasValidReceipt = await verifyPollReceipt(poll.id, receiptToken);

  return jsonNoStore({
    hasValidReceipt,
  });
}
