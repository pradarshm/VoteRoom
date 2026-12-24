import { createServer } from "node:http";
import { parse } from "node:url";
import next from "next";

const dev = process.argv.includes("--dev") || process.env.NODE_ENV !== "production";
const hostname = process.env.HOSTNAME || "0.0.0.0";
const port = Number.parseInt(process.env.PORT || "3000", 10);

// Internal headers written exclusively by this trusted server boundary.
// Any client-supplied copies are unconditionally deleted before Next.js sees the request.
const INTERNAL_SOCKET_IP_HEADER = "x-voteroom-socket-ip";
const TRUSTED_GATEWAY_IP_HEADER = "x-voteroom-verified-ip";
const TRUSTED_GATEWAY_SECRET_HEADER = "x-voteroom-proxy-secret";
const INTERNAL_VERIFIED_GATEWAY_HEADER = "x-voteroom-gateway-authenticated";

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

function readHeaderValue(value) {
  if (Array.isArray(value)) return value[0] || "";
  return typeof value === "string" ? value : "";
}

function timingSafeEquals(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

app.prepare().then(() => {
  const server = createServer(async (req, res) => {
    try {
      const socketIp = req.socket?.remoteAddress || "";
      const trustedProxyMode = (process.env.TRUSTED_PROXY_MODE || "none").toLowerCase();
      const trustedProxySecret = process.env.TRUSTED_PROXY_SECRET || "";

      // Capture gateway header ONLY before deleting untrusted headers, and authenticate it.
      const incomingGatewayIp = readHeaderValue(req.headers[TRUSTED_GATEWAY_IP_HEADER]);
      const incomingGatewaySecret = readHeaderValue(req.headers[TRUSTED_GATEWAY_SECRET_HEADER]);
      const incomingCfIp = readHeaderValue(req.headers["cf-connecting-ip"]);

      // Always strip internal headers so no external client can spoof them.
      delete req.headers[INTERNAL_SOCKET_IP_HEADER];
      delete req.headers[INTERNAL_VERIFIED_GATEWAY_HEADER];
      delete req.headers[TRUSTED_GATEWAY_IP_HEADER];
      delete req.headers[TRUSTED_GATEWAY_SECRET_HEADER];

      // Always record the actual TCP peer IP from the socket.
      if (socketIp) {
        req.headers[INTERNAL_SOCKET_IP_HEADER] = socketIp;
      }

      if (trustedProxyMode === "gateway") {
        // Require matching shared secret between gateway (Caddy/Nginx) and app origin.
        const secretValid =
          trustedProxySecret.length >= 16 &&
          timingSafeEquals(incomingGatewaySecret, trustedProxySecret);
        if (secretValid && incomingGatewayIp) {
          req.headers[TRUSTED_GATEWAY_IP_HEADER] = incomingGatewayIp;
          req.headers[INTERNAL_VERIFIED_GATEWAY_HEADER] = "true";
        }
      } else if (trustedProxyMode === "cloudflare") {
        const secretValid =
          trustedProxySecret.length >= 16 &&
          timingSafeEquals(incomingGatewaySecret, trustedProxySecret);
        if (secretValid && incomingCfIp) {
          req.headers[TRUSTED_GATEWAY_IP_HEADER] = incomingCfIp;
          req.headers[INTERNAL_VERIFIED_GATEWAY_HEADER] = "true";
        }
      }

      // Preserve test adapter header strictly outside production only.
      if (
        process.env.NODE_ENV === "production" ||
        process.env.ENABLE_LOCAL_TEST_IP_ADAPTER !== "true"
      ) {
        delete req.headers["x-voteroom-test-ip"];
        delete req.headers["x-voteroom-test-secret"];
      }

      const parsedUrl = parse(req.url || "/", true);
      const pathname = parsedUrl.pathname || "/";
      const isAdminPreviewRoute = /^\/admin\/polls\/[^/]+\/preview\/?$/.test(pathname);

      // Set baseline defensive headers on every response (gateway also reinforces in prod).
      // Allow same-origin framing strictly on the authenticated admin draft preview route.
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
      res.setHeader("X-Frame-Options", isAdminPreviewRoute ? "SAMEORIGIN" : "DENY");
      res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
      res.setHeader(
        "Content-Security-Policy",
        `default-src 'self'; script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""} https://challenges.cloudflare.com; frame-src 'self' https://challenges.cloudflare.com; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https://challenges.cloudflare.com; base-uri 'self'; form-action 'self'; frame-ancestors ${isAdminPreviewRoute ? "'self'" : "'none'"}`
      );
      if (
        process.env.NODE_ENV === "production" &&
        (process.env.APP_URL || "").startsWith("https://")
      ) {
        res.setHeader(
          "Strict-Transport-Security",
          "max-age=31536000; includeSubDomains"
        );
      }

      await handle(req, res, parsedUrl);
    } catch (err) {
      console.error("[voteroom:server] Request error", {
        message: err instanceof Error ? err.message : "Unknown error",
      });
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ error: "INTERNAL_ERROR" }));
      }
    }
  });

  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  server.listen(port, hostname, () => {
    console.log(
      `[voteroom] Ready on http://${hostname === "0.0.0.0" ? "localhost" : hostname}:${port} (${dev ? "development" : "production"})`
    );
  });

  const shutdown = (signal) => {
    console.log(`[voteroom] Received ${signal}, shutting down gracefully...`);
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
});
