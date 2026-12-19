import { describe, expect, it } from 'vitest';
import { generateShatterGeometry } from '../glassShatter';

describe('glassShatter geometry generator', () => {
  it('generates deterministic bounded shards and crack segments from the click origin', () => {
    const a = generateShatterGeometry({ originX: 64, originY: 32, spokes: 12, rings: 3, seed: 99 });
    const b = generateShatterGeometry({ originX: 64, originY: 32, spokes: 12, rings: 3, seed: 99 });

    expect(a).toEqual(b);
    expect(a.shards.length).toBe(36);
    expect(a.cracks.length).toBeGreaterThan(20);

    for (const shard of a.shards) {
      expect(shard.points.length).toBeGreaterThanOrEqual(3);
      expect(shard.clipPath).toMatch(/^polygon\(/);
      expect(shard.dyVh).toBeGreaterThanOrEqual(115);
      expect(shard.durationMs).toBeGreaterThanOrEqual(760);
      expect(shard.delayMs).toBeGreaterThanOrEqual(70);
    }
  });

  it('staggers inner shards to break loose earlier than outer shards on average', () => {
    const g = generateShatterGeometry({ originX: 50, originY: 50, spokes: 14, rings: 3, seed: 42 });
    const inner = g.shards.filter((s) => s.id.startsWith('shard-0-'));
    const outer = g.shards.filter((s) => s.id.startsWith('shard-2-'));

    const avg = (items: typeof inner) => items.reduce((sum, s) => sum + s.delayMs, 0) / items.length;
    expect(avg(inner)).toBeLessThan(avg(outer));
  });

  it('clamps extreme origin values safely inside the visible viewport', () => {
    const g = generateShatterGeometry({ originX: -50, originY: 200 });
    expect(g.origin.x).toBe(10);
    expect(g.origin.y).toBe(90);
  });
});
