// Sign-in, password and two-step login screens.
import { useState, useEffect } from "preact/hooks";
import { html, sb, CFG, friendlyError, passwordProblem, ROLE_LABELS } from "../lib.js";
import { Field, ErrorBox, Loading } from "../ui.js";

function AuthCard({ title, sub, children }) {
  return html`<div class="auth-wrap"><div class="auth-card">
    <img class="crest" src="../assets/img/crest.png" alt="Divine Favour International School crest" />
    <h1>${title}</h1>${sub && html`<p class="sub">${sub}</p>`}
    ${children}
  </div></div>`;
}

export function NotConfigured() {
  return html`<${AuthCard} title="Portal not set up yet" sub="The portal is not yet connected to its database.">
    <div class="alert info">Fill in <strong>portal/config.js</strong> with the Supabase project URL and public (anon) key.
      The setup guide in the repository explains each step.</div>
    <p class="auth-foot"><a href="../index.html">Back to the school website</a></p>
  </${AuthCard}>`;
}

export function Login({ notice, onForgot }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    if (!email || !password) { setErr("Enter your email and password."); return; }
    setBusy(true); setErr(null);
    const { error } = await sb.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    setBusy(false);
    if (error) setErr(friendlyError(error));
  };
  return html`<${AuthCard} title="School portal" sub="Sign in with the email address the school invited.">
    ${notice && html`<div class="alert warn" role="status">${notice}</div>`}
    <${ErrorBox} error=${err} />
    <form onSubmit=${submit} novalidate class="form-grid">
      <${Field} label="Email address" type="email" value=${email} onInput=${setEmail} autocomplete="username" inputmode="email" required />
      <${Field} label="Password" type="password" value=${password} onInput=${setPassword} autocomplete="current-password" required />
      <button class="btn btn-primary btn-block" type="submit" disabled=${busy}>${busy ? "Signing in…" : "Sign in"}</button>
    </form>
    <p class="auth-foot"><button class="btn btn-quiet" onClick=${onForgot}>Forgot your password?</button></p>
    <p class="auth-foot small muted">There is no public sign-up. Accounts are created by the school.<br />
      <a href="../index.html">Back to the school website</a></p>
  </${AuthCard}>`;
}

export function ForgotPassword({ onBack }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setErr("Enter a valid email address."); return; }
    setBusy(true); setErr(null);
    const { error } = await sb.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: CFG.PORTAL_URL });
    setBusy(false);
    if (error) setErr(friendlyError(error)); else setDone(true);
  };
  return html`<${AuthCard} title="Reset your password" sub="We'll email you a link to choose a new password.">
    ${done ? html`<div class="alert ok">If that address has a portal account, a reset link is on its way. Check your inbox and spam folder. The link works once and expires after 1 hour.</div>`
      : html`<${ErrorBox} error=${err} />
      <form onSubmit=${submit} novalidate class="form-grid">
        <${Field} label="Email address" type="email" value=${email} onInput=${setEmail} autocomplete="username" required />
        <button class="btn btn-primary btn-block" type="submit" disabled=${busy}>${busy ? "Sending…" : "Send reset link"}</button>
      </form>`}
    <p class="auth-foot"><button class="btn btn-quiet" onClick=${onBack}>Back to sign in</button></p>
  </${AuthCard}>`;
}

