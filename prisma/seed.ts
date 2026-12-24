import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { PrismaClient } from "@prisma/client";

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

if (process.env.NODE_ENV === "production" && process.env.ALLOW_PROD_SEED !== "true") {
  console.error("Refusing to seed demo polls in production. Keep production empty.");
  process.exit(1);
}

const prisma = new PrismaClient();
const uploadDir = path.resolve(process.cwd(), process.env.UPLOAD_DIR || "./data/uploads");

async function renderOriginalAvatar(params: {
  fileName: string;
  bg1: string;
  bg2: string;
  accent: string;
  monogram: string;
  subtitle: string;
}): Promise<string> {
  const svg = `
  <svg width="640" height="640" viewBox="0 0 640 640" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${params.bg1}"/>
        <stop offset="100%" stop-color="${params.bg2}"/>
      </linearGradient>
      <radialGradient id="glow" cx="72%" cy="28%" r="55%">
        <stop offset="0%" stop-color="${params.accent}" stop-opacity="0.35"/>
        <stop offset="100%" stop-color="${params.accent}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="640" height="640" fill="url(#g)"/>
    <rect width="640" height="640" fill="url(#glow)"/>
    <circle cx="510" cy="130" r="140" fill="none" stroke="${params.accent}" stroke-opacity="0.18" stroke-width="2"/>
    <circle cx="110" cy="540" r="180" fill="none" stroke="#FFFFFF" stroke-opacity="0.06" stroke-width="2"/>
    <rect x="190" y="160" width="260" height="260" rx="64" fill="#0B1020" fill-opacity="0.35" stroke="${params.accent}" stroke-opacity="0.45" stroke-width="2"/>
    <text x="320" y="328" font-family="ui-sans-serif, -apple-system, Helvetica, Arial, sans-serif" font-size="112" font-weight="700" text-anchor="middle" fill="#F8FAFC" letter-spacing="-3">${params.monogram}</text>
    <text x="320" y="510" font-family="ui-sans-serif, -apple-system, Helvetica, Arial, sans-serif" font-size="22" font-weight="600" text-anchor="middle" fill="${params.accent}" letter-spacing="4">${params.subtitle}</text>
    <text x="320" y="544" font-family="ui-sans-serif, -apple-system, Helvetica, Arial, sans-serif" font-size="15" font-weight="500" text-anchor="middle" fill="#CBD5E1" fill-opacity="0.55">ILLUSTRATIVE DEMO AVATAR</text>
  </svg>`;

  await fsp.mkdir(uploadDir, { recursive: true });
  const buffer = await sharp(Buffer.from(svg)).webp({ quality: 88 }).toBuffer();
  await fsp.writeFile(path.join(uploadDir, params.fileName), buffer);
  return params.fileName;
}

async function renderDemoBanner(fileName: string): Promise<string> {
  const svg = `
  <svg width="1600" height="440" viewBox="0 0 1600 440" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0E1529"/>
        <stop offset="55%" stop-color="#152242"/>
        <stop offset="100%" stop-color="#1B2A52"/>
      </linearGradient>
      <radialGradient id="orb1" cx="18%" cy="35%" r="36%">
        <stop offset="0%" stop-color="#9CAFFF" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="#9CAFFF" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="orb2" cx="84%" cy="68%" r="40%">
        <stop offset="0%" stop-color="#34D399" stop-opacity="0.18"/>
        <stop offset="100%" stop-color="#34D399" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="1600" height="440" fill="url(#bg)"/>
    <rect width="1600" height="440" fill="url(#orb1)"/>
    <rect width="1600" height="440" fill="url(#orb2)"/>
    <g opacity="0.08" stroke="#9CAFFF" stroke-width="1">
      <line x1="0" y1="110" x2="1600" y2="110"/>
      <line x1="0" y1="220" x2="1600" y2="220"/>
      <line x1="0" y1="330" x2="1600" y2="330"/>
      <line x1="200" y1="0" x2="200" y2="440"/>
      <line x1="600" y1="0" x2="600" y2="440"/>
      <line x1="1000" y1="0" x2="1000" y2="440"/>
      <line x1="1400" y1="0" x2="1400" y2="440"/>
    </g>
    <text x="120" y="200" font-family="ui-sans-serif, -apple-system, Helvetica, Arial, sans-serif" font-size="22" font-weight="600" fill="#5EEAD4" letter-spacing="5">LOCAL DEMO POLL • FICTIONAL DATA</text>
    <text x="120" y="268" font-family="ui-sans-serif, -apple-system, Helvetica, Arial, sans-serif" font-size="58" font-weight="700" fill="#F8FAFC" letter-spacing="-1">Campus Fest 2026 — Headliner Vote</text>
  </svg>`;
  await fsp.mkdir(uploadDir, { recursive: true });
  const buffer = await sharp(Buffer.from(svg)).webp({ quality: 86 }).toBuffer();
  await fsp.writeFile(path.join(uploadDir, fileName), buffer);
  return fileName;
}

