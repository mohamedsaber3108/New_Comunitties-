import { useEffect, useState } from "react";

// True from the frame after the first paint (two rAFs: the first runs
// before that paint, the second after it).
export function useAfterFirstPaint() {
  const [done, setDone] = useState(false);
  useEffect(() => {
    let b = 0;
    const a = requestAnimationFrame(() => {
      b = requestAnimationFrame(() => setDone(true));
    });
    return () => {
      cancelAnimationFrame(a);
      cancelAnimationFrame(b);
    };
  }, []);
  return done;
}

// A key that changes only when `count` goes up, so a remount-to-replay
// animation (a bell, a badge bounce) plays on new items, not on page load
// or when the count drops.
export function useRiseKey(count) {
  const [state, setState] = useState({ last: count || 0, key: 0 });
  const n = count || 0;
  if (n !== state.last) setState({ last: n, key: n > state.last ? state.key + 1 : state.key });
  return state.key;
}
