"use client";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { prefersReducedMotion } from "@/utils/motion";

const VERTEX_SHADER = `
  uniform float uTime;
  uniform float uWaveSpeed;
  uniform float uWaveHeight;
  varying float vLocalY;
  varying float vGlow;

  void main() {
    // Instance translation lives in column 3 of instanceMatrix.
    vec3 basePos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
    float r = length(basePos.xz);
    float wave = sin(r * 0.2 - uTime * uWaveSpeed) * uWaveHeight;

    vLocalY = position.y;
    vGlow = smoothstep(uWaveHeight * 0.55, uWaveHeight, wave) * step(r, 30.0);

    vec4 worldPos = instanceMatrix * vec4(position, 1.0);
    worldPos.y += wave;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const FRAGMENT_SHADER = `
  uniform vec3 color1;
  uniform vec3 color2;
  varying float vLocalY;
  varying float vGlow;

  void main() {
    float h = (vLocalY + 0.1) / 0.2;
    vec3 color = mix(color1, color2, clamp(h, 0.0, 1.0));
    float softGlow = smoothstep(0.7, 1.0, h);
    color += color1 * softGlow * 0.20;
    color += 0.07 + 0.21 * h;
    color = mix(color, vec3(1.0, 1.0, 1.0), vGlow * 0.65);
    gl_FragColor = vec4(color, 1.0);
  }
`;

export function ThreeBackgroundParticle() {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (prefersReducedMotion()) return;
    const container = mountRef.current;
    if (!container) return;

    const radius = 36;
    const spacing = 3.2;
    const waveSpeed = 0.5;
    const waveHeight = 2.5;
    const particleSize = 0.1;
    const mouseSmoothing = 0.05;
    const positionCam = { x: 0, y: 10, z: 60 };

    // Keep the layout's CSS background if the decorative renderer cannot start.
    const canvas = document.createElement("canvas");
    let renderer: THREE.WebGLRenderer;
    try {
      const context = canvas.getContext("webgl2", {
        alpha: true,
        antialias: true,
        premultipliedAlpha: true,
        powerPreference: "low-power",
      });
      if (!context) return;
      renderer = new THREE.WebGLRenderer({ canvas, context });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      renderer.setClearColor(0x000000, 0);
    } catch {
      return;
    }

    const scene = new THREE.Scene();
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 1000);
    camera.position.set(0, 10, 0);

    renderer.setSize(width, height);
    container.appendChild(renderer.domElement);

    // Single InstancedMesh + single GPU ShaderMaterial = 1 draw call instead of ~7,845.
    const positions: Array<[number, number]> = [];
    for (let x = -radius; x < radius; x++) {
      for (let z = -radius; z < radius; z++) {
        if (x * x + z * z < radius * radius) {
          positions.push([x * spacing, z * spacing]);
        }
      }
    }

    const sphereGeometry = new THREE.SphereGeometry(particleSize, 8, 8);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        color1: { value: new THREE.Color("#3b82f6") },
        color2: { value: new THREE.Color("#60a5fa") },
        uTime: { value: 0 },
        uWaveSpeed: { value: waveSpeed },
        uWaveHeight: { value: waveHeight },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
    });

    const instancedMesh = new THREE.InstancedMesh(sphereGeometry, material, positions.length);
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < positions.length; i++) {
      const [px, pz] = positions[i]!;
      matrix.makeTranslation(px, 0, pz);
      instancedMesh.setMatrixAt(i, matrix);
    }
    instancedMesh.instanceMatrix.needsUpdate = true;
    scene.add(instancedMesh);

    const mouse = { x: 0, y: 0 };
    const targetMouse = { x: 0, y: 0 };

    const handleMouseMove = (e: MouseEvent) => {
      targetMouse.x = (e.clientX / window.innerWidth) * 2 - 1;
      targetMouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
    };
    window.addEventListener("mousemove", handleMouseMove, { passive: true });

    const initialCamPos = new THREE.Vector3(0, 10, 0);
    const targetCamPos = new THREE.Vector3(positionCam.x, positionCam.y, positionCam.z);
    const initialLookAt = new THREE.Vector3(3, 5, 5);
    const targetLookAt = new THREE.Vector3(0, 0, 0);
    // Reuse scratch vectors across frames to avoid per-frame GC allocations.
    const camPos = new THREE.Vector3();
    const lookAtPos = new THREE.Vector3();

    let animStartTime: number | null = null;
    const transitionDuration = 2;
    let animationFrameId = 0;
    let disposed = false;

    const animate = (now: number) => {
      if (disposed || document.hidden) {
        animationFrameId = 0;
        return;
      }
      if (animStartTime === null) animStartTime = now;
      const elapsed = (now - animStartTime) / 1000;
      material.uniforms["uTime"]!.value = elapsed;

      mouse.x += (targetMouse.x - mouse.x) * mouseSmoothing;
      mouse.y += (targetMouse.y - mouse.y) * mouseSmoothing;

      let t = Math.min(elapsed / transitionDuration, 1);
      t = t * t * (3 - 2 * t);

      camPos.lerpVectors(initialCamPos, targetCamPos, t);
      camera.position.set(
        camPos.x + mouse.x * 20.0,
        Math.max(6, camPos.y + mouse.y * 4.0),
        camPos.z,
      );

      lookAtPos.lerpVectors(initialLookAt, targetLookAt, t);
      camera.lookAt(lookAtPos);

      renderer.render(scene, camera);
      animationFrameId = requestAnimationFrame(animate);
    };

    const startLoop = () => {
      if (!disposed && !document.hidden && !animationFrameId) {
        animationFrameId = requestAnimationFrame(animate);
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden && animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = 0;
      } else if (!document.hidden) {
        startLoop();
      }
    };

    const handleResize = () => {
      if (!container || disposed) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("resize", handleResize, { passive: true });
    startLoop();

    return () => {
      disposed = true;
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("resize", handleResize);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (animationFrameId) cancelAnimationFrame(animationFrameId);
      scene.remove(instancedMesh);
      instancedMesh.dispose();
      sphereGeometry.dispose();
      material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      ref={mountRef}
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        zIndex: 0,
        width: "100%",
        height: "100%",
      }}
    />
  );
}
