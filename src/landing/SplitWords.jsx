/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
import React from "react";

// Splits text into words for a masked rise. Words only, never letters:
// Arabic letters join, so splitting them breaks the script. Each word gets
// --i (its index from `start`) for the CSS stagger. Screen readers get the
// whole text once through the parent's aria-label.
export function SplitWords({ text, start = 0 }) {
  const words = String(text).split(/\s+/).filter(Boolean);
  return words.map((word, i) => (
    <React.Fragment key={`${word}-${i}`}>
      <span className="split-word" aria-hidden="true">
        <span className="split-word-inner" style={{ "--i": start + i }}>
          {word}
        </span>
      </span>
      {i < words.length - 1 ? " " : null}
    </React.Fragment>
  ));
}

export function countWords(text) {
  return String(text).split(/\s+/).filter(Boolean).length;
}
