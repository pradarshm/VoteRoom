import readline from "node:readline";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/crypto";

function loadEnvFile(): void {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadEnvFile();

const prisma = new PrismaClient();

function prompt(rl: readline.Interface, question: string): Promise<string> {
  return new Promise((resolve) => rl.question(question, resolve));
}

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });
    const stdout = process.stdout;
    stdout.write(question);
    const stdin = process.stdin;
    let value = "";

    const onData = (charBuf: Buffer) => {
      const char = charBuf.toString("utf8");
      if (char === "\n" || char === "\r" || char === "\u0004") {
        stdin.setRawMode(false);
        stdin.removeListener("data", onData);
        rl.close();
        stdout.write("\n");
        resolve(value);
      } else if (char === "\u0003") {
        stdout.write("\nCancelled.\n");
        process.exit(1);
      } else if (char === "\u007f" || char === "\b") {
        value = value.slice(0, -1);
      } else {
        value += char;
      }
    };

    if (stdin.isTTY) {
      stdin.setRawMode(true);
      stdin.resume();
      stdin.on("data", onData);
    } else {
      rl.question("", (ans) => {
        rl.close();
        resolve(ans);
      });
    }
  });
}

async function main() {
  console.log("\n=== VoteRoom — Create Admin Account ===");
  console.log("No default credentials exist in VoteRoom. Open registration is disabled.\n");

  const envEmail = process.env.ADMIN_EMAIL;
  const envName = process.env.ADMIN_NAME;
  const envPassword = process.env.ADMIN_PASSWORD;

  let name = envName || "";
  let email = envEmail || "";
  let password = envPassword || "";

  if (!name || !email) {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    if (!name) name = (await prompt(rl, "Full name: ")).trim();
    if (!email) email = (await prompt(rl, "Email address: ")).trim().toLowerCase();
    rl.close();
  } else {
    email = email.trim().toLowerCase();
  }

  if (!name || !email.includes("@")) {
    console.error("Error: Valid name and email are required.");
    process.exit(1);
  }

  if (!password) {
    password = await promptHidden("Password (min 12 chars): ");
    const confirm = await promptHidden("Confirm password: ");
    if (password !== confirm) {
      console.error("Error: Passwords do not match.");
      process.exit(1);
    }
  }

  if (password.length < 12) {
    console.error("Error: Admin password must be at least 12 characters long.");
    process.exit(1);
  }

  const existing = await prisma.adminUser.findUnique({ where: { email } });
  if (existing) {
    console.error(`Error: An admin account already exists for ${email}.`);
    process.exit(1);
  }

  const passwordHash = await hashPassword(password);
  const existingCount = await prisma.adminUser.count();
  const role = existingCount === 0 ? "OWNER" : "ADMIN";

  const created = await prisma.adminUser.create({
    data: {
      name,
      email,
      passwordHash,
      role,
      mfaEnabled: false,
      isActive: true,
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
    },
  });

  await prisma.adminAuditLog.create({
    data: {
      adminId: created.id,
      action: "ADMIN_ACCOUNT_BOOTSTRAPPED",
      reason: "Created via local CLI bootstrap command",
      changesJson: { role: created.role },
    },
  });

  console.log(`\nCreated ${created.role} account: ${created.name} <${created.email}>`);
  console.log("Sign in at /admin/login. In production, MFA enrolment is mandatory on first sign-in.\n");
}

main()
  .catch((err) => {
    console.error("Failed to create admin account:", err instanceof Error ? err.message : err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
