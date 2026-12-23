import React, { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

interface Hero3DSceneProps {
  paused: boolean;
  onUnsupported?: () => void;
}

interface OrbitalPinSpec {
  angle: number;
  radius: number;
  color: string;
  coreColor: string;
  ring: "inner" | "outer";
  scale: number;
}

const PIN_SPECS: OrbitalPinSpec[] = [
  { angle: 0.45, radius: 1.72, color: "#10b981", coreColor: "#ecfdf5", ring: "inner", scale: 1.0 },
  { angle: 3.3, radius: 1.72, color: "#38bdf8", coreColor: "#f0f9ff", ring: "inner", scale: 0.86 },
  { angle: 5.15, radius: 2.12, color: "#14b8a6", coreColor: "#f0fdfa", ring: "outer", scale: 0.94 },
];

const MICRO_PELLET_SPECS = [
  { pos: [-0.14, 0.24, 0.08], r: 0.075, color: "#0d9488" },
  { pos: [0.13, 0.16, -0.06], r: 0.07, color: "#f8fafc" },
  { pos: [0.02, 0.42, -0.05], r: 0.068, color: "#10b981" },
  { pos: [-0.08, 0.52, 0.09], r: 0.06, color: "#93c5fd" },
  { pos: [0.11, 0.34, 0.1], r: 0.058, color: "#5eead4" },
  { pos: [-0.12, 0.12, -0.1], r: 0.062, color: "#e2e8f0" },
  { pos: [0.03, 0.26, 0.15], r: 0.052, color: "#f8fafc" },
  { pos: [-0.02, 0.41, -0.14], r: 0.056, color: "#0f766e" },
] as const;

interface SceneContentProps {
  paused: boolean;
  pointerRef: React.MutableRefObject<{ x: number; y: number }>;
}

const SceneContent: React.FC<SceneContentProps> = ({ paused, pointerRef }) => {
  const { invalidate } = useThree();
  const rootRef = useRef<THREE.Group>(null);
  const capsuleRef = useRef<THREE.Group>(null);
  const innerRingRef = useRef<THREE.Group>(null);
  const outerRingRef = useRef<THREE.Group>(null);
  const crossRef = useRef<THREE.Group>(null);
  const elapsedRef = useRef(0);
  const smoothPointer = useRef({ x: 0, y: 0 });

  // Build shared low-poly geometries & materials once and dispose on unmount.
  const resources = useMemo(() => {
    const capRadius = 0.46;
    const bodyLen = 0.62;

    const topDomeGeo = new THREE.SphereGeometry(capRadius, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2);
    const topCylGeo = new THREE.CylinderGeometry(capRadius, capRadius, bodyLen, 24, 1, false);
    const bottomCylGeo = new THREE.CylinderGeometry(capRadius, capRadius, bodyLen, 24, 1, false);
    const bottomDomeGeo = new THREE.SphereGeometry(capRadius, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2);
    const collarGeo = new THREE.TorusGeometry(capRadius + 0.008, 0.022, 10, 48);

    const pelletGeo = new THREE.SphereGeometry(1, 10, 8);

    const innerRingGeo = new THREE.TorusGeometry(1.72, 0.02, 10, 72);
    const outerRingGeo = new THREE.TorusGeometry(2.12, 0.012, 8, 72);

    const crossBarGeo = new THREE.CapsuleGeometry(0.085, 0.34, 8, 14);
    const crossHaloGeo = new THREE.TorusGeometry(0.42, 0.016, 8, 40);

    const pinHeadGeo = new THREE.SphereGeometry(0.085, 14, 10);
    const pinConeGeo = new THREE.ConeGeometry(0.072, 0.17, 12);
    const pinCoreGeo = new THREE.SphereGeometry(0.036, 10, 8);

    // Materials: clean frosted glass, satin medical teal/emerald, brushed slate metallic
    const glassShellMat = new THREE.MeshPhysicalMaterial({
      color: "#d8f8f5",
      transparent: true,
      opacity: 0.48,
      roughness: 0.14,
      metalness: 0.02,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
      ior: 1.42,
      depthWrite: false,
    });

    const tealCeramicMat = new THREE.MeshPhysicalMaterial({
      color: "#0d9488",
      roughness: 0.24,
      metalness: 0.08,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    });

    const collarMat = new THREE.MeshStandardMaterial({
      color: "#e2e8f0",
      roughness: 0.24,
      metalness: 0.72,
    });

    const innerRingMat = new THREE.MeshStandardMaterial({
      color: "#0f766e",
      roughness: 0.28,
      metalness: 0.45,
      transparent: true,
      opacity: 0.62,
    });

    const outerRingMat = new THREE.MeshStandardMaterial({
      color: "#64748b",
      roughness: 0.34,
      metalness: 0.45,
      transparent: true,
      opacity: 0.38,
    });

    const crossMat = new THREE.MeshPhysicalMaterial({
      color: "#0f766e",
      emissive: "#115e59",
      emissiveIntensity: 0.14,
      roughness: 0.22,
      metalness: 0.16,
      clearcoat: 0.88,
      clearcoatRoughness: 0.12,
    });

    const crossHaloMat = new THREE.MeshStandardMaterial({
      color: "#94a3b8",
      roughness: 0.28,
      metalness: 0.5,
      transparent: true,
      opacity: 0.6,
    });

    const pelletMats = MICRO_PELLET_SPECS.map(
      (p) =>
        new THREE.MeshStandardMaterial({
          color: p.color,
          roughness: 0.28,
          metalness: 0.06,
        })
    );

    const pinMats = PIN_SPECS.map((spec) => ({
      body: new THREE.MeshPhysicalMaterial({
        color: spec.color,
        emissive: spec.color,
        emissiveIntensity: 0.18,
        roughness: 0.2,
        metalness: 0.12,
        clearcoat: 0.85,
      }),
      core: new THREE.MeshStandardMaterial({
        color: spec.coreColor,
        roughness: 0.18,
        metalness: 0.05,
      }),
    }));

    return {
      capRadius,
      bodyLen,
      geometries: {
        topDomeGeo,
        topCylGeo,
        bottomCylGeo,
        bottomDomeGeo,
        collarGeo,
        pelletGeo,
        innerRingGeo,
        outerRingGeo,
        crossBarGeo,
        crossHaloGeo,
        pinHeadGeo,
        pinConeGeo,
        pinCoreGeo,
      },
      materials: {
        glassShellMat,
        tealCeramicMat,
        collarMat,
        innerRingMat,
        outerRingMat,
        crossMat,
        crossHaloMat,
        pelletMats,
        pinMats,
      },
    };
  }, []);

  // Ensure proper GPU resource disposal on unmount.
  useEffect(() => {
    return () => {
      Object.values(resources.geometries).forEach((geo) => geo.dispose());
      resources.materials.glassShellMat.dispose();
      resources.materials.tealCeramicMat.dispose();
      resources.materials.collarMat.dispose();
      resources.materials.innerRingMat.dispose();
      resources.materials.outerRingMat.dispose();
      resources.materials.crossMat.dispose();
      resources.materials.crossHaloMat.dispose();
      resources.materials.pelletMats.forEach((m) => m.dispose());
      resources.materials.pinMats.forEach(({ body, core }) => {
        body.dispose();
        core.dispose();
      });
    };
  }, [resources]);

  // Paint one crisp frame whenever paused or initially mounted.
  useEffect(() => {
    invalidate();
  }, [paused, invalidate]);

  useFrame((_, rawDelta) => {
    if (paused) return;
    const delta = Math.min(rawDelta, 0.05);
    elapsedRef.current += delta;
    const t = elapsedRef.current;

    smoothPointer.current.x = THREE.MathUtils.lerp(
      smoothPointer.current.x,
      pointerRef.current.x,
      0.065
    );
    smoothPointer.current.y = THREE.MathUtils.lerp(
      smoothPointer.current.y,
      pointerRef.current.y,
      0.065
    );

    if (rootRef.current) {
      rootRef.current.rotation.y = smoothPointer.current.x * 0.24;
      rootRef.current.rotation.x = smoothPointer.current.y * 0.14;
    }

    if (capsuleRef.current) {
      capsuleRef.current.position.y = Math.sin(t * 1.15) * 0.09;
      capsuleRef.current.rotation.y = 0.35 + t * 0.28;
      capsuleRef.current.rotation.z = -0.58 + Math.cos(t * 0.85) * 0.04;
    }

    if (innerRingRef.current) {
      innerRingRef.current.rotation.z = 0.2 + t * 0.16;
    }

    if (outerRingRef.current) {
      outerRingRef.current.rotation.z = -0.18 - t * 0.11;
    }

    if (crossRef.current) {
      crossRef.current.position.y = 0.72 + Math.sin(t * 1.4 + 1.1) * 0.07;
      crossRef.current.rotation.y = -0.25 + Math.sin(t * 0.75) * 0.18;
    }
  });

  const { geometries: g, materials: m, bodyLen } = resources;
  const innerPins = PIN_SPECS.filter((p) => p.ring === "inner");
  const outerPins = PIN_SPECS.filter((p) => p.ring === "outer");

  const renderPin = (spec: OrbitalPinSpec, idx: number, matIdx: number) => {
    const x = Math.cos(spec.angle) * spec.radius;
    const y = Math.sin(spec.angle) * spec.radius;
    return (
      <group
        key={`pin-${spec.ring}-${idx}`}
        position={[x, y, 0]}
        rotation={[0, 0, spec.angle - Math.PI / 2]}
        scale={spec.scale}
      >
        <mesh geometry={g.pinHeadGeo} material={m.pinMats[matIdx].body} position={[0, 0.14, 0]} />
        <mesh
          geometry={g.pinConeGeo}
          material={m.pinMats[matIdx].body}
          position={[0, 0.03, 0]}
          rotation={[Math.PI, 0, 0]}
        />
        <mesh geometry={g.pinCoreGeo} material={m.pinMats[matIdx].core} position={[0, 0.14, 0.068]} />
      </group>
    );
  };

  return (
    <>
      {/* Soft Daylight Studio Lighting matching #F4F7FA canvas */}
      <hemisphereLight args={["#ffffff", "#cbd5e1", 1.55]} />
      <directionalLight position={[-4.5, 5.5, 5]} intensity={2.0} color="#ffffff" />
      <directionalLight position={[4.5, 2.2, -3.5]} intensity={0.95} color="#99f6e4" />
      <pointLight position={[0.9, -2.4, 2.4]} intensity={1.0} distance={10} color="#14b8a6" />

      <group ref={rootRef}>
        {/* Frosted Translucent Medical Capsule */}
        <group ref={capsuleRef} rotation={[-0.1, 0.35, -0.58]}>
          {/* Inner Clinical Micro-Pellets visible through frosted top shell */}
          {MICRO_PELLET_SPECS.map((pellet, i) => (
            <mesh
              key={`pellet-${i}`}
              geometry={g.pelletGeo}
              material={m.pelletMats[i]}
              position={[pellet.pos[0], pellet.pos[1], pellet.pos[2]]}
              scale={pellet.r}
            />
          ))}

          {/* Frosted Glass Upper Half */}
          <mesh
            geometry={g.topCylGeo}
            material={m.glassShellMat}
            position={[0, bodyLen * 0.5, 0]}
            renderOrder={2}
          />
          <mesh
            geometry={g.topDomeGeo}
            material={m.glassShellMat}
            position={[0, bodyLen, 0]}
            renderOrder={2}
          />

          {/* Brushed Metallic Waist Collar */}
          <mesh
            geometry={g.collarGeo}
            material={m.collarMat}
            rotation={[Math.PI / 2, 0, 0]}
          />

          {/* Satin Medical Teal Lower Half */}
          <mesh
            geometry={g.bottomCylGeo}
            material={m.tealCeramicMat}
            position={[0, -bodyLen * 0.5, 0]}
          />
          <mesh
            geometry={g.bottomDomeGeo}
            material={m.tealCeramicMat}
            position={[0, -bodyLen, 0]}
            rotation={[Math.PI, 0, 0]}
          />
        </group>

        {/* Minimalist Floating Pharmacy Cross Ring */}
        <group ref={crossRef} position={[1.28, 0.72, 0.52]} rotation={[0.1, -0.25, 0.08]}>
          <mesh geometry={g.crossHaloGeo} material={m.crossHaloMat} />
          <mesh geometry={g.crossBarGeo} material={m.crossMat} />
          <mesh geometry={g.crossBarGeo} material={m.crossMat} rotation={[0, 0, Math.PI / 2]} />
        </group>

        {/* Inner Orbital Ring + Location Pins */}
        <group ref={innerRingRef} rotation={[Math.PI / 2.65, 0.36, 0.2]}>
          <mesh geometry={g.innerRingGeo} material={m.innerRingMat} />
          {innerPins.map((spec, idx) =>
            renderPin(spec, idx, PIN_SPECS.indexOf(spec))
          )}
        </group>

        {/* Outer Precision Track + Orbital Pin */}
        <group ref={outerRingRef} rotation={[-Math.PI / 3.1, -0.42, -0.18]}>
          <mesh geometry={g.outerRingGeo} material={m.outerRingMat} />
          {outerPins.map((spec, idx) =>
            renderPin(spec, idx, PIN_SPECS.indexOf(spec))
          )}
        </group>
      </group>
    </>
  );
};

const Hero3DScene: React.FC<Hero3DSceneProps> = ({ paused, onUnsupported }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const [inViewport, setInViewport] = useState(true);
  const [tabVisible, setTabVisible] = useState(() =>
    typeof document !== "undefined" ? !document.hidden : true
  );
  const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null);

  // Pause rendering when scrolled off-screen to keep laptop fans quiet.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        setInViewport(entries.some((entry) => entry.isIntersecting));
      },
      { threshold: 0.05 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onVisibility = () => setTabVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  // Gracefully fall back if WebGL context is lost.
  useEffect(() => {
    if (!canvasEl) return;
    const handleContextLost = (event: Event) => {
      event.preventDefault();
      onUnsupported?.();
    };
    canvasEl.addEventListener("webglcontextlost", handleContextLost, false);
    return () => canvasEl.removeEventListener("webglcontextlost", handleContextLost, false);
  }, [canvasEl, onUnsupported]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    pointerRef.current.x = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
    pointerRef.current.y = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1));
  };

  const handlePointerLeave = () => {
    pointerRef.current.x = 0;
    pointerRef.current.y = 0;
  };

  const shouldAnimate = !paused && inViewport && tabVisible;

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="w-full h-full cursor-grab active:cursor-grabbing"
      aria-hidden="true"
    >
      <Canvas
        dpr={[1, 1.5]}
        camera={{ position: [0, 0.1, 6.2], fov: 36, near: 0.1, far: 40 }}
        frameloop={shouldAnimate ? "always" : "demand"}
        gl={{
          antialias: true,
          alpha: true,
          powerPreference: "low-power",
          preserveDrawingBuffer: false,
        }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.1;
          setCanvasEl(gl.domElement);
        }}
        style={{ width: "100%", height: "100%", display: "block" }}
      >
        <SceneContent paused={!shouldAnimate} pointerRef={pointerRef} />
      </Canvas>
    </div>
  );
};

export default Hero3DScene;
