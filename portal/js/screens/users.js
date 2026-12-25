// Portal accounts: who can sign in, with which roles (Super Admin; Head Teacher can view and resend).
import { useState, useMemo } from "preact/hooks";
import { html, adminCall, toast, confirmAction, fmtDateTime, ROLE_LABELS, sb, q } from "../lib.js";
import { useLoad, Loading, ErrorBox, Empty, PageHead, Field, FormModal, Badge } from "../ui.js";

const ROLE_ORDER = ["super_admin", "head_teacher", "accountant", "teacher", "parent"];

function RolesModal({ user, me, onClose, onSaved }) {
  const [roles, setRoles] = useState(user.roles);
  const toggle = (r) => setRoles(roles.includes(r) ? roles.filter((x) => x !== r) : [...roles, r]);
  return html`<${FormModal} title=${"Roles for " + user.full_name} onClose=${onClose} onSubmit=${async () => {
      if (roles.includes("parent") && !user.roles.includes("parent")) throw new Error("To make someone a parent, invite them from the guardian's page so they are linked to their children.");
      const r = await adminCall("set_roles", { user_id: user.id, roles }); toast(r.message); onSaved();
    }}>
    ${ROLE_ORDER.map((r) => html`<label class="check"><input type="checkbox" checked=${roles.includes(r)} onChange=${() => toggle(r)}
      disabled=${r === "parent" && !user.roles.includes("parent")} /> ${ROLE_LABELS[r]}</label>`)}
    <p class="small muted">Super Admin and Accountant need two-step login. Changes are recorded in the audit log.</p>
  </${FormModal}>`;
}

function InviteModal({ me, onClose, onSaved }) {
  const staff = useLoad(() => q(sb.from("staff").select("id, full_name, email, user_id").is("user_id", null).order("full_name")));
  const [v, set] = useState({ staff_id: "", full_name: "", email: "", roles: ["teacher"] });
  const allowed = me.can.superAdmin ? ["super_admin", "head_teacher", "accountant", "teacher"] : ["teacher"];
  const pickStaff = (id) => { const s = (staff.data || []).find((x) => x.id === id); set({ ...v, staff_id: id, full_name: s?.full_name || v.full_name, email: s?.email || v.email }); };
  const toggle = (r) => set({ ...v, roles: v.roles.includes(r) ? v.roles.filter((x) => x !== r) : [...v.roles, r] });
  return html`<${FormModal} title="Invite a staff member or proprietor" submitLabel="Send invitation" onClose=${onClose} onSubmit=${async () => {
      const r = await adminCall("invite", { email: v.email, full_name: v.full_name, roles: v.roles, staff_id: v.staff_id || null });
      toast(r.message); onSaved();
    }}>
    <p class="small muted">Parents are invited from their guardian page, so they are linked to the right children.</p>
    <${Field} label="Link to staff record" type="select" value=${v.staff_id} onInput=${pickStaff}
      options=${[{ value: "", label: "Not a staff member (e.g. proprietor)" }, ...(staff.data || []).map((s) => ({ value: s.id, label: s.full_name }))]} />
    <${Field} label="Full name" value=${v.full_name} onInput=${(x) => set({ ...v, full_name: x })} required />
    <${Field} label="Email" type="email" value=${v.email} onInput=${(x) => set({ ...v, email: x })} required />
    <div class="field"><span class="label">Role(s)</span>${allowed.map((r) => html`<label class="check"><input type="checkbox" checked=${v.roles.includes(r)} onChange=${() => toggle(r)} /> ${ROLE_LABELS[r]}</label>`)}</div>
  </${FormModal}>`;
}

