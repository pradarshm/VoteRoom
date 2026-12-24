import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  console.log("[bootstrap-env] .env already exists; leaving it untouched.");
  process.exit(0);
}

const randHex = () => crypto.randomBytes(32).toString("hex");
const content = `# Local Development Environment (auto-generated, gitignored — NEVER commit)
NODE_ENV=development
APP_NAME=VoteRoom
APP_URL=http://localhost:3000
DEFAULT_TIMEZONE=Asia/Kolkata
PORT=3000
HOSTNAME=0.0.0.0
CONTACT_EMAIL=demo-organizer@voteroom.local

DATABASE_URL=postgresql://voteroom:voteroom_dev_password@127.0.0.1:5432/voteroom?schema=public
TEST_DATABASE_URL=postgresql://voteroom:voteroom_dev_password@127.0.0.1:5432/voteroom_test?schema=public
REDIS_URL=redis://127.0.0.1:6379/0
TEST_REDIS_URL=redis://127.0.0.1:6379/1

ELIGIBILITY_HMAC_SECRET_CURRENT_VERSION=1
ELIGIBILITY_HMAC_SECRET_V1=${randHex()}
SESSION_HMAC_SECRET=${randHex()}
MFA_ENCRYPTION_KEY=${randHex()}

TRUSTED_PROXY_MODE=none
TRUSTED_PROXY_SECRET=
TRUSTED_PROXY_CIDRS=127.0.0.1/32,::1/128

TURNSTILE_MODE=disabled
TURNSTILE_SITE_KEY=
TURNSTILE_SECRET_KEY=
TURNSTILE_EXPECTED_HOSTNAME=localhost

REQUIRE_ADMIN_MFA=false

ENABLE_LOCAL_TEST_IP_ADAPTER=true
LOCAL_TEST_IP_ADAPTER_SECRET=${randHex()}

UPLOAD_STORAGE_MODE=local
UPLOAD_DIR=./data/uploads
ELIGIBILITY_RETENTION_DAYS=30
`;

fs.writeFileSync(envPath, content, { mode: 0o600 });
console.log("[bootstrap-env] Created local .env with freshly generated secrets (0600).");
