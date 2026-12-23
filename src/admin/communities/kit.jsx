/* eslint-disable react/prop-types */
// Small helpers shared by the community admin pages: the bridge dependencies,
// a confirmation dialog, a back link and a pager. Shared components (Loadable,
// useData, Tabs, toasts, Dialog) are reused, not copied.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React, { useRef } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Dialog } from "../../ui.jsx";
import { adminDeps } from "../bridge.js";

export function useKit() {
  const d = adminDeps();
  const [t, L] = d.useText();
  const { setToast, celebrate, lang, user } = d.useApp();
  const fail = (e) => (CODES[e?.message] ? setToast({ kind: "error", text: codeText(e.message, lang) }) : setToast(e?.message || "request_failed"));
  return { ...d, t, L, lang, user, setToast, celebrate, fail };
}

export function BackLink({ to, children }) {
  return (
    <p className="comm-back">
      <Link to={to}>
        <ArrowLeft size={14} aria-hidden="true" /> {children}
      </Link>
    </p>
  );
}

// Modal confirmation. Cancel has the first focus; Esc cancels. `children` may
// hold extra fields (for example a two-step code).
export function ConfirmDialog({ title, lines = [], confirmLabel, cancelLabel, onConfirm, onCancel, busy, children }) {
  const cancelRef = useRef(null);
  return (
    <Dialog
      className="perk-apply-panel"
      role="alertdialog"
      aria-labelledby="comm-confirm-title"
      aria-describedby="comm-confirm-body"
      initialFocusRef={cancelRef}
      onClose={onCancel}
    >
      <button type="button" className="perk-panel-scrim" tabIndex={-1} aria-hidden="true" onClick={onCancel} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onConfirm();
        }}
      >
        <h2 id="comm-confirm-title">{title}</h2>
        <div id="comm-confirm-body">
          {lines.map((line, i) => (
            <p key={i} dir="auto">
              {line}
            </p>
          ))}
        </div>
        {children}
        <div>
          <button type="submit" className="button" disabled={busy}>
            {confirmLabel}
          </button>{" "}
          <button type="button" className="button button-outline" ref={cancelRef} onClick={onCancel}>
            {cancelLabel}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function Pager({ page, pageSize, total, onPage }) {
  const { L } = useKit();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav className="pagination-row" aria-label={L("الصفحات", "Pages")}>
      <button type="button" className="button button-outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        {L("السابق", "Prev")}
      </button>
      <span role="status">
        {page} / {pages}
      </span>
      <button type="button" className="button button-outline" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        {L("التالي", "Next")}
      </button>
    </nav>
  );
}

// Plain words for the codes these pages can get back, in both languages.
const CODES = {
  invalid_slug: ["المعرّف: حروف إنجليزية صغيرة وأرقام وشرطات (2 إلى 64).", "Slug: lowercase letters, digits and dashes (2 to 64)."],
  slug_taken: ["هذا المعرّف مستخدم.", "That slug is already used."],
  invalid_name: ["الاسم من حرفين على الأقل بالعربية والإنجليزية.", "Give a name of at least 2 characters in Arabic and English."],
  invalid_color: ["اختر لونًا من القائمة.", "Pick a colour from the palette."],
  invalid_cover: ["صورة الغلاف غير صالحة.", "The cover image is not valid."],
  invalid_visibility: ["قيمة الظهور غير صالحة.", "Invalid visibility."],
  slug_immutable: ["لا يمكن تغيير المعرّف.", "The slug cannot be changed."],
  already_archived: ["المجتمع مؤرشف بالفعل.", "Already archived."],
  not_archived: ["المجتمع غير مؤرشف.", "Not archived."],
  last_owner: ["لا يمكن إزالة آخر مالك.", "You cannot remove the last owner."],
  user_not_found: ["لم يُعثر على العضو.", "Member not found."],
  community_owner_required: ["تحتاج أن تكون مالك المجتمع.", "You need to own this community."],
  rule_exists: ["هذه القاعدة موجودة.", "That rule already exists."],
  rule_limit: ["وصلت للحد الأقصى من القواعد.", "Rule limit reached."],
  invalid_pattern: ["النمط غير صالح.", "That pattern is not valid."],
  batch_too_large: ["الحد الأقصى 50 عنصرًا.", "At most 50 items at once."],
  invalid_mfa_code: ["رمز التحقق غير صحيح.", "The two-step code is wrong."],
  mfa_code_required: ["أدخل رمز التحقق بخطوتين.", "Enter your two-step code."],
  page_too_deep: ["الصفحة بعيدة جدًا. ضيّق الفلاتر.", "Too deep. Narrow the filters."],
  invalid_date: ["التاريخ غير صالح.", "Invalid date."],
  invalid_text: ["اكتب نصًا.", "Enter some text."],
  not_found: ["غير موجود.", "Not found."],
  forbidden: ["غير مسموح.", "Not allowed."],
  invalid_state: ["حالة العنصر لا تسمح بهذا الإجراء.", "Its state does not allow this."],
  state_changed: ["تغيّرت حالة العنصر.", "Its state changed."],
  failed: ["فشل.", "Failed."],
};
export const codeText = (code, lang) => {
  const e = CODES[code];
  return e ? e[lang === "ar" ? 0 : 1] : code;
};

// Re-encode in the browser (caps size, drops metadata) like the post composer.
export function resizeToDataUrl(file, max = 1600) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("invalid_image"));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.9));
      };
      img.onerror = () => reject(new Error("invalid_image"));
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export const fmtDate = (d, lang) => (d ? new Date(d).toLocaleString(lang === "ar" ? "ar-EG" : "en-GB") : "");
