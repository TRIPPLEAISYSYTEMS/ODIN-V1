import React, { useMemo } from 'react';
import { generateShatterGeometry, type Point2D } from '../lib/glassShatter';

interface GlassShatterOverlayProps {
  active: boolean;
  origin: Point2D | null;
}

export const GlassShatterOverlay: React.FC<GlassShatterOverlayProps> = ({ active, origin }) => {
  const geometry = useMemo(() => {
    if (!active) return null;
    const ox = origin ? origin.x : 62;
    const oy = origin ? origin.y : 34;
    return generateShatterGeometry({
      originX: ox,
      originY: oy,
      spokes: 14,
      rings: 3,
      seed: Math.round(ox * 137 + oy * 293) + 421,
    });
  }, [active, origin]);

  if (!active || !geometry) return null;

  return (
    <div
      aria-hidden="true"
      data-testid="glass-shatter-overlay"
      className="fixed inset-0 z-40 pointer-events-none overflow-hidden [perspective:1200px]"
    >
      {/* Brief impact radial flash right at the Google button click point */}
      <div
        className="odin-crack-flash absolute inset-0"
        style={{
          background: `radial-gradient(circle at ${geometry.origin.x}% ${geometry.origin.y}%, rgba(255,255,255,0.65) 0%, rgba(251,191,36,0.28) 14%, rgba(56,189,248,0.08) 32%, transparent 56%)`,
        }}
      />

      {/* Falling polygonal glass shards with glowing beveled edges */}
      {geometry.shards.map((shard) => {
        const shardStyle: React.CSSProperties & Record<string, string | number> = {
          clipPath: shard.clipPath,
          WebkitClipPath: shard.clipPath,
          transformOrigin: `${shard.center.x}% ${shard.center.y}%`,
          background: `linear-gradient(${shard.specularAngleDeg}deg, rgba(255,255,255,${(shard.tintAlpha * 0.42).toFixed(2)}) 0%, rgba(14,20,36,${(0.55 + shard.tintAlpha * 0.6).toFixed(2)}) 38%, rgba(3,5,10,0.88) 100%)`,
          backdropFilter: 'blur(8px) saturate(140%)',
          WebkitBackdropFilter: 'blur(8px) saturate(140%)',
          animationDelay: `${shard.delayMs}ms`,
          animationDuration: `${shard.durationMs}ms`,
          '--shard-dx': `${shard.dxPx}px`,
          '--shard-dy': `${shard.dyVh}vh`,
          '--shard-rz': `${shard.rotateZDeg}deg`,
          '--shard-rx': `${shard.rotateXDeg}deg`,
          '--shard-ry': `${shard.rotateYDeg}deg`,
        };

        return (
          <div key={shard.id} className="odin-shard-fall absolute inset-0" style={shardStyle}>
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="w-full h-full block"
            >
              <polygon
                points={shard.strokePoints}
                fill="none"
                stroke="rgba(255,255,255,0.62)"
                strokeWidth="0.24"
              />
              <polygon
                points={shard.strokePoints}
                fill="none"
                stroke="rgba(251,191,36,0.34)"
                strokeWidth="0.48"
              />
            </svg>
          </div>
        );
      })}

      {/* Crisp initial spiderweb crack lines bursting across the pane */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="odin-crack-web absolute inset-0 w-full h-full"
      >
        <defs>
          <filter id="odin-crack-glow" x="-10%" y="-10%" width="120%" height="120%">
            <feGaussianBlur stdDeviation="0.28" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <g filter="url(#odin-crack-glow)">
          {geometry.cracks.map((seg) => (
            <line
              key={seg.id}
              x1={seg.x1}
              y1={seg.y1}
              x2={seg.x2}
              y2={seg.y2}
              stroke={seg.isPrimary ? 'rgba(255,255,255,0.95)' : 'rgba(252,211,77,0.72)'}
              strokeWidth={seg.width * 0.16}
              strokeOpacity={seg.opacity}
              strokeLinecap="round"
            />
          ))}
        </g>
        <circle
          cx={geometry.origin.x}
          cy={geometry.origin.y}
          r="0.7"
          fill="rgba(255,255,255,0.95)"
        />
      </svg>
    </div>
  );
};
