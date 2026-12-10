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
