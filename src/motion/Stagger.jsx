/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React, { Children } from "react";
import { Reveal } from "./Reveal.jsx";
import { motionTokens } from "./motionTokens.js";

// Staggers children. Only the first staggerCap items get a delay.
export function Stagger({ children, as = "div", ...rest }) {
  const Wrapper = as;
  return (
    <Wrapper {...rest}>
      {Children.toArray(children).map((child, i) => (
        <Reveal key={child.key ?? i} delay={Math.min(i, motionTokens.staggerCap) * motionTokens.duration.stagger}>
          {child}
        </Reveal>
      ))}
    </Wrapper>
  );
}
