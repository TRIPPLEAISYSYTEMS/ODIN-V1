import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { generateShatterGeometry, type Point2D } from '../lib/glassShatter';

export interface SnapshotRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CapturedDomSnapshot {
  template: HTMLElement;
  rect: SnapshotRect;
}

interface GlassShatterOverlayProps {
  active: boolean;
  origin: Point2D | null;
  sourceElement: HTMLElement | null;
  capturedSnapshot?: CapturedDomSnapshot | null;
}

export function captureDomSnapshot(source: HTMLElement | null): CapturedDomSnapshot | null {
  if (!source || typeof window === 'undefined') return null;
  const r = source.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  return {
    template: buildSanitizedClone(source),
    rect: {
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
    },
  };
}

function buildSanitizedClone(source: HTMLElement): HTMLElement {
  const clone = source.cloneNode(true) as HTMLElement;

  // Strip duplicate IDs and keep cloned subtree completely inert for a11y/focus
  clone.removeAttribute('id');
  clone.setAttribute('aria-hidden', 'true');
  clone.classList.remove('invisible', 'pointer-events-none', 'select-none');
  clone.style.visibility = 'visible';
  clone.style.opacity = '1';
  clone.style.margin = '0';
  clone.style.pointerEvents = 'none';
  clone.style.transform = 'none';

  const origFields = source.querySelectorAll('input, textarea, select');
  const cloneFields = clone.querySelectorAll('input, textarea, select');
  origFields.forEach((orig, idx) => {
    const dest = cloneFields[idx];
    if (!dest) return;
    if (orig instanceof HTMLInputElement && dest instanceof HTMLInputElement) {
      if (orig.type === 'checkbox' || orig.type === 'radio') {
        dest.checked = orig.checked;
        if (orig.checked) dest.setAttribute('checked', '');
        else dest.removeAttribute('checked');
      } else {
        dest.value = orig.value;
        dest.setAttribute('value', orig.value);
      }
    } else if (orig instanceof HTMLTextAreaElement && dest instanceof HTMLTextAreaElement) {
      dest.value = orig.value;
      dest.textContent = orig.value;
    } else if (orig instanceof HTMLSelectElement && dest instanceof HTMLSelectElement) {
      dest.value = orig.value;
    }
  });

  const nodesWithId = clone.querySelectorAll('[id], [for], [autofocus], button, input, select, textarea, a');
  nodesWithId.forEach((el) => {
    el.removeAttribute('id');
    el.removeAttribute('for');
    el.removeAttribute('autofocus');
    if (el instanceof HTMLElement && el.matches('button, input, select, textarea, a')) {
      el.setAttribute('tabindex', '-1');
      if (el instanceof HTMLButtonElement || el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) {
        el.disabled = true;
      }
    }
  });

  return clone;
}

const ShardDomSnapshot: React.FC<{ template: HTMLElement | null; rect: SnapshotRect | null }> = ({
  template,
  rect,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host || !template || !rect) return;
    host.textContent = '';
    const copy = template.cloneNode(true) as HTMLElement;
    copy.style.position = 'absolute';
    copy.style.left = `${rect.left}px`;
    copy.style.top = `${rect.top}px`;
    copy.style.width = `${rect.width}px`;
    copy.style.height = `${rect.height}px`;
    host.appendChild(copy);
  }, [template, rect]);

  return <div ref={hostRef} className="odin-shard-clone absolute inset-0 pointer-events-none" />;
};

