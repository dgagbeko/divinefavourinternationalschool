// Staff: list, profile, class assignments and portal access.
import { useState, useMemo } from "preact/hooks";
import { html, sb, q, go, toast, confirmAction, adminCall, fmtDate, parseDate, telHref, ROLE_LABELS } from "../lib.js";
import { useLoad, Loading, ErrorBox, Empty, PageHead, Field, FormModal, Facts, Badge } from "../ui.js";
import { useCurrentClasses } from "./students.js";

const STAFF_STATUS = [{ value: "active", label: "Active" }, { value: "on_leave", label: "On leave" }, { value: "left", label: "Has left" }];

function StaffFields({ v, set }) {
  const f = (k) => (x) => set({ ...v, [k]: x });
  return html`
    <${Field} label="Full name" value=${v.full_name} onInput=${f("full_name")} required />
    <${Field} label="Position" value=${v.position} onInput=${f("position")} hint="e.g. Class Teacher, Caregiver, Accountant, Cook" />
    <${Field} label="Phone" type="tel" value=${v.phone} onInput=${f("phone")} inputmode="tel" />
    <${Field} label="Email" type="email" value=${v.email} onInput=${f("email")} hint="Needed if they will use the portal." />
    <${Field} label="Gender" type="select" value=${v.gender} onInput=${f("gender")} options=${[{ value: "", label: "Not recorded" }, { value: "female", label: "Female" }, { value: "male", label: "Male" }]} />
    <${Field} label="Date joined" value=${v.date_joined} onInput=${f("date_joined")} placeholder="DD/MM/YYYY" />
    <${Field} label="Status" type="select" value=${v.status} onInput=${f("status")} options=${STAFF_STATUS} />
    <${Field} label="Staff number" value=${v.staff_number} onInput=${f("staff_number")} hint="Leave blank to number automatically." />
    <${Field} label="Qualifications" type="textarea" rows="2" value=${v.qualifications} onInput=${f("qualifications")} full />
    <${Field} label="Address" type="textarea" rows="2" value=${v.address} onInput=${f("address")} full />
    <${Field} label="Emergency contact name" value=${v.emergency_contact_name} onInput=${f("emergency_contact_name")} />
    <${Field} label="Emergency contact phone" type="tel" value=${v.emergency_contact_phone} onInput=${f("emergency_contact_phone")} />`;
}

function toRow(v) {
  const t = (s) => (s || "").trim() || null;
  if (!v.full_name.trim()) throw new Error("Enter the full name.");
  if (v.date_joined && !parseDate(v.date_joined)) throw new Error("Use DD/MM/YYYY for the date joined.");
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) throw new Error("That email address doesn't look right.");
  return { full_name: v.full_name.trim(), position: t(v.position), phone: t(v.phone), email: t((v.email || "").toLowerCase()),
    gender: v.gender || null, date_joined: parseDate(v.date_joined), status: v.status, staff_number: t(v.staff_number),
    qualifications: t(v.qualifications), address: t(v.address), emergency_contact_name: t(v.emergency_contact_name),
    emergency_contact_phone: t(v.emergency_contact_phone) };
}
const blank = { full_name: "", position: "", phone: "", email: "", gender: "", date_joined: "", status: "active", staff_number: "",
  qualifications: "", address: "", emergency_contact_name: "", emergency_contact_phone: "" };

