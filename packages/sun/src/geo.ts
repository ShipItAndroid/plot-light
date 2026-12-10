import type { LngLat } from "@plotlight/garden-format";

/** A point in a flat local frame: metres east (x) and north (y) of an origin. */
export interface Pt {
  x: number;
  y: number;
}

/**
 * Equirectangular projection around an origin. At garden scale (well under a
 * kilometre) its error is far below the 0.25 m cells the sun grid uses.
 */
export class LocalFrame {
  readonly lng0: number;
  readonly lat0: number;
  private readonly mPerDegLng: number;
  private readonly mPerDegLat: number;

  constructor(origin: LngLat) {
    this.lng0 = origin[0];
    this.lat0 = origin[1];
    const phi = (this.lat0 * Math.PI) / 180;
    // WGS84 metres per degree at this latitude.
    this.mPerDegLat = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
    this.mPerDegLng = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
  }

  toLocal(p: LngLat): Pt {
    return { x: (p[0] - this.lng0) * this.mPerDegLng, y: (p[1] - this.lat0) * this.mPerDegLat };
  }

  toLngLat(p: Pt): LngLat {
    return [this.lng0 + p.x / this.mPerDegLng, this.lat0 + p.y / this.mPerDegLat];
  }
}

export function centroid(ring: LngLat[]): LngLat {
  let x = 0;
  let y = 0;
  for (const p of ring) {
    x += p[0];
    y += p[1];
  }
  return [x / ring.length, y / ring.length];
}

export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function orient(a: Pt, b: Pt, c: Pt): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function segmentsCross(p1: Pt, p2: Pt, q1: Pt, q2: Pt): boolean {
  const d1 = orient(q1, q2, p1);
  const d2 = orient(q1, q2, p2);
  const d3 = orient(p1, p2, q1);
  const d4 = orient(p1, p2, q2);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** True when segment a-b touches the polygon: an end inside it, or crossing an edge. */
export function segmentHitsPolygon(a: Pt, b: Pt, poly: Pt[]): boolean {
  if (pointInPolygon(a, poly) || pointInPolygon(b, poly)) return true;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    if (segmentsCross(a, b, poly[j]!, poly[i]!)) return true;
  }
  return false;
}

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function bboxOf(pts: Pt[]): BBox {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of pts) {
    if (p.x < b.minX) b.minX = p.x;
    if (p.y < b.minY) b.minY = p.y;
    if (p.x > b.maxX) b.maxX = p.x;
    if (p.y > b.maxY) b.maxY = p.y;
  }
  return b;
}

/** A rectangle of the given thickness around segment a-b. */
export function thickSegment(a: Pt, b: Pt, thickness: number): Pt[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * (thickness / 2);
  const ny = (dx / len) * (thickness / 2);
  return [
    { x: a.x + nx, y: a.y + ny },
    { x: b.x + nx, y: b.y + ny },
    { x: b.x - nx, y: b.y - ny },
    { x: a.x - nx, y: a.y - ny },
  ];
}

export function circlePolygon(c: Pt, r: number, sides = 16): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < sides; i++) {
    const t = (i / sides) * Math.PI * 2;
    out.push({ x: c.x + r * Math.cos(t), y: c.y + r * Math.sin(t) });
  }
  return out;
}
