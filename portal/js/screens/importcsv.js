// Import pupils from a CSV file (for example, exported from Excel or Google Sheets).
import { useState, useMemo } from "preact/hooks";
import { html, sb, toast, parseDate, downloadCsv, friendlyError, go } from "../lib.js";
import { PageHead, ErrorBox, Badge } from "../ui.js";
import { useCurrentClasses } from "./students.js";

const COLUMNS = [
  ["first_name", "First name", true], ["middle_name", "Middle name"], ["last_name", "Last name", true],
  ["gender", "Gender"], ["date_of_birth", "Date of birth"], ["class", "Class", true],
  ["admission_number", "Admission number"], ["admission_date", "Admission date"], ["home_address", "Home address"],
  ["guardian_name", "Guardian name"], ["guardian_relationship", "Guardian relationship"],
  ["guardian_phone", "Guardian phone"], ["guardian_email", "Guardian email"],
];
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z]/g, "");
const normClass = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const HEADER_MAP = Object.fromEntries(COLUMNS.flatMap(([k, label]) => [[norm(k), k], [norm(label), k]]));

export function ImportScreen({ me }) {
  const classes = useCurrentClasses();
  const [rows, setRows] = useState(null);
  const [fileName, setFileName] = useState("");
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [serverErrors, setServerErrors] = useState([]);
  if (!me.can.manage) return html`<div class="alert error">You don't have permission to import pupils.</div>`;

  const classNames = new Set((classes.data || []).flatMap((c) => [normClass(c.name), normClass(c.class_levels?.short_name), normClass(c.class_levels?.name)]));
  const template = () => downloadCsv("student-import-template.csv", [
    COLUMNS.map(([, label]) => label),
    ["Ama", "", "Example", "Female", "14/03/2021", "KG 1", "", "07/09/2026", "Near the clinic, Low-Cost", "Example Guardian", "Mother", "024 000 0000", ""],
  ]);

  const validate = (r) => {
    const problems = [];
    if (!r.first_name) problems.push("First name missing");
    if (!r.last_name) problems.push("Last name missing");
    if (!r.class) problems.push("Class missing");
    else if (!classNames.has(normClass(r.class))) problems.push(classes.data ? `Class "${r.class}" not found this year` : "Checking classes…");
    if (r.date_of_birth && !parseDate(r.date_of_birth)) problems.push("Date of birth not DD/MM/YYYY");
    if (r.admission_date && !parseDate(r.admission_date)) problems.push("Admission date not DD/MM/YYYY");
    if (r.gender && !/^(f|m|female|male)$/i.test(r.gender)) problems.push("Gender must be Female or Male");
    if (r.guardian_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.guardian_email)) problems.push("Guardian email not valid");
    return problems;
  };

  const pick = (e) => {
    const file = e.target.files[0]; e.target.value = "";
    setErr(null); setServerErrors([]); setRows(null);
    if (!file) return;
    if (!/\.csv$/i.test(file.name)) { setErr("Choose a .csv file. In Excel or Google Sheets use File › Download › CSV."); return; }
    setFileName(file.name);
    window.Papa.parse(file, {
      header: true, skipEmptyLines: "greedy",
      transformHeader: (h) => HEADER_MAP[norm(h)] || "_ignored_" + norm(h),
      complete: (res) => {
        if (!res.data.length) { setErr("That file has no rows."); return; }
        if (res.data.length > 1000) { setErr("Import up to 1,000 pupils at a time. Split the file."); return; }
        const found = Object.keys(res.data[0]);
        if (!found.includes("first_name") || !found.includes("last_name")) { setErr("The file needs 'First name' and 'Last name' columns. Download the template to see the layout."); return; }
        setRows(res.data.map((r, i) => {
          const clean = Object.fromEntries(COLUMNS.map(([k]) => [k, String(r[k] ?? "").trim()]));
          return { n: i + 1, data: clean };
        }));
      },
      error: () => setErr("Could not read that file. Save it again as CSV (UTF-8) and retry."),
    });
  };

  // Re-checked whenever the class list arrives, so a fast file pick can't skip the class check.
  const checked = useMemo(() => (rows || []).map((r) => ({ ...r, problems: validate(r.data) })), [rows, classes.data]);
  const bad = checked.filter((r) => r.problems.length);
  const run = async () => {
    setBusy(true); setErr(null); setServerErrors([]);
    const payload = rows.map(({ data: d }) => ({ ...d, date_of_birth: parseDate(d.date_of_birth) || "", admission_date: parseDate(d.admission_date) || "" }));
    const { data, error } = await sb.rpc("import_students", { p_rows: payload });
    setBusy(false);
    if (error) {
      if (error.message === "IMPORT_FAILED") {
        try { setServerErrors(JSON.parse(error.details)); } catch (_) { setServerErrors([]); }
        setErr("Nothing was imported. Fix the rows below and try again.");
      } else setErr(friendlyError(error));
      return;
    }
    toast(`${data.created} pupils imported.`);
    go("/students");
  };

  return html`
    <${PageHead} title="Import students" />
    <div class="card"><h2>1. Prepare the file</h2>
      <p>Use one row per pupil. Required columns: <strong>First name, Last name, Class</strong>. Dates as DD/MM/YYYY.
      Adding a guardian's name and phone links them automatically; brothers and sisters with the same guardian phone share one guardian record.</p>
      <button class="btn btn-line" onClick=${template}>Download template</button></div>
    <div class="card"><h2>2. Choose the file</h2>
      <label class="btn btn-primary" style="cursor:pointer">Choose CSV file<input type="file" accept=".csv,text/csv" class="hidden" onChange=${pick} /></label>
      ${fileName && html`<p class="small muted">${fileName}</p>`}</div>
    <${ErrorBox} error=${err} />
    ${serverErrors.length > 0 && html`<div class="card"><h3>Problems found by the database</h3><ul>${serverErrors.map((e) => html`<li>Row ${e.row}: ${e.error}</li>`)}</ul></div>`}
    ${rows && html`<div class="card"><h2>3. Check and import</h2>
      <p>${rows.length} row(s). ${bad.length ? html`<${Badge} kind="red">${bad.length} with problems</${Badge}>` : html`<${Badge} kind="green">All rows look fine</${Badge}>`}</p>
      <div class="table-wrap"><table class="data stack"><thead><tr><th>#</th><th>Name</th><th>Class</th><th>Date of birth</th><th>Guardian</th><th>Check</th></tr></thead><tbody>
        ${checked.map((r) => html`<tr><td data-label="#">${r.n}</td><td data-label="Name">${r.data.first_name} ${r.data.last_name}</td><td data-label="Class">${r.data.class}</td>
          <td data-label="Date of birth">${r.data.date_of_birth}</td><td data-label="Guardian">${r.data.guardian_name} ${r.data.guardian_phone}</td>
          <td data-label="Check">${r.problems.length ? html`<span style="color:var(--danger);font-weight:700">${r.problems.join("; ")}</span>` : "OK"}</td></tr>`)}
      </tbody></table></div>
      <div class="actions"><button class="btn btn-primary" onClick=${run} disabled=${busy || bad.length > 0 || !classes.data}>${busy ? "Importing…" : `Import ${rows.length} pupils`}</button></div>
      <p class="small muted">All rows are saved together, or none are, so a failed import can simply be fixed and run again.</p>
    </div>`}`;
}
