/* eslint-disable react/prop-types -- props documented above RichEditor; the app has no PropTypes dependency. */
// eslint-disable-next-line no-unused-vars -- the build uses the classic JSX transform, which needs React in scope
import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { Bold, Italic, Link2, List, ListOrdered, Quote, Code } from "lucide-react";
import { activeMention } from "../mentions.js";
import { RICH_VERSION, safeHref, sanitizeRichDoc, richPlainText } from "../richText.js";
import "./rich-editor.css";

// -------------------------------------------------------------------------
// The rich composer (spec section 10, feature 7). This file and its CSS are a
// LAZY chunk: nothing here loads until a member focuses a composer (see
// RichField.jsx), so the entry bundle does not grow.
//
// It is a small contenteditable editor over a restricted set: bold, italic,
// inline code, links (https only), bullet and numbered lists, quote, code
// block and line breaks. Every block carries dir="auto", so each paragraph
// flips left-to-right or right-to-left on its own. Pasted and dropped content
// is inserted as plain text, so foreign markup never enters the editor. What
// leaves the editor is NOT its HTML: serialize() walks the DOM with an
// allow-list and sanitizeRichDoc() (the same function the server uses)
// produces the JSON document that is sent and stored.
//
//   <RichEditor
//     initialDoc   document to start from (or null)      resetKey  change to start again from initialDoc
//     onChange     ({ doc, text, empty, tooLong }) => void
//     maxChars     limit of the plain-text projection    search    async (q) => [{ id, name, username }]
//     label        accessible name of the editing area    placeholder
//     apiRef       ref that receives { insertText, focus }
//     autoFocus    focus on mount                        L  the (ar, en) text picker />
// -------------------------------------------------------------------------

