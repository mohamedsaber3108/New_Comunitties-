/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React, { useEffect, useRef } from "react";
import { useMotionPrefs } from "./useMotionPrefs.js";

// Plays one of our Lottie animations (src/motion/lottie). The player is
// lottie_light (no eval, so it fits the CSP) and loads only when a stage
// first mounts, together with the animation file. Decorative: aria-hidden.
// Reduced motion shows the last frame and does not loop.
const files = {
  success: () => import("./lottie/success.json"),
  empty: () => import("./lottie/empty.json"),
};

export function LottieStage({ name, loop = false, size = 96, className = "" }) {
  const ref = useRef(null);
  const { reduced } = useMotionPrefs();
  useEffect(() => {
    let alive = true;
    let player = null;
    Promise.all([import("lottie-web/build/player/lottie_light"), files[name]()])
      .then(([lib, data]) => {
        if (!alive || !ref.current) return;
        const lottie = lib.default || lib;
        player = lottie.loadAnimation({
          container: ref.current,
          renderer: "svg",
          loop: loop && !reduced,
          autoplay: !reduced,
          animationData: data.default || data,
          rendererSettings: { preserveAspectRatio: "xMidYMid meet", progressiveLoad: true },
        });
        if (reduced) player.addEventListener("DOMLoaded", () => player.goToAndStop(player.totalFrames - 1, true));
        ref.current.setAttribute("data-ready", "");
      })
      .catch(() => {
        /* decorative: nothing to show if it fails */
      });
    return () => {
      alive = false;
      player?.destroy();
    };
  }, [name, loop, reduced]);
  return <span ref={ref} className={`usam-lottie ${className}`} style={{ width: size, height: size }} aria-hidden="true" />;
}