export const GlassShatterOverlay: React.FC<GlassShatterOverlayProps> = ({
  active,
  origin,
  sourceElement,
  capturedSnapshot,
}) => {
  const snapshot = useMemo(() => {
    if (!active) {
      return { template: null as HTMLElement | null, rect: null as SnapshotRect | null };
    }
    if (capturedSnapshot) {
      return capturedSnapshot;
    }
    return captureDomSnapshot(sourceElement) || { template: null, rect: null };
  }, [active, capturedSnapshot, sourceElement]);

  const geometry = useMemo(() => {
    if (!active) return null;
    const ox = origin ? origin.x : 62;
    const oy = origin ? origin.y : 34;
    return generateShatterGeometry({
      originX: ox,
      originY: oy,
      spokes: 12,
      rings: 3,
      seed: Math.round(ox * 137 + oy * 293) + 421,
    });
  }, [active, origin]);

  if (!active || !geometry) return null;

  const hasLiveSnapshot = Boolean(snapshot.template && snapshot.rect);

  return (
    <div
      aria-hidden="true"
      data-testid="glass-shatter-overlay"
      className="fixed inset-0 z-40 pointer-events-none overflow-hidden [perspective:1300px]"
    >
      {/* Every shard clips a pixel-exact clone of the live login page so zero colors or elements change */}
      {geometry.shards.map((shard) => {
        const shardStyle: React.CSSProperties & Record<string, string | number> = {
          clipPath: shard.clipPath,
          WebkitClipPath: shard.clipPath,
          transformOrigin: `${shard.center.x}% ${shard.center.y}%`,
          animationDelay: `${shard.delayMs}ms`,
          animationDuration: `${shard.durationMs}ms`,
          '--shard-dx': `${shard.dxPx}px`,
          '--shard-dy': `${shard.dyVh}vh`,
          '--shard-rz': `${shard.rotateZDeg}deg`,
          '--shard-rx': `${shard.rotateXDeg}deg`,
          '--shard-ry': `${shard.rotateYDeg}deg`,
          ...(!hasLiveSnapshot
            ? {
                background: `linear-gradient(${shard.specularAngleDeg}deg, rgba(255,255,255,${(shard.tintAlpha * 0.42).toFixed(2)}) 0%, rgba(14,20,36,0.75) 45%, rgba(3,5,10,0.88) 100%)`,
              }
            : {}),
        };

        return (
          <div key={shard.id} className="odin-shard-fall absolute inset-0" style={shardStyle}>
            {hasLiveSnapshot && (
              <ShardDomSnapshot template={snapshot.template} rect={snapshot.rect} />
            )}

            {/* Subtle specular glass sheen & crisp fractured rim riding on the falling piece */}
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="absolute inset-0 w-full h-full pointer-events-none odin-shard-edge"
            >
              <polygon
                points={shard.strokePoints}
                fill={`rgba(255,255,255,${(0.03 + shard.tintAlpha * 0.06).toFixed(3)})`}
                stroke="rgba(255,255,255,0.78)"
                strokeWidth="0.18"
              />
              <polygon
                points={shard.strokePoints}
                fill="none"
                stroke="rgba(251,191,36,0.38)"
                strokeWidth="0.34"
              />
            </svg>
          </div>
        );
      })}

      {/* Razor-sharp initial spiderweb crack flash radiating from the exact Google button click */}
      <div
        className="odin-crack-flash absolute inset-0 pointer-events-none"
        style={{
          background: `radial-gradient(circle at ${geometry.origin.x}% ${geometry.origin.y}%, rgba(255,255,255,0.58) 0%, rgba(251,191,36,0.18) 12%, transparent 36%)`,
        }}
      />

      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="odin-crack-web absolute inset-0 w-full h-full pointer-events-none"
      >
        <g>
          {geometry.cracks.map((seg) => (
            <line
              key={seg.id}
              x1={seg.x1}
              y1={seg.y1}
              x2={seg.x2}
              y2={seg.y2}
              stroke={seg.isPrimary ? 'rgba(255,255,255,0.96)' : 'rgba(252,211,77,0.7)'}
              strokeWidth={seg.width * 0.14}
              strokeOpacity={seg.opacity}
              strokeLinecap="round"
            />
          ))}
        </g>
        <circle
          cx={geometry.origin.x}
          cy={geometry.origin.y}
          r="0.55"
          fill="rgba(255,255,255,0.95)"
        />
      </svg>
    </div>
  );
};