const BLOCK_TAGS = new Set(["P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "PRE", "UL", "OL", "LI"]);

function inlineFrom(node, marks, href, out) {
  if (node.nodeType === 3) {
    if (node.nodeValue) out.push({ text: node.nodeValue, marks, ...(href ? { href } : {}) });
    return;
  }
  if (node.nodeType !== 1) return;
  const tag = node.tagName;
  if (tag === "BR") {
    out.push({ br: true });
    return;
  }
  let m = marks;
  let h = href;
  if (tag === "B" || tag === "STRONG") m = [...m, "bold"];
  else if (tag === "I" || tag === "EM") m = [...m, "italic"];
  else if (tag === "CODE") m = [...m, "code"];
  else if (tag === "A") h = node.getAttribute("href");
  for (const child of node.childNodes) inlineFrom(child, m, h, out);
}

const trimBr = (list) => {
  while (list.length && list[list.length - 1].br) list.pop();
  return list;
};
const inlinesOf = (node) => {
  const out = [];
  for (const child of node.childNodes) inlineFrom(child, [], null, out);
  return trimBr(out);
};

// DOM -> unsanitised document (sanitizeRichDoc then cleans it).
export function serialize(root) {
  const blocks = [];
  let pending = [];
  const flush = () => {
    if (pending.length) blocks.push({ type: "p", dir: "auto", content: trimBr(pending) });
    pending = [];
  };
  const walk = (parent) => {
    for (const node of parent.childNodes) {
      if (node.nodeType === 1 && BLOCK_TAGS.has(node.tagName)) {
        flush();
        const tag = node.tagName;
        if (tag === "BLOCKQUOTE") blocks.push({ type: "quote", dir: "auto", content: inlinesOf(node) });
        else if (tag === "PRE") blocks.push({ type: "code", dir: "auto", text: node.textContent.replace(/\n$/, "") });
        else if (tag === "UL" || tag === "OL")
          blocks.push({
            type: tag === "UL" ? "ul" : "ol",
            dir: "auto",
            items: [...node.children].filter((c) => c.tagName === "LI").map((li) => inlinesOf(li)),
          });
        else if (tag === "LI") blocks.push({ type: "ul", dir: "auto", items: [inlinesOf(node)] });
        else if ([...node.children].some((c) => BLOCK_TAGS.has(c.tagName))) walk(node);
        else blocks.push({ type: "p", dir: "auto", content: inlinesOf(node) });
      } else {
        inlineFrom(node, [], null, pending);
      }
    }
  };
  walk(root);
  flush();
  return { v: RICH_VERSION, blocks };
}

const el = (tag, attrs, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
  for (const k of kids) e.append(k);
  return e;
};

// Clean document -> DOM nodes (createElement and text nodes only; no innerHTML).
function inlineNodes(list) {
  return list.map((n) => {
    if (n.br) return document.createElement("br");
    let node = document.createTextNode(n.text);
    for (const m of n.marks || []) node = el(m === "bold" ? "strong" : m === "italic" ? "em" : "code", null, node);
    if (n.href && safeHref(n.href)) node = el("a", { href: safeHref(n.href) }, node);
    return node;
  });
}
export function fillEditor(root, doc) {
  root.replaceChildren();
  const blocks = doc?.blocks?.length ? doc.blocks : [{ type: "p", content: [] }];
  for (const b of blocks) {
    const dir = { dir: "auto" };
    if (b.type === "p") root.append(el("p", dir, ...(b.content.length ? inlineNodes(b.content) : [document.createElement("br")])));
    else if (b.type === "quote") root.append(el("blockquote", dir, ...inlineNodes(b.content)));
    else if (b.type === "code") root.append(el("pre", dir, document.createTextNode(b.text)));
    else root.append(el(b.type, dir, ...b.items.map((it) => el("li", dir, ...inlineNodes(it)))));
  }
}

const closest = (node, sel, root) => {
  let n = node && node.nodeType === 3 ? node.parentNode : node;
  while (n && n !== root) {
    if (n.nodeType === 1 && n.matches(sel)) return n;
    n = n.parentNode;
  }
  return null;
};

const TOOLS = [
  { id: "bold", icon: Bold, ar: "عريض", en: "Bold" },
  { id: "italic", icon: Italic, ar: "مائل", en: "Italic" },
  { id: "link", icon: Link2, ar: "رابط", en: "Link" },
  { id: "ul", icon: List, ar: "قائمة نقطية", en: "Bulleted list" },
  { id: "ol", icon: ListOrdered, ar: "قائمة مرقمة", en: "Numbered list" },
  { id: "quote", icon: Quote, ar: "اقتباس", en: "Quote" },
  { id: "code", icon: Code, ar: "كود", en: "Code" },
];

export default function RichEditor({ initialDoc = null, resetKey = 0, onChange, maxChars = 3000, search, label, placeholder, apiRef, autoFocus = true, L }) {
  const uid = useId();
  const rootRef = useRef(null);
  const toolbarRef = useRef(null);
  const savedRange = useRef(null);
  const stateRef = useRef({});
  const [empty, setEmpty] = useState(true);
  const [count, setCount] = useState(0);
  const [pressed, setPressed] = useState({});
  const [rove, setRove] = useState(0);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("https://");
  const [linkErr, setLinkErr] = useState(false);
  const [items, setItems] = useState([]);
  const [active, setActive] = useState(0);
  const [listOpen, setListOpen] = useState(false);
  const linkRef = useRef(null);

  const emit = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    root.querySelectorAll("p,div,blockquote,pre,ul,ol,li").forEach((n) => {
      if (n.getAttribute("dir") !== "auto") n.setAttribute("dir", "auto");
    });
    const r = sanitizeRichDoc(serialize(root), { maxChars: maxChars + 5000 });
    const doc = r.ok ? r.doc : { v: RICH_VERSION, blocks: [] };
    const text = r.ok ? richPlainText(doc) : "";
    setEmpty(!text.trim());
    setCount(text.length);
    onChange?.({ doc, text, empty: !text.trim(), tooLong: text.length > maxChars });
  }, [maxChars, onChange]);

  useEffect(() => {
    stateRef.current = { items, active, listOpen };
  });

  // Start (and restart) from the given document.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    try {
      document.execCommand("defaultParagraphSeparator", false, "p");
    } catch {
      /* older engines: Enter then makes a div, which serialize() also reads as a paragraph */
    }
    fillEditor(root, initialDoc);
    emit();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new resetKey restarts the editor
  }, [resetKey]);

  useEffect(() => {
    if (autoFocus) {
      const root = rootRef.current;
      root?.focus();
      // caret at the end of the restored text
      const s = window.getSelection();
      if (root && s) {
        const r = document.createRange();
        r.selectNodeContents(root);
        r.collapse(false);
        s.removeAllRanges();
        s.addRange(r);
      }
    }
  }, [autoFocus]);

  const restore = () => {
    const root = rootRef.current;
    root.focus();
    const s = window.getSelection();
    const r = savedRange.current;
    if (r && root.contains(r.commonAncestorContainer)) {
      s.removeAllRanges();
      s.addRange(r);
    }
  };

  const refreshPressed = useCallback(() => {
    const root = rootRef.current;
    const s = window.getSelection();
    if (!root || !s?.anchorNode || !root.contains(s.anchorNode)) return;
    savedRange.current = s.getRangeAt(0).cloneRange();
    const q = (c) => {
      try {
        return document.queryCommandState(c);
      } catch {
        return false;
      }
    };
    setPressed({
      bold: q("bold"),
      italic: q("italic"),
      ul: q("insertUnorderedList"),
      ol: q("insertOrderedList"),
      quote: !!closest(s.anchorNode, "blockquote", root),
      code: !!closest(s.anchorNode, "code,pre", root),
      link: !!closest(s.anchorNode, "a", root),
    });
  }, []);
  useEffect(() => {
    document.addEventListener("selectionchange", refreshPressed);
    return () => document.removeEventListener("selectionchange", refreshPressed);
  }, [refreshPressed]);

  const insertText = useCallback(
    (text) => {
      restore();
      document.execCommand("insertText", false, text);
      emit();
    },
    [emit],
  );
  useEffect(() => {
    if (apiRef) apiRef.current = { insertText, focus: () => rootRef.current?.focus() };
    return () => {
      if (apiRef) apiRef.current = null;
    };
  }, [apiRef, insertText]);

  function run(tool) {
    restore();
    const root = rootRef.current;
    const s = window.getSelection();
    if (tool === "bold" || tool === "italic") document.execCommand(tool);
    else if (tool === "ul") document.execCommand("insertUnorderedList");
    else if (tool === "ol") document.execCommand("insertOrderedList");
    else if (tool === "quote") document.execCommand("formatBlock", false, closest(s.anchorNode, "blockquote", root) ? "p" : "blockquote");
    else if (tool === "code") {
      if (closest(s.anchorNode, "pre", root)) document.execCommand("formatBlock", false, "p");
      else if (s.isCollapsed) document.execCommand("formatBlock", false, "pre");
      else if (closest(s.anchorNode, "code", root)) {
        const c = closest(s.anchorNode, "code", root);
        c.replaceWith(...c.childNodes);
      } else {
        const text = s.toString();
        if (text) document.execCommand("insertHTML", false, `<code>${text.replace(/[&<>]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch])}</code>`);
      }
    } else if (tool === "link") {
      const a = closest(s.anchorNode, "a", root);
      if (a) {
        document.execCommand("unlink");
      } else {
        setLinkErr(false);
        setLinkUrl("https://");
        setLinkOpen(true);
        setTimeout(() => linkRef.current?.focus(), 0);
        return;
      }
    }
    emit();
    refreshPressed();
  }

  function applyLink(e) {
    e.preventDefault();
    const href = safeHref(linkUrl);
    if (!href) return setLinkErr(true);
    setLinkOpen(false);
    restore();
    const s = window.getSelection();
    if (s.isCollapsed) document.execCommand("insertHTML", false, `<a href="${href}">${href.replace(/[&<>]/g, "")}</a>`);
    else document.execCommand("createLink", false, href);
    emit();
  }

  // ---- @mentions: the same member search the plain composer uses ----------
  useEffect(() => {
    if (!search) return undefined;
    const handler = () => {
      const s = window.getSelection();
      const root = rootRef.current;
      if (!root || !s?.anchorNode || s.anchorNode.nodeType !== 3 || !root.contains(s.anchorNode)) return setListOpen(false);
      const before = s.anchorNode.nodeValue.slice(0, s.anchorOffset);
      const m = activeMention(before, before.length);
      if (!m || !m.query) return setListOpen(false);
      let live = true;
      const t = setTimeout(async () => {
        try {
          const found = ((await search(m.query)) || []).slice(0, 5);
          if (!live) return;
          setItems(found);
          setActive(0);
          setListOpen(found.length > 0);
        } catch {
          if (live) setListOpen(false);
        }
      }, 250);
      handler.cancel = () => {
        live = false;
        clearTimeout(t);
      };
    };
    const root = rootRef.current;
    const onInput = () => {
      handler.cancel?.();
      handler();
    };
    root.addEventListener("input", onInput);
    return () => {
      root.removeEventListener("input", onInput);
      handler.cancel?.();
    };
  }, [search]);

  function pickMention(item) {
    const s = window.getSelection();
    const node = s.anchorNode;
    if (!node || node.nodeType !== 3) return;
    const before = node.nodeValue.slice(0, s.anchorOffset);
    const m = activeMention(before, before.length);
    if (!m) return;
    const r = document.createRange();
    r.setStart(node, m.start);
    r.setEnd(node, s.anchorOffset);
    s.removeAllRanges();
    s.addRange(r);
    document.execCommand("insertText", false, `@${item.username} `);
    setListOpen(false);
    emit();
  }

  function onKeyDown(e) {
    const st = stateRef.current;
    if (st.listOpen && st.items.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const d = e.key === "ArrowDown" ? 1 : -1;
        return setActive((i) => (i + d + st.items.length) % st.items.length);
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        return pickMention(st.items[st.active]);
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        return setListOpen(false);
      }
    }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && (e.key === "b" || e.key === "B")) {
      e.preventDefault();
      run("bold");
    } else if (mod && (e.key === "i" || e.key === "I")) {
      e.preventDefault();
      run("italic");
    }
  }

  function onPaste(e) {
    e.preventDefault();
    const text = e.clipboardData?.getData("text/plain") || "";
    if (text) document.execCommand("insertText", false, text);
    emit();
  }

  function onToolbarKey(e) {
    const rtl = getComputedStyle(toolbarRef.current).direction === "rtl";
    const last = TOOLS.length - 1;
    let to = null;
    if (e.key === "ArrowRight") to = rove + (rtl ? -1 : 1);
    else if (e.key === "ArrowLeft") to = rove + (rtl ? 1 : -1);
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = last;
    else return;
    e.preventDefault();
    to = (to + TOOLS.length) % TOOLS.length;
    setRove(to);
    toolbarRef.current.querySelectorAll("button")[to]?.focus();
  }

  const tooLong = count > maxChars;
  return (
    <div className="rich-editor">
      <div className="rich-toolbar" role="toolbar" aria-label={L("أدوات التنسيق", "Formatting")} aria-controls={`${uid}-area`} ref={toolbarRef} onKeyDown={onToolbarKey}>
        {TOOLS.map((t, i) => (
          <button
            key={t.id}
            type="button"
            className="icon-btn"
            aria-label={L(t.ar, t.en)}
            aria-pressed={!!pressed[t.id]}
            tabIndex={i === rove ? 0 : -1}
            onFocus={() => setRove(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => run(t.id)}
          >
            <t.icon size={16} aria-hidden="true" />
          </button>
        ))}
      </div>
      {linkOpen && (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Esc and Enter come from the field inside; a form cannot be used here (it sits inside the composer form)
        <div className="rich-link-row" role="group" aria-label={L("إضافة رابط", "Add a link")} onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setLinkOpen(false), restore())}>
          <label htmlFor={`${uid}-url`}>{L("عنوان الرابط (https فقط)", "Link address (https only)")}</label>
          <input id={`${uid}-url`} ref={linkRef} type="url" dir="ltr" value={linkUrl} aria-invalid={linkErr} aria-describedby={linkErr ? `${uid}-err` : undefined} onChange={(e) => setLinkUrl(e.target.value)} onKeyDown={(e) => e.key === "Enter" && applyLink(e)} />
          <button type="button" className="button button-outline" onClick={applyLink}>
            {L("إضافة", "Add")}
          </button>
          <button type="button" className="button button-outline" onClick={() => (setLinkOpen(false), restore())}>
            {L("إلغاء", "Cancel")}
          </button>
          {linkErr && (
            <p id={`${uid}-err`} role="alert" className="rich-link-err">
              {L("أدخل رابطًا يبدأ بـ https://", "Enter a link that starts with https://")}
            </p>
          )}
        </div>
      )}
      <div
        id={`${uid}-area`}
        ref={rootRef}
        className="rich-area"
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        aria-placeholder={placeholder}
        aria-autocomplete="list"
        aria-controls={`${uid}-list`}
        aria-activedescendant={listOpen ? `${uid}-m${active}` : undefined}
        aria-invalid={tooLong || undefined}
        data-empty={empty ? "true" : "false"}
        data-placeholder={placeholder}
        tabIndex={0}
        dir="auto"
        spellCheck
        onInput={emit}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onDrop={(e) => e.preventDefault()}
        onBlur={() => setTimeout(() => setListOpen(false), 120)}
      />
      {listOpen && (
        <ul id={`${uid}-list`} className="mention-list" role="listbox" aria-label={L("اقتراحات الأعضاء", "Member suggestions")}>
          {items.map((it, i) => (
            <li
              key={it.id}
              id={`${uid}-m${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? "active" : ""}
              onMouseDown={(e) => {
                e.preventDefault();
                pickMention(it);
              }}
            >
              <strong dir="auto">{it.name}</strong> <span dir="ltr">@{it.username}</span>
            </li>
          ))}
        </ul>
      )}
      <span className={tooLong ? "rich-count over" : "rich-count"} role={tooLong ? "alert" : undefined}>
        {count}/{maxChars}
      </span>
    </div>
  );
}
