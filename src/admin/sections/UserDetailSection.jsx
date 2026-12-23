// /admin/users/:id (detail) and /admin/users/new (add user): the real pages
// live in src/admin/users/. The route decides which one shows.
// eslint-disable-next-line no-unused-vars -- classic JSX runtime needs React in scope
import React from "react";
import { useParams } from "react-router-dom";
import UserDetail from "../users/UserDetail.jsx";
import UserCreate from "../users/UserCreate.jsx";

export default function UserDetailSection() {
  const { id } = useParams();
  return id === "new" ? <UserCreate /> : <UserDetail key={id} />;
}