export function StaffList({ me }) {
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [v, set] = useState(blank);
  const { data, error, loading, reload } = useLoad(() => q(sb.from("staff").select("id, full_name, position, phone, status, user_id, staff_number").order("full_name")));
  const rows = useMemo(() => (data || []).filter((s) => !search || s.full_name.toLowerCase().includes(search.toLowerCase())), [data, search]);
  if (!me.can.manage) return html`<div class="alert error">You don't have permission to view staff records.</div>`;
  return html`
    <${PageHead} title="Staff"><button class="btn btn-primary" onClick=${() => { set(blank); setAdding(true); }}>Add staff member</button></${PageHead}>
    <div class="toolbar"><input type="search" placeholder="Search staff" aria-label="Search staff" value=${search} onInput=${(e) => setSearch(e.target.value)} /></div>
    <${ErrorBox} error=${error} onRetry=${reload} />
    ${loading ? html`<${Loading} />` : html`<div class="card" style="padding:4px 12px">
      ${rows.length === 0 ? html`<${Empty}>No staff yet.</${Empty}>` : html`<ul class="list">${rows.map((s) => html`<li>
        <a class="row-link" href=${"#/staff/" + s.id}><span class="avatar">${s.full_name[0]}</span>
          <span class="grow"><span class="title">${s.full_name}</span><span class="sub">${s.position || "No position"} · ${s.staff_number || ""}</span></span>
          ${s.status !== "active" && html`<${Badge} kind=${s.status === "left" ? "red" : ""}>${STAFF_STATUS.find((x) => x.value === s.status).label}</${Badge}>`}
          ${s.user_id && html`<${Badge} kind="green">Portal</${Badge}>`}<span class="chev">›</span></a></li>`)}</ul>`}
    </div>`}
    ${adding && html`<${FormModal} title="Add staff member" onClose=${() => setAdding(false)} onSubmit=${async () => {
        const row = await q(sb.from("staff").insert(toRow(v)).select("id").single());
        toast("Staff member added."); go("/staff/" + row.id);
      }}><div class="form-grid two"><${StaffFields} v=${v} set=${set} /></div></${FormModal}>`}`;
}

function AssignModal({ staffId, onClose, onSaved }) {
  const classes = useCurrentClasses();
  const subjects = useLoad(() => q(sb.from("subjects").select("id, name").eq("is_active", true).order("name")));
  const [v, set] = useState({ class_id: "", subject_id: "", is_class_teacher: false });
  return html`<${FormModal} title="Assign a class" submitLabel="Assign" onClose=${onClose} onSubmit=${async () => {
      if (!v.class_id) throw new Error("Choose a class.");
      await q(sb.from("staff_assignments").insert({ staff_id: staffId, class_id: v.class_id, subject_id: v.subject_id || null, is_class_teacher: v.is_class_teacher }));
      toast("Class assigned."); onSaved();
    }}>
    <${Field} label="Class" type="select" value=${v.class_id} onInput=${(x) => set({ ...v, class_id: x })}
      options=${[{ value: "", label: "Choose a class" }, ...(classes.data || []).map((c) => ({ value: c.id, label: c.name }))]} />
    <${Field} label="Subject or learning area" type="select" value=${v.subject_id} onInput=${(x) => set({ ...v, subject_id: x })}
      hint="Choose 'Whole class' for a class teacher who teaches everything."
      options=${[{ value: "", label: "Whole class (all subjects)" }, ...(subjects.data || []).map((s) => ({ value: s.id, label: s.name }))]} />
    <${Field} label="Class teacher (main teacher for this class)" type="checkbox" value=${v.is_class_teacher} onInput=${(x) => set({ ...v, is_class_teacher: x })} />
  </${FormModal}>`;
}

function InviteStaffModal({ me, staff, onClose, onSaved }) {
  const allowed = me.can.superAdmin ? ["teacher", "head_teacher", "accountant", "super_admin"] : ["teacher"];
  const [roles, setRoles] = useState(["teacher"]);
  const toggle = (r) => setRoles(roles.includes(r) ? roles.filter((x) => x !== r) : [...roles, r]);
  return html`<${FormModal} title="Give portal access" submitLabel="Send invitation" onClose=${onClose} onSubmit=${async () => {
      if (!staff.email) throw new Error("Add the staff member's email address first (Edit).");
      if (!roles.length) throw new Error("Choose at least one role.");
      const r = await adminCall("invite", { email: staff.email, full_name: staff.full_name, roles, staff_id: staff.id });
      toast(r.message); onSaved();
    }}>
    <p>An invitation will be emailed to <strong>${staff.email || "(no email yet)"}</strong>.</p>
    <div class="field"><span class="label">Role(s)</span>
      ${allowed.map((r) => html`<label class="check"><input type="checkbox" checked=${roles.includes(r)} onChange=${() => toggle(r)} /> ${ROLE_LABELS[r]}</label>`)}
      <span class="hint">Super Admin and Accountant must set up two-step login on first sign-in.${!me.can.superAdmin ? " Only a Super Admin can give other roles." : ""}</span></div>
  </${FormModal}>`;
}