export function UsersScreen({ me }) {
  const u = useLoad(() => adminCall("list").then((r) => r.users));
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState(null);
  const [busy, setBusy] = useState(null);
  const rows = useMemo(() => (u.data || []).filter((x) => !search || (x.full_name + " " + x.email).toLowerCase().includes(search.toLowerCase())), [u.data, search]);
  if (!me.can.superAdmin && !me.can.headTeacher) return html`<div class="alert error">You don't have permission to view portal accounts.</div>`;

  const act = async (user, action, payload, confirmMsg, danger) => {
    if (confirmMsg && !await confirmAction({ title: "Please confirm", message: confirmMsg, danger, confirmLabel: "Yes" })) return;
    setBusy(user.id);
    try { const r = await adminCall(action, { user_id: user.id, ...payload }); toast(r.message); u.reload(); }
    catch (e) { toast(e.message, "error"); }
    setBusy(null);
  };

  return html`
    <${PageHead} title="Portal accounts"><button class="btn btn-primary" onClick=${() => setModal({ kind: "invite" })}>Invite</button></${PageHead}>
    <div class="toolbar"><input type="search" placeholder="Search by name or email" aria-label="Search accounts" value=${search} onInput=${(e) => setSearch(e.target.value)} /></div>
    <${ErrorBox} error=${u.error} onRetry=${u.reload} />
    ${u.loading ? html`<${Loading} />` : rows.length === 0 ? html`<${Empty}>No accounts found.</${Empty}>` : html`<div class="card table-wrap">
      <table class="data stack"><thead><tr><th>Name</th><th>Roles</th><th>Status</th><th>Last sign-in</th><th></th></tr></thead><tbody>
        ${rows.map((x) => html`<tr>
          <td data-label="Name"><strong>${x.full_name}</strong><br /><span class="small muted">${x.email}</span></td>
          <td data-label="Roles">${x.roles.map((r) => html`<${Badge} kind="blue">${ROLE_LABELS[r]}</${Badge}> `)}</td>
          <td data-label="Status">${!x.is_active ? html`<${Badge} kind="red">Deactivated</${Badge}>` : !x.confirmed ? html`<${Badge}>Invited</${Badge}>` : html`<${Badge} kind="green">Active</${Badge}>`}
            ${x.factors > 0 && html` <${Badge}>2-step on</${Badge}>`}</td>
          <td data-label="Last sign-in">${x.last_sign_in_at ? fmtDateTime(x.last_sign_in_at) : "Never"}</td>
          <td>${busy === x.id ? "Working…" : html`
            ${me.can.superAdmin && html`<button class="btn btn-sm btn-quiet" onClick=${() => setModal({ kind: "roles", user: x })}>Roles</button>`}
            <button class="btn btn-sm btn-quiet" onClick=${() => act(x, "resend", {}, null)}>${x.confirmed ? "Send reset link" : "Resend invite"}</button>
            ${me.can.superAdmin && x.factors > 0 && x.id !== me.user.id && html`<button class="btn btn-sm btn-quiet" onClick=${() => act(x, "reset_mfa", {}, `Remove ${x.full_name}'s authenticator? They will set up two-step login again at their next sign-in. Do this only if they lost their phone.`, true)}>Reset 2-step</button>`}
            ${me.can.superAdmin && x.id !== me.user.id && (x.is_active
              ? html`<button class="btn btn-sm btn-quiet" style="color:var(--danger)" onClick=${() => act(x, "set_active", { active: false }, `Deactivate ${x.full_name}? They will be signed out and unable to sign in. Their records are kept.`, true)}>Deactivate</button>`
              : html`<button class="btn btn-sm btn-quiet" onClick=${() => act(x, "set_active", { active: true }, `Reactivate ${x.full_name}?`)}>Reactivate</button>`)}`}</td>
        </tr>`)}
      </tbody></table></div>`}
    ${modal?.kind === "roles" && html`<${RolesModal} user=${modal.user} me=${me} onClose=${() => setModal(null)} onSaved=${() => { setModal(null); u.reload(); }} />`}
    ${modal?.kind === "invite" && html`<${InviteModal} me=${me} onClose=${() => setModal(null)} onSaved=${() => { setModal(null); u.reload(); }} />`}`;
}
