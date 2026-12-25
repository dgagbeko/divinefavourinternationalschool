// School settings (Super Admin).
import { useState } from "preact/hooks";
import { html, sb, q, toast, friendlyError, shrinkImage, CFG } from "../lib.js";
import { useLoad, Loading, ErrorBox, PageHead, Field } from "../ui.js";

const FIELDS = [
  ["school_name", "School name"], ["short_name", "Short name"], ["motto", "Motto"], ["address", "Address"],
  ["phone", "Phone"], ["email", "Email"], ["website", "Website"],
];

function preview(fmt, seq = 1) {
  const y = new Date().getFullYear();
  return (fmt || "").replace("{YYYY}", y).replace("{YY}", String(y).slice(2))
    .replace(/\{SEQ:(\d+)\}/, (_, w) => String(seq).padStart(Number(w), "0")).replace("{SEQ}", seq);
}

export function SettingsScreen({ me }) {
  const s = useLoad(() => q(sb.from("school_settings").select("*").eq("id", 1).single()));
  const [v, set] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  if (!me.can.superAdmin) return html`<div class="alert error">Only a Super Admin can change school settings.</div>`;
  if (s.loading) return html`<${Loading} />`;
  if (s.error) return html`<${ErrorBox} error=${s.error} onRetry=${s.reload} />`;
  const val = v || s.data;
  const f = (k) => (x) => set({ ...val, [k]: x });

  const save = async (e) => {
    e.preventDefault();
    setErr(null);
    for (const k of ["admission_number_format", "staff_number_format", "receipt_number_format"]) {
      if (!/\{SEQ(:\d+)?\}/.test(val[k] || "")) { setErr("Each number format must include {SEQ} or {SEQ:4}, which becomes the counting number."); return; }
    }
    const mins = Number(val.session_timeout_minutes);
    if (!Number.isInteger(mins) || mins < 5 || mins > 240) { setErr("Automatic sign-out must be between 5 and 240 minutes."); return; }
    setBusy(true);
    try {
      const row = {};
      [...FIELDS.map(([k]) => k), "admission_number_format", "staff_number_format", "receipt_number_format"].forEach((k) => { row[k] = (val[k] || "").trim() || null; });
      row.session_timeout_minutes = mins;
      await q(sb.from("school_settings").update(row).eq("id", 1));
      toast("Settings saved."); set(null); s.reload(); me.refresh();
    } catch (ex) { setErr(friendlyError(ex)); }
    setBusy(false);
  };

  const uploadLogo = async (e) => {
    const file = e.target.files[0]; e.target.value = "";
    if (!file) return;
    try {
      const blob = file.type === "image/svg+xml" ? file : await shrinkImage(file, 800, 0.9);
      const ext = file.type === "image/svg+xml" ? "svg" : "jpg";
      const path = `logo-${Date.now()}.${ext}`;
      const { error } = await sb.storage.from("school-assets").upload(path, blob, { contentType: blob.type || file.type });
      if (error) throw error;
      await q(sb.from("school_settings").update({ logo_path: path }).eq("id", 1));
      toast("Logo uploaded."); s.reload();
    } catch (ex) { toast(friendlyError(ex), "error"); }
  };
  const logoUrl = s.data.logo_path ? `${CFG.SUPABASE_URL}/storage/v1/object/public/school-assets/${s.data.logo_path}` : "../assets/img/crest.png";

  return html`
    <${PageHead} title="School settings" />
    <form onSubmit=${save} novalidate>
      <${ErrorBox} error=${err} />
      <div class="card"><h2>School details</h2><p class="small muted">Used on report cards, receipts and letters.</p>
        <div class="form-grid two">${FIELDS.map(([k, label]) => html`<${Field} label=${label} value=${val[k]} onInput=${f(k)} />`)}</div></div>
      <div class="card"><h2>Logo</h2>
        <div class="photo-edit"><img src=${logoUrl} alt="School logo" style="width:72px;height:auto" />
          <label class="btn btn-sm btn-line" style="cursor:pointer">Upload new logo<input type="file" accept="image/png,image/jpeg,image/svg+xml" class="hidden" onChange=${uploadLogo} /></label></div></div>
      <div class="card"><h2>Number formats</h2>
        <p class="small muted">Use {YYYY} for the year and {SEQ:4} for a 4-digit counting number. Numbers already given out never change.</p>
        <div class="form-grid">
          <${Field} label="Admission numbers" value=${val.admission_number_format} onInput=${f("admission_number_format")} hint=${"Next looks like: " + preview(val.admission_number_format)} />
          <${Field} label="Staff numbers" value=${val.staff_number_format} onInput=${f("staff_number_format")} hint=${"Looks like: " + preview(val.staff_number_format)} />
          <${Field} label="Receipt numbers (used from Phase 3)" value=${val.receipt_number_format} onInput=${f("receipt_number_format")} hint=${"Looks like: " + preview(val.receipt_number_format)} />
        </div></div>
      <div class="card"><h2>Security</h2>
        <${Field} label="Sign out automatically after this many minutes without activity" type="number" value=${val.session_timeout_minutes}
          onInput=${f("session_timeout_minutes")} inputmode="numeric" hint="Between 5 and 240. 30 is a good balance for shared phones." /></div>
      <div class="actions"><button class="btn btn-primary" type="submit" disabled=${busy || !v}>${busy ? "Saving…" : "Save settings"}</button>
        ${v && html`<button class="btn btn-line" type="button" onClick=${() => set(null)}>Undo changes</button>`}</div>
    </form>`;
}
