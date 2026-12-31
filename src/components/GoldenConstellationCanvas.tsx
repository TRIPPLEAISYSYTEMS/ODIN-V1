import React, { useEffect, useRef } from 'react';
import type { ThemeId } from '../types/trade';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  baseRadius: number;
  color: string;
  glowColor: string;
  pulsePhase: number;
  pulseSpeed: number;
}

interface Star {
  x: number;
  y: number;
  size: number;
  brightness: number;
  twinkleSpeed: number;
  phase: number;
}

const THEME_PALETTES: Record<
  ThemeId,
  {
    bgStops: [string, string, string];
    canvasBg: string;
    lineRgb: string;
    brightRgb: string;
    deepRgb: string;
    nodes: Array<{ core: string; glow: string }>;
  }
> = {
  'infinity-gold': {
    bgStops: ['#050914', '#020409', '#000000'],
    canvasBg: '#03050a',
    lineRgb: '245, 158, 11',
    brightRgb: '251, 191, 36',
    deepRgb: '217, 119, 6',
    nodes: [
      { core: '#fffdf0', glow: '#fbbf24' },
      { core: '#fef08a', glow: '#f59e0b' },
      { core: '#fde68a', glow: '#d97706' },
      { core: '#fed7aa', glow: '#eab308' },
    ],
  },
  'obsidian-amber': {
    bgStops: ['#0a0402', '#040100', '#000000'],
    canvasBg: '#010101',
    lineRgb: '234, 88, 12',
    brightRgb: '251, 146, 60',
    deepRgb: '194, 65, 12',
    nodes: [
      { core: '#fff7ed', glow: '#fb923c' },
      { core: '#fed7aa', glow: '#ea580c' },
      { core: '#fdba74', glow: '#c2410c' },
    ],
  },
  'cyber-gold': {
    bgStops: ['#071a2f', '#04101f', '#020812'],
    canvasBg: '#040d1a',
    lineRgb: '6, 182, 212',
    brightRgb: '34, 211, 238',
    deepRgb: '8, 145, 178',
    nodes: [
      { core: '#ecfeff', glow: '#22d3ee' },
      { core: '#a5f3fc', glow: '#06b6d4' },
      { core: '#fef08a', glow: '#fbbf24' },
    ],
  },
  'titanium-slate': {
    bgStops: ['#1e293b', '#111827', '#090e1a'],
    canvasBg: '#111827',
    lineRgb: '125, 211, 252',
    brightRgb: '186, 230, 253',
    deepRgb: '56, 189, 248',
    nodes: [
      { core: '#f8fafc', glow: '#bae6fd' },
      { core: '#e2e8f0', glow: '#38bdf8' },
      { core: '#cbd5e1', glow: '#94a3b8' },
    ],
  },
  'light-prism': {
    bgStops: ['#f8fafc', '#eef4ff', '#fdf8ef'],
    canvasBg: '#f4f7fc',
    lineRgb: '59, 130, 246',
    brightRgb: '245, 185, 66',
    deepRgb: '56, 189, 248',
    nodes: [
      { core: '#fef08a', glow: '#f5b942' },
      { core: '#dbeafe', glow: '#3b82f6' },
      { core: '#fae8ff', glow: '#a855f7' },
    ],
  },
  'dark-glacial': {
    bgStops: ['#071120', '#030712', '#02060f'],
    canvasBg: '#040812',
    lineRgb: '56, 189, 248',
    brightRgb: '125, 211, 252',
    deepRgb: '37, 99, 235',
    nodes: [
      { core: '#e0f2fe', glow: '#38bdf8' },
      { core: '#c7d2fe', glow: '#6366f1' },
      { core: '#cbd5e1', glow: '#94a3b8' },
    ],
  },
};

