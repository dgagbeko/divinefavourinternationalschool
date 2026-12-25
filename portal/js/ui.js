// Reusable screen pieces.
import { useState, useEffect, useCallback, useRef } from "preact/hooks";
import { html, friendlyError, initials, signedUrl } from "./lib.js";

let uid = 0;
const nextId = () => "f" + (++uid);

// Loads data and gives { data, error, loading, reload }.
export function useLoad(fn, deps = []) {
  const [state, set] = useState({ data: null, error: null, loading: true });
  const alive = useRef(true);
  const run = useCallback(async () => {
    set((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await fn();
      if (alive.current) set({ data, error: null, loading: false });
    } catch (e) {
      if (alive.current) set({ data: null, error: friendlyError(e), loading: false });
    }
  }, deps);
  useEffect(() => { alive.current = true; run(); return () => { alive.current = false; }; }, [run]);
  return { ...state, reload: run };
}

export function Loading({ text = "Loading…" }) { return html`<div class="loading" role="status">${text}</div>`; }
export function Empty({ children }) { return html`<div class="empty">${children}</div>`; }
export function ErrorBox({ error, onRetry }) {
  if (!error) return null;
  return html`<div class="alert error" role="alert">${error}
    ${onRetry && html` <button class="btn btn-sm btn-line" style="margin-left:8px" onClick=${onRetry}>Try again</button>`}</div>`;
}
export function Badge({ kind = "", children }) { return html`<span class="badge ${kind}">${children}</span>`; }

export function PageHead({ title, crumbs, children }) {
  return html`<div class="page-head">
    <div>${crumbs && html`<div class="crumbs">${crumbs}</div>`}<h1>${title}</h1></div>
    ${children && html`<div class="actions" style="margin:0">${children}</div>`}
  </div>`;
}

export function Field({ label, hint, error, type = "text", value, onInput, options, required, full, rows, ...rest }) {
  const id = useRef(nextId()).current;
  const common = { id, required, "aria-invalid": error ? "true" : undefined, ...rest };
  let control;
  if (type === "select") {
    control = html`<select ...${common} value=${value ?? ""} onChange=${(e) => onInput(e.target.value)}>
      ${(options || []).map((o) => html`<option value=${o.value}>${o.label}</option>`)}
    </select>`;
  } else if (type === "textarea") {
    control = html`<textarea ...${common} rows=${rows || 3} value=${value ?? ""} onInput=${(e) => onInput(e.target.value)}></textarea>`;
  } else if (type === "checkbox") {
    return html`<label class="check ${full ? "full" : ""}"><input type="checkbox" ...${common} checked=${!!value}
      onChange=${(e) => onInput(e.target.checked)} /> ${label}</label>`;
  } else {
    control = html`<input type=${type} ...${common} value=${value ?? ""} onInput=${(e) => onInput(e.target.value)} />`;
  }
  return html`<div class="field ${full ? "full" : ""}">
    <label for=${id}>${label}${required ? html` <span aria-hidden="true" style="color:var(--danger)">*</span>` : ""}</label>
    ${control}
    ${hint && html`<div class="hint">${hint}</div>`}
    ${error && html`<div class="err">${error}</div>`}
  </div>`;
}

export function Modal({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, []);
  return html`<div class="modal-backdrop" onClick=${(e) => e.target === e.currentTarget && onClose && onClose()}>
    <div class="modal" role="dialog" aria-modal="true" aria-label=${title}>
      <h2>${title}</h2>
      ${children}
    </div>
  </div>`;
}

// A form inside a dialog, with Save / Cancel, a busy state and error display.
export function FormModal({ title, submitLabel = "Save", danger, onSubmit, onClose, children }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try { await onSubmit(); onClose(); }
    catch (ex) { setErr(friendlyError(ex)); }
    finally { setBusy(false); }
  };
  return html`<${Modal} title=${title} onClose=${busy ? null : onClose}>
    <form onSubmit=${submit} novalidate>
      <${ErrorBox} error=${err} />
      <div class="form-grid">${children}</div>
      <div class="actions">
        <button class="btn ${danger ? "btn-danger" : "btn-primary"}" type="submit" disabled=${busy}>${busy ? "Saving…" : submitLabel}</button>
        <button class="btn btn-line" type="button" onClick=${onClose} disabled=${busy}>Cancel</button>
      </div>
    </form>
  </${Modal}>`;
}

export function Tabs({ tabs, active, onChange }) {
  return html`<div class="tabs" role="tablist">
    ${tabs.filter(Boolean).map((t) => html`<button type="button" role="tab" aria-selected=${active === t.id ? "true" : "false"}
      onClick=${() => onChange(t.id)}>${t.label}</button>`)}
  </div>`;
}

// Round photo or initials. Photos come through a short-lived signed link.
export function Avatar({ name, bucket = "student-photos", path, size = "" }) {
  const [url, setUrl] = useState(null);
  useEffect(() => { let on = true; setUrl(null); if (path) signedUrl(bucket, path, 600).then((u) => on && setUrl(u)); return () => { on = false; }; }, [path]);
  return html`<span class="avatar ${size}" aria-hidden="true">${url ? html`<img src=${url} alt="" />` : initials(name)}</span>`;
}

export function Facts({ items }) {
  return html`<dl class="facts">${items.filter((i) => i && i[1] !== undefined).map(([k, v]) =>
    html`<div><dt>${k}</dt><dd>${v === null || v === "" ? html`<span class="muted">Not recorded</span>` : v}</dd></div>`)}</dl>`;
}

export const STATUS_KIND = { active: "green", transferred: "blue", withdrawn: "red", graduated: "orange" };
export const STATUS_LABEL = { active: "Active", transferred: "Transferred", withdrawn: "Withdrawn", graduated: "Graduated" };
