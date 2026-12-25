// Supabase Edge Function: admin-users
// The ONLY place where portal accounts are created and roles are changed.
// It runs on Supabase's servers with the service-role key, which never reaches the browser.
//
// Actions (POST JSON { action, ... }):
//   list                     -> all portal users with roles and last sign-in      (Super Admin, Head Teacher)
//   invite   { email, full_name, roles[], staff_id?, guardian_id? }               (see ROLE RULES)
//   set_roles { user_id, roles[] }                                                (Super Admin)
//   set_active { user_id, active }                                                (Super Admin)
//   resend   { user_id }  -> re-sends the invitation, or a password-reset email   (Super Admin, Head Teacher)
//   reset_mfa { user_id } -> removes a lost authenticator                          (Super Admin)
//
// ROLE RULES
//   Super Admin (with two-step login) may grant any role.
//   Head Teacher may invite Teachers and Parents only.

import { createClient } from "npm:@supabase/supabase-js@2";

type Role = "super_admin" | "head_teacher" | "accountant" | "teacher" | "parent";
const ALL_ROLES: Role[] = ["super_admin", "head_teacher", "accountant", "teacher", "parent"];
const HEAD_TEACHER_MAY_GRANT: Role[] = ["teacher", "parent"];

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PORTAL_URL = Deno.env.get("PORTAL_URL") ?? "https://www.divinefavourschool.com/portal/";
const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") ??
  "https://www.divinefavourschool.com,https://divinefavourschool.com").split(",").map((s) => s.trim());

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

function cors(origin: string | null) {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function decodeJwtPayload(token: string): Record<string, unknown> {
  const part = token.split(".")[1] ?? "";
  const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
  return JSON.parse(json);
}

async function getCaller(req: Request) {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) throw new HttpError(401, "Please sign in again.");
  const { data, error } = await admin.auth.getUser(token); // verifies the token with Supabase Auth
  if (error || !data.user) throw new HttpError(401, "Your session has expired. Please sign in again.");
  const aal = String(decodeJwtPayload(token).aal ?? "aal1");

  const { data: profile } = await admin.from("profiles").select("is_active").eq("id", data.user.id).maybeSingle();
  if (!profile?.is_active) throw new HttpError(403, "This account is not active.");
  const { data: roleRows } = await admin.from("user_roles").select("role").eq("user_id", data.user.id);
  const roles = new Set((roleRows ?? []).map((r) => r.role as Role));

  // Mirror the database rule: Super Admin powers need two-step login.
  const isSuperAdmin = roles.has("super_admin") && aal === "aal2";
  const isHeadTeacher = roles.has("head_teacher");
  return { id: data.user.id, isSuperAdmin, isHeadTeacher, hasSuperAdminRole: roles.has("super_admin") };
}

function cleanRoles(input: unknown): Role[] {
  if (!Array.isArray(input) || input.length === 0) throw new HttpError(400, "Choose at least one role.");
  const roles = [...new Set(input.map(String))];
  for (const r of roles) if (!ALL_ROLES.includes(r as Role)) throw new HttpError(400, `Unknown role: ${r}`);
  return roles as Role[];
}

function cleanEmail(input: unknown): string {
  const email = String(input ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "Enter a valid email address.");
  return email;
}

async function audit(userId: string, action: string, recordId: string, data: unknown) {
  await admin.from("audit_log").insert({
    user_id: userId, action, table_name: "accounts", record_id: recordId, new_data: data,
  });
}

async function findAuthUserByEmail(email: string) {
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const hit = data.users.find((u) => (u.email ?? "").toLowerCase() === email);
    if (hit) return hit;
    if (data.users.length < 200) return null;
  }
  return null;
}

async function listUsers() {
  const authUsers: Record<string, { last_sign_in_at: string | null; confirmed: boolean; factors: number }> = {};
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    for (const u of data.users) {
      authUsers[u.id] = {
        last_sign_in_at: u.last_sign_in_at ?? null,
        confirmed: Boolean(u.email_confirmed_at ?? u.confirmed_at),
        factors: (u.factors ?? []).filter((f) => f.status === "verified").length,
      };
    }
    if (data.users.length < 200) break;
  }
  const { data: profiles, error } = await admin.from("profiles")
    .select("id, full_name, email, phone, is_active, created_at, user_roles!user_roles_user_id_fkey(role)")
    .order("full_name");
  if (error) throw error;
  return (profiles ?? []).map((p) => ({
    id: p.id, full_name: p.full_name, email: p.email, phone: p.phone, is_active: p.is_active,
    created_at: p.created_at,
    roles: (p.user_roles ?? []).map((r: { role: Role }) => r.role),
    ...(authUsers[p.id] ?? { last_sign_in_at: null, confirmed: false, factors: 0 }),
  }));
}

