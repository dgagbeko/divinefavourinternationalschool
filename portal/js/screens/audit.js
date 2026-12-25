// Audit log: who changed what, and when. Read-only.
import { useState } from "preact/hooks";
import { html, sb, q, fmtDateTime, parseDate } from "../lib.js";
import { useLoad, Loading, ErrorBox, Empty, PageHead, Field } from "../ui.js";

const TABLE_LABELS = {
  students: "Pupils", student_medical: "Medical notes", guardians: "Guardians", student_guardians: "Pupil–guardian links",
  emergency_contacts: "Emergency contacts", student_documents: "Documents", consents: "Consent", staff: "Staff",
  staff_assignments: "Class assignments", user_roles: "Roles", profiles: "Accounts", accounts: "Accounts",
  school_settings: "Settings", academic_years: "Academic years", terms: "Terms", class_levels: "Class levels",
  classes: "Classes", subjects: "Subjects", class_level_subjects: "Subjects by level",
};
const ACTION_LABELS = { INSERT: "Added", UPDATE: "Changed", DELETE: "Deleted", INVITE: "Invited", ROLES_CHANGED: "Roles changed",
  ACCOUNT_DEACTIVATED: "Deactivated", ACCOUNT_REACTIVATED: "Reactivated", INVITE_RESENT: "Invite resent", PASSWORD_RESET_SENT: "Reset sent", MFA_RESET: "2-step reset" };
const HIDE = new Set(["updated_at", "created_at"]);

function changes(row) {
  if (row.action === "UPDATE" && row.old_data && row.new_data) {
    return Object.keys(row.new_data).filter((k) => !HIDE.has(k) && JSON.stringify(row.old_data[k]) !== JSON.stringify(row.new_data[k]))
      .map((k) => html`<div class="diff"><strong>${k.replace(/_/g, " ")}:</strong> <del>${String(row.old_data[k] ?? "—")}</del> → <ins>${String(row.new_data[k] ?? "—")}</ins></div>`);
  }
  const d = row.new_data || row.old_data || {};
  const label = d.first_name ? `${d.first_name} ${d.last_name || ""}` : d.full_name || d.name || d.role || d.email || "";
  return label ? html`<div class="diff">${label}</div>` : null;
}

export function AuditScreen({ me }) {
  const [table, setTable] = useState("");
  const [from, setFrom] = useState("");
  const [limit, setLimit] = useState(100);
  const people = useLoad(() => q(sb.from("profiles").select("id, full_name")).then((r) => Object.fromEntries(r.map((p) => [p.id, p.full_name]))));
  const log = useLoad(() => {
    let query = sb.from("audit_log").select("*").order("at", { ascending: false }).limit(limit);
    if (table) query = query.eq("table_name", table);
    const f = parseDate(from); if (f) query = query.gte("at", f);
    return q(query);
  }, [table, from, limit]);
  if (!me.can.manage) return html`<div class="alert error">You don't have permission to view the audit log.</div>`;
  return html`
    <${PageHead} title="Audit log" />
    <p class="small muted" style="margin-top:-8px">Every change to pupils, guardians, staff, roles and settings is recorded here automatically. Entries can't be edited or deleted.</p>
    <div class="toolbar">
      <select aria-label="Type of record" value=${table} onChange=${(e) => setTable(e.target.value)}>
        <option value="">All records</option>${Object.entries(TABLE_LABELS).map(([k, v]) => html`<option value=${k}>${v}</option>`)}</select>
      <input type="text" aria-label="From date" placeholder="From DD/MM/YYYY" value=${from} onInput=${(e) => setFrom(e.target.value)} style="max-width:180px" />
    </div>
    <${ErrorBox} error=${log.error} onRetry=${log.reload} />
    ${log.loading ? html`<${Loading} />` : (log.data || []).length === 0 ? html`<${Empty}>No changes recorded.</${Empty}>` : html`<div class="card table-wrap">
      <table class="data stack"><thead><tr><th>When</th><th>Who</th><th>What</th><th>Details</th></tr></thead><tbody>
        ${log.data.map((r) => html`<tr><td data-label="When">${fmtDateTime(r.at)}</td>
          <td data-label="Who">${r.user_id ? (people.data?.[r.user_id] || "Unknown user") : "System"}</td>
          <td data-label="What">${ACTION_LABELS[r.action] || r.action} · ${TABLE_LABELS[r.table_name] || r.table_name}</td>
          <td data-label="Details">${changes(r)}</td></tr>`)}
      </tbody></table>
      ${log.data.length === limit && html`<div class="actions"><button class="btn btn-line btn-sm" onClick=${() => setLimit(limit + 200)}>Show more</button></div>`}
    </div>`}`;
}
