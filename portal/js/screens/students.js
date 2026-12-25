// Students: list, add/edit, and the full record.
import { useState, useMemo } from "preact/hooks";
import { html, sb, q, go, toast, confirmAction, fmtDate, fmtDateTime, parseDate, age, studentName, telHref, waHref,
  shrinkImage, safeFileName, signedUrl, todayISO, downloadCsv, friendlyError } from "../lib.js";
import { useLoad, Loading, ErrorBox, Empty, PageHead, Field, FormModal, Tabs, Avatar, Facts, Badge, STATUS_KIND, STATUS_LABEL } from "../ui.js";

const GENDERS = [{ value: "", label: "Not recorded" }, { value: "female", label: "Female" }, { value: "male", label: "Male" }];
const STATUSES = Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }));
const CONSENT_LABEL = {
  data_processing: "Keep and use the child's records (required)",
  photo_internal: "Photos inside the portal and school records",
  photo_public: "Photos on the website and social media",
  emergency_medical: "Emergency medical treatment",
};
const DOC_TYPES = ["Birth certificate", "Weighing card / health record", "Previous school report", "Passport photo", "Other"];

function hashParams() { return new URLSearchParams((location.hash.split("?")[1] || "")); }

export function useCurrentClasses() {
  return useLoad(async () => {
    const rows = await q(sb.from("classes").select("id, name, is_active, class_levels(sort_order, short_name, name), academic_years!inner(is_current)")
      .eq("academic_years.is_current", true));
    return rows.sort((a, b) => (a.class_levels?.sort_order ?? 0) - (b.class_levels?.sort_order ?? 0));
  });
}

// ---------------- List ----------------
export function StudentsList({ me }) {
  const params = hashParams();
  const [search, setSearch] = useState("");
  const [classId, setClassId] = useState(params.get("class") || "");
  const [status, setStatus] = useState("active");
  const special = params.get("filter");       // no-guardian | no-consent
  const classes = useCurrentClasses();
  const directoryOnly = !me.can.manage && !me.can.teacher;  // Accountant: names and classes only

  const { data, error, loading, reload } = useLoad(async () => {
    if (directoryOnly) {
      const rows = await q(sb.from("student_directory").select("*").order("last_name"));
      return rows.map((r) => ({ ...r, classes: { name: r.class_name } }));
    }
    return q(sb.from("students")
      .select("id, admission_number, first_name, middle_name, last_name, gender, date_of_birth, status, photo_path, current_class_id, classes(name, class_levels(sort_order)), student_guardians(guardian_id), consents(consent_type, granted)")
      .order("last_name").order("first_name").limit(5000));
  });

  const rows = useMemo(() => {
    if (!data) return [];
    const s = search.trim().toLowerCase();
    return data.filter((r) =>
      (!status || r.status === status) &&
      (!classId || r.current_class_id === classId) &&
      (!s || studentName(r).toLowerCase().includes(s) || (r.admission_number || "").toLowerCase().includes(s)) &&
      (special !== "no-guardian" || (r.student_guardians || []).length === 0) &&
      (special !== "no-consent" || !(r.consents || []).some((c) => c.consent_type === "data_processing" && c.granted)));
  }, [data, search, classId, status, special]);

  const exportCsv = () => downloadCsv(`students-${todayISO()}.csv`, [
    ["Admission number", "First name", "Middle name", "Last name", "Class", "Gender", "Date of birth", "Status"],
    ...rows.map((r) => [r.admission_number, r.first_name, r.middle_name, r.last_name, r.classes?.name, r.gender, fmtDate(r.date_of_birth), r.status]),
  ]);

  return html`
    <${PageHead} title="Students">
      ${me.can.manage && html`<a class="btn btn-primary" href="#/students/new">Add pupil</a>`}
      ${me.can.manage && html`<button class="btn btn-line" onClick=${exportCsv} disabled=${!rows.length}>Download CSV</button>`}
    </${PageHead}>
    ${special && html`<div class="alert info">Showing only pupils ${special === "no-guardian" ? "with no guardian linked" : "without recorded data consent"}.
      <a href="#/students" style="margin-left:6px">Show all</a></div>`}
    ${directoryOnly && html`<div class="alert info">You can see names and classes only. Contact details are under Parents & guardians.</div>`}
    <div class="toolbar">
      <input type="search" placeholder="Search by name or admission number" aria-label="Search students" value=${search} onInput=${(e) => setSearch(e.target.value)} />
      <select aria-label="Class" value=${classId} onChange=${(e) => setClassId(e.target.value)}>
        <option value="">All classes</option>
        ${(classes.data || []).map((c) => html`<option value=${c.id}>${c.name}</option>`)}
      </select>
      <select aria-label="Status" value=${status} onChange=${(e) => setStatus(e.target.value)}>
        <option value="">Any status</option>
        ${STATUSES.map((s) => html`<option value=${s.value}>${s.label}</option>`)}
      </select>
    </div>
    <${ErrorBox} error=${error} onRetry=${reload} />
    ${loading ? html`<${Loading} />` : html`<div class="card" style="padding:4px 12px">
      <p class="small muted" style="margin:8px 4px">${rows.length} pupil${rows.length === 1 ? "" : "s"}</p>
      ${rows.length === 0 ? html`<${Empty}>No pupils match. ${me.can.manage && html`<a href="#/students/new">Add a pupil</a>`}</${Empty}>`
        : html`<ul class="list">${rows.map((r) => html`<li>
          <a class="row-link" href=${directoryOnly ? null : "#/students/" + r.id}>
            ${directoryOnly ? html`<span class="avatar">${(r.first_name || "?")[0]}</span>` : html`<${Avatar} name=${studentName(r)} path=${r.photo_path} />`}
            <span class="grow"><span class="title">${studentName(r)}</span>
              <span class="sub">${r.classes?.name || "No class"} · ${r.admission_number || ""}${r.date_of_birth ? " · " + age(r.date_of_birth) : ""}</span></span>
            ${r.status !== "active" && html`<${Badge} kind=${STATUS_KIND[r.status]}>${STATUS_LABEL[r.status]}</${Badge}>`}
            ${!directoryOnly && html`<span class="chev">›</span>`}
          </a></li>`)}</ul>`}
    </div>`}`;
}

