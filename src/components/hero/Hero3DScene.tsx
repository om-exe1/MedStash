import React, { useEffect, useRef } from "react";
import * as THREE from "three";

interface Hero3DSceneProps {
  paused: boolean;
  onUnsupported?: () => void;
}

function createDualToneCapsule(
  capColor: number,
  bodyColor: number,
  scale: number
): THREE.Group {
  const group = new THREE.Group();

  const radius = 0.22 * scale;
  const halfLen = 0.24 * scale;

  const capGeo = new THREE.SphereGeometry(radius, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2);
  const cylGeo = new THREE.CylinderGeometry(radius, radius, halfLen, 24);

  const capMat = new THREE.MeshPhysicalMaterial({
    color: capColor,
    roughness: 0.2,
    metalness: 0.05,
    clearcoat: 0.85,
    clearcoatRoughness: 0.15,
  });

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: bodyColor,
    roughness: 0.22,
    metalness: 0.12,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
  });

  const topCyl = new THREE.Mesh(cylGeo, capMat);
  topCyl.position.y = halfLen * 0.5;
  const topDome = new THREE.Mesh(capGeo, capMat);
  topDome.position.y = halfLen;

  const botCyl = new THREE.Mesh(cylGeo, bodyMat);
  botCyl.position.y = -halfLen * 0.5;
  const botDome = new THREE.Mesh(capGeo, bodyMat);
  botDome.rotation.x = Math.PI;
  botDome.position.y = -halfLen;

  group.add(topCyl, topDome, botCyl, botDome);
  return group;
}

