// Academic years, terms, class levels, classes and subjects. All editable data.
import { useState } from "preact/hooks";
import { html, sb, q, toast, confirmAction, fmtDate, parseDate } from "../lib.js";
import { useLoad, Loading, ErrorBox, Empty, PageHead, Field, FormModal, Tabs, Badge } from "../ui.js";

const STAGES = [{ value: "early_years", label: "Early years (Crèche to KG)" }, { value: "primary", label: "Primary" }, { value: "jhs", label: "Junior High (JHS)" }, { value: "shs", label: "Senior High (SHS)" }];
const STYLES = [{ value: "developmental", label: "Developmental checklist (no marks)" }, { value: "scored", label: "Scores and grades" }];

export function Academics({ me }) {
  const [tab, setTab] = useState("years");
  if (!me.can.manage) return html`<div class="alert error">You don't have permission to change classes and terms.</div>`;
  return html`
    <${PageHead} title="Classes & terms" />
    <${Tabs} active=${tab} onChange=${setTab} tabs=${[{ id: "years", label: "Years & terms" }, { id: "classes", label: "Classes" }, { id: "levels", label: "Class levels" }, { id: "subjects", label: "Subjects" }]} />
    ${tab === "years" && html`<${YearsTab} />`}
    ${tab === "classes" && html`<${ClassesTab} />`}
    ${tab === "levels" && html`<${LevelsTab} />`}
    ${tab === "subjects" && html`<${SubjectsTab} />`}`;
}

// ---------- Years and terms ----------
function YearsTab() {
  const y = useLoad(() => q(sb.from("academic_years").select("*, terms(*)").order("start_date", { ascending: false })));
  const [modal, setModal] = useState(null);
  const setCurrentYear = async (yr) => {
    if (!await confirmAction({ title: "Make this the current year?", message: `${yr.name} will become the current academic year. Class lists and dashboards switch to it.` })) return;
    try { await q(sb.rpc("set_current_academic_year", { p_year: yr.id })); toast("Current year changed."); y.reload(); } catch (e) { toast(e.message, "error"); }
  };
  const setCurrentTerm = async (t) => {
    try { await q(sb.rpc("set_current_term", { p_term: t.id })); toast(`${t.name} is now the current term.`); y.reload(); } catch (e) { toast(e.message, "error"); }
  };
  if (y.loading) return html`<${Loading} />`;
  return html`
    <${ErrorBox} error=${y.error} onRetry=${y.reload} />
    <div class="actions" style="margin:0 0 14px"><button class="btn btn-primary" onClick=${() => setModal({ kind: "year" })}>Add academic year</button></div>
    ${(y.data || []).map((yr) => html`<div class="card">
      <div class="page-head" style="margin:0 0 8px"><h2>${yr.name} ${yr.is_current && html`<${Badge} kind="green">Current</${Badge}>`}</h2>
        <span>${!yr.is_current && html`<button class="btn btn-sm btn-line" onClick=${() => setCurrentYear(yr)}>Make current</button>`}
          <button class="btn btn-sm btn-quiet" onClick=${() => setModal({ kind: "year", row: yr })}>Edit dates</button></span></div>
      <p class="small muted">${fmtDate(yr.start_date)} to ${fmtDate(yr.end_date)}</p>
      <table class="data stack"><thead><tr><th>Term</th><th>Starts</th><th>Ends</th><th>Next term begins</th><th></th></tr></thead><tbody>
        ${[...(yr.terms || [])].sort((a, b) => a.term_number - b.term_number).map((t) => html`<tr>
          <td data-label="Term"><strong>${t.name}</strong> ${t.is_current && html`<${Badge} kind="green">Current</${Badge}>`}</td>
          <td data-label="Starts">${fmtDate(t.start_date)}</td><td data-label="Ends">${fmtDate(t.end_date)}</td>
          <td data-label="Next term begins">${fmtDate(t.next_term_begins) || "—"}</td>
          <td><button class="btn btn-sm btn-quiet" onClick=${() => setModal({ kind: "term", row: t, year: yr })}>Edit</button>
            ${!t.is_current && html`<button class="btn btn-sm btn-quiet" onClick=${() => setCurrentTerm(t)}>Make current</button>`}</td></tr>`)}
      </tbody></table>
      ${(yr.terms || []).length < 3 && html`<button class="btn btn-sm btn-line" style="margin-top:8px" onClick=${() => setModal({ kind: "term", year: yr })}>Add term</button>`}
    </div>`)}
    ${modal?.kind === "year" && html`<${YearModal} row=${modal.row} onClose=${() => setModal(null)} onSaved=${() => { setModal(null); y.reload(); }} />`}
    ${modal?.kind === "term" && html`<${TermModal} row=${modal.row} year=${modal.year} onClose=${() => setModal(null)} onSaved=${() => { setModal(null); y.reload(); }} />`}`;
}

