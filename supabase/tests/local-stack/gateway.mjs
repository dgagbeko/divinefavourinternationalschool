// LOCAL TEST GATEWAY (not part of the product).
// Stands in for Supabase on one port: real PostgREST for data, real Deno server function,
// and a small stand-in for Supabase Auth (sign-in, sessions, two-step codes, admin API).
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { fileURLToPath } from "node:url";

const SECRET = "local-test-secret-local-test-secret-1234";
const PORT = 9000, PGRST = 3000, FN = 8000;
const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");  // repository root
const db = new pg.Pool({ connectionString: "postgres://postgres@localhost:5432/sms" });
const TOTP_OK = "123456";                       // the stand-in accepts this code
const factors = new Map();                      // userId -> [{id, status, friendly_name, created_at}]
const refresh = new Map();                      // refresh token -> {uid, aal}
const sent = [];                                // emails "sent" (invites, resets)

const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
export function jwt(claims) {
  const head = b64({ alg: "HS256", typ: "JWT" }), body = b64(claims);
  const sig = crypto.createHmac("sha256", SECRET).update(head + "." + body).digest("base64url");
  return `${head}.${body}.${sig}`;
}
function verify(token) {
  const [h, b, s] = (token || "").split(".");
  if (!s) return null;
  const sig = crypto.createHmac("sha256", SECRET).update(h + "." + b).digest("base64url");
  if (sig !== s) return null;
  const c = JSON.parse(Buffer.from(b, "base64url"));
  return c.exp && c.exp < Date.now() / 1000 ? null : c;
}
export const ANON = jwt({ role: "anon", iss: "local", exp: 4102444800 });
export const SERVICE = jwt({ role: "service_role", iss: "local", exp: 4102444800 });

async function userRow(id) {
  const { rows } = await db.query("select id, email, encrypted_password, created_at, banned_until, raw_user_meta_data from auth.users where id=$1", [id]);
  return rows[0];
}
async function userByEmail(email) {
  const { rows } = await db.query("select id from auth.users where lower(email)=lower($1)", [email]);
  return rows[0] ? userRow(rows[0].id) : null;
}
function userJson(u) {
  return { id: u.id, aud: "authenticated", role: "authenticated", email: u.email,
    email_confirmed_at: u.encrypted_password ? "2026-01-01T00:00:00Z" : null, confirmed_at: u.encrypted_password ? "2026-01-01T00:00:00Z" : null,
    last_sign_in_at: u.encrypted_password ? new Date().toISOString() : null,
    app_metadata: { provider: "email" }, user_metadata: u.raw_user_meta_data || {}, created_at: u.created_at,
    factors: (factors.get(u.id) || []).map((f) => ({ ...f, factor_type: "totp", updated_at: f.created_at })) };
}
function session(u, aal) {
  const now = Math.floor(Date.now() / 1000);
  const access = jwt({ sub: u.id, role: "authenticated", aud: "authenticated", email: u.email, aal,
    amr: [{ method: "password", timestamp: now }].concat(aal === "aal2" ? [{ method: "totp", timestamp: now }] : []),
    session_id: crypto.randomUUID(), iat: now, exp: now + 3600 });
  const rt = crypto.randomBytes(16).toString("hex");
  refresh.set(rt, { uid: u.id, aal });
  return { access_token: access, token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: rt, user: userJson(u) };
}