export function SetPassword({ me, onDone }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    const problem = passwordProblem(pw, me.user.email);
    if (problem) { setErr(problem); return; }
    if (pw !== pw2) { setErr("The two passwords don't match."); return; }
    setBusy(true); setErr(null);
    const { error } = await sb.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) setErr(friendlyError(error)); else onDone();
  };
  return html`<${AuthCard} title="Choose your password" sub=${`Welcome${me.profile?.full_name ? ", " + me.profile.full_name : ""}. Choose a password you haven't used anywhere else.`}>
    <${ErrorBox} error=${err} />
    <form onSubmit=${submit} novalidate class="form-grid">
      <${Field} label="New password" type="password" value=${pw} onInput=${setPw} autocomplete="new-password"
        hint="At least 10 characters, with letters and numbers." required />
      <${Field} label="Type it again" type="password" value=${pw2} onInput=${setPw2} autocomplete="new-password" required />
      <button class="btn btn-primary btn-block" type="submit" disabled=${busy}>${busy ? "Saving…" : "Save password"}</button>
    </form>
  </${AuthCard}>`;
}

// The library pastes raw SVG into a data: address; escape it so characters like # can't break the image.
function qrSrc(qr) {
  const svg = String(qr || "").replace(/^data:image\/svg\+xml;utf-8,/, "");
  return svg.startsWith("data:") ? svg : "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

const roleNames = (me) => me.roles.filter((r) => ["super_admin", "accountant"].includes(r)).map((r) => ROLE_LABELS[r]).join(" and ");

// Two-step login set-up with an authenticator app (Google Authenticator, Microsoft Authenticator, Authy).
export function MfaEnroll({ me, required, onDone, onSignOut }) {
  const [factor, setFactor] = useState(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  useEffect(() => {
    (async () => {
      // Remove any half-finished set-up from an earlier attempt, then start fresh.
      const { data: list } = await sb.auth.mfa.listFactors();
      for (const f of (list?.all || []).filter((f) => f.status === "unverified")) await sb.auth.mfa.unenroll({ factorId: f.id });
      const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "Authenticator " + new Date().toISOString().slice(0, 10) });
      if (error) setErr(friendlyError(error)); else setFactor(data);
    })();
  }, []);
  const submit = async (e) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) { setErr("Enter the 6-digit code from the app."); return; }
    setBusy(true); setErr(null);
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    setBusy(false);
    if (error) setErr("That code didn't work. Check the time on your phone is correct and try the newest code."); else onDone();
  };
  return html`<${AuthCard} title="Set up two-step login" sub=${required ? `${roleNames(me)} accounts need a second step to sign in. This protects pupils' records and school money.` : "Add a second step to your sign-in."}>
    <${ErrorBox} error=${err} />
    ${!factor ? html`<${Loading} />` : html`
      <ol class="small" style="padding-left:20px">
        <li>Install <strong>Google Authenticator</strong> or <strong>Microsoft Authenticator</strong> from the Play Store.</li>
        <li>In the app, tap <strong>+</strong> and scan this code.</li>
        <li>Type the 6-digit code the app shows.</li>
      </ol>
      <img class="qr" src=${qrSrc(factor.totp.qr_code)} alt="QR code for the authenticator app" />
      <p class="small muted">Can't scan? Enter this key in the app instead:</p>
      <p class="secret">${factor.totp.secret}</p>
      <form onSubmit=${submit} novalidate class="form-grid">
        <${Field} label="6-digit code" value=${code} onInput=${(v) => setCode(v.replace(/\D/g, "").slice(0, 6))}
          inputmode="numeric" autocomplete="one-time-code" class="code-input" required />
        <button class="btn btn-primary btn-block" type="submit" disabled=${busy}>${busy ? "Checking…" : "Turn on two-step login"}</button>
      </form>`}
    ${onSignOut && html`<p class="auth-foot"><button class="btn btn-quiet" onClick=${onSignOut}>Sign out</button></p>`}
  </${AuthCard}>`;
}

export function MfaVerify({ me, onDone, onSignOut }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code)) { setErr("Enter the 6-digit code from your authenticator app."); return; }
    setBusy(true); setErr(null);
    const { data: list, error: lErr } = await sb.auth.mfa.listFactors();
    const factor = (list?.totp || []).find((f) => f.status === "verified");
    if (lErr || !factor) { setBusy(false); setErr("No authenticator is set up on this account. Contact a Super Admin."); return; }
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    setBusy(false);
    if (error) setErr("That code didn't work. Use the newest code in the app and check your phone's time is set automatically.");
    else onDone();
  };
  return html`<${AuthCard} title="Enter your code" sub="Open your authenticator app and type the 6-digit code for the Divine Favour portal.">
    <${ErrorBox} error=${err} />
    <form onSubmit=${submit} novalidate class="form-grid">
      <${Field} label="6-digit code" value=${code} onInput=${(v) => setCode(v.replace(/\D/g, "").slice(0, 6))}
        inputmode="numeric" autocomplete="one-time-code" class="code-input" autofocus required />
      <button class="btn btn-primary btn-block" type="submit" disabled=${busy}>${busy ? "Checking…" : "Continue"}</button>
    </form>
    <p class="auth-foot small muted">Lost your phone? Another Super Admin can reset your two-step login.</p>
    <p class="auth-foot"><button class="btn btn-quiet" onClick=${onSignOut}>Sign out</button></p>
  </${AuthCard}>`;
}