function YearModal({ row, onClose, onSaved }) {
  const [v, set] = useState({ name: row?.name || "", start: fmtDate(row?.start_date), end: fmtDate(row?.end_date) });
  return html`<${FormModal} title=${row ? "Edit academic year" : "Add academic year"} onClose=${onClose} onSubmit=${async () => {
      const s = parseDate(v.start), e = parseDate(v.end);
      if (!v.name.trim()) throw new Error("Enter a name, e.g. 2027/2028.");
      if (!s || !e) throw new Error("Use DD/MM/YYYY for both dates.");
      if (e <= s) throw new Error("The end date must be after the start date.");
      const data = { name: v.name.trim(), start_date: s, end_date: e };
      if (row) await q(sb.from("academic_years").update(data).eq("id", row.id));
      else await q(sb.from("academic_years").insert(data));
      toast("Academic year saved." + (row ? "" : " Now add its terms and classes.")); onSaved();
    }}>
    <${Field} label="Name" value=${v.name} onInput=${(x) => set({ ...v, name: x })} placeholder="2027/2028" required />
    <${Field} label="Starts" value=${v.start} onInput=${(x) => set({ ...v, start: x })} placeholder="DD/MM/YYYY" required />
    <${Field} label="Ends" value=${v.end} onInput=${(x) => set({ ...v, end: x })} placeholder="DD/MM/YYYY" required />
  </${FormModal}>`;
}

function TermModal({ row, year, onClose, onSaved }) {
  const used = (year.terms || []).map((t) => t.term_number);
  const nextNum = [1, 2, 3].find((n) => !used.includes(n)) || 1;
  const names = { 1: "First Term", 2: "Second Term", 3: "Third Term" };
  const [v, set] = useState({ num: String(row?.term_number || nextNum), name: row?.name || names[nextNum],
    start: fmtDate(row?.start_date), end: fmtDate(row?.end_date), next: fmtDate(row?.next_term_begins) });
  return html`<${FormModal} title=${row ? "Edit term" : "Add term"} onClose=${onClose} onSubmit=${async () => {
      const s = parseDate(v.start), e = parseDate(v.end), n = v.next ? parseDate(v.next) : null;
      if (!s || !e) throw new Error("Use DD/MM/YYYY for the start and end dates.");
      if (e <= s) throw new Error("The end date must be after the start date.");
      if (v.next && !n) throw new Error("Use DD/MM/YYYY for the next term's start date.");
      const data = { academic_year_id: year.id, term_number: Number(v.num), name: v.name.trim() || names[v.num], start_date: s, end_date: e, next_term_begins: n };
      if (row) await q(sb.from("terms").update(data).eq("id", row.id)); else await q(sb.from("terms").insert(data));
      toast("Term saved."); onSaved();
    }}>
    <${Field} label="Term" type="select" value=${v.num} onInput=${(x) => set({ ...v, num: x, name: names[x] })} options=${[1, 2, 3].map((n) => ({ value: String(n), label: names[n] }))} />
    <${Field} label="Name" value=${v.name} onInput=${(x) => set({ ...v, name: x })} />
    <${Field} label="Starts" value=${v.start} onInput=${(x) => set({ ...v, start: x })} placeholder="DD/MM/YYYY" required />
    <${Field} label="Ends" value=${v.end} onInput=${(x) => set({ ...v, end: x })} placeholder="DD/MM/YYYY" required />
    <${Field} label="Next term begins" value=${v.next} onInput=${(x) => set({ ...v, next: x })} placeholder="DD/MM/YYYY" hint="Printed on report cards." />
  </${FormModal}>`;
}

