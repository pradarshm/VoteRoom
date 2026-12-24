import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { PrismaClient } from "@prisma/client";
import { generateInvitationCode, hashInvitationCode } from "../src/lib/crypto";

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

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to seed invitation demo poll in production.");
  process.exit(1);
}

const prisma = new PrismaClient();
const uploadDir = path.resolve(process.cwd(), process.env.UPLOAD_DIR || "./data/uploads");

function deterministicUuid(seed: string): string {
  const hash = crypto.createHash("sha256").update(seed).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

async function renderAvatar(fileName: string, bg1: string, bg2: string, accent: string, monogram: string, subtitle: string) {
  const svg = `
  <svg width="640" height="640" viewBox="0 0 640 640" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </linearGradient>
    </defs>
    <rect width="640" height="640" fill="url(#g)"/>
    <rect x="190" y="160" width="260" height="260" rx="64" fill="#0B1020" fill-opacity="0.35" stroke="${accent}" stroke-opacity="0.5" stroke-width="2"/>
    <text x="320" y="328" font-family="ui-sans-serif, -apple-system, Helvetica, Arial, sans-serif" font-size="112" font-weight="700" text-anchor="middle" fill="#F8FAFC">${monogram}</text>
    <text x="320" y="510" font-family="ui-sans-serif, -apple-system, Helvetica, Arial, sans-serif" font-size="22" font-weight="600" text-anchor="middle" fill="${accent}" letter-spacing="4">${subtitle}</text>
    <text x="320" y="544" font-family="ui-sans-serif, -apple-system, Helvetica, Arial, sans-serif" font-size="15" font-weight="500" text-anchor="middle" fill="#CBD5E1" fill-opacity="0.55">INVITATION DEMO</text>
  </svg>`;
  await fsp.mkdir(uploadDir, { recursive: true });
  const buf = await sharp(Buffer.from(svg)).webp({ quality: 88 }).toBuffer();
  await fsp.writeFile(path.join(uploadDir, fileName), buf);
  return fileName;
}

async function main() {
  const slug = "team-outing-invite-demo";
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60_000);

  let poll = await prisma.poll.findUnique({ where: { slug } });
  if (!poll) {
    const [avGoa, avManali, avJaipur] = await Promise.all([
      renderAvatar(`${deterministicUuid("inv-goa")}.webp`, "#0F3D4C", "#0B1020", "#5EEAD4", "GA", "COASTAL BREAK"),
      renderAvatar(`${deterministicUuid("inv-manali")}.webp`, "#1E2D52", "#0B1020", "#9CAFFF", "MN", "MOUNTAIN RETREAT"),
      renderAvatar(`${deterministicUuid("inv-jaipur")}.webp`, "#4C2530", "#0B1020", "#FDA4AF", "JP", "HERITAGE STAY"),
    ]);

    const created = await prisma.poll.create({
      data: {
        slug,
        title: "DEMO INVITE: Weekend Team Outing Destination",
        titleHi: "डेमो इनवाइट: वीकेंड टीम आउटिंग के लिए कहाँ चलें?",
        description:
          "Single-use invitation code demo poll. Multiple voters on the same Wi-Fi can each vote once with their own valid code. Reusing a spent code is blocked.",
        descriptionHi:
          "यह एक-बार के इनवाइट कोड वाला डेमो पोल है। एक ही वाई-फ़ाई से अलग-अलग वैध कोड के साथ हर व्यक्ति 1 बार वोट दे सकता है। इस्तेमाल किया हुआ कोड दोबारा नहीं चलेगा।",
        rules:
          "Each invitation code works strictly once. Codes are stored only as cryptographic digests and are never linked to your chosen candidate.",
        rulesHi:
          "हर इनवाइट कोड केवल एक बार चलता है। कोड केवल सुरक्षित डाइजेस्ट के रूप में सेव होते हैं और आपके वोट से कभी नहीं जोड़े जाते।",
        status: "DRAFT",
        votingMode: "INVITATION",
        resultVisibility: "LIVE",
        activityMode: "LIVE_20",
        opinionMode: "ADMIN_ONLY",
        shuffleCandidates: false,
        isFeatured: false,
        startsAt: new Date(now.getTime() - 60_000),
        endsAt: expiresAt,
        publishedAt: now,
        timezone: "Asia/Kolkata",
        eligibilitySecretVersion: 1,
        candidates: {
          create: [
            { name: "Goa Beach", nameHi: "गोवा बीच", bio: "Sunsets, coastal cafes, and relaxed team games.", photoKey: avGoa, sortOrder: 0 },
            { name: "Manali Hills", nameHi: "मनाली हिल्स", bio: "Mountain trails, bonfire nights, and cool air.", photoKey: avManali, sortOrder: 1 },
            { name: "Jaipur Heritage", nameHi: "जयपुर हेरिटेज", bio: "Forts, local food tour, and culture weekend.", photoKey: avJaipur, sortOrder: 2 },
          ],
        },
      },
    });
    poll = created;
  }

  // Generate 5 fresh single-use invitation codes for testing.
  const batchId = crypto.randomUUID();
  const codes: Array<{ label: string; code: string }> = [];
  const rows: Array<{
    pollId: string;
    codeDigest: string;
    batchId: string;
    label: string;
    expiresAt: Date;
  }> = [];

  for (let i = 1; i <= 5; i += 1) {
    const code = generateInvitationCode();
    const label = `Demo Voter ${i}`;
    codes.push({ label, code });
    rows.push({
      pollId: poll.id,
      codeDigest: hashInvitationCode(poll.id, code),
      batchId,
      label,
      expiresAt,
    });
  }

  await prisma.invitationCode.createMany({ data: rows });
  if (poll.status === "DRAFT") {
    await prisma.poll.update({ where: { id: poll.id }, data: { status: "LIVE" } });
  }

  console.log("INVITE_DEMO_READY");
  console.log(`URL: http://localhost:3000/p/${slug}`);
  console.log(`ADMIN_ID: ${poll.id}`);
  console.log("ONE_TIME_CODES:");
  for (const c of codes) {
    console.log(`  ${c.label}: ${c.code}`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