// ---------------- Add / edit ----------------
function blankStudent() {
  return { first_name: "", middle_name: "", last_name: "", preferred_name: "", gender: "", dob: "", current_class_id: "",
    admission_number: "", admission_date: fmtDate(todayISO()), previous_school: "", home_address: "", notes: "" };
}

function StudentFields({ v, set, errors, classes }) {
  const f = (k) => (val) => set({ ...v, [k]: val });
  return html`
    <${Field} label="First name" value=${v.first_name} onInput=${f("first_name")} error=${errors.first_name} required autocomplete="off" />
    <${Field} label="Middle name" value=${v.middle_name} onInput=${f("middle_name")} autocomplete="off" />
    <${Field} label="Last name (surname)" value=${v.last_name} onInput=${f("last_name")} error=${errors.last_name} required autocomplete="off" />
    <${Field} label="Name the child is called" value=${v.preferred_name} onInput=${f("preferred_name")} hint="Optional, e.g. a short name" />
    <${Field} label="Gender" type="select" value=${v.gender} onInput=${f("gender")} options=${GENDERS} />
    <${Field} label="Date of birth" value=${v.dob} onInput=${f("dob")} placeholder="DD/MM/YYYY" inputmode="numeric" error=${errors.dob} />
    <${Field} label="Class" type="select" value=${v.current_class_id} onInput=${f("current_class_id")}
      options=${[{ value: "", label: "Choose a class" }, ...(classes || []).map((c) => ({ value: c.id, label: c.name }))]} error=${errors.current_class_id} required />
    <${Field} label="Admission date" value=${v.admission_date} onInput=${f("admission_date")} placeholder="DD/MM/YYYY" inputmode="numeric" error=${errors.admission_date} />
    <${Field} label="Admission number" value=${v.admission_number} onInput=${f("admission_number")}
      hint="Leave blank to number automatically." autocomplete="off" />
    <${Field} label="Previous school" value=${v.previous_school} onInput=${f("previous_school")} />
    <${Field} label="Home address or landmark" type="textarea" value=${v.home_address} onInput=${f("home_address")} full rows="2" />
    <${Field} label="Notes" type="textarea" value=${v.notes} onInput=${f("notes")} full rows="2" hint="Do not put medical details here; use the Medical tab." />`;
}

function validateStudent(v) {
  const e = {};
  if (!v.first_name.trim()) e.first_name = "Enter the first name.";
  if (!v.last_name.trim()) e.last_name = "Enter the last name.";
  if (!v.current_class_id) e.current_class_id = "Choose a class.";
  if (v.dob && !parseDate(v.dob)) e.dob = "Use DD/MM/YYYY, e.g. 14/03/2021.";
  if (v.dob && parseDate(v.dob) > todayISO()) e.dob = "The date of birth can't be in the future.";
  if (v.admission_date && !parseDate(v.admission_date)) e.admission_date = "Use DD/MM/YYYY.";
  return e;
}

