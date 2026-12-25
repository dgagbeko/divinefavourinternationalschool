// Divine Favour School Portal: app shell, sign-in state, menu and page routing.
import { render } from "preact";
import { useState, useEffect, useCallback } from "preact/hooks";
import { html, sb, configured, abilities, MFA_ROLES, ROLE_LABELS, bus, store, go, friendlyError } from "./lib.js";
import { Loading, Modal } from "./ui.js";
import { Login, ForgotPassword, SetPassword, MfaEnroll, MfaVerify, NotConfigured } from "./screens/auth.js";
import { Dashboard } from "./screens/dashboard.js";
import { StudentsList, StudentDetail, StudentForm } from "./screens/students.js";
import { GuardiansList, GuardianDetail } from "./screens/guardians.js";
import { StaffList, StaffDetail } from "./screens/staff.js";
import { Academics } from "./screens/academics.js";
import { SettingsScreen } from "./screens/settings.js";
import { UsersScreen } from "./screens/users.js";
import { ImportScreen } from "./screens/importcsv.js";
import { AuditScreen } from "./screens/audit.js";
import { AccountScreen } from "./screens/account.js";

// Read what the email link put in the address bar BEFORE anything else touches it.
const bootHash = location.hash;
const linkType = (bootHash.match(/[#&]type=([a-z_]+)/) || [])[1] || null;           // invite | recovery | signup
const linkError = (bootHash.match(/error_description=([^&]+)/) || [])[1] || null;

function currentPath() {
  const h = location.hash.replace(/^#\/?/, "");
  if (h.includes("access_token=") || h.includes("error=")) return "";
  return h.split("?")[0];
}

const NAV = [
  { path: "dashboard", label: "Home", ico: "🏠", show: () => true },
  { path: "students", label: "Students", ico: "🎒", show: (a) => a.staff },
  { path: "guardians", label: "Parents & guardians", ico: "👪", show: (a) => a.manage || a.accountant },
  { path: "staff", label: "Staff", ico: "🧑‍🏫", show: (a) => a.manage },
  { path: "academics", label: "Classes & terms", ico: "🗓️", show: (a) => a.manage },
  { path: "import", label: "Import students", ico: "📥", show: (a) => a.manage },
  { path: "users", label: "Portal accounts", ico: "🔑", show: (a) => a.superAdmin || a.headTeacher },
  { path: "audit", label: "Audit log", ico: "📜", show: (a) => a.manage },
  { path: "settings", label: "School settings", ico: "⚙️", show: (a) => a.superAdmin },
  { path: "account", label: "My account", ico: "👤", show: () => true },
];

function Router({ path, me }) {
  const [a, b] = path.split("/");
  const p = { me };
  switch (a) {
    case "": case "dashboard": return html`<${Dashboard} ...${p} />`;
    case "students":
      if (b === "new") return html`<${StudentForm} ...${p} />`;
      if (b) return html`<${StudentDetail} ...${p} id=${b} />`;
      return html`<${StudentsList} ...${p} />`;
    case "guardians": return b ? html`<${GuardianDetail} ...${p} id=${b} />` : html`<${GuardiansList} ...${p} />`;
    case "staff": return b ? html`<${StaffDetail} ...${p} id=${b} />` : html`<${StaffList} ...${p} />`;
    case "academics": return html`<${Academics} ...${p} />`;
    case "import": return html`<${ImportScreen} ...${p} />`;
    case "users": return html`<${UsersScreen} ...${p} />`;
    case "audit": return html`<${AuditScreen} ...${p} />`;
    case "settings": return html`<${SettingsScreen} ...${p} />`;
    case "account": return html`<${AccountScreen} ...${p} />`;
    default: return html`<div class="card"><h2>Page not found</h2><p><a href="#/dashboard">Go to the home page</a></p></div>`;
  }
}

function Nav({ me, path, onPick }) {
  const top = path.split("/")[0] || "dashboard";
  return NAV.filter((n) => n.show(me.can)).map((n) => html`
    <a href=${"#/" + n.path} aria-current=${top === n.path ? "page" : undefined} onClick=${onPick}>
      <span class="nav-ico" aria-hidden="true">${n.ico}</span>${n.label}</a>`);
}

function Shell({ me, onSignOut }) {
  const [path, setPath] = useState(currentPath());
  const [drawer, setDrawer] = useState(false);
  useEffect(() => {
    const on = () => { setPath(currentPath()); setDrawer(false); window.scrollTo(0, 0); };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  return html`
    <header class="topbar">
      <button class="icon-btn menu-btn" aria-label="Open menu" onClick=${() => setDrawer(true)}>☰</button>
      <a class="brand" href="#/dashboard"><img src="../assets/img/crest.png" alt="" />
        <span>${me.settings?.short_name || "Divine Favour"}<small>School portal</small></span></a>
      <span class="spacer"></span>
      <button class="btn btn-sm btn-line" onClick=${onSignOut}>Sign out</button>
    </header>
    ${drawer && html`<div class="drawer-backdrop" onClick=${() => setDrawer(false)}></div>
      <nav class="drawer" aria-label="Main menu">
        <div class="drawer-head"><strong>${me.profile?.full_name}</strong>
          <button class="icon-btn" aria-label="Close menu" onClick=${() => setDrawer(false)}>✕</button></div>
        <p class="small muted" style="margin:0 8px 8px">${[...me.can.roles].map((r) => ROLE_LABELS[r]).join(", ")}</p>
        <${Nav} me=${me} path=${path} onPick=${() => setDrawer(false)} />
      </nav>`}
    <div class="shell">
      <nav class="sidenav" aria-label="Main menu"><${Nav} me=${me} path=${path} /></nav>
      <main class="main" id="main"><${Router} path=${path} me=${me} key=${path} /></main>
    </div>`;
}

// Toasts and confirmation dialogs, triggered from anywhere with toast() / confirmAction().
function Overlays() {
  const [t, setT] = useState(null);
  const [c, setC] = useState(null);
  useEffect(() => {
    let timer;
    const onToast = (e) => { setT(e.detail); clearTimeout(timer); timer = setTimeout(() => setT(null), e.detail.kind === "error" ? 6000 : 3500); };
    const onConfirm = (e) => setC(e.detail);
    bus.addEventListener("toast", onToast); bus.addEventListener("confirm", onConfirm);
    return () => { bus.removeEventListener("toast", onToast); bus.removeEventListener("confirm", onConfirm); };
  }, []);
  const answer = (v) => { c.resolve(v); setC(null); };
  return html`
    ${t && html`<div class="toast ${t.kind}" role="status" aria-live="polite">${t.message}</div>`}
    ${c && html`<${Modal} title=${c.title || "Are you sure?"} onClose=${() => answer(false)}>
      <p>${c.message}</p>
      <div class="actions">
        <button class="btn ${c.danger ? "btn-danger" : "btn-primary"}" onClick=${() => answer(true)}>${c.confirmLabel || "Yes, continue"}</button>
        <button class="btn btn-line" onClick=${() => answer(false)}>Cancel</button>
      </div>
    </${Modal}>`}`;
}

function OfflineBar() {
  const [off, setOff] = useState(!navigator.onLine);
  useEffect(() => {
    const a = () => setOff(false), b = () => setOff(true);
    addEventListener("online", a); addEventListener("offline", b);
    return () => { removeEventListener("online", a); removeEventListener("offline", b); };
  }, []);
  return off ? html`<div class="offline-bar" role="status">You are offline. Changes can't be saved until the connection returns.</div>` : null;
}

// Signs the user out after a period without activity (set in School settings).
function useIdleLogout(minutes, active, onIdle) {
  useEffect(() => {
    if (!active) return;
    const limit = (minutes || 30) * 60 * 1000;
    const touch = () => store.set("df_last_activity", String(Date.now()));
    touch();
    const evs = ["pointerdown", "keydown", "scroll", "touchstart"];
    evs.forEach((e) => addEventListener(e, touch, { passive: true }));
    const check = () => {
      const last = Number(store.get("df_last_activity") || Date.now());
      if (Date.now() - last > limit) onIdle();
    };
    const iv = setInterval(check, 20000);
    document.addEventListener("visibilitychange", check);
    return () => { evs.forEach((e) => removeEventListener(e, touch)); clearInterval(iv); document.removeEventListener("visibilitychange", check); };
  }, [minutes, active]);
}

function App() {
  const [state, setState] = useState({ phase: "loading" });
  const [notice, setNotice] = useState(linkError ? decodeURIComponent(linkError.replace(/\+/g, " ")) +
    ". The link may have expired: ask the school to send a new one." : null);
  const [authView, setAuthView] = useState(currentPath() === "forgot" ? "forgot" : "login");

  const loadMe = useCallback(async (session) => {
    if (!session) { setState({ phase: "signedOut" }); return; }
    try {
      const [{ data: roleRows, error: rErr }, { data: profile }, { data: settings }, { data: aal }] = await Promise.all([
        sb.rpc("my_roles"),
        sb.from("profiles").select("id, full_name, email, phone").eq("id", session.user.id).maybeSingle(),
        sb.from("school_settings").select("*").eq("id", 1).maybeSingle(),
        sb.auth.mfa.getAuthenticatorAssuranceLevel(),
      ]);
      if (rErr) throw rErr;
      const roles = (roleRows || []).map((r) => (typeof r === "string" ? r : r.my_roles));
      const needsMfa = roles.some((r) => MFA_ROLES.includes(r));
      let phase = "ready";
      if (sessionStorage.getItem("df_set_password") === "1") phase = "setPassword";
      else if (roles.length === 0) phase = "noRole";
      else if (needsMfa && aal?.currentLevel !== "aal2") phase = aal?.nextLevel === "aal2" ? "mfaVerify" : "mfaEnroll";
      setState({
        phase,
        me: { session, user: session.user, profile, settings, roles, aal: aal?.currentLevel, can: abilities(roles, aal?.currentLevel) },
      });
    } catch (e) {
      setState({ phase: "error", error: friendlyError(e) });
    }
  }, []);

  useEffect(() => {
    if (!configured) { setState({ phase: "notConfigured" }); return; }
    (async () => {
      const { data } = await sb.auth.getSession();
      if (data.session && (linkType === "invite" || linkType === "recovery")) {
        try { sessionStorage.setItem("df_set_password", "1"); } catch (_) { /* ignore */ }
      }
      if (bootHash.includes("access_token=") || bootHash.includes("error=")) history.replaceState(null, "", location.pathname + "#/dashboard");
      await loadMe(data.session);
    })();
    const { data: sub } = sb.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") setState({ phase: "signedOut" });
      else if (event === "SIGNED_IN" || event === "MFA_CHALLENGE_VERIFIED" || event === "USER_UPDATED") loadMe(session);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const signOut = useCallback(async (reason) => {
    await sb.auth.signOut().catch(() => {});
    store.del("df_last_activity");
    try { sessionStorage.removeItem("df_set_password"); } catch (_) { /* ignore */ }
    if (typeof reason === "string") setNotice(reason);
    setAuthView("login");
    setState({ phase: "signedOut" });
    history.replaceState(null, "", location.pathname + "#/");
  }, []);

  const minutes = state.me?.settings?.session_timeout_minutes || 30;
  useIdleLogout(minutes, state.phase === "ready", () =>
    signOut(`For safety you were signed out after ${minutes} minutes without activity. Please sign in again.`));

  const refresh = async () => { const { data } = await sb.auth.getSession(); await loadMe(data.session); };

  let body;
  switch (state.phase) {
    case "loading": body = html`<div class="boot"><img src="../assets/img/crest.png" alt="" width="72" height="74" /><${Loading} text="Loading the portal…" /></div>`; break;
    case "notConfigured": body = html`<${NotConfigured} />`; break;
    case "signedOut":
      body = authView === "forgot"
        ? html`<${ForgotPassword} onBack=${() => setAuthView("login")} />`
        : html`<${Login} notice=${notice} onForgot=${() => { setNotice(null); setAuthView("forgot"); }} />`;
      break;
    case "setPassword": body = html`<${SetPassword} me=${state.me} onDone=${() => { try { sessionStorage.removeItem("df_set_password"); } catch (_) {} refresh(); }} />`; break;
    case "mfaEnroll": body = html`<${MfaEnroll} me=${state.me} required onDone=${refresh} onSignOut=${signOut} />`; break;
    case "mfaVerify": body = html`<${MfaVerify} me=${state.me} onDone=${refresh} onSignOut=${signOut} />`; break;
    case "noRole": body = html`<div class="auth-wrap"><div class="auth-card"><h1>No access yet</h1>
      <p class="sub">Your account has been created but no role has been given to it. Please contact the school office.</p>
      <button class="btn btn-line btn-block" onClick=${signOut}>Sign out</button></div></div>`; break;
    case "error": body = html`<div class="auth-wrap"><div class="auth-card"><h1>Could not load the portal</h1>
      <div class="alert error">${state.error}</div>
      <div class="actions"><button class="btn btn-primary" onClick=${refresh}>Try again</button>
      <button class="btn btn-line" onClick=${signOut}>Sign out</button></div></div></div>`; break;
    default: body = html`<${Shell} me=${{ ...state.me, refresh }} onSignOut=${() => signOut()} />`;
  }
  return html`<${OfflineBar} />${body}<${Overlays} />`;
}

// Refuse to run inside another site's frame (protects against click-jacking; GitHub Pages can't send that header).
if (window.top !== window.self) {
  document.getElementById("app").innerHTML = '<div class="boot"><p>For your safety, open the portal directly at <a href="' + location.href + '" target="_top">this address</a>.</p></div>';
} else {
  render(html`<${App} />`, document.getElementById("app"));
}

if ("serviceWorker" in navigator && location.protocol === "https:") {
  addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}
