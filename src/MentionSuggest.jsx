/* eslint-disable react/prop-types -- props are documented in the comment above MentionSuggest; the app has no PropTypes dependency. */
import React, { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { activeMention, mentionParts } from "./mentions.js";
import { hashtagParts } from "./hashtags.js";

// Renders plain text with @mentions as styled spans (React text nodes only).
// #hashtags in the same text become links to /tags/<tag> (round 8). Pass
// links={false} inside another link (nested anchors are invalid): the tag is
// then styled but not clickable.
export function MentionText({ text, links = true }) {
  return mentionParts(text).map((p, i) =>
    p.mention ? (
      <span className="mention" key={i} dir="auto">
        {p.text}
      </span>
    ) : (
      <React.Fragment key={i}>
        {hashtagParts(p.text).map((h, j) =>
          h.tag && !links ? (
            <span className="hashtag" key={j} dir="auto">
              {h.text}
            </span>
          ) : h.tag ? (
            <Link to={`/tags/${encodeURIComponent(h.tag)}`} className="hashtag" key={j} dir="auto" onClick={(e) => e.stopPropagation()}>
              {h.text}
            </Link>
          ) : (
            <React.Fragment key={j}>{h.text}</React.Fragment>
          ),
        )}
      </React.Fragment>
    ),
  );
}

// Autocomplete for a textarea/input the parent owns.
//   inputRef  ref of the field        value/onChange  its controlled state
//   search    async (q) => [{ id, name, username }]   (max 5 are shown)
//   L         the (ar, en) text picker
// Keyboard: ArrowUp/Down move, Enter or Tab pick, Escape closes. The field
// keeps focus; the list is a listbox linked with aria-activedescendant.
export function MentionSuggest({ inputRef, value, onChange, search, L }) {
  const listId = useId();
  const [items, setItems] = useState([]);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const stateRef = useRef({});
  useEffect(() => {
    stateRef.current = { items, active, open, value };
  });

  // Work out the mention being typed whenever the value changes.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return undefined;
    const m = activeMention(value, el.selectionStart ?? value.length);
    if (!m || m.query.length < 1) {
      setOpen(false);
      return undefined;
    }
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const found = ((await search(m.query)) || []).slice(0, 5);
        if (!live) return;
        setItems(found);
        setActive(0);
        setOpen(found.length > 0);
      } catch {
        if (live) setOpen(false);
      }
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [value, inputRef, search]);

  function pick(item) {
    const el = inputRef.current;
    if (!el) return;
    const caret = el.selectionStart ?? value.length;
    const m = activeMention(value, caret);
    if (!m) return;
    const next = `${value.slice(0, m.start)}@${item.username} ${value.slice(caret)}`;
    onChange(next);
    setOpen(false);
    const pos = m.start + item.username.length + 2;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  }

  // Keys are handled on the field itself, only while the list is open.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return undefined;
    const onKey = (e) => {
      const s = stateRef.current;
      if (!s.open || !s.items.length) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const d = e.key === "ArrowDown" ? 1 : -1;
        setActive((i) => (i + d + s.items.length) % s.items.length);
      } else if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pick(s.items[s.active]);
      } else if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  });

  // Link the field to the list for screen readers.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.setAttribute("aria-autocomplete", "list");
    el.setAttribute("aria-controls", listId);
    if (open) el.setAttribute("aria-activedescendant", `${listId}-${active}`);
    else el.removeAttribute("aria-activedescendant");
  });

  if (!open) return <span id={listId} hidden />;
  return (
    <ul
      id={listId}
      className="mention-list"
      role="listbox"
      aria-label={L("اقتراحات الأعضاء", "Member suggestions")}
    >
      {items.map((it, i) => (
        <li
          key={it.id}
          id={`${listId}-${i}`}
          role="option"
          aria-selected={i === active}
          className={i === active ? "active" : ""}
          onMouseDown={(e) => {
            e.preventDefault();
            pick(it);
          }}
        >
          <strong dir="auto">{it.name}</strong> <span dir="ltr">@{it.username}</span>
        </li>
      ))}
    </ul>
  );
}
