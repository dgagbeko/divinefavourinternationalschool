// Shared helpers for the portal.
import { h } from "preact";
import htm from "htm";

export const html = htm.bind(h);
export const CFG = window.PORTAL_CONFIG || {};
export const configured = CFG.SUPABASE_URL && !CFG.SUPABASE_URL.includes("YOUR-PROJECT") && CFG.SUPABASE_ANON_KEY && !CFG.SUPABASE_ANON_KEY.includes("YOUR-");

export const sb = configured
  ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
      auth: { flowType: "implicit", detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
    })
  : null;

// ---------- Roles ----------
export const ROLE_LABELS = {
  super_admin: "Super Admin", head_teacher: "Head Teacher", accountant: "Accountant", teacher: "Teacher", parent: "Parent / Guardian",
};
export const MFA_ROLES = ["super_admin", "accountant"];

// Turns the list of roles + two-step status into simple yes/no checks for the screens.
export function abilities(roles, aal) {
  const r = new Set(roles);
  const aalOk = aal === "aal2";
  const sa = r.has("super_admin") && aalOk;
  const ht = r.has("head_teacher");
  const acc = r.has("accountant") && aalOk;
  return {
    roles: r, superAdmin: sa, headTeacher: ht, accountant: acc,
    teacher: r.has("teacher"), parent: r.has("parent"),
    manage: sa || ht,                          // students, staff, classes, imports
    staff: sa || ht || acc || r.has("teacher"),
  };
}

// ---------- Dates (always shown as DD/MM/YYYY) ----------
const pad = (n) => String(n).padStart(2, "0");
export function fmtDate(v) {
  if (!v) return "";
  const s = String(v);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m && s.length <= 10) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(s);
  if (isNaN(d)) return s;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}
export function fmtDateTime(v) {
  if (!v) return "";
  const d = new Date(v);
  return `${fmtDate(v)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
// Accepts DD/MM/YYYY, D/M/YYYY, YYYY-MM-DD. Returns YYYY-MM-DD or null.
export function parseDate(s) {
  if (!s) return null;
  s = String(s).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let y, mo, d;
  if (m) [, y, mo, d] = m.map(Number);
  else if ((m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/))) [, d, mo, y] = m.map(Number);
  else return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}
export function age(dob) {
  if (!dob) return "";
  const b = new Date(dob), n = new Date();
  let years = n.getFullYear() - b.getFullYear();
  let months = n.getMonth() - b.getMonth();
  if (n.getDate() < b.getDate()) months--;
  if (months < 0) { years--; months += 12; }
  return years < 3 ? `${years} yr ${months} mo` : `${years} years`;
}
export const todayISO = () => new Date().toISOString().slice(0, 10);

// ---------- Names ----------
export const studentName = (s) => [s.first_name, s.middle_name, s.last_name].filter(Boolean).join(" ");
export const initials = (name) => (name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
export const telHref = (p) => "tel:" + String(p || "").replace(/[^\d+]/g, "");
export function waHref(phone, text = "") {
  let d = String(phone || "").replace(/\D/g, "");
  if (d.startsWith("0")) d = "233" + d.slice(1);         // Ghana local to international
  return `https://wa.me/${d}${text ? "?text=" + encodeURIComponent(text) : ""}`;
}

// ---------- Errors in plain English ----------
export function friendlyError(e) {
  if (!e) return "Something went wrong. Please try again.";
  const msg = String(e.message || e.error_description || e.error || e);
  if (!navigator.onLine || /Failed to fetch|NetworkError|Load failed/i.test(msg)) {
    return "No internet connection. Check your data or Wi-Fi, then try again. Nothing has been saved yet.";
  }
  if (/row-level security|permission denied|not allowed/i.test(msg)) return "You don't have permission to do that.";
  if (/JWT expired|invalid JWT|refresh token/i.test(msg)) return "Your session has expired. Please sign in again.";
  if (/duplicate key|already exists|unique constraint/i.test(msg)) {
    if (/admission_number/.test(msg)) return "That admission number is already used by another pupil.";
    if (/email/.test(msg)) return "That email address is already in use.";
    return "That record already exists.";
  }
  if (/violates foreign key/i.test(msg)) return "This record is linked to other records, so it can't be removed. Mark it inactive instead.";
  if (/Invalid login credentials/i.test(msg)) return "That email and password don't match. Check them and try again.";
  if (/Email not confirmed/i.test(msg)) return "Please accept the invitation email first.";
  if (/rate limit|too many/i.test(msg)) return "Too many attempts. Please wait a few minutes and try again.";
  if (/Password should be|weak password/i.test(msg)) return "That password is too weak. Use at least 10 characters with letters and numbers.";
  if (/invalid input syntax for type date|date\/time field value out of range/i.test(msg)) return "One of the dates is not valid. Use DD/MM/YYYY.";
  return msg;
}

// Unwraps a Supabase response: returns data, or throws a friendly error.
export async function q(promise) {
  const { data, error } = await promise;
  if (error) throw new Error(friendlyError(error));
  return data;
}

// Calls the admin-users server function.
export async function adminCall(action, payload = {}) {
  const { data, error } = await sb.functions.invoke("admin-users", { body: { action, ...payload } });
  if (error) {
    let msg = error.message;
    try { const body = await error.context.json(); if (body?.error) msg = body.error; } catch (_) { /* keep msg */ }
    throw new Error(friendlyError(msg));
  }
  return data;
}

// ---------- Passwords ----------
export function passwordProblem(pw, email = "") {
  if (!pw || pw.length < 10) return "Use at least 10 characters.";
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "Use both letters and numbers.";
  const lower = pw.toLowerCase();
  const common = ["password", "123456", "qwerty", "divine", "favour", "school", "jasikan", "ghana"];
  if (common.some((w) => lower.includes(w))) return "Avoid common words like 'password', the school's name or the town.";
  if (email && lower.includes(email.split("@")[0].toLowerCase())) return "Don't use your email name in the password.";
  return null;
}

// ---------- Files ----------
export async function signedUrl(bucket, path, seconds = 300) {
  if (!path) return null;
  const { data, error } = await sb.storage.from(bucket).createSignedUrl(path, seconds);
  return error ? null : data.signedUrl;
}
// Shrinks a photo on the phone before upload, to save data. Returns a JPEG Blob.
export function shrinkImage(file, maxSide = 640, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not read that picture."))), "image/jpeg", quality);
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => reject(new Error("That file is not a picture we can read. Use a JPG or PNG."));
    img.src = URL.createObjectURL(file);
  });
}
export const safeFileName = (n) => String(n).toLowerCase().replace(/[^a-z0-9.\-]+/g, "-").replace(/-+/g, "-").slice(-80);

// ---------- Tiny global events (toast, confirm) ----------
export const bus = new EventTarget();
export const toast = (message, kind = "ok") => bus.dispatchEvent(new CustomEvent("toast", { detail: { message, kind } }));
export const confirmAction = (opts) => new Promise((resolve) =>
  bus.dispatchEvent(new CustomEvent("confirm", { detail: { ...opts, resolve } })));

// ---------- Navigation ----------
export const go = (path) => { location.hash = "#" + path; };

// ---------- Local storage (never required; may be blocked) ----------
export const store = {
  get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* ignore */ } },
  del(k) { try { localStorage.removeItem(k); } catch (_) { /* ignore */ } },
};

// ---------- CSV download ----------
export function downloadCsv(filename, rows) {
  const esc = (v) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const text = rows.map((r) => r.map(esc).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + text], { type: "text/csv;charset=utf-8" }));
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
