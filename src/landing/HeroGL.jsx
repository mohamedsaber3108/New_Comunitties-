/* eslint-disable react/no-unknown-property -- R3F elements take three.js props, not DOM props */
/* eslint-disable react/prop-types -- internal components; each one documents its props in the comment above it */
// eslint-disable-next-line no-unused-vars -- classic JSX runtime (no React plugin in vite.config.js) needs React in scope
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { motionTokens } from "../motion/motionTokens.js";

// Landing hero WebGL layer (lazy chunk with three and R3F). A brand-colour
// flowing gradient plus a slow particle field; both lean toward the pointer
// and drift with the scroll. It sits behind the hero copy, is decorative
// (aria-hidden on the host) and stops drawing when the hero is off screen.
// HeroScene only mounts it on capable devices; the CSS mesh stays as the
// fallback underneath.

const BRAND = {
  deep: new THREE.Color("#082f2c"),
  teal: new THREE.Color("#16736d"),
  gold: new THREE.Color("#d9ad47"),
  mint: new THREE.Color("#7fe0b4"),
};

const flowVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;
// Soft value noise, folded twice: a slow flow, no hard edges.
const flowFrag = /* glsl */ `
  precision mediump float;
  varying vec2 vUv;
  uniform float uTime;
  uniform vec2 uPointer;
  uniform float uScroll;
  uniform vec3 uDeep;
  uniform vec3 uTeal;
  uniform vec3 uGold;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.02; a *= 0.5; }
    return v;
  }
  void main() {
    vec2 p = vUv * 2.2;
    p += uPointer * 0.18;
    p.y += uScroll * 0.6;
    float t = uTime * 0.04;
    float n = fbm(p + vec2(t, -t) + fbm(p * 1.4 - t));
    vec3 col = mix(uDeep, uTeal, smoothstep(0.35, 0.85, n));
    col = mix(col, uGold, smoothstep(0.72, 0.95, n) * 0.35);
    // Keep the copy side calm: darker toward the text column.
    col = mix(col, uDeep, smoothstep(0.55, 0.0, vUv.x) * 0.45);
    gl_FragColor = vec4(col, 1.0);
  }
`;

function Flow({ pointer, scroll }) {
  const mat = useRef(null);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uPointer: { value: new THREE.Vector2() },
      uScroll: { value: 0 },
      uDeep: { value: BRAND.deep },
      uTeal: { value: BRAND.teal },
      uGold: { value: BRAND.gold },
    }),
    [],
  );
  useFrame((_, dt) => {
    const u = mat.current?.uniforms;
    if (!u) return;
    u.uTime.value += dt;
    u.uPointer.value.lerp(pointer.current, 0.05);
    u.uScroll.value += (scroll.current - u.uScroll.value) * 0.08;
  });
  return (
    <mesh frustumCulled={false} renderOrder={-1}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial ref={mat} vertexShader={flowVert} fragmentShader={flowFrag} uniforms={uniforms} depthWrite={false} depthTest={false} />
    </mesh>
  );
}

const COUNT = 900;
// The particle field is made once per page load, outside render.
function makeField() {
  const pos = new Float32Array(COUNT * 3);
  const col = new Float32Array(COUNT * 3);
  const tones = [BRAND.mint, BRAND.gold, BRAND.teal];
  for (let i = 0; i < COUNT; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 10;
    pos[i * 3 + 1] = (Math.random() - 0.5) * 6;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 4;
    const c = tones[i % tones.length];
    col.set([c.r, c.g, c.b], i * 3);
  }
  return [pos, col];
}
const FIELD = makeField();
function Particles({ pointer, scroll }) {
  const ref = useRef(null);
  const [positions, colors] = FIELD;
  useFrame((_, dt) => {
    const g = ref.current;
    if (!g) return;
    g.rotation.y += dt * 0.02;
    g.rotation.x += (pointer.current.y * 0.15 - g.rotation.x) * 0.04;
    g.rotation.z += (pointer.current.x * -0.1 - g.rotation.z) * 0.04;
    g.position.y += (scroll.current * 1.5 - g.position.y) * 0.08;
  });
  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-color" args={[colors, 3]} />
      </bufferGeometry>
      <pointsMaterial size={0.024} vertexColors transparent opacity={0.5} sizeAttenuation depthWrite={false} />
    </points>
  );
}

export default function HeroGL({ onReady }) {
  const host = useRef(null);
  const pointer = useRef(new THREE.Vector2());
  const scroll = useRef(0);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const section = host.current?.closest("section");
    if (!section) return undefined;
    const onMove = (e) => {
      const r = section.getBoundingClientRect();
      pointer.current.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
    };
    const onScroll = () => {
      scroll.current = Math.min(1, window.scrollY / Math.max(1, section.offsetHeight));
    };
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting));
    io.observe(section);
    section.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      io.disconnect();
      section.removeEventListener("pointermove", onMove);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);
  return (
    <div ref={host} className="hero-gl" aria-hidden="true">
      <Canvas
        dpr={motionTokens.webgl.dpr}
        frameloop={visible ? "always" : "never"}
        gl={{ antialias: false, alpha: false, powerPreference: "low-power" }}
        camera={{ position: [0, 0, 5], fov: 50 }}
        onCreated={() => onReady?.()}
      >
        <Flow pointer={pointer} scroll={scroll} />
        <Particles pointer={pointer} scroll={scroll} />
      </Canvas>
    </div>
  );
}