// ---------- Classes per year ----------
function ClassesTab() {
  const years = useLoad(() => q(sb.from("academic_years").select("id, name, is_current").order("start_date", { ascending: false })));
  const [yearId, setYear] = useState("");
  const yid = yearId || years.data?.find((y) => y.is_current)?.id || years.data?.[0]?.id;
  const cls = useLoad(async () => yid ? q(sb.from("classes").select("*, class_levels(name, sort_order), students(count)").eq("academic_year_id", yid)) : [], [yid]);
  const levels = useLoad(() => q(sb.from("class_levels").select("*").order("sort_order")));
  const [modal, setModal] = useState(null);
  const createAll = async () => {
    const existing = new Set((cls.data || []).map((c) => c.class_level_id + "|" + c.stream));
    const rows = (levels.data || []).filter((l) => l.is_active && !existing.has(l.id + "|")).map((l) => ({ class_level_id: l.id, academic_year_id: yid, name: l.name }));
    if (!rows.length) { toast("Every active level already has a class this year."); return; }
    try { await q(sb.from("classes").insert(rows)); toast(`${rows.length} class(es) created.`); cls.reload(); } catch (e) { toast(e.message, "error"); }
  };
  if (years.loading) return html`<${Loading} />`;
  const list = [...(cls.data || [])].sort((a, b) => (a.class_levels?.sort_order ?? 0) - (b.class_levels?.sort_order ?? 0) || a.stream.localeCompare(b.stream));
  return html`
    <div class="toolbar">
      <select aria-label="Academic year" value=${yid} onChange=${(e) => setYear(e.target.value)}>
        ${(years.data || []).map((y) => html`<option value=${y.id}>${y.name}${y.is_current ? " (current)" : ""}</option>`)}</select>
      <button class="btn btn-primary" onClick=${() => setModal({})}>Add class</button>
      <button class="btn btn-line" onClick=${createAll}>Create a class for every active level</button>
    </div>
    <${ErrorBox} error=${cls.error} onRetry=${cls.reload} />
    <div class="card" style="padding:4px 12px">${list.length === 0 ? html`<${Empty}>No classes for this year yet.</${Empty}>` : html`<ul class="list">${list.map((c) => html`<li style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 4px">
      <span><strong>${c.name}</strong> <span class="muted small">· ${c.students?.[0]?.count ?? 0} pupils${c.capacity ? " of " + c.capacity : ""}</span> ${!c.is_active && html`<${Badge}>Inactive</${Badge}>`}</span>
      <button class="btn btn-sm btn-quiet" onClick=${() => setModal({ row: c })}>Edit</button></li>`)}</ul>`}</div>
    ${modal && html`<${ClassModal} row=${modal.row} yearId=${yid} levels=${levels.data || []} onClose=${() => setModal(null)} onSaved=${() => { setModal(null); cls.reload(); }} />`}`;
}