function deterministicUuid(seed: string): string {
  const hash = crypto.createHash("sha256").update(seed).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

function floorToBucket(date: Date, minutes: number): Date {
  const ms = minutes * 60_000;
  return new Date(Math.floor(date.getTime() / ms) * ms);
}

async function main() {
  console.log("[seed] Preparing VoteRoom labelled local demo fixtures...");

  const now = new Date();
  const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60_000);
  const sevenDaysAhead = new Date(now.getTime() + 7 * 24 * 60 * 60_000);
  const twoDaysAgo = new Date(now.getTime() - 2 * 24 * 60 * 60_000);
  const tenDaysAhead = new Date(now.getTime() + 10 * 24 * 60 * 60_000);

  // Create deterministic UUID media keys for demo avatars
  const bannerKey = await renderDemoBanner(`${deterministicUuid("banner-campus-fest")}.webp`);
  const av1 = await renderOriginalAvatar({
    fileName: `${deterministicUuid("av-midnight-sitar")}.webp`,
    bg1: "#1D2856",
    bg2: "#0F172A",
    accent: "#9CAFFF",
    monogram: "MS",
    subtitle: "FUSION COLLECTIVE",
  });
  const av2 = await renderOriginalAvatar({
    fileName: `${deterministicUuid("av-neon-tabla")}.webp`,
    bg1: "#123A3B",
    bg2: "#0F172A",
    accent: "#5EEAD4",
    monogram: "NT",
    subtitle: "ELECTRONIC BEAT",
  });
  const av3 = await renderOriginalAvatar({
    fileName: `${deterministicUuid("av-monsoon-echo")}.webp`,
    bg1: "#3B1E4F",
    bg2: "#0F172A",
    accent: "#D8B4FE",
    monogram: "ME",
    subtitle: "INDIE ROCK",
  });
  const av4 = await renderOriginalAvatar({
    fileName: `${deterministicUuid("av-deccan-brass")}.webp`,
    bg1: "#452A1B",
    bg2: "#0F172A",
    accent: "#FCD34D",
    monogram: "DB",
    subtitle: "BRASS &amp; FUNK",
  });
  const avDraft1 = await renderOriginalAvatar({
    fileName: `${deterministicUuid("av-draft-aurora")}.webp`,
    bg1: "#1A2E4C",
    bg2: "#0B1325",
    accent: "#7DD3FC",
    monogram: "AG",
    subtitle: "THEME CONCEPT",
  });
  const avDraft2 = await renderOriginalAvatar({
    fileName: `${deterministicUuid("av-draft-craft")}.webp`,
    bg1: "#2A2444",
    bg2: "#0B1325",
    accent: "#C4B5FD",
    monogram: "DC",
    subtitle: "THEME CONCEPT",
  });
  const avTie1 = await renderOriginalAvatar({
    fileName: `${deterministicUuid("av-tie-scifi")}.webp`,
    bg1: "#172E3C",
    bg2: "#0B1020",
    accent: "#67E8F9",
    monogram: "SF",
    subtitle: "SCI-FI CLASSIC",
  });
  const avTie2 = await renderOriginalAvatar({
    fileName: `${deterministicUuid("av-tie-comedy")}.webp`,
    bg1: "#3A2C1B",
    bg2: "#0B1020",
    accent: "#FDE047",
    monogram: "CM",
    subtitle: "ROAD COMEDY",
  });
  const avTie3 = await renderOriginalAvatar({
    fileName: `${deterministicUuid("av-tie-drama")}.webp`,
    bg1: "#351F2F",
    bg2: "#0B1020",
    accent: "#FDA4AF",
    monogram: "DR",
    subtitle: "INDIE DRAMA",
  });

  // 1. LIVE FEATURED DEMO POLL (no EligibilityClaim created for localhost so user can vote!)
  const liveSlug = "campus-fest-headliner-2026";
  const existingLive = await prisma.poll.findUnique({ where: { slug: liveSlug } });
  if (!existingLive) {
    const livePoll = await prisma.poll.create({
      data: {
        slug: liveSlug,
        title: "DEMO: Which act should headline Campus Fest 2026?",
        titleHi: "डेमो: कैंपस फेस्ट 2026 के मुख्य मंच पर किसे होना चाहिए?",
        description:
          "Local demo poll using fictional bands and sample starting votes. Your localhost vote is NOT pre-consumed — try voting and opening a second browser window to watch live updates.",
        descriptionHi:
          "यह लोकल डेमो पोल काल्पनिक बैंड और शुरुआती सैंपल वोट दिखाता है। आपका लोकलहोस्ट वोट पहले से इस्तेमाल नहीं हुआ है — वोट करके और दूसरी विंडो खोलकर लाइव अपडेट देखें।",
        rules:
          "One accepted vote per public IP address. Clear cookies or incognito mode will not grant a second vote from the same IP. Shared Wi-Fi networks share one limit. This is an informal demo poll.",
        rulesHi:
          "प्रति पब्लिक IP पते पर एक स्वीकृत वोट। कुकी मिटाने या इनकॉग्निटो से नया वोट नहीं मिलेगा। साझा वाई-फ़ाई एक ही सीमा में आता है। यह एक अनौपचारिक डेमो पोल है।",
        bannerKey,
        status: "DRAFT",
        votingMode: "STRICT_IP",
        resultVisibility: "LIVE",
        activityMode: "LIVE_20",
        opinionMode: "MODERATED_PUBLIC",
        shuffleCandidates: false,
        isFeatured: true,
        startsAt: oneDayAgo,
        endsAt: sevenDaysAhead,
        publishedAt: oneDayAgo,
        timezone: "Asia/Kolkata",
        contactEmail: "demo-organizer@voteroom.local",
        eligibilitySecretVersion: 1,
        candidates: {
          create: [
            {
              name: "Midnight Sitar",
              nameHi: "मिडनाइट सितार",
              bio: "Ambient classical strings blended with warm synth grooves.",
              bioHi: "शास्त्रीय सितार और आधुनिक सिंथ संगीत का अनोखा संगम।",
              photoKey: av1,
              sortOrder: 0,
            },
            {
              name: "Neon Tabla",
              nameHi: "नियॉन तबला",
              bio: "High-energy live percussion paired with contemporary electronics.",
              bioHi: "तेज़ रफ़्तार लाइव तबला और इलेक्ट्रॉनिक बीट्स।",
              photoKey: av2,
              sortOrder: 1,
            },
            {
              name: "Monsoon Echo",
              nameHi: "मानसून इको",
              bio: "Bilingual indie rock anthems made for open-air sing-alongs.",
              bioHi: "खुले मैदान में साथ गाने लायक हिंदी-इंग्लिश इंडी रॉक।",
              photoKey: av3,
              sortOrder: 2,
            },
            {
              name: "Deccan Brass",
              nameHi: "डेक्कन ब्रास",
              bio: "Eight-piece horn section bringing funk and street celebration energy.",
              bioHi: "आठ कलाकारों का ब्रास बैंड — फ़ंक और उत्सव का जोश।",
              photoKey: av4,
              sortOrder: 3,
            },
          ],
        },
      },
      include: { candidates: { orderBy: { sortOrder: "asc" } } },
    });

    await prisma.poll.update({
      where: { id: livePoll.id },
      data: { status: "LIVE" },
    });

    // Seed 7 fictional demo ballots (NOT linked to any EligibilityClaim so user's vote is open!).
    const distribution = [0, 1, 0, 2, 0, 3, 1];
    await prisma.ballot.createMany({
      data: distribution.map((candidateIdx, i) => {
        const ts = new Date(now.getTime() - (distribution.length - i) * 6 * 60_000);
        return {
          displayKey: crypto.randomBytes(16).toString("base64url"),
          pollId: livePoll.id,
          candidateId: livePoll.candidates[candidateIdx].id,
          acceptedAt: ts,
          coarseBucket: floorToBucket(ts, 5),
          hourBucket: floorToBucket(ts, 60),
        };
      }),
    });

    // Seed 2 approved public sample notes + 1 pending note (zero link to ballots!).
    await prisma.opinion.createMany({
      data: [
        {
          pollId: livePoll.id,
          body: "Open-air stage acoustics will sound amazing with acoustic fusion or live brass!",
          publicConsent: true,
          moderationState: "APPROVED",
          timeBucket: floorToBucket(new Date(now.getTime() - 40 * 60_000), 60),
        },
        {
          pollId: livePoll.id,
          body: "शाम के मुख्य कार्यक्रम में ऊर्जा और मेलोडी दोनों का संतुलन होना चाहिए।",
          publicConsent: true,
          moderationState: "APPROVED",
          timeBucket: floorToBucket(new Date(now.getTime() - 25 * 60_000), 60),
        },
        {
          pollId: livePoll.id,
          body: "Sample pending note waiting for admin moderation review in the dashboard.",
          publicConsent: true,
          moderationState: "PENDING",
          timeBucket: floorToBucket(now, 60),
        },
      ],
    });
    console.log(`[seed] Created LIVE demo poll: /p/${liveSlug}`);
  } else {
    console.log(`[seed] LIVE demo poll already exists: /p/${liveSlug}`);
  }

  // 2. EMPTY DRAFT DEMO POLL (ready for admin editor testing & publishing)
  const draftSlug = "annual-design-theme-draft";
  const existingDraft = await prisma.poll.findUnique({ where: { slug: draftSlug } });
  if (!existingDraft) {
    await prisma.poll.create({
      data: {
        slug: draftSlug,
        title: "DEMO DRAFT: Annual Tech & Design Summit Theme",
        titleHi: "डेमो ड्राफ़्ट: वार्षिक टेक और डिज़ाइन समिट की थीम",
        description:
          "Unpublished draft poll ready for editing, candidate photo replacement, preview, and publishing inside /admin.",
        descriptionHi: "संपादन, पूर्वावलोकन और प्रकाशन के लिए तैयार अप्रकाशित ड्राफ़्ट पोल।",
        rules: "Single vote per invited member once published.",
        status: "DRAFT",
        votingMode: "STRICT_IP",
        resultVisibility: "LIVE",
        activityMode: "LIVE_20",
        opinionMode: "ADMIN_ONLY",
        isFeatured: false,
        startsAt: new Date(now.getTime() + 60 * 60_000),
        endsAt: tenDaysAhead,
        timezone: "Asia/Kolkata",
        eligibilitySecretVersion: 1,
        candidates: {
          create: [
            {
              name: "Aurora Grid",
              nameHi: "अरोरा ग्रिड",
              bio: "Minimal precision typography and luminous blueprint motifs.",
              photoKey: avDraft1,
              sortOrder: 0,
            },
            {
              name: "Digital Craft",
              nameHi: "डिजिटल क्राफ्ट",
              bio: "Tactile studio aesthetics celebrating human-made software.",
              photoKey: avDraft2,
              sortOrder: 1,
            },
          ],
        },
      },
    });
    console.log(`[seed] Created DRAFT demo poll: ${draftSlug}`);
  } else {
    console.log(`[seed] DRAFT demo poll already exists: ${draftSlug}`);
  }

  // 3. CLOSED TIE DEMO POLL (4 - 4 - 2 split demonstrating joint winners & tied rank)
  const closedSlug = "neighborhood-movie-night-2026";
  const existingClosed = await prisma.poll.findUnique({ where: { slug: closedSlug } });
  if (!existingClosed) {
    const closedAt = new Date(now.getTime() - 12 * 60 * 60_000);
    const closedPoll = await prisma.poll.create({
      data: {
        slug: closedSlug,
        title: "DEMO CLOSED TIE: Weekend Community Movie Night",
        titleHi: "डेमो बंद (बराबरी): सप्ताहांत सामुदायिक मूवी नाइट",
        description:
          "Completed demo poll illustrating how VoteRoom displays an exact tie between two joint winners (4–4–2).",
        descriptionHi: "यह बंद डेमो पोल दिखाता है कि बराबरी (4–4–2) होने पर संयुक्त विजेता कैसे दिखाए जाते हैं।",
        rules: "Voting has closed. Final totals remain locked for record.",
        status: "DRAFT",
        votingMode: "STRICT_IP",
        resultVisibility: "LIVE",
        activityMode: "LIVE_20",
        opinionMode: "DISABLED",
        isFeatured: false,
        startsAt: twoDaysAgo,
        endsAt: closedAt,
        publishedAt: twoDaysAgo,
        closedAt,
        retentionDeleteAfter: new Date(closedAt.getTime() + 30 * 24 * 60 * 60_000),
        timezone: "Asia/Kolkata",
        eligibilitySecretVersion: 1,
        candidates: {
          create: [
            {
              name: "Starlight Signal",
              nameHi: "स्टारलाइट सिग्नल",
              bio: "Warm retro sci-fi adventure set near a quiet observatory.",
              photoKey: avTie1,
              sortOrder: 0,
            },
            {
              name: "Highway Chai",
              nameHi: "हाईवे चाय",
              bio: "Feel-good road comedy across small mountain towns.",
              photoKey: avTie2,
              sortOrder: 1,
            },
            {
              name: "Paper Boats",
              nameHi: "पेपर बोट्स",
              bio: "Award-winning coming-of-age indie drama.",
              photoKey: avTie3,
              sortOrder: 2,
            },
          ],
        },
      },
      include: { candidates: { orderBy: { sortOrder: "asc" } } },
    });

    await prisma.poll.update({
      where: { id: closedPoll.id },
      data: { status: "CLOSED" },
    });

    // Exact 4 - 4 - 2 tie = 10 ballots (40.0%, 40.0%, 20.0%)
    const tieDist = [0, 1, 0, 1, 2, 0, 1, 2, 0, 1];
    await prisma.ballot.createMany({
      data: tieDist.map((candidateIdx, i) => {
        const ts = new Date(closedAt.getTime() - (tieDist.length - i) * 30 * 60_000);
        return {
          displayKey: crypto.randomBytes(16).toString("base64url"),
          pollId: closedPoll.id,
          candidateId: closedPoll.candidates[candidateIdx].id,
          acceptedAt: ts,
          coarseBucket: floorToBucket(ts, 5),
          hourBucket: floorToBucket(ts, 60),
        };
      }),
    });
    console.log(`[seed] Created CLOSED TIE demo poll: /p/${closedSlug}`);
  } else {
    console.log(`[seed] CLOSED TIE demo poll already exists: /p/${closedSlug}`);
  }

  console.log("[seed] Done. No admin account or voter IP claim was seeded.");
}

main()
  .catch((err) => {
    console.error("[seed] Failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