export const GoldenConstellationCanvas: React.FC<{ theme?: ThemeId }> = ({ theme = 'infinity-gold' }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const palette = THEME_PALETTES[theme] || THEME_PALETTES['infinity-gold'];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const motionQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let isReducedMotion = Boolean(motionQuery?.matches);

    const mouse = {
      x: -1000,
      y: -1000,
      radius: 170,
      isActive: false,
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (isReducedMotion) return;
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      mouse.isActive = true;
    };

    const handleMouseLeave = () => {
      mouse.x = -1000;
      mouse.y = -1000;
      mouse.isActive = false;
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseleave', handleMouseLeave);

    let stars: Star[] = [];
    const initStars = () => {
      stars = [];
      const count = Math.max(80, Math.min(220, Math.floor((width * height) / 9000)));
      for (let i = 0; i < count; i++) {
        stars.push({
          x: Math.random() * width,
          y: Math.random() * height,
          size: Math.random() * 1.4 + 0.4,
          brightness: Math.random() * 0.7 + 0.3,
          twinkleSpeed: Math.random() * 0.03 + 0.008,
          phase: Math.random() * Math.PI * 2,
        });
      }
    };

    let particles: Particle[] = [];
    const initParticles = () => {
      particles = [];
      const count = Math.max(35, Math.min(75, Math.floor(width / 22)));
      for (let i = 0; i < count; i++) {
        const colorSet = palette.nodes[Math.floor(Math.random() * palette.nodes.length)];
        const baseRadius = Math.random() * 1.8 + 1.2;
        particles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * 0.45,
          vy: (Math.random() - 0.5) * 0.45,
          radius: baseRadius,
          baseRadius,
          color: colorSet.core,
          glowColor: colorSet.glow,
          pulsePhase: Math.random() * Math.PI * 2,
          pulseSpeed: Math.random() * 0.02 + 0.01,
        });
      }
    };

    const maxDistance = 140;

    const drawFrame = (animateStep: boolean) => {
      ctx.clearRect(0, 0, width, height);

      const bgGrad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.3,
        100,
        width * 0.5,
        height * 0.5,
        Math.max(width, height)
      );
      bgGrad.addColorStop(0, palette.bgStops[0]);
      bgGrad.addColorStop(0.5, palette.bgStops[1]);
      bgGrad.addColorStop(1, palette.bgStops[2]);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      for (let i = 0; i < stars.length; i++) {
        const star = stars[i];
        if (animateStep) {
          star.phase += star.twinkleSpeed;
        }
        const currentAlpha = Math.max(
          0.15,
          Math.min(1, star.brightness * (0.6 + 0.4 * Math.sin(star.phase)))
        );

        ctx.beginPath();
        ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${currentAlpha.toFixed(3)})`;
        ctx.fill();

        if (star.size > 1.4 && currentAlpha > 0.8) {
          ctx.strokeStyle = `rgba(${palette.brightRgb}, ${(currentAlpha * 0.3).toFixed(3)})`;
          ctx.lineWidth = 0.5;
          ctx.beginPath();
          ctx.moveTo(star.x - star.size * 2.5, star.y);
          ctx.lineTo(star.x + star.size * 2.5, star.y);
          ctx.moveTo(star.x, star.y - star.size * 2.5);
          ctx.lineTo(star.x, star.y + star.size * 2.5);
          ctx.stroke();
        }
      }

      for (let i = 0; i < particles.length; i++) {
        const p1 = particles[i];

        if (animateStep) {
          p1.x += p1.vx;
          p1.y += p1.vy;

          if (p1.x < 0) {
            p1.x = 0;
            p1.vx *= -1;
          } else if (p1.x > width) {
            p1.x = width;
            p1.vx *= -1;
          }

          if (p1.y < 0) {
            p1.y = 0;
            p1.vy *= -1;
          } else if (p1.y > height) {
            p1.y = height;
            p1.vy *= -1;
          }

          if (mouse.isActive) {
            const dxMouse = mouse.x - p1.x;
            const dyMouse = mouse.y - p1.y;
            const distMouse = Math.hypot(dxMouse, dyMouse);

            if (distMouse < mouse.radius) {
              const force = (mouse.radius - distMouse) / mouse.radius;
              p1.x += dxMouse * force * 0.02;
              p1.y += dyMouse * force * 0.02;

              const mouseLineAlpha = (1 - distMouse / mouse.radius) * 0.45;
              ctx.beginPath();
              ctx.moveTo(p1.x, p1.y);
              ctx.lineTo(mouse.x, mouse.y);
              ctx.strokeStyle = `rgba(${palette.brightRgb}, ${mouseLineAlpha.toFixed(3)})`;
              ctx.lineWidth = 1.0;
              ctx.stroke();
            }
          }

          p1.pulsePhase += p1.pulseSpeed;
        }

        for (let j = i + 1; j < particles.length; j++) {
          const p2 = particles[j];
          const dx = p1.x - p2.x;
          const dy = p1.y - p2.y;
          const dist = Math.hypot(dx, dy);

          if (dist < maxDistance) {
            const proximityFactor = 1 - dist / maxDistance;
            const lineAlpha = proximityFactor * 0.28;

            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.strokeStyle = `rgba(${palette.lineRgb}, ${lineAlpha.toFixed(3)})`;
            ctx.lineWidth = proximityFactor > 0.6 ? 1.0 : 0.6;
            ctx.stroke();
          }
        }

        const pulse = Math.sin(p1.pulsePhase) * 0.4 + 0.6;
        const currentR = p1.baseRadius * (0.85 + 0.3 * pulse);

        const haloGrad = ctx.createRadialGradient(p1.x, p1.y, 0, p1.x, p1.y, currentR * 4);
        haloGrad.addColorStop(0, `rgba(${palette.brightRgb}, ${(0.4 * pulse).toFixed(3)})`);
        haloGrad.addColorStop(0.6, `rgba(${palette.deepRgb}, ${(0.15 * pulse).toFixed(3)})`);
        haloGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

        ctx.beginPath();
        ctx.arc(p1.x, p1.y, currentR * 4, 0, Math.PI * 2);
        ctx.fillStyle = haloGrad;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(p1.x, p1.y, currentR, 0, Math.PI * 2);
        ctx.fillStyle = p1.color;
        ctx.fill();
      }
    };

    const scheduleNext = () => {
      if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = 0;
      }
      if (isReducedMotion || document.hidden) return;
      animationFrameId = requestAnimationFrame(render);
    };

    const render = () => {
      if (isReducedMotion || document.hidden) {
        animationFrameId = 0;
        return;
      }
      drawFrame(true);
      animationFrameId = requestAnimationFrame(render);
    };

    const handleResize = () => {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
      initStars();
      initParticles();
      drawFrame(!isReducedMotion);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (animationFrameId) {
          cancelAnimationFrame(animationFrameId);
          animationFrameId = 0;
        }
      } else if (!isReducedMotion && !animationFrameId) {
        scheduleNext();
      }
    };

    const handleMotionChange = (e: MediaQueryListEvent) => {
      isReducedMotion = e.matches;
      if (isReducedMotion) {
        if (animationFrameId) {
          cancelAnimationFrame(animationFrameId);
          animationFrameId = 0;
        }
        drawFrame(false);
      } else {
        scheduleNext();
      }
    };

    window.addEventListener('resize', handleResize);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    motionQuery?.addEventListener?.('change', handleMotionChange);

    initStars();
    initParticles();
    drawFrame(false);
    if (!isReducedMotion && !document.hidden) {
      scheduleNext();
    }

    return () => {
      if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
      }
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseleave', handleMouseLeave);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      motionQuery?.removeEventListener?.('change', handleMotionChange);
    };
  }, [palette]);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none z-0"
      style={{ background: palette.canvasBg }}
    />
  );
};
