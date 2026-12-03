import pg from "pg";
const keys = ["DB_HOST", "DB_PORT", "DB_NAME", "DB_USER", "DB_PASSWORD"];
const missing = keys.filter(k => !process.env[k]);
if (missing.length) {
  console.log("[db-check] SKIPPED: database configuration incomplete (" + missing.join(", ") + ").");
} else {
  const client = new pg.Client({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME, user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ssl: { rejectUnauthorized: true, ...(process.env.DB_CA_CERT ? { ca: process.env.DB_CA_CERT } : {}) },
    connectionTimeoutMillis: 5000, query_timeout: 5000, statement_timeout: 5000,
    application_name: "funktion360-health-preflight"
  });
  try {
    await client.connect();
    const result = await client.query("SELECT 1 AS ok, current_setting('server_version_num') AS version");
    if (result.rows[0]?.ok !== 1) throw new Error("Unexpected result");
    console.log("[db-check] OK: verified TLS PostgreSQL connection; server version number " + result.rows[0].version);
  } catch (e) {
    const code = typeof e?.code === "string" && /^[A-Z0-9_]{1,60}$/.test(e.code) ? e.code : "CONNECTION_FAILED";
    console.error("[db-check] FAILED: " + code);
    process.exitCode = 1;
  } finally { await client.end().catch(() => {}); }
}