function ClassModal({ row, yearId, levels, onClose, onSaved }) {
  const [v, set] = useState({ level: row?.class_level_id || levels.find((l) => l.is_active)?.id || "", stream: row?.stream || "", name: row?.name || "", capacity: row?.capacity || "", active: row ? row.is_active : true });
  const levelName = levels.find((l) => l.id === v.level)?.name || "";
  return html`<${FormModal} title=${row ? "Edit class" : "Add class"} onClose=${onClose} onSubmit=${async () => {
      if (!v.level) throw new Error("Choose a class level.");
      const cap = v.capacity === "" ? null : Number(v.capacity);
      if (cap !== null && (!Number.isInteger(cap) || cap < 1)) throw new Error("Capacity must be a whole number, or leave it blank.");
      const data = { class_level_id: v.level, academic_year_id: yearId, stream: v.stream.trim(), name: v.name.trim() || (levelName + (v.stream.trim() ? " " + v.stream.trim() : "")), capacity: cap, is_active: v.active };
      if (row) await q(sb.from("classes").update(data).eq("id", row.id)); else await q(sb.from("classes").insert(data));
      toast("Class saved."); onSaved();
    }}>
    <${Field} label="Level" type="select" value=${v.level} onInput=${(x) => set({ ...v, level: x })} options=${levels.map((l) => ({ value: l.id, label: l.name + (l.is_active ? "" : " (inactive)") }))} />
    <${Field} label="Stream" value=${v.stream} onInput=${(x) => set({ ...v, stream: x })} hint="Only if a level has more than one class, e.g. A or B." />
    <${Field} label="Class name" value=${v.name} onInput=${(x) => set({ ...v, name: x })} placeholder=${levelName + (v.stream ? " " + v.stream : "")} hint="Leave blank to use the level name." />
    <${Field} label="Capacity" type="number" value=${v.capacity} onInput=${(x) => set({ ...v, capacity: x })} inputmode="numeric" />
    <${Field} label="Active" type="checkbox" value=${v.active} onInput=${(x) => set({ ...v, active: x })} />
  </${FormModal}>`;
}

// ---------- Class levels (the ladder) ----------
function LevelsTab() {
  const l = useLoad(() => q(sb.from("class_levels").select("*").order("sort_order")));
  const [modal, setModal] = useState(null);
  if (l.loading) return html`<${Loading} />`;
  return html`
    <p class="small muted">The ladder pupils move up each year. Turn levels on as the school grows (for example Primary 2, JHS 1).</p>
    <div class="actions" style="margin:0 0 14px"><button class="btn btn-primary" onClick=${() => setModal({})}>Add level</button></div>
    <${ErrorBox} error=${l.error} />
    <div class="card"><table class="data stack"><thead><tr><th>Order</th><th>Level</th><th>Stage</th><th>Assessment</th><th>Status</th><th></th></tr></thead><tbody>
      ${(l.data || []).map((x) => html`<tr><td data-label="Order">${x.sort_order}</td><td data-label="Level"><strong>${x.name}</strong> <span class="muted">(${x.short_name})</span></td>
        <td data-label="Stage">${STAGES.find((s) => s.value === x.stage)?.label}</td><td data-label="Assessment">${x.assessment === "developmental" ? "Checklist" : "Scores"}</td>
        <td data-label="Status">${x.is_active ? html`<${Badge} kind="green">Active</${Badge}>` : html`<${Badge}>Not yet offered</${Badge}>`}</td>
        <td><button class="btn btn-sm btn-quiet" onClick=${() => setModal({ row: x })}>Edit</button></td></tr>`)}
    </tbody></table></div>
    ${modal && html`<${LevelModal} row=${modal.row} max=${Math.max(0, ...(l.data || []).map((x) => x.sort_order))} onClose=${() => setModal(null)} onSaved=${() => { setModal(null); l.reload(); }} />`}`;
}

function LevelModal({ row, max, onClose, onSaved }) {
  const [v, set] = useState({ name: row?.name || "", short: row?.short_name || "", stage: row?.stage || "primary", assessment: row?.assessment || "scored", order: String(row?.sort_order ?? max + 10), active: row ? row.is_active : true });
  return html`<${FormModal} title=${row ? "Edit class level" : "Add class level"} onClose=${onClose} onSubmit=${async () => {
      if (!v.name.trim() || !v.short.trim()) throw new Error("Enter a name and a short name.");
      if (!Number.isInteger(Number(v.order))) throw new Error("Order must be a whole number.");
      const data = { name: v.name.trim(), short_name: v.short.trim().toUpperCase(), stage: v.stage, assessment: v.assessment, sort_order: Number(v.order), is_active: v.active };
      if (row) await q(sb.from("class_levels").update(data).eq("id", row.id)); else await q(sb.from("class_levels").insert(data));
      toast("Level saved."); onSaved();
    }}>
    <${Field} label="Name" value=${v.name} onInput=${(x) => set({ ...v, name: x })} placeholder="Primary 2" required />
    <${Field} label="Short name" value=${v.short} onInput=${(x) => set({ ...v, short: x })} placeholder="P2" required />
    <${Field} label="Stage" type="select" value=${v.stage} onInput=${(x) => set({ ...v, stage: x })} options=${STAGES} />
    <${Field} label="How pupils are assessed" type="select" value=${v.assessment} onInput=${(x) => set({ ...v, assessment: x })} options=${STYLES} />
    <${Field} label="Order on the ladder" type="number" value=${v.order} onInput=${(x) => set({ ...v, order: x })} hint="Lower numbers come first." />
    <${Field} label="Offered by the school now" type="checkbox" value=${v.active} onInput=${(x) => set({ ...v, active: x })} />
  </${FormModal}>`;
}

