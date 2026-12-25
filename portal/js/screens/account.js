// My account: name, phone, password and two-step login.
import { useState } from "preact/hooks";
import { html, sb, q, toast, friendlyError, passwordProblem, ROLE_LABELS, MFA_ROLES, fmtDate } from "../lib.js";
import { useLoad, PageHead, Field, ErrorBox, Badge, Loading } from "../ui.js";
import { MfaEnroll } from "./auth.js";

export function AccountScreen({ me }) {
  const [name, setName] = useState(me.profile?.full_name || "");
  const [phone, setPhone] = useState(me.profile?.phone || "");
  const [pw, setPw] = useState(""); const [pw2, setPw2] = useState("");
  const [err, setErr] = useState(null); const [pwErr, setPwErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const factors = useLoad(() => sb.auth.mfa.listFactors().then(({ data, error }) => { if (error) throw error; return (data?.totp || []).filter((f) => f.status === "verified"); }));
  const mfaRequired = me.roles.some((r) => MFA_ROLES.includes(r));

  const saveProfile = async (e) => {
    e.preventDefault(); setErr(null);
    if (name.trim().length < 2) { setErr("Enter your full name."); return; }
    setBusy(true);
    try { await q(sb.from("profiles").update({ full_name: name.trim(), phone: phone.trim() || null }).eq("id", me.user.id)); toast("Saved."); me.refresh(); }
    catch (ex) { setErr(friendlyError(ex)); }
    setBusy(false);
  };
  const savePassword = async (e) => {
    e.preventDefault(); setPwErr(null);
    const p = passwordProblem(pw, me.user.email); if (p) { setPwErr(p); return; }
    if (pw !== pw2) { setPwErr("The two passwords don't match."); return; }
    setBusy(true);
    const { error } = await sb.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) setPwErr(friendlyError(error)); else { setPw(""); setPw2(""); toast("Password changed."); }
  };
  const removeFactor = async (f) => {
    if (mfaRequired) { toast("Your role requires two-step login, so it can't be turned off.", "error"); return; }
    const { error } = await sb.auth.mfa.unenroll({ factorId: f.id });
    if (error) toast(friendlyError(error), "error"); else { toast("Two-step login turned off."); factors.reload(); }
  };

  if (enrolling) return html`<${MfaEnroll} me=${me} onDone=${() => { setEnrolling(false); factors.reload(); me.refresh(); }} onSignOut=${null} />`;

  return html`
    <${PageHead} title="My account" />
    <div class="card"><h2>Your details</h2>
      <p class="small muted">${me.user.email} · ${me.roles.map((r) => html`<${Badge} kind="blue">${ROLE_LABELS[r]}</${Badge}> `)}</p>
      <form onSubmit=${saveProfile} novalidate class="form-grid"><${ErrorBox} error=${err} />
        <${Field} label="Full name" value=${name} onInput=${setName} required />
        <${Field} label="Phone" type="tel" value=${phone} onInput=${setPhone} inputmode="tel" />
        <div><button class="btn btn-primary" type="submit" disabled=${busy}>Save</button></div></form>
      <p class="small muted">To change your sign-in email, ask a Super Admin.</p></div>
    <div class="card"><h2>Change password</h2>
      <form onSubmit=${savePassword} novalidate class="form-grid"><${ErrorBox} error=${pwErr} />
        <${Field} label="New password" type="password" value=${pw} onInput=${setPw} autocomplete="new-password" hint="At least 10 characters, with letters and numbers." />
        <${Field} label="Type it again" type="password" value=${pw2} onInput=${setPw2} autocomplete="new-password" />
        <div><button class="btn btn-primary" type="submit" disabled=${busy}>Change password</button></div></form></div>
    <div class="card"><h2>Two-step login</h2>
      ${factors.loading ? html`<${Loading} />` : (factors.data || []).length > 0
        ? html`<p><${Badge} kind="green">On</${Badge}> You enter a code from your authenticator app when you sign in.</p>
            ${(factors.data || []).map((f) => html`<p class="small muted">${f.friendly_name || "Authenticator"} · added ${fmtDate(f.created_at)}
              ${!mfaRequired && html` <button class="btn btn-sm btn-quiet" onClick=${() => removeFactor(f)}>Turn off</button>`}</p>`)}`
        : html`<p>Off. Two-step login keeps your account safe even if someone learns your password.</p>
            <button class="btn btn-line" onClick=${() => setEnrolling(true)}>Turn on two-step login</button>`}
      ${mfaRequired && html`<p class="small muted">Required for ${me.roles.filter((r) => MFA_ROLES.includes(r)).map((r) => ROLE_LABELS[r]).join(" and ")} accounts.</p>`}
    </div>`;
}