function toRow(v) {
  const t = (s) => (s || "").trim() || null;
  return {
    first_name: v.first_name.trim(), middle_name: t(v.middle_name), last_name: v.last_name.trim(), preferred_name: t(v.preferred_name),
    gender: v.gender || null, date_of_birth: parseDate(v.dob), current_class_id: v.current_class_id || null,
    admission_number: t(v.admission_number), admission_date: parseDate(v.admission_date) || todayISO(),
    previous_school: t(v.previous_school), home_address: t(v.home_address), notes: t(v.notes),
  };
}

export function StudentForm({ me }) {
  const classes = useCurrentClasses();
  const [v, set] = useState(blankStudent());
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  if (!me.can.manage) return html`<div class="alert error">You don't have permission to add pupils.</div>`;
  const submit = async (e) => {
    e.preventDefault();
    const ve = validateStudent(v); setErrors(ve);
    if (Object.keys(ve).length) { setErr("Please fix the highlighted fields."); return; }
    setBusy(true); setErr(null);
    try {
      const row = await q(sb.from("students").insert(toRow(v)).select("id, admission_number").single());
      toast(`Pupil added with admission number ${row.admission_number}. Now link a parent or guardian.`);
      go("/students/" + row.id + "?tab=family");
    } catch (ex) { setErr(friendlyError(ex)); setBusy(false); }
  };
  return html`
    <${PageHead} title="Add a pupil" crumbs=${html`<a href="#/students">Students</a> ›`} />
    <form class="card" onSubmit=${submit} novalidate>
      <${ErrorBox} error=${err} />
      <div class="form-grid two"><${StudentFields} v=${v} set=${set} errors=${errors} classes=${classes.data} /></div>
      <div class="actions">
        <button class="btn btn-primary" type="submit" disabled=${busy}>${busy ? "Saving…" : "Save pupil"}</button>
        <a class="btn btn-line" href="#/students">Cancel</a>
      </div>
    </form>`;
}

function EditStudentModal({ student, onClose, onSaved }) {
  const classes = useCurrentClasses();
  const [v, set] = useState({
    ...blankStudent(), ...Object.fromEntries(Object.entries(student).map(([k, x]) => [k, x ?? ""])),
    dob: fmtDate(student.date_of_birth), admission_date: fmtDate(student.admission_date),
  });
  const [errors, setErrors] = useState({});
  return html`<${FormModal} title="Edit pupil details" onClose=${onClose} onSubmit=${async () => {
      const ve = validateStudent(v); setErrors(ve);
      if (Object.keys(ve).length) throw new Error("Please fix the highlighted fields.");
      if (v.current_class_id !== (student.current_class_id || "")) {
        const ok = await confirmAction({ title: "Move to another class?", message: "The class change will be saved in the pupil's class history." });
        if (!ok) throw new Error("Class change cancelled. Nothing was saved.");
      }
      await q(sb.from("students").update(toRow(v)).eq("id", student.id));
      toast("Pupil details saved."); onSaved();
    }}>
    <div class="form-grid two"><${StudentFields} v=${v} set=${set} errors=${errors} classes=${classes.data} /></div>
  </${FormModal}>`;
}

function StatusModal({ student, onClose, onSaved }) {
  const [status, setStatus] = useState(student.status);
  const [date, setDate] = useState(fmtDate(todayISO()));
  const [reason, setReason] = useState(student.status_reason || "");
  return html`<${FormModal} title="Change status" submitLabel="Save status" onClose=${onClose} onSubmit=${async () => {
      if (status !== "active" && !reason.trim()) throw new Error("Give a short reason, e.g. 'Family moved to Ho'.");
      if (!parseDate(date)) throw new Error("Use DD/MM/YYYY for the date.");
      await q(sb.from("students").update({ status, status_reason: reason.trim() || null, status_date: parseDate(date) }).eq("id", student.id));
      toast("Status saved."); onSaved();
    }}>
    <${Field} label="Status" type="select" value=${status} onInput=${setStatus} options=${STATUSES} />
    <${Field} label="Date" value=${date} onInput=${setDate} placeholder="DD/MM/YYYY" />
    <${Field} label="Reason" type="textarea" value=${reason} onInput=${setReason} rows="2" />
  </${FormModal}>`;
}

function PhotoButton({ student, onSaved }) {
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const file = e.target.files[0]; e.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const blob = await shrinkImage(file);
      const path = `${student.id}/photo-${Date.now()}.jpg`;
      const { error } = await sb.storage.from("student-photos").upload(path, blob, { contentType: "image/jpeg" });
      if (error) throw error;
      await q(sb.from("students").update({ photo_path: path }).eq("id", student.id));
      if (student.photo_path) await sb.storage.from("student-photos").remove([student.photo_path]);
      toast("Photo saved."); onSaved();
    } catch (ex) { toast(friendlyError(ex), "error"); }
    setBusy(false);
  };
  return html`<label class="btn btn-sm btn-line" style="cursor:pointer">${busy ? "Uploading…" : student.photo_path ? "Change photo" : "Add photo"}
    <input type="file" accept="image/*" class="hidden" onChange=${pick} disabled=${busy} /></label>`;
}

