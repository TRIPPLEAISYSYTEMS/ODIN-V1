import React, { useEffect, useRef } from 'react';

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

export const GoldenConstellationCanvas: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId: number;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    // Mouse coordinates (normalized)
    const mouse = {
      x: -1000,
      y: -1000,
      radius: 170, // influence distance
      isActive: false,
    };

    const handleMouseMove = (e: MouseEvent) => {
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

    const handleResize = () => {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
      initStars();
      initParticles();
    };

    window.addEventListener('resize', handleResize);

    // 1. Glimmering Starry Spread (Background celestial stars)
    let stars: Star[] = [];
    const starCount = Math.floor((width * height) / 9000); // density scaled with screen size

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

    // 2. Golden Node Constellation System
    let particles: Particle[] = [];
    const goldenColors = [
      { core: '#fffdf0', glow: '#fbbf24' },
      { core: '#fef08a', glow: '#f59e0b' },
      { core: '#fde68a', glow: '#d97706' },
      { core: '#fed7aa', glow: '#eab308' },
    ];

    const initParticles = () => {
      particles = [];
      // Golden node count based on screen width (desktop 60-75 nodes)
      const count = Math.max(35, Math.min(75, Math.floor(width / 22)));

      for (let i = 0; i < count; i++) {
        const colorSet = goldenColors[Math.floor(Math.random() * goldenColors.length)];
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

    initStars();
    initParticles();

    // Max connection distance between nodes
    const maxDistance = 140;

    let tick = 0;

    const render = () => {
      tick++;
      ctx.clearRect(0, 0, width, height);

      // A. Deep Infinity Black Canvas with very subtle cosmic gold dust gradient
      const bgGrad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.3,
        100,
        width * 0.5,
        height * 0.5,
        Math.max(width, height)
      );
      bgGrad.addColorStop(0, '#04070d');
      bgGrad.addColorStop(0.5, '#020306');
      bgGrad.addColorStop(1, '#000000');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // B. Render Glimmering Starry Spread
      for (let i = 0; i < stars.length; i++) {
        const star = stars[i];
        star.phase += star.twinkleSpeed;
        const currentAlpha = Math.max(
          0.15,
          Math.min(1, star.brightness * (0.6 + 0.4 * Math.sin(star.phase)))
        );

        ctx.beginPath();
        ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${currentAlpha.toFixed(3)})`;
        ctx.fill();

        // Subtle cross glint on brightest stars
        if (star.size > 1.4 && currentAlpha > 0.8) {
          ctx.strokeStyle = `rgba(253, 230, 138, ${(currentAlpha * 0.3).toFixed(3)})`;
          ctx.lineWidth = 0.5;
          ctx.beginPath();
          ctx.moveTo(star.x - star.size * 2.5, star.y);
          ctx.lineTo(star.x + star.size * 2.5, star.y);
          ctx.moveTo(star.x, star.y - star.size * 2.5);
          ctx.lineTo(star.x, star.y + star.size * 2.5);
          ctx.stroke();
        }
      }

      // C. Update & Connect Golden Constellation Particles
      // Connect particles to each other
      for (let i = 0; i < particles.length; i++) {
        const p1 = particles[i];

        // Movement
        p1.x += p1.vx;
        p1.y += p1.vy;

        // Soft bounce at edges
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

        // Mouse attraction / interaction
        if (mouse.isActive) {
          const dxMouse = mouse.x - p1.x;
          const dyMouse = mouse.y - p1.y;
          const distMouse = Math.hypot(dxMouse, dyMouse);

          if (distMouse < mouse.radius) {
            const force = (mouse.radius - distMouse) / mouse.radius;
            // Gentle gravitation towards mouse
            p1.x += dxMouse * force * 0.02;
            p1.y += dyMouse * force * 0.02;

            // Connect mouse to particle with glowing golden line
            const mouseLineAlpha = (1 - distMouse / mouse.radius) * 0.45;
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(mouse.x, mouse.y);
            ctx.strokeStyle = `rgba(251, 191, 36, ${mouseLineAlpha.toFixed(3)})`;
            ctx.lineWidth = 1.0;
            ctx.stroke();
          }
        }

        // Constellation lines to neighboring nodes
        for (let j = i + 1; j < particles.length; j++) {
          const p2 = particles[j];
          const dx = p1.x - p2.x;
          const dy = p1.y - p2.y;
          const dist = Math.hypot(dx, dy);

          if (dist < maxDistance) {
            const proximityFactor = 1 - dist / maxDistance;
            // Golden filament connection
            const lineAlpha = proximityFactor * 0.28;

            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.strokeStyle = `rgba(245, 158, 11, ${lineAlpha.toFixed(3)})`;
            ctx.lineWidth = proximityFactor > 0.6 ? 1.0 : 0.6;
            ctx.stroke();
          }
        }

        // Node Pulsing
        p1.pulsePhase += p1.pulseSpeed;
        const pulse = Math.sin(p1.pulsePhase) * 0.4 + 0.6;
        const currentR = p1.baseRadius * (0.85 + 0.3 * pulse);

        // Golden Outer Halo / Glow
        const haloGrad = ctx.createRadialGradient(p1.x, p1.y, 0, p1.x, p1.y, currentR * 4);
        haloGrad.addColorStop(0, `rgba(251, 191, 36, ${(0.4 * pulse).toFixed(3)})`);
        haloGrad.addColorStop(0.6, `rgba(217, 119, 6, ${(0.15 * pulse).toFixed(3)})`);
        haloGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');

        ctx.beginPath();
        ctx.arc(p1.x, p1.y, currentR * 4, 0, Math.PI * 2);
        ctx.fillStyle = haloGrad;
        ctx.fill();

        // Node Bright Core
        ctx.beginPath();
        ctx.arc(p1.x, p1.y, currentR, 0, Math.PI * 2);
        ctx.fillStyle = p1.color;
        ctx.shadowColor = p1.glowColor;
        ctx.shadowBlur = 8;
        ctx.fill();
        ctx.shadowBlur = 0; // reset
      }

      animationFrameId = requestAnimationFrame(render);
    };

    animationFrameId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseleave', handleMouseLeave);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none z-0"
      style={{ background: '#000000' }}
    />
  );
};