// ---------- Subjects and which levels take them ----------
function SubjectsTab() {
  const d = useLoad(async () => {
    const [subjects, levels, links] = await Promise.all([
      q(sb.from("subjects").select("*").order("name")),
      q(sb.from("class_levels").select("id, short_name, is_active, sort_order").order("sort_order")),
      q(sb.from("class_level_subjects").select("*")),
    ]);
    return { subjects, levels: levels.filter((l) => l.is_active), links: new Set(links.map((x) => x.class_level_id + "|" + x.subject_id)) };
  });
  const [modal, setModal] = useState(null);
  if (d.loading) return html`<${Loading} />`;
  if (d.error) return html`<${ErrorBox} error=${d.error} onRetry=${d.reload} />`;
  const toggle = async (levelId, subjectId, on) => {
    try {
      if (on) await q(sb.from("class_level_subjects").insert({ class_level_id: levelId, subject_id: subjectId }));
      else await q(sb.from("class_level_subjects").delete().eq("class_level_id", levelId).eq("subject_id", subjectId));
      d.reload();
    } catch (e) { toast(e.message, "error"); }
  };
  return html`
    <p class="small muted">Tick the levels that study each subject or learning area. These drive report cards later.</p>
    <div class="actions" style="margin:0 0 14px"><button class="btn btn-primary" onClick=${() => setModal({})}>Add subject</button></div>
    <div class="card table-wrap"><table class="data"><thead><tr><th>Subject or learning area</th>
      ${d.data.levels.map((l) => html`<th style="text-align:center">${l.short_name}</th>`)}<th></th></tr></thead><tbody>
      ${d.data.subjects.map((s) => html`<tr><td><strong>${s.name}</strong> ${!s.is_active && html`<${Badge}>Inactive</${Badge}>`}</td>
        ${d.data.levels.map((l) => { const on = d.data.links.has(l.id + "|" + s.id);
          return html`<td style="text-align:center"><input type="checkbox" style="width:22px;height:22px" aria-label=${`${s.name} for ${l.short_name}`} checked=${on} onChange=${() => toggle(l.id, s.id, !on)} /></td>`; })}
        <td><button class="btn btn-sm btn-quiet" onClick=${() => setModal({ row: s })}>Edit</button></td></tr>`)}
    </tbody></table></div>
    ${modal && html`<${SubjectModal} row=${modal.row} onClose=${() => setModal(null)} onSaved=${() => { setModal(null); d.reload(); }} />`}`;
}

function SubjectModal({ row, onClose, onSaved }) {
  const [v, set] = useState({ name: row?.name || "", code: row?.code || "", active: row ? row.is_active : true });
  return html`<${FormModal} title=${row ? "Edit subject" : "Add subject"} onClose=${onClose} onSubmit=${async () => {
      if (!v.name.trim()) throw new Error("Enter the subject name.");
      const data = { name: v.name.trim(), code: v.code.trim().toUpperCase() || null, is_active: v.active };
      if (row) await q(sb.from("subjects").update(data).eq("id", row.id)); else await q(sb.from("subjects").insert(data));
      toast("Subject saved."); onSaved();
    }}>
    <${Field} label="Name" value=${v.name} onInput=${(x) => set({ ...v, name: x })} required />
    <${Field} label="Code" value=${v.code} onInput=${(x) => set({ ...v, code: x })} hint="Optional short code, e.g. MATH" />
    <${Field} label="Active" type="checkbox" value=${v.active} onInput=${(x) => set({ ...v, active: x })} />
  </${FormModal}>`;
}
