// Home screen, different for each role.
import { html, sb, q, studentName, ROLE_LABELS } from "../lib.js";
import { useLoad, Loading, ErrorBox, Empty, Avatar, PageHead, Badge } from "../ui.js";

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function TermLine() {
  const { data } = useLoad(() => q(sb.from("terms").select("name, start_date, end_date, academic_years(name)").eq("is_current", true).maybeSingle()));
  if (!data) return null;
  return html`<p class="muted" style="margin:4px 0 16px">${data.name}, ${data.academic_years?.name}</p>`;
}

function SchoolSummary({ me }) {
  const { data, error, loading, reload } = useLoad(() => q(sb.rpc("dashboard_summary")));
  if (loading) return html`<${Loading} />`;
  if (error) return html`<${ErrorBox} error=${error} onRetry=${reload} />`;
  const max = Math.max(1, ...data.by_class.map((c) => c.count));
  return html`
    <div class="grid grid-2 grid-4">
      <a class="stat" href="#/students" style="text-decoration:none;color:inherit"><div class="num">${data.active_students}</div><div class="lbl">Pupils enrolled</div></a>
      ${me.can.manage && html`<a class="stat" href="#/staff" style="text-decoration:none;color:inherit"><div class="num">${data.staff}</div><div class="lbl">Staff</div></a>`}
      ${(me.can.manage || me.can.accountant) && html`<a class="stat" href="#/guardians" style="text-decoration:none;color:inherit"><div class="num">${data.guardians}</div><div class="lbl">Parents & guardians</div></a>`}
    </div>
    ${me.can.manage && (data.students_without_guardian > 0 || data.students_without_consent > 0) && html`
      <div class="card" style="margin-top:14px"><h2>Needs attention</h2>
        <ul class="list">
          ${data.students_without_guardian > 0 && html`<li><a class="row-link" href="#/students?filter=no-guardian">
            <span class="grow"><span class="title">${data.students_without_guardian} pupil(s) with no parent or guardian linked</span>
            <span class="sub">Link a guardian so the school can reach the family.</span></span><span class="chev">›</span></a></li>`}
          ${data.students_without_consent > 0 && html`<li><a class="row-link" href="#/students?filter=no-consent">
            <span class="grow"><span class="title">${data.students_without_consent} pupil(s) without recorded data consent</span>
            <span class="sub">Record the guardian's consent from the signed admission form.</span></span><span class="chev">›</span></a></li>`}
        </ul></div>`}
    <div class="card" style="margin-top:14px"><h2>Pupils by class</h2>
      ${data.by_class.length === 0 ? html`<${Empty}>No pupils yet. <a href="#/students/new">Add a pupil</a> or <a href="#/import">import a list</a>.</${Empty}>`
        : data.by_class.map((c) => html`<div class="bar-row"><span>${c.class}</span>
            <span class="bar"><span style=${`width:${(c.count / max) * 100}%`}></span></span><strong>${c.count}</strong></div>`)}
    </div>`;
}

function TeacherClasses({ me }) {
  const { data, error, loading } = useLoad(async () => {
    const staffId = (await q(sb.from("staff").select("id").eq("user_id", me.user.id).maybeSingle()))?.id;
    if (!staffId) return [];
    return q(sb.from("staff_assignments")
      .select("id, is_class_teacher, classes(id, name, academic_years(is_current)), subjects(name)")
      .eq("staff_id", staffId));
  });
  if (loading) return html`<${Loading} />`;
  if (error) return html`<${ErrorBox} error=${error} />`;
  const current = (data || []).filter((a) => a.classes?.academic_years?.is_current);
  return html`<div class="card"><h2>My classes</h2>
    ${current.length === 0 ? html`<${Empty}>You have not been given a class yet. The Head Teacher assigns classes.</${Empty}>`
      : html`<ul class="list">${current.map((a) => html`<li><a class="row-link" href=${"#/students?class=" + a.classes.id}>
          <span class="grow"><span class="title">${a.classes.name}</span>
          <span class="sub">${a.is_class_teacher ? "Class teacher" : ""}${a.subjects ? (a.is_class_teacher ? ", " : "") + a.subjects.name : (a.is_class_teacher ? "" : "All subjects")}</span></span>
          <span class="chev">›</span></a></li>`)}</ul>`}
  </div>`;
}

function MyChildren({ me }) {
  const { data, error, loading } = useLoad(() => q(sb.from("students")
    .select("id, first_name, middle_name, last_name, photo_path, admission_number, status, classes(name)")
    .order("first_name")));
  if (loading) return html`<${Loading} />`;
  if (error) return html`<${ErrorBox} error=${error} />`;
  return html`<div class="card"><h2>My children</h2>
    ${data.length === 0 ? html`<${Empty}>No children are linked to your account yet. Please contact the school office.</${Empty}>`
      : html`<ul class="list">${data.map((s) => html`<li><a class="row-link" href=${"#/students/" + s.id}>
          <${Avatar} name=${studentName(s)} path=${s.photo_path} />
          <span class="grow"><span class="title">${studentName(s)}</span>
          <span class="sub">${s.classes?.name || "No class"} · ${s.admission_number}</span></span><span class="chev">›</span></a></li>`)}</ul>`}
    <p class="small muted">Attendance, report cards and fee statements will appear here as the school turns them on.</p>
  </div>`;
}

export function Dashboard({ me }) {
  const first = (me.profile?.full_name || "").split(" ")[0];
  return html`
    <${PageHead} title=${`${greeting()}${first ? ", " + first : ""}`} />
    <div style="margin-top:-12px"><${TermLine} /></div>
    <p class="small muted" style="margin-top:-8px">Signed in as ${[...me.can.roles].map((r) => html`<${Badge} kind="blue">${ROLE_LABELS[r]}</${Badge}> `)}</p>
    ${(me.can.manage || me.can.accountant) && html`<${SchoolSummary} me=${me} />`}
    ${me.can.accountant && !me.can.manage && html`<div class="alert info" style="margin-top:14px">Fees, payments and receipts arrive in Phase 3 of the portal.</div>`}
    ${me.can.teacher && html`<div style="margin-top:14px"><${TeacherClasses} me=${me} /></div>`}
    ${me.can.parent && html`<div style="margin-top:14px"><${MyChildren} me=${me} /></div>`}
  `;
}