const send = (res, code, body, headers = {}) => {
  res.writeHead(code, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*", ...headers });
  res.end(body === undefined ? "" : JSON.stringify(body));
};
const readBody = (req) => new Promise((r) => { let d = ""; req.on("data", (c) => (d += c)); req.on("end", () => r(d)); });
const bearer = (req) => (req.headers.authorization || "").replace(/^Bearer\s+/i, "");

async function auth(req, res, url, body) {
  const p = url.pathname.replace("/auth/v1", "");
  const j = body ? JSON.parse(body) : {};
  const claims = verify(bearer(req));
  const isService = claims?.role === "service_role";

  if (p === "/token" && url.searchParams.get("grant_type") === "password") {
    const u = await userByEmail(j.email || "");
    if (!u || !u.encrypted_password || u.encrypted_password !== j.password) return send(res, 400, { error: "invalid_grant", error_description: "Invalid login credentials", msg: "Invalid login credentials", code: "invalid_credentials" });
    if (u.banned_until && new Date(u.banned_until) > new Date()) return send(res, 400, { error: "user_banned", msg: "User is banned", code: "user_banned" });
    return send(res, 200, session(u, "aal1"));
  }
  if (p === "/token" && url.searchParams.get("grant_type") === "refresh_token") {
    const r = refresh.get(j.refresh_token);
    if (!r) return send(res, 400, { error: "invalid_grant", msg: "Invalid Refresh Token", code: "refresh_token_not_found" });
    refresh.delete(j.refresh_token);
    return send(res, 200, session(await userRow(r.uid), r.aal));
  }
  if (p === "/logout") return send(res, 204);
  if (p === "/recover") { sent.push({ type: "recovery", email: j.email }); return send(res, 200, {}); }
  if (p === "/user" && req.method === "GET") {
    if (!claims?.sub) return send(res, 401, { msg: "invalid JWT", code: "bad_jwt" });
    return send(res, 200, userJson(await userRow(claims.sub)));
  }
  if (p === "/user" && req.method === "PUT") {
    if (!claims?.sub) return send(res, 401, { msg: "invalid JWT" });
    if (j.password) await db.query("update auth.users set encrypted_password=$1 where id=$2", [j.password, claims.sub]);
    return send(res, 200, userJson(await userRow(claims.sub)));
  }
  // ----- two-step login -----
  if (p === "/factors" && req.method === "POST") {
    const f = { id: crypto.randomUUID(), status: "unverified", friendly_name: j.friendly_name, created_at: new Date().toISOString() };
    factors.set(claims.sub, [...(factors.get(claims.sub) || []), f]);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#eee"/><text x="20" y="105" font-size="16">TEST QR CODE</text></svg>`;
    return send(res, 200, { id: f.id, type: "totp", friendly_name: f.friendly_name, totp: { qr_code: svg, secret: "JBSWY3DPEHPK3PXP", uri: "otpauth://totp/test" } });
  }
  let m;
  if ((m = p.match(/^\/factors\/([^/]+)\/challenge$/))) return send(res, 200, { id: crypto.randomUUID(), type: "totp", expires_at: Math.floor(Date.now() / 1000) + 300 });
  if ((m = p.match(/^\/factors\/([^/]+)\/verify$/))) {
    if (j.code !== TOTP_OK) return send(res, 422, { msg: "Invalid TOTP code entered", code: "mfa_verification_failed" });
    const list = factors.get(claims.sub) || [];
    list.forEach((f) => { if (f.id === m[1]) f.status = "verified"; });
    return send(res, 200, session(await userRow(claims.sub), "aal2"));
  }
  if ((m = p.match(/^\/factors\/([^/]+)$/)) && req.method === "DELETE") {
    factors.set(claims.sub, (factors.get(claims.sub) || []).filter((f) => f.id !== m[1]));
    return send(res, 200, { id: m[1] });
  }
  // ----- admin API (service role only) -----
  if (p.startsWith("/admin") || p === "/invite") {
    if (!isService) return send(res, 403, { msg: "User not allowed", code: "not_admin" });
    if (p === "/invite") {
      if (await userByEmail(j.email)) return send(res, 422, { msg: "A user with this email address has already been registered", code: "email_exists" });
      const { rows } = await db.query("insert into auth.users(email, raw_user_meta_data) values($1,$2) returning id", [j.email, j.data || {}]);
      sent.push({ type: "invite", email: j.email });
      return send(res, 200, userJson(await userRow(rows[0].id)));
    }
    if (p === "/admin/users" && req.method === "GET") {
      const { rows } = await db.query("select id from auth.users order by created_at");
      const users = await Promise.all(rows.map((r) => userRow(r.id).then(userJson)));
      return send(res, 200, { users, aud: "authenticated" }, { "x-total-count": String(users.length) });
    }
    if ((m = p.match(/^\/admin\/users\/([^/]+)\/factors$/))) return send(res, 200, (factors.get(m[1]) || []).map((f) => ({ ...f, factor_type: "totp" })));
    if ((m = p.match(/^\/admin\/users\/([^/]+)\/factors\/([^/]+)$/))) { factors.set(m[1], (factors.get(m[1]) || []).filter((f) => f.id !== m[2])); return send(res, 200, { id: m[2] }); }
    if ((m = p.match(/^\/admin\/users\/([^/]+)$/))) {
      if (req.method === "GET") { const u = await userRow(m[1]); return u ? send(res, 200, userJson(u)) : send(res, 404, { msg: "User not found" }); }
      if (req.method === "PUT") {
        if (j.ban_duration) await db.query("update auth.users set banned_until=$1 where id=$2", [j.ban_duration === "none" ? null : "2999-01-01", m[1]]);
        return send(res, 200, userJson(await userRow(m[1])));
      }
      if (req.method === "DELETE") { await db.query("delete from auth.users where id=$1", [m[1]]); return send(res, 200, {}); }
    }
  }
  return send(res, 404, { msg: "not implemented in test gateway: " + req.method + " " + p });
}

function proxy(req, res, port, newPath, body) {
  const headers = { ...req.headers, host: "localhost:" + port };
  delete headers["content-length"];
  if (body) headers["content-length"] = Buffer.byteLength(body);
  const r = http.request({ host: "localhost", port, method: req.method, path: newPath, headers }, (pr) => {
    res.writeHead(pr.statusCode, { ...pr.headers, "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "*" });
    pr.pipe(res);
  });
  r.on("error", (e) => send(res, 502, { message: "gateway: " + e.message }));
  r.end(body || undefined);
}

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json", ".pdf": "application/pdf", ".svg": "image/svg+xml" };
function staticFile(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p.endsWith("/")) p += "index.html";
  const file = path.join(SITE, p);
  if (!file.startsWith(SITE) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end("not found"); }
  let data = fs.readFileSync(file);
  if (p === "/portal/config.js") data = Buffer.from(`window.PORTAL_CONFIG={SUPABASE_URL:"http://localhost:${PORT}",SUPABASE_ANON_KEY:"${ANON}",PORTAL_URL:"http://localhost:${PORT}/portal/"};`);
  if (p === "/portal/index.html") data = Buffer.from(data.toString().replace(/https:\/\/\*\.supabase\.co/g, `http://localhost:${PORT}`));
  res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
  res.end(data);
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (req.method === "OPTIONS") return send(res, 204);
  const body = req.method === "GET" || req.method === "HEAD" ? null : await readBody(req);
  try {
    if (url.pathname.startsWith("/rest/v1")) return proxy(req, res, PGRST, req.url.replace("/rest/v1", "") || "/", body);
    if (url.pathname.startsWith("/auth/v1")) return await auth(req, res, url, body);
    if (url.pathname.startsWith("/functions/v1/admin-users")) return proxy(req, res, FN, "/admin-users", body);
    if (url.pathname.startsWith("/storage/v1")) return send(res, 400, { message: "storage not emulated in local tests" });
    if (url.pathname === "/__test/sent") return send(res, 200, sent);
    return staticFile(req, res, url);
  } catch (e) { console.error(e); send(res, 500, { message: String(e) }); }
}).listen(PORT, () => console.log("gateway on", PORT));

// The demo Super Admin already has an authenticator set up; the demo Accountant does not.
factors.set("00000000-0000-0000-0000-0000000000a1", [{ id: crypto.randomUUID(), status: "verified", friendly_name: "Demo phone", created_at: "2026-12-01T00:00:00Z" }]);
if (process.argv[2] === "keys") { console.log(JSON.stringify({ ANON, SERVICE })); process.exit(0); }
