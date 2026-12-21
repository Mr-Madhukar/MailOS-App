/** Lightweight health probe — no bundled deps. Used when the main handler is cold-starting. */
export default function healthHandler(_req, res) {
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(
    JSON.stringify({
      healthy: true,
      ready: false,
      "service": "mailos-api",
  "message": "MailOS API edge health — use /ready after cold start for DB check",
    }),
  );
}
