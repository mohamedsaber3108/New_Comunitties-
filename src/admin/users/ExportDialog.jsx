/* eslint-disable react/prop-types */
// CSV export of the users that match the list filters. A reason is required and
// is stored in the audit log. The server supports only some filters, so the
// dialog says which of the current filters are not applied.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { adminDeps } from "../bridge.js";
import { useToast } from "../../ui.jsx";
import { ActionDialog } from "./ActionDialog.jsx";
import { postForFile } from "./download.js";
import { errMsg } from "./text.js";

// List filter -> export body. q, plan and tag have no export counterpart.
export function exportBody(filters, reason) {
  const b = { reason };
  if (filters.role) b.role = filters.role;
  if (filters.status) b.status = filters.status;
  if (filters.persona) b.persona = filters.persona;
  if (filters.emailVerified) b.emailVerified = filters.emailVerified === "true";
  if (filters.joinFrom) b.createdFrom = `${filters.joinFrom}T00:00:00.000Z`;
  if (filters.joinTo) b.createdTo = `${filters.joinTo}T23:59:59.999Z`;
  return b;
}

export function ExportDialog({ filters, onClose }) {
  const { useApp, useText } = adminDeps();
  const { user: viewer, lang } = useApp();
  const [, L] = useText();
  const toast = useToast();
  const skipped = ["q", "plan", "tag"].filter((k) => filters[k]);
  const names = { q: L("البحث", "search text"), plan: L("الخطة", "plan"), tag: L("الوسم", "tag") };

  async function run(x) {
    try {
      await postForFile("/admin/users/export", exportBody(filters, x.reason));
      toast.show({ kind: "success", text: L("نُزِّل ملف المستخدمين.", "The users file was downloaded.") });
      onClose();
      return "";
    } catch (e) {
      return errMsg(e.message, L, lang);
    }
  }
  return (
    <ActionDialog
      title={L("تصدير المستخدمين (CSV)", "Export users (CSV)")}
      body={L(
        `سيُنزَّل ملف بالمستخدمين المطابقين للتصفية الحالية، حتى 5000 صف. ${viewer.role === "super_admin" ? "" : "البريد والهاتف مخفيان لأنك لست مديرًا عامًا. "}يُسجَّل التصدير مع السبب.`,
        `This downloads the users that match the current filters, up to 5000 rows. ${viewer.role === "super_admin" ? "" : "Email and phone are masked because you are not a super admin. "}The export is logged with the reason.`,
      )}
      note={
        skipped.length
          ? L(`لا يطبّق التصدير: ${skipped.map((k) => names[k]).join("، ")}.`, `The export does not apply: ${skipped.map((k) => names[k]).join(", ")}.`)
          : null
      }
      reasonRequired
      confirmLabel={L("تصدير", "Export")}
      onConfirm={run}
      onClose={onClose}
    />
  );
}
