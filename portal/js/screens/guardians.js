// Parents and guardians.
import { useState, useMemo } from "preact/hooks";
import { html, sb, q, toast, confirmAction, adminCall, studentName, telHref, waHref, fmtDate } from "../lib.js";
import { useLoad, Loading, ErrorBox, Empty, PageHead, Field, FormModal, Facts, Badge, Avatar } from "../ui.js";

export function GuardiansList({ me }) {
  const [search, setSearch] = useState("");
  const { data, error, loading, reload } = useLoad(() => q(sb.from("guardians")
    .select("id, full_name, phone, email, user_id, student_guardians(student_id)").order("full_name").limit(5000)));
  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (data || []).filter((g) => !s || g.full_name.toLowerCase().includes(s) || (g.phone || "").replace(/\s/g, "").includes(s.replace(/\s/g, "")) || (g.email || "").includes(s));
  }, [data, search]);
  return html`
    <${PageHead} title="Parents & guardians" />
    <p class="muted small" style="margin-top:-8px">To add a guardian, open the pupil's record and use <strong>Family › Link guardian</strong>.</p>
    <div class="toolbar"><input type="search" placeholder="Search by name, phone or email" aria-label="Search guardians" value=${search} onInput=${(e) => setSearch(e.target.value)} /></div>
    <${ErrorBox} error=${error} onRetry=${reload} />
    ${loading ? html`<${Loading} />` : html`<div class="card" style="padding:4px 12px">
      ${rows.length === 0 ? html`<${Empty}>No guardians found.</${Empty}>` : html`<ul class="list">${rows.map((g) => html`<li>
        <a class="row-link" href=${"#/guardians/" + g.id}>
          <span class="avatar">${g.full_name[0]}</span>
          <span class="grow"><span class="title">${g.full_name}</span>
            <span class="sub">${g.phone || "No phone"} · ${(g.student_guardians || []).length} child${(g.student_guardians || []).length === 1 ? "" : "ren"}</span></span>
          ${g.user_id && html`<${Badge} kind="green">Portal</${Badge}>`}<span class="chev">›</span></a></li>`)}</ul>`}
    </div>`}`;
}

function EditGuardianModal({ g, onClose, onSaved }) {
  const [v, set] = useState({ full_name: g.full_name || "", phone: g.phone || "", alt_phone: g.alt_phone || "", email: g.email || "", occupation: g.occupation || "", address: g.address || "" });
  const f = (k) => (x) => set({ ...v, [k]: x });
  return html`<${FormModal} title="Edit guardian" onClose=${onClose} onSubmit=${async () => {
      if (!v.full_name.trim()) throw new Error("Enter the full name.");
      if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) throw new Error("That email address doesn't look right.");
      if (g.user_id && v.email.trim().toLowerCase() !== (g.email || "")) throw new Error("This guardian already has a portal account; their sign-in email can't be changed here. Contact a Super Admin.");
      const t = (s) => s.trim() || null;
      await q(sb.from("guardians").update({ full_name: v.full_name.trim(), phone: t(v.phone), alt_phone: t(v.alt_phone),
        email: t(v.email.toLowerCase()), occupation: t(v.occupation), address: t(v.address) }).eq("id", g.id));
      toast("Guardian saved."); onSaved();
    }}>
    <${Field} label="Full name" value=${v.full_name} onInput=${f("full_name")} required />
    <${Field} label="Phone" type="tel" value=${v.phone} onInput=${f("phone")} inputmode="tel" />
    <${Field} label="Other phone" type="tel" value=${v.alt_phone} onInput=${f("alt_phone")} inputmode="tel" />
    <${Field} label="Email" type="email" value=${v.email} onInput=${f("email")} hint="Needed for the parent portal." />
    <${Field} label="Occupation" value=${v.occupation} onInput=${f("occupation")} />
    <${Field} label="Address" type="textarea" rows="2" value=${v.address} onInput=${f("address")} />
  </${FormModal}>`;
}