export function StaffDetail({ me, id }) {
  const [modal, setModal] = useState(null);
  const [v, set] = useState(blank);
  const s = useLoad(() => q(sb.from("staff")
    .select("*, staff_assignments(id, is_class_teacher, classes(name, academic_years(name, is_current)), subjects(name))").eq("id", id).maybeSingle()), [id]);
  if (s.loading) return html`<${Loading} />`;
  if (s.error) return html`<${ErrorBox} error=${s.error} onRetry=${s.reload} />`;
  const x = s.data;
  if (!x) return html`<div class="card"><h2>Not available</h2><a href="#/staff">Back to Staff</a></div>`;
  const done = () => { setModal(null); s.reload(); };
  const unassign = async (a) => {
    if (!await confirmAction({ title: "Remove assignment?", message: `${x.full_name} will no longer see ${a.classes.name}${a.subjects ? " (" + a.subjects.name + ")" : ""}.`, danger: true, confirmLabel: "Remove" })) return;
    try { await q(sb.from("staff_assignments").delete().eq("id", a.id)); toast("Assignment removed."); s.reload(); } catch (e) { toast(e.message, "error"); }
  };
  const current = (x.staff_assignments || []).filter((a) => a.classes?.academic_years?.is_current);
  return html`
    <${PageHead} title=${x.full_name} crumbs=${html`<a href="#/staff">Staff</a> ›`}>
      <button class="btn btn-sm btn-line" onClick=${() => { set({ ...blank, ...Object.fromEntries(Object.entries(x).map(([k, val]) => [k, val ?? ""])), date_joined: fmtDate(x.date_joined) }); setModal("edit"); }}>Edit</button>
    </${PageHead}>
    <div class="card"><${Facts} items=${[
      ["Staff number", x.staff_number], ["Position", x.position], ["Status", STAFF_STATUS.find((s2) => s2.value === x.status)?.label],
      ["Phone", x.phone && html`<a href=${telHref(x.phone)}>${x.phone}</a>`], ["Email", x.email], ["Date joined", fmtDate(x.date_joined)],
      ["Qualifications", x.qualifications], ["Address", x.address],
      ["Emergency contact", [x.emergency_contact_name, x.emergency_contact_phone].filter(Boolean).join(", ") || null],
    ]} /></div>
    <div class="card"><div class="page-head" style="margin:0 0 6px"><h2>Classes this year</h2>
      <button class="btn btn-sm btn-primary" onClick=${() => setModal("assign")}>Assign class</button></div>
      <p class="small muted">A teacher sees only the pupils in classes assigned here.</p>
      ${current.length === 0 ? html`<${Empty}>No classes assigned.</${Empty}>` : html`<ul class="list">${current.map((a) => html`<li style="padding:10px 0;display:flex;justify-content:space-between;gap:10px">
        <span><strong>${a.classes.name}</strong> <span class="muted">· ${a.subjects?.name || "All subjects"}</span> ${a.is_class_teacher && html`<${Badge} kind="blue">Class teacher</${Badge}>`}</span>
        <button class="btn btn-sm btn-quiet" onClick=${() => unassign(a)}>Remove</button></li>`)}</ul>`}
    </div>
    <div class="card"><h2>Portal access</h2>
      ${x.user_id ? html`<p><${Badge} kind="green">Has portal access</${Badge}></p><p class="small muted">Roles and sign-in are managed under <a href="#/users">Portal accounts</a>.</p>`
        : html`<p class="small muted">No portal account yet.</p><button class="btn btn-primary" onClick=${() => setModal("invite")}>Give portal access</button>`}
    </div>
    ${modal === "edit" && html`<${FormModal} title="Edit staff member" onClose=${() => setModal(null)} onSubmit=${async () => {
        const row = toRow(v);
        if (x.user_id && row.email !== x.email) throw new Error("This person has a portal account; their sign-in email can't be changed here.");
        await q(sb.from("staff").update(row).eq("id", x.id)); toast("Saved."); done();
      }}><div class="form-grid two"><${StaffFields} v=${v} set=${set} /></div></${FormModal}>`}
    ${modal === "assign" && html`<${AssignModal} staffId=${x.id} onClose=${() => setModal(null)} onSaved=${done} />`}
    ${modal === "invite" && html`<${InviteStaffModal} me=${me} staff=${x} onClose=${() => setModal(null)} onSaved=${done} />`}`;
}