// ---------------- Record ----------------
export function StudentDetail({ me, id }) {
  const [tab, setTab] = useState(hashParams().get("tab") || "profile");
  const [modal, setModal] = useState(null);
  const st = useLoad(() => q(sb.from("students")
    .select("*, classes(name), student_guardians(relationship, is_primary, receives_messages, lives_with_child, guardians(id, full_name, phone, alt_phone, email, user_id)), emergency_contacts(*)")
    .eq("id", id).maybeSingle()), [id]);
  if (st.loading) return html`<${Loading} />`;
  if (st.error) return html`<${ErrorBox} error=${st.error} onRetry=${st.reload} />`;
  const s = st.data;
  if (!s) return html`<div class="card"><h2>Record not available</h2><p>This pupil doesn't exist, or your account doesn't have access to them.</p><a href="#/students">Back to Students</a></div>`;
  const close = () => setModal(null);
  const saved = () => { setModal(null); st.reload(); };
  const canSeeMedical = me.can.manage || me.can.teacher || me.can.parent;
  const canSeeDocs = me.can.manage || me.can.parent;

  return html`
    <${PageHead} title=${studentName(s)} crumbs=${html`<a href=${me.can.parent && !me.can.staff ? "#/dashboard" : "#/students"}>${me.can.parent && !me.can.staff ? "Home" : "Students"}</a> ›`}>
      ${me.can.manage && html`<button class="btn btn-line btn-sm" onClick=${() => setModal("edit")}>Edit details</button>`}
      ${me.can.manage && html`<button class="btn btn-line btn-sm" onClick=${() => setModal("status")}>Change status</button>`}
    </${PageHead}>
    <div class="card" style="margin-bottom:14px"><div class="photo-edit">
      <${Avatar} name=${studentName(s)} path=${s.photo_path} size="lg" />
      <div><p style="margin:0;font-weight:800">${s.classes?.name || "No class"}</p>
        <p class="muted small" style="margin:2px 0 8px">${s.admission_number}${s.date_of_birth ? " · " + age(s.date_of_birth) : ""}</p>
        <${Badge} kind=${STATUS_KIND[s.status]}>${STATUS_LABEL[s.status]}</${Badge}>
        ${me.can.manage && html`<div style="margin-top:8px"><${PhotoButton} student=${s} onSaved=${st.reload} /></div>`}</div>
    </div></div>
    <${Tabs} active=${tab} onChange=${setTab} tabs=${[
      { id: "profile", label: "Details" }, { id: "family", label: "Family" },
      canSeeMedical && { id: "medical", label: "Medical" }, canSeeDocs && { id: "documents", label: "Documents" },
      { id: "history", label: "Class history" }, (me.can.manage || me.can.parent) && { id: "consent", label: "Consent" },
    ]} />
    ${tab === "profile" && html`<div class="card"><${Facts} items=${[
      ["First name", s.first_name], ["Middle name", s.middle_name], ["Last name", s.last_name], ["Called", s.preferred_name],
      ["Gender", s.gender ? (s.gender === "female" ? "Female" : "Male") : null], ["Date of birth", fmtDate(s.date_of_birth)],
      ["Admission number", s.admission_number], ["Admission date", fmtDate(s.admission_date)], ["Class", s.classes?.name],
      ["Previous school", s.previous_school], ["Home address", s.home_address],
      s.status !== "active" && ["Status reason", `${s.status_reason || ""} ${s.status_date ? "(" + fmtDate(s.status_date) + ")" : ""}`],
      me.can.staff && ["Notes", s.notes],
    ]} /></div>`}
    ${tab === "family" && html`<${FamilyTab} me=${me} s=${s} reload=${st.reload} />`}
    ${tab === "medical" && html`<${MedicalTab} me=${me} s=${s} />`}
    ${tab === "documents" && html`<${DocumentsTab} me=${me} s=${s} />`}
    ${tab === "history" && html`<${HistoryTab} s=${s} />`}
    ${tab === "consent" && html`<${ConsentTab} me=${me} s=${s} />`}
    ${modal === "edit" && html`<${EditStudentModal} student=${s} onClose=${close} onSaved=${saved} />`}
    ${modal === "status" && html`<${StatusModal} student=${s} onClose=${close} onSaved=${saved} />`}
  `;
}

