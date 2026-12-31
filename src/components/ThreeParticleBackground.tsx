import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { DEFAULT_THEME_TUNING, type ThemeId, type ThemeTuningPreferences } from '../types/trade';

export interface ThreeParticleBackgroundProps {
  theme: Extract<ThemeId, 'light-prism' | 'dark-glacial'>;
  tuning?: ThemeTuningPreferences;
}

const MAX_PARTICLES = 260;

// Reusable scratch vectors outside animation loop to keep GC pressure zero
const _pointerTarget = new THREE.Vector2(0, 0);
const _pointerSmooth = new THREE.Vector2(0, 0);

const LIGHT_PALETTE = [
  new THREE.Color('#f5b942'), // champagne gold
  new THREE.Color('#fbbf24'), // warm gold
  new THREE.Color('#3b82f6'), // sapphire blue
  new THREE.Color('#38bdf8'), // luminous sky blue
  new THREE.Color('#a855f7'), // iridescent lavender
  new THREE.Color('#f472b6'), // prism rose
  new THREE.Color('#34d399'), // soft mint prism
  new THREE.Color('#60a5fa'), // azure glow
];

const DARK_PALETTE = [
  new THREE.Color('#38bdf8'), // glacial cyan
  new THREE.Color('#7dd3fc'), // ice mist
  new THREE.Color('#2563eb'), // arctic cobalt
  new THREE.Color('#6366f1'), // cold indigo
  new THREE.Color('#e0f2fe'), // frost starlight
  new THREE.Color('#0ea5e9'), // deep glacier blue
  new THREE.Color('#94a3b8'), // silver slate
];

const VERTEX_SHADER = `
  attribute float aScale;
  attribute float aPhase;
  attribute vec3 aColor;
  attribute vec3 aVelocity;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uGlowSoftness;
  uniform vec2 uPointer;
  uniform float uReactivity;
  uniform float uPointerActive;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = aColor;

    vec3 pos = position;
    float t = uTime * 0.45 + aPhase;

    // Gentle organic 3D float
    pos.x += sin(t * 0.9 + pos.y * 0.14) * (0.45 + aVelocity.x * 0.55);
    pos.y += cos(t * 0.75 + pos.x * 0.12) * (0.4 + aVelocity.y * 0.55);
    pos.z += sin(t * 0.6 + aPhase * 1.7) * 0.65;

    // Cursor / touch magnetic soft glow response
    vec2 pointerWorld = uPointer * vec2(15.0, 9.5);
    vec2 delta = pos.xy - pointerWorld;
    float dist = length(delta);
    float influence = smoothstep(7.5, 0.0, dist) * uReactivity * uPointerActive;

    vec2 pushDir = dist > 0.001 ? normalize(delta) : vec2(0.0, 1.0);
    pos.xy += pushDir * influence * 1.15;
    pos.z += influence * 2.2;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float depth = max(2.5, -mvPosition.z);

    float pulse = 0.82 + 0.24 * sin(uTime * 1.3 + aPhase * 2.1);
    float pointSize = (aScale * (18.0 + uGlowSoftness * 34.0) * pulse + influence * 22.0) * uPixelRatio / depth;
    gl_PointSize = clamp(pointSize, 2.0, 128.0);

    float depthFade = smoothstep(32.0, 7.0, depth);
    vAlpha = clamp((0.35 + 0.42 * depthFade + influence * 0.32) * pulse, 0.12, 0.95);

    gl_Position = projectionMatrix * mvPosition;
  }
`;

const FRAGMENT_SHADER = `
  uniform float uGlowSoftness;
  uniform float uIsLight;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float core = exp(-d * d * (18.0 - uGlowSoftness * 8.0));
    float halo = pow(max(0.0, 1.0 - d * 2.0), mix(3.2, 1.45, uGlowSoftness));
    float intensity = clamp(core * 0.72 + halo * 0.55, 0.0, 1.0);

    vec3 finalColor = mix(vColor, mix(vColor, vec3(1.0), 0.35), core * 0.5);
    float alpha = intensity * vAlpha * mix(0.88, 0.72, uIsLight);
    gl_FragColor = vec4(finalColor, alpha);
  }
`;

