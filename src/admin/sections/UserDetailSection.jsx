// /admin/users/:id: a placeholder until the user detail page lands.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { Link, useParams } from "react-router-dom";
import { adminDeps } from "../bridge.js";

export default function UserDetailSection() {
  const { useText, Empty } = adminDeps();
  const [, L] = useText();
  const { id } = useParams();
  return (
    <div data-user-id={id}>
      <Empty
        title={L("صفحة المستخدم قريبًا", "User page coming soon")}
        body={L("ستظهر هنا تفاصيل المستخدم وجلساته ومدفوعاته وسجله.", "User details, sessions, payments and history will appear here.")}
      />
      <p>
        <Link to="/admin/users">{L("العودة إلى المستخدمين", "Back to users")}</Link>
      </p>
    </div>
  );
}