// ---------------- Family ----------------
function LinkGuardianModal({ s, onClose, onSaved }) {
  const [mode, setMode] = useState("find");
  const [term, setTerm] = useState("");
  const [picked, setPicked] = useState(null);
  const [g, setG] = useState({ full_name: "", phone: "", email: "", occupation: "" });
  const [relationship, setRel] = useState("Mother");
  const [isPrimary, setPrimary] = useState((s.student_guardians || []).length === 0);
  const found = useLoad(async () => {
    const t = term.trim();
    if (t.length < 2) return [];
    const safe = t.replace(/[%,()]/g, " ");
    return q(sb.from("guardians").select("id, full_name, phone").or(`full_name.ilike.%${safe}%,phone.ilike.%${safe}%`).limit(10));
  }, [term]);
  return html`<${FormModal} title="Link a parent or guardian" submitLabel="Link" onClose=${onClose} onSubmit=${async () => {
      let guardianId = picked?.id;
      if (mode === "new") {
        if (!g.full_name.trim()) throw new Error("Enter the guardian's full name.");
        if (!g.phone.trim()) throw new Error("Enter a phone number so the school can reach them.");
        if (g.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(g.email.trim())) throw new Error("That email address doesn't look right.");
        const row = await q(sb.from("guardians").insert({ full_name: g.full_name.trim(), phone: g.phone.trim(),
          email: g.email.trim().toLowerCase() || null, occupation: g.occupation.trim() || null }).select("id").single());
        guardianId = row.id;
      }
      if (!guardianId) throw new Error("Choose a guardian from the list, or add a new one.");
      await q(sb.from("student_guardians").insert({ student_id: s.id, guardian_id: guardianId, relationship, is_primary: isPrimary }));
      toast("Guardian linked."); onSaved();
    }}>
    <${Tabs} active=${mode} onChange=${setMode} tabs=${[{ id: "find", label: "Already in the system" }, { id: "new", label: "New guardian" }]} />
    ${mode === "find" ? html`
      <${Field} label="Search by name or phone" type="search" value=${term} onInput=${(v) => { setTerm(v); setPicked(null); }} hint="Brothers and sisters can share the same guardian." />
      <ul class="list">${(found.data || []).map((x) => html`<li><label class="check"><input type="radio" name="g" checked=${picked?.id === x.id} onChange=${() => setPicked(x)} />
        ${x.full_name} <span class="muted small">${x.phone || ""}</span></label></li>`)}</ul>
      ${term.length >= 2 && !found.loading && (found.data || []).length === 0 && html`<p class="muted small">No match. Use "New guardian".</p>`}`
    : html`
      <${Field} label="Full name" value=${g.full_name} onInput=${(v) => setG({ ...g, full_name: v })} required />
      <${Field} label="Phone (WhatsApp if possible)" type="tel" value=${g.phone} onInput=${(v) => setG({ ...g, phone: v })} required inputmode="tel" />
      <${Field} label="Email" type="email" value=${g.email} onInput=${(v) => setG({ ...g, email: v })} hint="Needed if they will use the parent portal." />
      <${Field} label="Occupation" value=${g.occupation} onInput=${(v) => setG({ ...g, occupation: v })} />`}
    <${Field} label="Relationship to the child" type="select" value=${relationship} onInput=${setRel}
      options=${["Mother", "Father", "Grandmother", "Grandfather", "Aunt", "Uncle", "Sibling", "Guardian", "Other"].map((x) => ({ value: x, label: x }))} />
    <${Field} label="Main contact for this child" type="checkbox" value=${isPrimary} onInput=${setPrimary} />
  </${FormModal}>`;
}

function EmergencyModal({ s, onClose, onSaved }) {
  const [v, set] = useState({ full_name: "", relationship: "", phone: "" });
  return html`<${FormModal} title="Add emergency contact" onClose=${onClose} onSubmit=${async () => {
      if (!v.full_name.trim() || !v.phone.trim()) throw new Error("Enter a name and phone number.");
      await q(sb.from("emergency_contacts").insert({ student_id: s.id, full_name: v.full_name.trim(), relationship: v.relationship.trim() || null,
        phone: v.phone.trim(), priority: (s.emergency_contacts || []).length + 1 }));
      toast("Emergency contact added."); onSaved();
    }}>
    <${Field} label="Full name" value=${v.full_name} onInput=${(x) => set({ ...v, full_name: x })} required />
    <${Field} label="Relationship" value=${v.relationship} onInput=${(x) => set({ ...v, relationship: x })} />
    <${Field} label="Phone" type="tel" value=${v.phone} onInput=${(x) => set({ ...v, phone: x })} required inputmode="tel" />
  </${FormModal}>`;
}