async function invite(caller: Awaited<ReturnType<typeof getCaller>>, body: Record<string, unknown>) {
  const email = cleanEmail(body.email);
  const fullName = String(body.full_name ?? "").trim();
  if (fullName.length < 2) throw new HttpError(400, "Enter the person's full name.");
  const roles = cleanRoles(body.roles);
  if (!caller.isSuperAdmin) {
    if (!caller.isHeadTeacher) throw new HttpError(403, "You do not have permission to invite users.");
    const notAllowed = roles.filter((r) => !HEAD_TEACHER_MAY_GRANT.includes(r));
    if (notAllowed.length) throw new HttpError(403, "Only a Super Admin can give that role.");
  }
  const staffId = body.staff_id ? String(body.staff_id) : null;
  const guardianId = body.guardian_id ? String(body.guardian_id) : null;
  if (roles.includes("parent") && !guardianId) {
    throw new HttpError(400, "Parent accounts must be created from the guardian's page.");
  }

  if (await findAuthUserByEmail(email)) {
    throw new HttpError(409, "This email already has a portal account. Change that account's roles instead.");
  }

  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo: PORTAL_URL,
    data: { full_name: fullName },
  });
  if (error || !data.user) throw new HttpError(400, `The invitation could not be sent: ${error?.message ?? "unknown error"}`);
  const uid = data.user.id;

  const rollback = async (msg: string) => {
    await admin.auth.admin.deleteUser(uid);
    throw new HttpError(400, msg);
  };
  const { error: pErr } = await admin.from("profiles").insert({ id: uid, full_name: fullName, email });
  if (pErr) await rollback(`Could not create the profile: ${pErr.message}`);
  const { error: rErr } = await admin.from("user_roles")
    .insert(roles.map((role) => ({ user_id: uid, role, granted_by: caller.id })));
  if (rErr) await rollback(`Could not set roles: ${rErr.message}`);
  if (staffId) {
    const { error } = await admin.from("staff").update({ user_id: uid, email }).eq("id", staffId).is("user_id", null);
    if (error) await rollback(`Could not link the staff record: ${error.message}`);
  }
  if (guardianId) {
    const { error } = await admin.from("guardians").update({ user_id: uid, email }).eq("id", guardianId).is("user_id", null);
    if (error) await rollback(`Could not link the guardian record: ${error.message}`);
  }
  await audit(caller.id, "INVITE", uid, { email, full_name: fullName, roles, staff_id: staffId, guardian_id: guardianId });
  return { user_id: uid, message: `Invitation sent to ${email}.` };
}

async function setRoles(caller: Awaited<ReturnType<typeof getCaller>>, body: Record<string, unknown>) {
  if (!caller.isSuperAdmin) throw new HttpError(403, "Only a Super Admin (with two-step login) can change roles.");
  const userId = String(body.user_id ?? "");
  const roles = cleanRoles(body.roles);
  if (userId === caller.id && !roles.includes("super_admin")) {
    const { count } = await admin.from("user_roles").select("user_id", { count: "exact", head: true }).eq("role", "super_admin");
    if ((count ?? 0) <= 1) throw new HttpError(400, "You are the only Super Admin. Add another Super Admin first.");
  }
  const { data: before } = await admin.from("user_roles").select("role").eq("user_id", userId);
  const { error: dErr } = await admin.from("user_roles").delete().eq("user_id", userId);
  if (dErr) throw dErr;
  const { error } = await admin.from("user_roles")
    .insert(roles.map((role) => ({ user_id: userId, role, granted_by: caller.id })));
  if (error) throw error;
  await audit(caller.id, "ROLES_CHANGED", userId, { before: (before ?? []).map((r) => r.role), after: roles });
  return { message: "Roles updated." };
}

