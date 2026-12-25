/* eslint-disable react/prop-types -- props documented above each component; the app has no PropTypes dependency. */
import React from "react";
import { MentionText } from "./MentionSuggest.jsx";
import { parseRich, safeHref } from "./richText.js";
import "./rich/rich-body.css";

// The ONE renderer for post and comment bodies.
//   <RichBody rich={doc|null} text="plain body" />
// A rich body is drawn from the validated structure (src/richText.js) as React
// elements: there is no dangerouslySetInnerHTML and no HTML string anywhere.
// The document is run through the allow-list serializer again here, so a value
// that was edited by hand in the database cannot add tags, attributes or a
// link that is not https. Without a rich body the plain text is drawn as
// before (with @mentions styled), so old posts look exactly as they did.

function Inline({ node }) {
  if (node.br) return <br />;
  const marks = node.marks || [];
  const isCode = marks.includes("code");
  let el = isCode ? <code>{node.text}</code> : <MentionText text={node.text} links={!node.href} />;
  if (marks.includes("bold")) el = <strong>{el}</strong>;
  if (marks.includes("italic")) el = <em>{el}</em>;
  const href = node.href && safeHref(node.href);
  if (href)
    el = (
      <a href={href} target="_blank" rel="noopener noreferrer nofollow ugc" className="rich-link" onClick={(e) => e.stopPropagation()}>
        {el}
      </a>
    );
  return el;
}

function Inlines({ list }) {
  return list.map((n, i) => <Inline node={n} key={i} />);
}

export function RichBody({ rich, text, className = "" }) {
  const doc = React.useMemo(() => parseRich(rich), [rich]);
  if (!doc) return <MentionText text={text} />;
  return (
    <div className={`rich-body ${className}`.trim()}>
      {doc.blocks.map((b, i) => {
        const dir = b.dir || "auto";
        if (b.type === "p")
          return (
            <p dir={dir} key={i}>
              <Inlines list={b.content} />
              {!b.content.length && <br />}
            </p>
          );
        if (b.type === "quote")
          return (
            <blockquote dir={dir} key={i}>
              <Inlines list={b.content} />
            </blockquote>
          );
        if (b.type === "code")
          return (
            <pre dir={dir} key={i}>
              <code>{b.text}</code>
            </pre>
          );
        const List = b.type === "ol" ? "ol" : "ul";
        return (
          <List dir={dir} key={i}>
            {b.items.map((it, j) => (
              <li key={j}>
                <Inlines list={it} />
              </li>
            ))}
          </List>
        );
      })}
    </div>
  );
}

export default RichBody;