function FamilyTab({ me, s, reload }) {
  const [modal, setModal] = useState(null);
  const links = [...(s.student_guardians || [])].sort((a, b) => b.is_primary - a.is_primary);
  const unlink = async (g) => {
    if (!await confirmAction({ title: "Unlink guardian?", message: `${g.guardians.full_name} will no longer be linked to ${s.first_name}. Their own record is kept.`, danger: true, confirmLabel: "Unlink" })) return;
    try { await q(sb.from("student_guardians").delete().eq("student_id", s.id).eq("guardian_id", g.guardians.id)); toast("Guardian unlinked."); reload(); }
    catch (e) { toast(e.message, "error"); }
  };
  const removeContact = async (c) => {
    if (!await confirmAction({ title: "Remove emergency contact?", message: `Remove ${c.full_name}?`, danger: true, confirmLabel: "Remove" })) return;
    try { await q(sb.from("emergency_contacts").delete().eq("id", c.id)); reload(); } catch (e) { toast(e.message, "error"); }
  };
  return html`
    <div class="card"><div class="page-head" style="margin:0 0 6px"><h2>Parents & guardians</h2>
      ${me.can.manage && html`<button class="btn btn-sm btn-primary" onClick=${() => setModal("link")}>Link guardian</button>`}</div>
      ${links.length === 0 ? html`<${Empty}>No guardian linked yet.</${Empty}>` : html`<ul class="list">${links.map((l) => html`<li style="padding:10px 0">
        <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <div><strong>${me.can.staff ? html`<a href=${"#/guardians/" + l.guardians.id}>${l.guardians.full_name}</a>` : l.guardians.full_name}</strong>
            <span class="muted"> · ${l.relationship}</span> ${l.is_primary && html`<${Badge} kind="blue">Main contact</${Badge}>`}
            ${l.guardians.user_id && html` <${Badge} kind="green">Portal access</${Badge}>`}
            <div class="small">${l.guardians.phone && html`<a href=${telHref(l.guardians.phone)}>${l.guardians.phone}</a>`}
              ${l.guardians.phone && me.can.staff && html` · <a href=${waHref(l.guardians.phone)} target="_blank" rel="noopener">WhatsApp</a>`}
              ${l.guardians.email && html` · ${l.guardians.email}`}</div></div>
          ${me.can.manage && html`<button class="btn btn-sm btn-quiet" onClick=${() => unlink(l)}>Unlink</button>`}
        </div></li>`)}</ul>`}
    </div>
    <div class="card"><div class="page-head" style="margin:0 0 6px"><h2>Emergency contacts</h2>
      ${me.can.manage && html`<button class="btn btn-sm btn-line" onClick=${() => setModal("contact")}>Add contact</button>`}</div>
      ${(s.emergency_contacts || []).length === 0 ? html`<${Empty}>No emergency contacts recorded.</${Empty}>`
        : html`<ul class="list">${[...s.emergency_contacts].sort((a, b) => a.priority - b.priority).map((c) => html`<li style="padding:10px 0;display:flex;justify-content:space-between;gap:10px">
          <span><strong>${c.full_name}</strong> <span class="muted">${c.relationship ? "· " + c.relationship : ""}</span><br />
            <a href=${telHref(c.phone)}>${c.phone}</a></span>
          ${me.can.manage && html`<button class="btn btn-sm btn-quiet" onClick=${() => removeContact(c)}>Remove</button>`}</li>`)}</ul>`}
    </div>
    ${modal === "link" && html`<${LinkGuardianModal} s=${s} onClose=${() => setModal(null)} onSaved=${() => { setModal(null); reload(); }} />`}
    ${modal === "contact" && html`<${EmergencyModal} s=${s} onClose=${() => setModal(null)} onSaved=${() => { setModal(null); reload(); }} />`}`;
}

// ---------------- Medical (restricted) ----------------
const MED_FIELDS = [["allergies", "Allergies"], ["conditions", "Health conditions"], ["medications", "Regular medicines"],
  ["dietary_needs", "Food and dietary needs"], ["doctor_or_clinic", "Doctor or clinic"], ["doctor_phone", "Doctor or clinic phone"], ["notes", "Other notes"]];

