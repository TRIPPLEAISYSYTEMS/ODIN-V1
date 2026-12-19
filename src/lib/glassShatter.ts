export interface Point2D {
  x: number;
  y: number;
}

export interface ShatterShard {
  id: string;
  points: Point2D[];
  clipPath: string;
  center: Point2D;
  distanceRatio: number;
  delayMs: number;
  durationMs: number;
  dxPx: number;
  dyVh: number;
  rotateZDeg: number;
  rotateXDeg: number;
  rotateYDeg: number;
  tintAlpha: number;
  specularAngleDeg: number;
  strokePoints: string;
}

export interface CrackSegment {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  opacity: number;
  isPrimary: boolean;
}

export interface ShatterGeometry {
  origin: Point2D;
  shards: ShatterShard[];
  cracks: CrackSegment[];
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function formatPct(value: number): string {
  return `${Math.round(value * 100) / 100}%`;
}

/**
 * Generates deterministic radial glass crack segments and jagged falling shard polygons
 * radiating outward from a normalized impact point (x, y in [0..100] percent space).
 */
export function generateShatterGeometry(options?: {
  originX?: number;
  originY?: number;
  spokes?: number;
  rings?: number;
  seed?: number;
}): ShatterGeometry {
  const origin: Point2D = {
    x: clamp(options?.originX ?? 62, 10, 90),
    y: clamp(options?.originY ?? 36, 10, 90),
  };
  const spokes = Math.max(8, Math.min(20, options?.spokes ?? 14));
  const rings = Math.max(2, Math.min(5, options?.rings ?? 3));
  const rng = createRng(options?.seed ?? 7319);

  // Build radial angles with slight organic irregularity
  const angles: number[] = [];
  for (let i = 0; i < spokes; i++) {
    const base = (i / spokes) * Math.PI * 2;
    const jitter = (rng() - 0.5) * ((Math.PI * 2) / spokes) * 0.42;
    angles.push(base + jitter);
  }
  angles.sort((a, b) => a - b);

  // Max reach guarantees shards cover the entire 0..100% plane from any origin
  const maxRadius = 155;
  const ringRadii: number[] = [0];
  const baseStops = rings === 2 ? [28, 155] : rings === 3 ? [16, 44, 155] : rings === 4 ? [14, 32, 62, 155] : [12, 26, 46, 76, 155];
  for (let r = 0; r < baseStops.length; r++) {
    ringRadii.push(Math.min(maxRadius, baseStops[r]));
  }

  // Vertex grid: vertices[ringIdx][spokeIdx]
  const vertices: Point2D[][] = [];
  for (let r = 0; r < ringRadii.length; r++) {
    const row: Point2D[] = [];
    for (let s = 0; s < spokes; s++) {
      if (r === 0) {
        row.push({ x: origin.x, y: origin.y });
      } else {
        const isOuter = r === ringRadii.length - 1;
        const radiusJitter = isOuter ? 1 : 0.78 + rng() * 0.44;
        const angleJitter = isOuter ? 0 : (rng() - 0.5) * 0.14;
        const dist = ringRadii[r] * radiusJitter;
        const theta = angles[s] + angleJitter;
        const rawX = origin.x + Math.cos(theta) * dist;
        const rawY = origin.y + Math.sin(theta) * dist;
        row.push({
          x: clamp(rawX, -8, 108),
          y: clamp(rawY, -8, 108),
        });
      }
    }
    vertices.push(row);
  }

  // Build crisp spiderweb fracture segments for the flash overlay
  const cracks: CrackSegment[] = [];
  for (let s = 0; s < spokes; s++) {
    const isPrimary = s % 2 === 0;
    for (let r = 0; r < ringRadii.length - 1; r++) {
      const a = vertices[r][s];
      const b = vertices[r + 1][s];
      cracks.push({
        id: `rad-${r}-${s}`,
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        width: r === 0 ? 1.8 : r === 1 ? 1.25 : 0.85,
        opacity: isPrimary ? 0.95 - r * 0.16 : 0.68 - r * 0.14,
        isPrimary,
      });
    }
  }
  for (let r = 1; r < ringRadii.length - 1; r++) {
    for (let s = 0; s < spokes; s++) {
      const nextS = (s + 1) % spokes;
      const a = vertices[r][s];
      const b = vertices[r][nextS];
      cracks.push({
        id: `ring-${r}-${s}`,
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        width: r === 1 ? 1.2 : 0.75,
        opacity: 0.78 - r * 0.15,
        isPrimary: r === 1,
      });
    }
  }

  // Build falling glass shards (triangles on inner ring, quads on outer rings)
  const shards: ShatterShard[] = [];
  for (let r = 0; r < ringRadii.length - 1; r++) {
    for (let s = 0; s < spokes; s++) {
      const nextS = (s + 1) % spokes;
      const pts: Point2D[] =
        r === 0
          ? [origin, vertices[1][s], vertices[1][nextS]]
          : [vertices[r][s], vertices[r + 1][s], vertices[r + 1][nextS], vertices[r][nextS]];

      const center: Point2D = {
        x: pts.reduce((acc, p) => acc + p.x, 0) / pts.length,
        y: pts.reduce((acc, p) => acc + p.y, 0) / pts.length,
      };

      const vx = center.x - origin.x;
      const vy = center.y - origin.y;
      const dist = Math.hypot(vx, vy);
      const distanceRatio = clamp(dist / 85, 0, 1);

      // Inner shards crack loose first and explode outward gently before tumbling down
      const delayMs = Math.round(70 + distanceRatio * 175 + rng() * 65);
      const durationMs = Math.round(760 + distanceRatio * 240 + rng() * 240);
      const horizontalSign = vx >= 0 ? 1 : -1;
      const dxPx = Math.round((vx * 1.9 + horizontalSign * (18 + rng() * 48)) * (0.75 + rng() * 0.5));
      const dyVh = Math.round(115 + rng() * 38);
      const rotateZDeg = Math.round((rng() > 0.5 ? 1 : -1) * (24 + rng() * 62));
      const rotateXDeg = Math.round((rng() - 0.5) * 68);
      const rotateYDeg = Math.round((rng() - 0.5) * 58);

      const clipPath = `polygon(${pts.map((p) => `${formatPct(p.x)} ${formatPct(p.y)}`).join(', ')})`;
      const strokePoints = pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');

      shards.push({
        id: `shard-${r}-${s}`,
        points: pts,
        clipPath,
        center,
        distanceRatio,
        delayMs,
        durationMs,
        dxPx,
        dyVh,
        rotateZDeg,
        rotateXDeg,
        rotateYDeg,
        tintAlpha: Number((0.28 + rng() * 0.34).toFixed(2)),
        specularAngleDeg: Math.round(105 + rng() * 70),
        strokePoints,
      });
    }
  }

  return { origin, shards, cracks };
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