export function GuardianDetail({ me, id }) {
  const [modal, setModal] = useState(null);
  const [busy, setBusy] = useState(false);
  const g = useLoad(() => q(sb.from("guardians")
    .select("*, student_guardians(relationship, is_primary, students(id, first_name, middle_name, last_name, photo_path, status, classes(name)))")
    .eq("id", id).maybeSingle()), [id]);
  if (g.loading) return html`<${Loading} />`;
  if (g.error) return html`<${ErrorBox} error=${g.error} onRetry=${g.reload} />`;
  const x = g.data;
  if (!x) return html`<div class="card"><h2>Not available</h2><p>This guardian doesn't exist or you don't have access.</p><a href="#/guardians">Back</a></div>`;

  const invite = async () => {
    if (!x.email) { toast("Add the guardian's email address first (Edit).", "error"); return; }
    if (!await confirmAction({ title: "Give portal access?", message: `An invitation email will be sent to ${x.email}. ${x.full_name} will see only their own children's records.`, confirmLabel: "Send invitation" })) return;
    setBusy(true);
    try { const r = await adminCall("invite", { email: x.email, full_name: x.full_name, roles: ["parent"], guardian_id: x.id }); toast(r.message); g.reload(); }
    catch (e) { toast(e.message, "error"); }
    setBusy(false);
  };
  const resend = async () => {
    setBusy(true);
    try { const r = await adminCall("resend", { user_id: x.user_id }); toast(r.message); } catch (e) { toast(e.message, "error"); }
    setBusy(false);
  };
  const children = (x.student_guardians || []).filter((l) => l.students);

  return html`
    <${PageHead} title=${x.full_name} crumbs=${html`<a href="#/guardians">Parents & guardians</a> ›`}>
      ${me.can.manage && html`<button class="btn btn-sm btn-line" onClick=${() => setModal("edit")}>Edit</button>`}
    </${PageHead}>
    <div class="card"><${Facts} items=${[
      ["Phone", x.phone && html`<a href=${telHref(x.phone)}>${x.phone}</a> · <a href=${waHref(x.phone)} target="_blank" rel="noopener">WhatsApp</a>`],
      ["Other phone", x.alt_phone], ["Email", x.email], ["Occupation", x.occupation], ["Address", x.address], ["Added", fmtDate(x.created_at)],
    ]} /></div>
    <div class="card"><h2>Children</h2>
      ${children.length === 0 ? html`<${Empty}>No children linked.</${Empty}>` : html`<ul class="list">${children.map((l) => html`<li>
        <a class="row-link" href=${me.can.manage || me.can.teacher ? "#/students/" + l.students.id : null}>
          <${Avatar} name=${studentName(l.students)} path=${me.can.manage ? l.students.photo_path : null} />
          <span class="grow"><span class="title">${studentName(l.students)}</span>
            <span class="sub">${l.relationship} · ${l.students.classes?.name || "No class"}${l.students.status !== "active" ? " · " + l.students.status : ""}</span></span>
          ${l.is_primary && html`<${Badge} kind="blue">Main contact</${Badge}>`}</a></li>`)}</ul>`}
    </div>
    ${me.can.manage && html`<div class="card"><h2>Parent portal</h2>
      ${x.user_id ? html`<p><${Badge} kind="green">Has portal access</${Badge}></p>
          <p class="small muted">They sign in with ${x.email}. They can see only their own children.</p>
          <button class="btn btn-sm btn-line" onClick=${resend} disabled=${busy}>Resend invitation or password reset</button>`
        : html`<p class="small muted">No portal account yet. Inviting sends an email so they can choose a password.</p>
          <button class="btn btn-primary" onClick=${invite} disabled=${busy || children.length === 0}>${busy ? "Sending…" : "Invite to the parent portal"}</button>
          ${children.length === 0 && html`<p class="small muted">Link at least one child first.</p>`}`}
    </div>`}
    ${modal === "edit" && html`<${EditGuardianModal} g=${x} onClose=${() => setModal(null)} onSaved=${() => { setModal(null); g.reload(); }} />`}`;
}