function MedicalTab({ me, s }) {
  const [editing, setEditing] = useState(false);
  const m = useLoad(() => q(sb.from("student_medical").select("*").eq("student_id", s.id).maybeSingle()), [s.id]);
  const [v, set] = useState({});
  if (m.loading) return html`<${Loading} />`;
  return html`<div class="card">
    <div class="page-head" style="margin:0 0 6px"><h2>Medical notes</h2>
      ${me.can.manage && html`<button class="btn btn-sm btn-line" onClick=${() => { set(m.data || {}); setEditing(true); }}>Edit</button>`}</div>
    <p class="restricted">🔒 Restricted: only school leaders, ${s.first_name}'s class teachers and guardians can see this.</p>
    <${ErrorBox} error=${m.error} />
    <${Facts} items=${MED_FIELDS.map(([k, label]) => [label, m.data?.[k] ?? null])} />
    ${m.data?.updated_at && html`<p class="small muted">Last updated ${fmtDateTime(m.data.updated_at)}</p>`}
    ${editing && html`<${FormModal} title="Edit medical notes" onClose=${() => setEditing(false)} onSubmit=${async () => {
        const row = { student_id: s.id };
        MED_FIELDS.forEach(([k]) => { row[k] = (v[k] || "").trim() || null; });
        await q(sb.from("student_medical").upsert(row));
        toast("Medical notes saved."); m.reload();
      }}>
      ${MED_FIELDS.map(([k, label]) => html`<${Field} label=${label} type=${k === "doctor_phone" ? "tel" : "textarea"} rows="2"
        value=${v[k]} onInput=${(x) => set({ ...v, [k]: x })} />`)}
    </${FormModal}>`}
  </div>`;
}

// ---------------- Documents (private files) ----------------
function DocumentsTab({ me, s }) {
  const d = useLoad(() => q(sb.from("student_documents").select("*").eq("student_id", s.id).order("created_at", { ascending: false })), [s.id]);
  const [upload, setUpload] = useState(false);
  const [docType, setType] = useState(DOC_TYPES[0]);
  const [title, setTitle] = useState("");
  const [file, setFile] = useState(null);
  const open = async (doc) => {
    const url = await signedUrl("student-documents", doc.storage_path, 120);
    if (url) window.open(url, "_blank", "noopener"); else toast("Could not open the file. Check your connection.", "error");
  };
  const remove = async (doc) => {
    if (!await confirmAction({ title: "Delete document?", message: `Delete "${doc.title}" permanently?`, danger: true, confirmLabel: "Delete" })) return;
    try {
      await sb.storage.from("student-documents").remove([doc.storage_path]);
      await q(sb.from("student_documents").delete().eq("id", doc.id)); toast("Document deleted."); d.reload();
    } catch (e) { toast(e.message, "error"); }
  };
  return html`<div class="card">
    <div class="page-head" style="margin:0 0 6px"><h2>Documents</h2>
      ${me.can.manage && html`<button class="btn btn-sm btn-primary" onClick=${() => setUpload(true)}>Upload</button>`}</div>
    <p class="small muted">Files are private. Links open for 2 minutes only.</p>
    <${ErrorBox} error=${d.error} />
    ${d.loading ? html`<${Loading} />` : (d.data || []).length === 0 ? html`<${Empty}>No documents yet.</${Empty}>`
      : html`<ul class="list">${d.data.map((doc) => html`<li style="padding:10px 0;display:flex;gap:10px;align-items:center;justify-content:space-between">
          <span><strong>${doc.title}</strong><br /><span class="small muted">${doc.doc_type} · ${fmtDate(doc.created_at)}</span></span>
          <span><button class="btn btn-sm btn-line" onClick=${() => open(doc)}>Open</button>
          ${me.can.manage && html` <button class="btn btn-sm btn-quiet" onClick=${() => remove(doc)}>Delete</button>`}</span></li>`)}</ul>`}
    ${upload && html`<${FormModal} title="Upload a document" submitLabel="Upload" onClose=${() => setUpload(false)} onSubmit=${async () => {
        if (!file) throw new Error("Choose a file (PDF or photo, up to 10 MB).");
        if (file.size > 10 * 1024 * 1024) throw new Error("That file is larger than 10 MB. Take a smaller photo or scan.");
        let body = file, type = file.type;
        if (file.type.startsWith("image/") && file.size > 800 * 1024) { body = await shrinkImage(file, 1800, 0.85); type = "image/jpeg"; }
        const path = `${s.id}/${Date.now()}-${safeFileName(file.name)}`;
        const { error } = await sb.storage.from("student-documents").upload(path, body, { contentType: type });
        if (error) throw error;
        await q(sb.from("student_documents").insert({ student_id: s.id, doc_type: docType, title: title.trim() || docType, storage_path: path }));
        toast("Document uploaded."); d.reload();
      }}>
      <${Field} label="Type" type="select" value=${docType} onInput=${setType} options=${DOC_TYPES.map((x) => ({ value: x, label: x }))} />
      <${Field} label="Title" value=${title} onInput=${setTitle} hint="Optional" />
      <div class="field"><label>File</label><input type="file" accept="application/pdf,image/*" onChange=${(e) => setFile(e.target.files[0])} /></div>
    </${FormModal}>`}
  </div>`;
}

