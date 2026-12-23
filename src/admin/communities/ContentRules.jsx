// /admin/content/rules: keyword and link-domain rules. "hold" keeps a new post
// or comment for a moderator; "flag" publishes it and marks it in the queue.
// The test box asks the server, which uses the same matcher as posting.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useState } from "react";
import { Filter } from "lucide-react";
import { Empty } from "../../ui.jsx";
import { BackLink, ConfirmDialog, useKit } from "./kit.jsx";

const BLANK = { kind: "keyword", pattern: "", language: "any", action: "hold" };

export default function ContentRules() {
  const { L, api, useData, Loadable, stateOf, fail, celebrate } = useKit();
  const [refresh, setRefresh] = useState(0);
  const list = useData("/admin/content-rules", refresh);
  const items = list.data?.items || [];
  const [form, setForm] = useState(BLANK);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState(null);
  const [sample, setSample] = useState("");
  const [result, setResult] = useState(null);
  const [testing, setTesting] = useState(false);

  const kindName = (k) => (k === "keyword" ? L("كلمة مفتاحية", "Keyword") : L("نطاق رابط", "Link domain"));
  const langName = (l) => ({ ar: L("العربية", "Arabic"), en: L("الإنجليزية", "English"), any: L("أي لغة", "Any language") })[l];
  const actionName = (a) => (a === "hold" ? L("تعليق للمراجعة", "Hold for review") : L("وسم فقط", "Flag only"));
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function startEdit(r) {
    setEditing(r.id);
    setForm({ kind: r.kind, pattern: r.pattern, language: r.language, action: r.action });
    setError("");
    document.getElementById("rule-pattern")?.focus();
  }
  function reset() {
    setEditing(null);
    setForm(BLANK);
    setError("");
  }

  async function save(e) {
    e.preventDefault();
    if (form.pattern.trim().length < 2) {
      setError(L("اكتب نمطًا من حرفين على الأقل.", "Enter a pattern of at least 2 characters."));
      document.getElementById("rule-pattern")?.focus();
      return;
    }
    setError("");
    setBusy(true);
    try {
      const body = JSON.stringify({ ...form, pattern: form.pattern.trim() });
      if (editing) await api(`/admin/content-rules/${editing}`, { method: "PATCH", body });
      else await api("/admin/content-rules", { method: "POST", body });
      celebrate(editing ? L("حُفظت القاعدة", "Rule saved") : L("أُضيفت القاعدة", "Rule added"));
      reset();
      setRefresh((n) => n + 1);
    } catch (err) {
      if (err.message === "invalid_pattern") setError(form.kind === "link-domain" ? L("اكتب نطاقًا مثل example.com", "Enter a domain such as example.com") : L("النمط غير صالح.", "That pattern is not valid."));
      else fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const r = del;
    setBusy(true);
    try {
      await api(`/admin/content-rules/${r.id}`, { method: "DELETE" });
      celebrate(L("حُذفت القاعدة", "Rule deleted"));
      if (editing === r.id) reset();
      setRefresh((n) => n + 1);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
      setDel(null);
    }
  }

  async function test(e) {
    e.preventDefault();
    if (!sample.trim()) return;
    setTesting(true);
    setResult(null);
    try {
      setResult(await api("/admin/content-rules/test", { method: "POST", body: JSON.stringify({ text: sample }) }));
    } catch (err) {
      fail(err);
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="comm-admin">
      <BackLink to="/admin/content">{L("العودة إلى قائمة المحتوى", "Back to the content queue")}</BackLink>
      <form className="settings-form comm-form" onSubmit={save} noValidate aria-label={editing ? L("تعديل قاعدة", "Edit rule") : L("إضافة قاعدة", "Add a rule")}>
        <h2>{editing ? L("تعديل القاعدة", "Edit rule") : L("إضافة قاعدة", "Add a rule")}</h2>
        <div className="form-columns">
          <label>
            {L("النوع", "Kind")}
            <select value={form.kind} onChange={set("kind")}>
              <option value="keyword">{kindName("keyword")}</option>
              <option value="link-domain">{kindName("link-domain")}</option>
            </select>
          </label>
          <label>
            {form.kind === "keyword" ? L("الكلمة", "Keyword") : L("النطاق", "Domain")}
            <input
              id="rule-pattern"
              dir="auto"
              value={form.pattern}
              onChange={set("pattern")}
              maxLength={100}
              aria-invalid={error ? "true" : undefined}
              aria-describedby={error ? "rule-pattern-error" : undefined}
              placeholder={form.kind === "keyword" ? "" : "example.com"}
            />
            {error && (
              <small id="rule-pattern-error" className="comm-error" role="alert">
                {error}
              </small>
            )}
          </label>
          <label>
            {L("اللغة", "Language")}
            <select value={form.language} onChange={set("language")}>
              {["any", "ar", "en"].map((l) => (
                <option key={l} value={l}>
                  {langName(l)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {L("الإجراء", "Action")}
            <select value={form.action} onChange={set("action")}>
              {["hold", "flag"].map((a) => (
                <option key={a} value={a}>
                  {actionName(a)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="comm-actions">
          <button type="submit" className="button" disabled={busy}>
            {editing ? L("حفظ", "Save") : L("إضافة", "Add")}
          </button>
          {editing && (
            <button type="button" className="button button-outline" onClick={reset}>
              {L("إلغاء التعديل", "Cancel edit")}
            </button>
          )}
        </div>
      </form>

      <Loadable {...stateOf(list)}>
        {items.length === 0 ? (
          <Empty icon={Filter} title={L("لا توجد قواعد", "No rules yet")} body={L("أضف كلمة أو نطاقًا لتعليق المحتوى أو وسمه.", "Add a keyword or domain to hold or flag content.")} />
        ) : (
          <div className="comm-table-wrap">
            <table className="comm-table">
              <caption className="sr-only">{L("قواعد المحتوى", "Content rules")}</caption>
              <thead>
                <tr>
                  <th scope="col">{L("النمط", "Pattern")}</th>
                  <th scope="col">{L("النوع", "Kind")}</th>
                  <th scope="col">{L("اللغة", "Language")}</th>
                  <th scope="col">{L("الإجراء", "Action")}</th>
                  <th scope="col">{L("إجراءات", "Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id} data-pattern={r.pattern}>
                    <th scope="row" dir="auto">
                      {r.pattern}
                    </th>
                    <td>{kindName(r.kind)}</td>
                    <td>{langName(r.language)}</td>
                    <td>
                      <span className={`comm-badge${r.action === "hold" ? " is-warn" : ""}`}>{actionName(r.action)}</span>
                    </td>
                    <td>
                      <div className="comm-actions">
                        <button type="button" className="button button-outline" onClick={() => startEdit(r)} aria-label={`${L("تعديل", "Edit")} ${r.pattern}`}>
                          {L("تعديل", "Edit")}
                        </button>
                        <button type="button" className="button button-outline" onClick={() => setDel(r)} aria-label={`${L("حذف", "Delete")} ${r.pattern}`}>
                          {L("حذف", "Delete")}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Loadable>

      <form className="settings-form comm-form" onSubmit={test} aria-label={L("اختبار القواعد", "Test the rules")}>
        <h2>{L("اختبر نصًا", "Test a text")}</h2>
        <label>
          {L("نص تجريبي", "Sample text")}
          <textarea dir="auto" value={sample} onChange={(e) => setSample(e.target.value)} maxLength={3000} />
        </label>
        <div className="comm-actions">
          <button type="submit" className="button button-outline" disabled={testing || !sample.trim()}>
            {testing ? L("جارٍ الاختبار…", "Testing…") : L("اختبر", "Test")}
          </button>
        </div>
        <div role="status" aria-live="polite" className="comm-test-result">
          {result &&
            (result.decision ? (
              <>
                <strong>
                  {result.decision === "hold"
                    ? L("سيُعلَّق هذا النص للمراجعة.", "This text would be held for review.")
                    : L("سيُنشر هذا النص مع وسمه.", "This text would be published and flagged.")}
                </strong>
                <ul>
                  {result.matches.map((m) => (
                    <li key={m.id} dir="auto">
                      {kindName(m.kind)}: {m.pattern} ({actionName(m.action)})
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <strong>{L("لا تنطبق أي قاعدة. سيُنشر النص عادة.", "No rule matches. The text would be published normally.")}</strong>
            ))}
        </div>
      </form>

      {del && (
        <ConfirmDialog
          title={L("حذف القاعدة؟", "Delete this rule?")}
          lines={[`${kindName(del.kind)}: ${del.pattern}`, L("لن تؤثر على المحتوى الموجود.", "Existing content is not changed.")]}
          confirmLabel={L("حذف", "Delete")}
          cancelLabel={L("إلغاء", "Cancel")}
          busy={busy}
          onCancel={() => setDel(null)}
          onConfirm={remove}
        />
      )}
    </div>
  );
}
