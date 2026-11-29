// Minimal stand-in for Supabase Auth (GoTrue) + PostgREST used ONLY by end-to-end UI tests.
// It is never used by the app at runtime. Data comes from a fixture file (MOCK_FIXTURE) or is empty.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import crypto from "node:crypto";

const PORT = Number(process.env.MOCK_SUPABASE_PORT ?? 54329);
const USER_ID = "11111111-1111-4111-8111-111111111111";
const fixture = process.env.MOCK_FIXTURE ? JSON.parse(readFileSync(process.env.MOCK_FIXTURE, "utf8")) : {};
const tables = { profiles: [{ id: USER_ID, display_name: "Soroush", timezone: "Europe/Amsterdam", current_level: "B2", target_level: "C1", daily_goal_minutes: 60, persian_support_level: 2, audio_retention_consent: false, audio_consent_at: null, conversation_preferences: {} }], ...fixture };

const b64url = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const now = () => Math.floor(Date.now() / 1000);
const user = { id: USER_ID, aud: "authenticated", role: "authenticated", email: "learner@example.test", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
function session() {
  const exp = now() + 3600;
  const access_token = `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ sub: USER_ID, email: user.email, role: "authenticated", aud: "authenticated", exp, iat: now(), session_id: "s1" })}.sig`;
  return { access_token, token_type: "bearer", expires_in: 3600, expires_at: exp, refresh_token: "r1", user };
}

function applyFilters(rows, params) {
  let out = rows;
  for (const [key, raw] of params) {
    if (["select", "order", "limit", "offset", "columns"].includes(key)) continue;
    const [op, ...rest] = raw.split(".");
    const val = rest.join(".");
    out = out.filter((r) => {
      const v = r[key];
      switch (op) {
        case "eq": return String(v) === val;
        case "gte": return String(v) >= val;
        case "lte": return String(v) <= val;
        case "gt": return String(v) > val;
        case "is": return val === "null" ? v == null : String(v) === val;
        case "in": return val.replace(/^\(|\)$/g, "").split(",").map((s) => s.replace(/^"|"$/g, "")).includes(String(v));
        default: return true;
      }
    });
  }
  const order = params.get("order");
  if (order) {
    const [col, dir] = order.split(".");
    out = [...out].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : 1) * (dir === "desc" ? -1 : 1));
  }
  const limit = params.get("limit");
  return limit ? out.slice(0, Number(limit)) : out;
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const send = (status, body, headers = {}) => {
    res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", ...headers });
    res.end(body === undefined ? "" : JSON.stringify(body));
  };
  if (req.method === "OPTIONS") return send(204);
  if (url.pathname === "/auth/v1/token") return send(200, session());
  if (url.pathname === "/auth/v1/user") return req.headers.authorization ? send(200, user) : send(401, { msg: "no token" });
  if (url.pathname === "/auth/v1/logout") return send(204);
  if (url.pathname.startsWith("/auth/v1/.well-known/jwks.json")) return send(200, { keys: [] });
  const m = url.pathname.match(/^\/rest\/v1\/(\w+)$/);
  if (m) {
    const rows = applyFilters(tables[m[1]] ?? [], url.searchParams);
    if (req.method === "HEAD" || (req.headers.prefer ?? "").includes("count=exact")) {
      const headers = { "content-range": rows.length ? `0-${rows.length - 1}/${rows.length}` : `*/0` };
      if (req.method === "HEAD") return send(200, undefined, headers);
      return send(200, rows, headers);
    }
    if (req.method === "POST") {
      // Inserts (single object or array); assign ids and default timestamps like Postgres would.
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString() || "[]");
      const list = (Array.isArray(body) ? body : [body]).map((r) => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), learned_at: new Date().toISOString(), mastery_status: "new", active_use_count: 0, failed_use_count: 0, ...r }));
      (tables[m[1]] ??= []).push(...list);
      if ((req.headers.accept ?? "").includes("vnd.pgrst.object")) return send(201, list[0]);
      return send(201, list);
    }
    if (req.method === "DELETE") {
      const all = tables[m[1]] ?? [];
      const gone = new Set(rows);
      tables[m[1]] = all.filter((r) => !gone.has(r));
      return send(204, undefined, { "content-range": `*/${rows.length}` });
    }
    if (req.method === "PATCH") {
      // Apply updates in memory so flows like Settings → save → reload can be tested.
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const patch = JSON.parse(Buffer.concat(chunks).toString() || "{}");
      for (const r of rows) Object.assign(r, patch);
      return send(204);
    }
    if ((req.headers.accept ?? "").includes("vnd.pgrst.object")) {
      return rows.length === 1 ? send(200, rows[0]) : send(406, { code: "PGRST116", message: "not one row" });
    }
    return send(200, rows);
  }
  send(404, { error: "not mocked", path: url.pathname });
}).listen(PORT, () => console.log(`mock supabase on ${PORT}`));