// ---------------- Class history ----------------
function HistoryTab({ s }) {
  const h = useLoad(() => q(sb.from("enrolments").select("id, start_date, end_date, reason, classes(name, academic_years(name))")
    .eq("student_id", s.id).order("start_date", { ascending: false })), [s.id]);
  if (h.loading) return html`<${Loading} />`;
  return html`<div class="card"><h2>Class history</h2><${ErrorBox} error=${h.error} />
    ${(h.data || []).length === 0 ? html`<${Empty}>No class history yet.</${Empty}>` : html`
    <table class="data stack"><thead><tr><th>Class</th><th>Year</th><th>From</th><th>To</th><th>Reason</th></tr></thead><tbody>
      ${h.data.map((e) => html`<tr><td data-label="Class">${e.classes?.name}</td><td data-label="Year">${e.classes?.academic_years?.name}</td>
        <td data-label="From">${fmtDate(e.start_date)}</td><td data-label="To">${e.end_date ? fmtDate(e.end_date) : "Now"}</td><td data-label="Reason">${e.reason || ""}</td></tr>`)}
    </tbody></table>`}</div>`;
}

// ---------------- Consent (permanent history) ----------------
function ConsentTab({ me, s }) {
  const c = useLoad(() => q(sb.from("consents").select("*, guardians(full_name)").eq("student_id", s.id).order("recorded_at", { ascending: false })), [s.id]);
  const [adding, setAdding] = useState(false);
  const [v, set] = useState({ consent_type: "data_processing", granted: "yes", guardian_id: "", method: "Paper form", notes: "" });
  if (c.loading) return html`<${Loading} />`;
  const latest = {};
  (c.data || []).forEach((r) => { if (!latest[r.consent_type]) latest[r.consent_type] = r; });
  return html`<div class="card">
    <div class="page-head" style="margin:0 0 6px"><h2>Consent</h2>
      ${me.can.manage && html`<button class="btn btn-sm btn-primary" onClick=${() => setAdding(true)}>Record consent</button>`}</div>
    <p class="small muted">Under Ghana's Data Protection Act, 2012 (Act 843). Each change is kept as history; nothing is overwritten.</p>
    <${ErrorBox} error=${c.error} />
    <ul class="list">${Object.entries(CONSENT_LABEL).map(([k, label]) => {
      const r = latest[k];
      return html`<li style="padding:10px 0;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">
        <span>${label}${r && html`<br /><span class="small muted">${r.guardians?.full_name ? r.guardians.full_name + " · " : ""}${r.method} · ${fmtDate(r.recorded_at)}</span>`}</span>
        ${!r ? html`<${Badge}>Not recorded</${Badge}>` : r.granted ? html`<${Badge} kind="green">Given</${Badge}>` : html`<${Badge} kind="red">Refused</${Badge}>`}
      </li>`;
    })}</ul>
    ${adding && html`<${FormModal} title="Record consent" onClose=${() => setAdding(false)} onSubmit=${async () => {
        await q(sb.from("consents").insert({ student_id: s.id, consent_type: v.consent_type, granted: v.granted === "yes",
          guardian_id: v.guardian_id || null, method: v.method, notes: v.notes.trim() || null }));
        toast("Consent recorded."); c.reload();
      }}>
      <${Field} label="What for" type="select" value=${v.consent_type} onInput=${(x) => set({ ...v, consent_type: x })}
        options=${Object.entries(CONSENT_LABEL).map(([value, label]) => ({ value, label }))} />
      <${Field} label="Answer" type="select" value=${v.granted} onInput=${(x) => set({ ...v, granted: x })}
        options=${[{ value: "yes", label: "Consent given" }, { value: "no", label: "Consent refused or withdrawn" }]} />
      <${Field} label="Given by" type="select" value=${v.guardian_id} onInput=${(x) => set({ ...v, guardian_id: x })}
        options=${[{ value: "", label: "Choose guardian" }, ...(s.student_guardians || []).map((l) => ({ value: l.guardians.id, label: `${l.guardians.full_name} (${l.relationship})` }))]} />
      <${Field} label="How" type="select" value=${v.method} onInput=${(x) => set({ ...v, method: x })}
        options=${["Paper form", "Admission form", "Verbal (witnessed)", "Portal"].map((x) => ({ value: x, label: x }))} />
      <${Field} label="Notes" type="textarea" rows="2" value=${v.notes} onInput=${(x) => set({ ...v, notes: x })} />
    </${FormModal}>`}
  </div>`;
}