async function setActive(caller: Awaited<ReturnType<typeof getCaller>>, body: Record<string, unknown>) {
  if (!caller.isSuperAdmin) throw new HttpError(403, "Only a Super Admin (with two-step login) can do this.");
  const userId = String(body.user_id ?? "");
  const active = Boolean(body.active);
  if (userId === caller.id && !active) throw new HttpError(400, "You cannot deactivate your own account.");
  const { error } = await admin.from("profiles").update({ is_active: active }).eq("id", userId);
  if (error) throw error;
  // Block or allow sign-in at the login service too.
  await admin.auth.admin.updateUserById(userId, { ban_duration: active ? "none" : "876000h" });
  await audit(caller.id, active ? "ACCOUNT_REACTIVATED" : "ACCOUNT_DEACTIVATED", userId, { active });
  return { message: active ? "Account reactivated." : "Account deactivated. This person can no longer sign in." };
}

async function resend(caller: Awaited<ReturnType<typeof getCaller>>, body: Record<string, unknown>) {
  if (!caller.isSuperAdmin && !caller.isHeadTeacher) throw new HttpError(403, "You do not have permission to do this.");
  const userId = String(body.user_id ?? "");
  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error || !data.user?.email) throw new HttpError(404, "Account not found.");
  if (!caller.isSuperAdmin) {
    const { data: r } = await admin.from("user_roles").select("role").eq("user_id", userId);
    if ((r ?? []).some((x) => !HEAD_TEACHER_MAY_GRANT.includes(x.role as Role))) {
      throw new HttpError(403, "Only a Super Admin can do this for that account.");
    }
  }
  const confirmed = Boolean(data.user.email_confirmed_at ?? data.user.confirmed_at);
  if (!confirmed) {
    const { error: e } = await admin.auth.admin.inviteUserByEmail(data.user.email, { redirectTo: PORTAL_URL });
    if (e) throw new HttpError(400, `Could not resend: ${e.message}`);
    await audit(caller.id, "INVITE_RESENT", userId, { email: data.user.email });
    return { message: `Invitation sent again to ${data.user.email}.` };
  }
  const { error: e } = await admin.auth.resetPasswordForEmail(data.user.email, { redirectTo: PORTAL_URL });
  if (e) throw new HttpError(400, `Could not send the reset email: ${e.message}`);
  await audit(caller.id, "PASSWORD_RESET_SENT", userId, { email: data.user.email });
  return { message: `Password-reset email sent to ${data.user.email}.` };
}

// Removes a person's authenticator (e.g. lost phone). They set it up again at next sign-in.
async function resetMfa(caller: Awaited<ReturnType<typeof getCaller>>, body: Record<string, unknown>) {
  if (!caller.isSuperAdmin) throw new HttpError(403, "Only a Super Admin (with two-step login) can do this.");
  const userId = String(body.user_id ?? "");
  if (userId === caller.id) throw new HttpError(400, "Ask another Super Admin to reset your own two-step login.");
  const { data, error } = await admin.auth.admin.mfa.listFactors({ userId });
  if (error) throw error;
  for (const f of data.factors ?? []) {
    const { error: e } = await admin.auth.admin.mfa.deleteFactor({ id: f.id, userId });
    if (e) throw e;
  }
  await audit(caller.id, "MFA_RESET", userId, { factors_removed: (data.factors ?? []).length });
  return { message: "Two-step login reset. They will set it up again at their next sign-in." };
}

Deno.serve(async (req) => {
  const headers = { ...cors(req.headers.get("Origin")), "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  try {
    if (req.method !== "POST") throw new HttpError(405, "Use POST.");
    const caller = await getCaller(req);
    const body = await req.json().catch(() => ({}));
    let result: unknown;
    switch (body.action) {
      case "list":
        if (!caller.isSuperAdmin && !caller.isHeadTeacher) throw new HttpError(403, "You do not have permission to view accounts.");
        result = { users: await listUsers() };
        break;
      case "invite": result = await invite(caller, body); break;
      case "set_roles": result = await setRoles(caller, body); break;
      case "set_active": result = await setActive(caller, body); break;
      case "resend": result = await resend(caller, body); break;
      case "reset_mfa": result = await resetMfa(caller, body); break;
      default: throw new HttpError(400, "Unknown action.");
    }
    return new Response(JSON.stringify(result), { status: 200, headers });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    const message = e instanceof HttpError ? e.message : "Something went wrong on the server. Please try again.";
    if (!(e instanceof HttpError)) console.error(e);
    return new Response(JSON.stringify({ error: message }), { status, headers });
  }
});