const AURA_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const AURA_FRAGMENT = `
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform float uStrength;
  uniform float uIsLight;
  varying vec2 vUv;

  void main() {
    float d = length(vUv - vec2(0.5)) * 2.0;
    float falloff = pow(max(0.0, 1.0 - d), 2.4);
    vec3 col = mix(uColorA, uColorB, smoothstep(0.0, 0.9, vUv.x));
    float alpha = falloff * uStrength * mix(0.22, 0.28, uIsLight);
    gl_FragColor = vec4(col, alpha);
  }
`;

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const ThreeParticleBackground: React.FC<ThreeParticleBackgroundProps> = ({
  theme,
  tuning = DEFAULT_THEME_TUNING,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  const tuningRef = useRef<ThemeTuningPreferences>(tuning);
  tuningRef.current = tuning;

  const themeRef = useRef(theme);
  themeRef.current = theme;

  const isLight = theme === 'light-prism';

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || typeof window === 'undefined') return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const pixelRatio = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setClearColor(0x000000, 0);

    const domCanvas = renderer.domElement;
    domCanvas.style.position = 'absolute';
    domCanvas.style.inset = '0';
    domCanvas.style.width = '100%';
    domCanvas.style.height = '100%';
    domCanvas.style.pointerEvents = 'none';
    mount.appendChild(domCanvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      55,
      Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight),
      0.1,
      100
    );
    camera.position.z = 16;

    // Build particle geometry with attributes for deterministic richness
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(MAX_PARTICLES * 3);
    const colors = new Float32Array(MAX_PARTICLES * 3);
    const scales = new Float32Array(MAX_PARTICLES);
    const phases = new Float32Array(MAX_PARTICLES);
    const velocities = new Float32Array(MAX_PARTICLES * 3);

    const palette = theme === 'light-prism' ? LIGHT_PALETTE : DARK_PALETTE;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const i3 = i * 3;
      // Spread smoothly across viewport volume
      positions[i3] = (Math.random() - 0.5) * 34;
      positions[i3 + 1] = (Math.random() - 0.5) * 22;
      positions[i3 + 2] = (Math.random() - 0.5) * 18 - 1.5;

      const c = palette[i % palette.length];
      colors[i3] = c.r;
      colors[i3 + 1] = c.g;
      colors[i3 + 2] = c.b;

      scales[i] = 0.65 + Math.random() * 1.65;
      phases[i] = Math.random() * Math.PI * 2;

      velocities[i3] = (Math.random() - 0.5) * 0.8;
      velocities[i3 + 1] = (Math.random() - 0.5) * 0.8;
      velocities[i3 + 2] = (Math.random() - 0.5) * 0.4;
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('aVelocity', new THREE.BufferAttribute(velocities, 3));

    const initialDrawCount = Math.max(
      36,
      Math.round((tuningRef.current.particleDensity / 100) * MAX_PARTICLES)
    );
    geometry.setDrawRange(0, tuningRef.current.particlesEnabled ? initialDrawCount : 0);

    const pointsMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: pixelRatio },
        uGlowSoftness: { value: tuningRef.current.glowSoftness / 100 },
        uPointer: { value: new THREE.Vector2(0, 0) },
        uReactivity: { value: tuningRef.current.cursorReactivity / 100 },
        uPointerActive: { value: 0 },
        uIsLight: { value: theme === 'light-prism' ? 1 : 0 },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: theme === 'light-prism' ? THREE.NormalBlending : THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geometry, pointsMaterial);
    points.frustumCulled = false;
    scene.add(points);

    // Soft-glow cursor/touch aura halo behind the particles
    const auraGeo = new THREE.PlaneGeometry(18, 18);
    const auraMat = new THREE.ShaderMaterial({
      uniforms: {
        uColorA: {
          value: new THREE.Color(theme === 'light-prism' ? '#fbbf24' : '#38bdf8'),
        },
        uColorB: {
          value: new THREE.Color(theme === 'light-prism' ? '#3b82f6' : '#6366f1'),
        },
        uStrength: { value: 0 },
        uIsLight: { value: theme === 'light-prism' ? 1 : 0 },
      },
      vertexShader: AURA_VERTEX,
      fragmentShader: AURA_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: theme === 'light-prism' ? THREE.NormalBlending : THREE.AdditiveBlending,
    });
    const auraMesh = new THREE.Mesh(auraGeo, auraMat);
    auraMesh.position.z = -6;
    scene.add(auraMesh);

    const motionQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let isReducedMotion = Boolean(motionQuery?.matches);

    let pointerActiveTarget = 0;
    let pointerActiveSmooth = 0;

    const updatePointerFromClient = (clientX: number, clientY: number) => {
      if (isReducedMotion) return;
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      _pointerTarget.set((clientX / w) * 2 - 1, -(clientY / h) * 2 + 1);
      pointerActiveTarget = 1;
    };

    const handlePointerMove = (e: PointerEvent) => updatePointerFromClient(e.clientX, e.clientY);
    const handleTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t) updatePointerFromClient(t.clientX, t.clientY);
    };
    const handleTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t) updatePointerFromClient(t.clientX, t.clientY);
    };
    const handlePointerLeave = () => {
      pointerActiveTarget = 0;
    };

    const handleResize = () => {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerleave', handlePointerLeave, { passive: true });
    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handlePointerLeave, { passive: true });
    window.addEventListener('resize', handleResize);

    const clock = new THREE.Clock();
    let elapsedSim = 0;
    let frameId = 0;
    let disposed = false;

    const renderFrame = (dt: number) => {
      const currentTuning = tuningRef.current;
      const activeCount = currentTuning.particlesEnabled
        ? Math.max(36, Math.round((currentTuning.particleDensity / 100) * MAX_PARTICLES))
        : 0;
      geometry.setDrawRange(0, activeCount);

      const speedFactor = currentTuning.motionSpeed / 55;
      if (!isReducedMotion) {
        elapsedSim += Math.min(dt, 0.08) * speedFactor;
      }

      _pointerSmooth.x = THREE.MathUtils.damp(_pointerSmooth.x, _pointerTarget.x, 4.5, Math.min(dt, 0.08));
      _pointerSmooth.y = THREE.MathUtils.damp(_pointerSmooth.y, _pointerTarget.y, 4.5, Math.min(dt, 0.08));
      pointerActiveSmooth = THREE.MathUtils.damp(
        pointerActiveSmooth,
        pointerActiveTarget,
        3.2,
        Math.min(dt, 0.08)
      );

      const react = currentTuning.cursorReactivity / 100;
      pointsMaterial.uniforms.uTime.value = elapsedSim;
      pointsMaterial.uniforms.uGlowSoftness.value = currentTuning.glowSoftness / 100;
      pointsMaterial.uniforms.uPointer.value.copy(_pointerSmooth);
      pointsMaterial.uniforms.uReactivity.value = react;
      pointsMaterial.uniforms.uPointerActive.value = pointerActiveSmooth;

      // Subtle camera parallax matching cursor/touch
      camera.position.x = THREE.MathUtils.damp(camera.position.x, _pointerSmooth.x * 1.1 * react, 2.5, Math.min(dt, 0.08));
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _pointerSmooth.y * 0.75 * react, 2.5, Math.min(dt, 0.08));
      camera.lookAt(0, 0, -2);

      // Update soft-glow aura mesh
      auraMesh.position.x = _pointerSmooth.x * 13.5;
      auraMesh.position.y = _pointerSmooth.y * 8.2;
      auraMat.uniforms.uStrength.value =
        currentTuning.particlesEnabled
          ? (0.35 + pointerActiveSmooth * 0.65) * (currentTuning.glowSoftness / 100)
          : 0;

      renderer.render(scene, camera);
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    };

    const tick = () => {
      if (disposed || document.hidden || isReducedMotion) return;
      renderFrame(clock.getDelta());
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    const handleVisibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
      } else if (!isReducedMotion && !disposed) {
        clock.getDelta();
        tick();
      }
    };

    const handleMotionChange = (e: MediaQueryListEvent) => {
      isReducedMotion = e.matches;
      if (isReducedMotion) {
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        renderFrame(0.016);
      } else if (!document.hidden && !disposed) {
        clock.getDelta();
        tick();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    motionQuery?.addEventListener?.('change', handleMotionChange);

    // Draw initial frame immediately
    renderFrame(0.016);
    if (!isReducedMotion && !document.hidden) {
      tick();
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handlePointerLeave);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibility);
      motionQuery?.removeEventListener?.('change', handleMotionChange);

      geometry.dispose();
      pointsMaterial.dispose();
      auraGeo.dispose();
      auraMat.dispose();
      renderer.dispose();
      if (domCanvas.parentNode === mount) {
        mount.removeChild(domCanvas);
      }
    };
  }, [theme]);

  return (
    <div
      data-testid={`three-particle-bg-${theme}`}
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-0 overflow-hidden"
      style={{
        background: isLight
          ? 'radial-gradient(120% 90% at 15% 10%, rgba(253, 224, 71, 0.24) 0%, transparent 48%), radial-gradient(110% 85% at 85% 12%, rgba(96, 165, 250, 0.26) 0%, transparent 50%), radial-gradient(90% 80% at 50% 95%, rgba(244, 114, 182, 0.14) 0%, transparent 55%), linear-gradient(160deg, #f8fafc 0%, #eef4ff 48%, #fdf8ef 100%)'
          : 'radial-gradient(120% 85% at 20% 10%, rgba(14, 165, 233, 0.14) 0%, transparent 50%), radial-gradient(100% 85% at 85% 15%, rgba(99, 102, 241, 0.14) 0%, transparent 52%), radial-gradient(95% 80% at 50% 100%, rgba(15, 23, 42, 0.85) 0%, transparent 65%), linear-gradient(170deg, #030712 0%, #071120 46%, #02060f 100%)',
      }}
    >
      {!webglUnavailable && <div ref={mountRef} className="absolute inset-0" />}
    </div>
  );
};