const Hero3DScene: React.FC<Hero3DSceneProps> = ({ paused, onUnsupported }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(paused);
  const syncLoopRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    pausedRef.current = paused;
    syncLoopRef.current?.();
  }, [paused]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      onUnsupported?.();
      return;
    }

    const width = container.clientWidth || 420;
    const height = container.clientHeight || 340;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;

    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    renderer.domElement.setAttribute("aria-hidden", "true");
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 0.15, 6.2);

    // Studio Healthcare Lighting
    const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x0b1f3a, 1.25);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(4.5, 5.5, 5.5);
    scene.add(keyLight);

    const rimBlue = new THREE.DirectionalLight(0x3b82f6, 1.8);
    rimBlue.position.set(-5, 2.5, -2.5);
    scene.add(rimBlue);

    const bounceTeal = new THREE.PointLight(0x14b8a6, 2.0, 12);
    bounceTeal.position.set(1.5, -2.6, 2.6);
    scene.add(bounceTeal);

    // Root Parallax Group
    const root = new THREE.Group();
    scene.add(root);

    // Centerpiece: Glass Shield Sphere + Architectural Cross
    const coreGroup = new THREE.Group();
    root.add(coreGroup);

    const shellGeo = new THREE.SphereGeometry(1.12, 36, 36);
    const shellMat = new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.22,
      roughness: 0.1,
      metalness: 0.05,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
      ior: 1.45,
    });
    const glassShell = new THREE.Mesh(shellGeo, shellMat);
    coreGroup.add(glassShell);

    const crossMat = new THREE.MeshPhysicalMaterial({
      color: 0x14b8a6,
      emissive: 0x0f766e,
      emissiveIntensity: 0.25,
      roughness: 0.22,
      metalness: 0.25,
      clearcoat: 0.9,
    });
    const vertBarGeo = new THREE.CapsuleGeometry(0.2, 0.72, 12, 20);
    const horizBarGeo = new THREE.CapsuleGeometry(0.2, 0.72, 12, 20);
    const vertBar = new THREE.Mesh(vertBarGeo, crossMat);
    const horizBar = new THREE.Mesh(horizBarGeo, crossMat);
    horizBar.rotation.z = Math.PI / 2;
    coreGroup.add(vertBar, horizBar);

    // Precision Orbital Rings
    const ringMatA = new THREE.MeshStandardMaterial({
      color: 0x60a5fa,
      roughness: 0.3,
      metalness: 0.7,
      transparent: true,
      opacity: 0.7,
    });
    const ringA = new THREE.Mesh(new THREE.TorusGeometry(1.65, 0.024, 16, 96), ringMatA);
    ringA.rotation.set(Math.PI / 2.6, 0.35, 0.2);

    const ringMatB = new THREE.MeshStandardMaterial({
      color: 0x2dd4bf,
      roughness: 0.28,
      metalness: 0.65,
      transparent: true,
      opacity: 0.6,
    });
    const ringB = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.018, 16, 96), ringMatB);
    ringB.rotation.set(-Math.PI / 3.1, -0.42, -0.15);
    root.add(ringA, ringB);

    // Orbital Molecular Nodes
    const nodeGeo = new THREE.SphereGeometry(0.08, 16, 16);
    const nodeMat = new THREE.MeshStandardMaterial({
      color: 0x5eead4,
      emissive: 0x14b8a6,
      emissiveIntensity: 0.6,
      roughness: 0.2,
    });
    const node1 = new THREE.Mesh(nodeGeo, nodeMat);
    node1.position.set(1.65, 0, 0);
    ringA.add(node1);

    const node2 = new THREE.Mesh(nodeGeo, nodeMat);
    node2.position.set(-2.05, 0, 0);
    ringB.add(node2);

    // Subtle Floating Medical Capsules (4 tasteful objects)
    const capsuleSpecs = [
      { cap: 0xffffff, body: 0x2563eb, scale: 1.05, pos: [-1.85, 0.85, 0.45], rot: [0.4, 0.3, 0.65] },
      { cap: 0xffffff, body: 0x0d9488, scale: 0.92, pos: [1.85, -0.55, 0.55], rot: [-0.3, 0.4, -0.7] },
      { cap: 0xf1f5f9, body: 0x1d4ed8, scale: 0.78, pos: [1.55, 1.05, -0.45], rot: [0.5, -0.4, 0.8] },
      { cap: 0xffffff, body: 0x14b8a6, scale: 0.84, pos: [-1.55, -0.95, -0.25], rot: [-0.45, 0.2, 0.5] },
    ] as const;

    const capsules = capsuleSpecs.map((spec) => {
      const cap = createDualToneCapsule(spec.cap, spec.body, spec.scale);
      cap.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
      cap.rotation.set(spec.rot[0], spec.rot[1], spec.rot[2]);
      root.add(cap);
      return {
        mesh: cap,
        baseY: spec.pos[1],
        baseRotZ: spec.rot[2],
      };
    });

    // Pointer parallax state (damped smoothly)
    const pointer = { x: 0, y: 0, targetX: 0, targetY: 0 };
    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const rect = container.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      pointer.targetX = Math.max(-1, Math.min(1, nx));
      pointer.targetY = Math.max(-1, Math.min(1, ny));
    };
    const handlePointerLeave = () => {
      pointer.targetX = 0;
      pointer.targetY = 0;
    };
    container.addEventListener("pointermove", handlePointerMove);
    container.addEventListener("pointerleave", handlePointerLeave);

    // Visibility & offscreen pausing (efficient background processing)
    let isInViewport = true;
    let isTabVisible = !document.hidden;
    let rafId = 0;
    const clock = new THREE.Clock();
    let elapsed = 0;

    const renderFrame = () => {
      renderer.render(scene, camera);
    };

    const tick = () => {
      rafId = 0;
      if (pausedRef.current || !isInViewport || !isTabVisible) {
        return;
      }

      const delta = Math.min(clock.getDelta(), 0.05);
      elapsed += delta;

      pointer.x += (pointer.targetX - pointer.x) * 0.07;
      pointer.y += (pointer.targetY - pointer.y) * 0.07;

      root.rotation.y = pointer.x * 0.22;
      root.rotation.x = pointer.y * 0.14;

      coreGroup.rotation.y = elapsed * 0.35;
      coreGroup.position.y = Math.sin(elapsed * 1.1) * 0.08;

      ringA.rotation.z = 0.2 + elapsed * 0.24;
      ringB.rotation.z = -0.15 - elapsed * 0.18;

      capsules.forEach((item, idx) => {
        const phase = idx * 1.4;
        item.mesh.position.y = item.baseY + Math.sin(elapsed * 1.25 + phase) * 0.12;
        item.mesh.rotation.y += delta * (0.45 + idx * 0.08);
        item.mesh.rotation.z = item.baseRotZ + Math.cos(elapsed * 0.9 + phase) * 0.08;
      });

      renderFrame();
      rafId = window.requestAnimationFrame(tick);
    };

    const startOrStopLoop = () => {
      if (!pausedRef.current && isInViewport && isTabVisible) {
        if (!rafId) {
          clock.getDelta();
          rafId = window.requestAnimationFrame(tick);
        }
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    // Initial crisp paint even when paused
    renderFrame();
    syncLoopRef.current = startOrStopLoop;
    startOrStopLoop();

    const observer = new IntersectionObserver(
      (entries) => {
        isInViewport = entries.some((entry) => entry.isIntersecting);
        startOrStopLoop();
      },
      { threshold: 0.05 }
    );
    observer.observe(container);

    const handleVisibility = () => {
      isTabVisible = !document.hidden;
      startOrStopLoop();
    };
    document.addEventListener("visibilitychange", handleVisibility);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(1, entry.contentRect.width);
      const h = Math.max(1, entry.contentRect.height);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderFrame();
    });
    resizeObserver.observe(container);

    return () => {
      syncLoopRef.current = null;
      if (rafId) window.cancelAnimationFrame(rafId);
      observer.disconnect();
      resizeObserver.disconnect();
      document.removeEventListener("visibilitychange", handleVisibility);
      container.removeEventListener("pointermove", handlePointerMove);
      container.removeEventListener("pointerleave", handlePointerLeave);

      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [onUnsupported]);

  return <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />;
};

export default Hero3DScene;
