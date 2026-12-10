import type { Caster, Garden, LngLat } from "@plotlight/garden-format";
import { bboxOf, centroid, circlePolygon, LocalFrame, pointInPolygon, segmentHitsPolygon, thickSegment, type BBox, type Pt } from "./geo";
import { daylightSamples, sunPosition, towardSun } from "./solar";

/**
 * A vertical prism that blocks some light: everything between heights z0 and
 * z1 above its footprint. `transmit` is the share of sunlight that gets through
 * (0 for a wall, more for a tree crown).
 */
export interface Solid {
  casterId: string;
  poly: Pt[];
  bbox: BBox;
  z0: number;
  z1: number;
  transmitLeafOn: number;
  transmitLeafOff: number;
}

export interface SunOptions {
  /** Minutes between sun samples. 15 matches the plan; 30 is a quick preview. */
  stepMinutes?: number;
  /** Ignore sun lower than this; distant trees, hills and haze block it. */
  minAltitudeDeg?: number;
  /** Largest number of grid cells; the cell size grows to stay under it. */
  maxCells?: number;
  /** Smallest cell edge in metres. */
  minCellM?: number;
  /** Year used for sun positions. Any non-leap year gives the same answer to a few seconds. */
  year?: number;
  /** Day of the month sampled for each month. */
  dayOfMonth?: number;
}

export interface SunGrid {
  originLngLat: LngLat;
  /** South-west corner of the grid, local metres. */
  x0: number;
  y0: number;
  cellM: number;
  nx: number;
  ny: number;
  /** 1 when the cell centre is inside the garden. Row-major from the south-west corner. */
  inside: Uint8Array;
  /** Sun hours per cell, one array per month (0 = January). */
  hours: Float32Array[];
  /** Hours of sun above the minimum altitude with nothing in the way, per month. */
  openSkyHours: number[];
}

export interface AreaSun {
  areaId: string;
  /** Mean sun hours per day, per month (0 = January). */
  monthly: number[];
  /** Mean of the growing-season months. */
  season: number;
  label: SunLabel;
  cells: number;
}

export type SunLabel = "full sun" | "part sun" | "shade";

export interface SunResult {
  grid: SunGrid;
  areas: AreaSun[];
  /** Months counted as the growing season for this hemisphere (0 = January). */
  seasonMonths: number[];
}

const DEFAULTS: Required<SunOptions> = {
  stepMinutes: 15,
  minAltitudeDeg: 2,
  maxCells: 20000,
  minCellM: 0.25,
  year: 2025,
  dayOfMonth: 21,
};

/** Months counted as growing season: April to September north, October to March south. */
export function growingSeason(lat: number): number[] {
  return lat >= 0 ? [3, 4, 5, 6, 7, 8] : [9, 10, 11, 0, 1, 2];
}

/** Bare months for deciduous trees: November to March north, May to September south. */
export function leafOffMonths(lat: number): number[] {
  return lat >= 0 ? [10, 11, 0, 1, 2] : [4, 5, 6, 7, 8];
}

/** Standard garden labels: 6+ hours is full sun, 3 to 6 is part sun, under 3 is shade. */
export function sunLabel(hours: number): SunLabel {
  if (hours >= 6) return "full sun";
  if (hours >= 3) return "part sun";
  return "shade";
}

export function castersToSolids(casters: Caster[], frame: LocalFrame): Solid[] {
  const solids: Solid[] = [];
  const add = (casterId: string, poly: Pt[], z0: number, z1: number, on: number, off: number) => {
    if (poly.length < 3 || z1 <= z0) return;
    solids.push({ casterId, poly, bbox: bboxOf(poly), z0, z1, transmitLeafOn: on, transmitLeafOff: off });
  };
  for (const c of casters) {
    const h = Math.max(0, c.heightM);
    if (c.kind === "building") {
      add(c.id, c.ring.map((p) => frame.toLocal(p)), 0, h, 0, 0);
    } else if (c.kind === "tree") {
      // Crown from about a third of the height up; trunks cast little shade.
      const crown = circlePolygon(frame.toLocal(c.center), Math.max(0.3, c.crownRadiusM));
      const evergreen = c.leafType === "evergreen";
      add(c.id, crown, h * 0.35, h, evergreen ? 0.15 : 0.2, evergreen ? 0.15 : 0.6);
    } else {
      // Walls block all light. Fences and hedges let a little through.
      const t = c.kind === "wall" ? 0 : c.kind === "fence" ? 0.1 : 0.15;
      const pts = c.line.map((p) => frame.toLocal(p));
      for (let i = 1; i < pts.length; i++) {
        add(c.id, thickSegment(pts[i - 1]!, pts[i]!, Math.max(0.05, c.thicknessM)), 0, h, t, t);
      }
    }
  }
  return solids;
}

/**
 * Share of sunlight that reaches ground point p, for a sun at the given
 * altitude and bearing. A solid shades p when the ray from p toward the sun
 * passes through it: the ray is at height s * tan(altitude) after s metres,
 * so it is inside the solid's height band for s in [z0/tan, z1/tan].
 */
export function lightAt(p: Pt, solids: Solid[], altitudeDeg: number, bearingDeg: number, leafOff: boolean): number {
  const tanAlt = Math.tan((altitudeDeg * Math.PI) / 180);
  const u = towardSun(bearingDeg);
  let light = 1;
  for (const s of solids) {
    const s0 = s.z0 / tanAlt;
    const s1 = Math.min(s.z1 / tanAlt, 500);
    const a = { x: p.x + u.x * s0, y: p.y + u.y * s0 };
    const b = { x: p.x + u.x * s1, y: p.y + u.y * s1 };
    if (Math.max(a.x, b.x) < s.bbox.minX || Math.min(a.x, b.x) > s.bbox.maxX) continue;
    if (Math.max(a.y, b.y) < s.bbox.minY || Math.min(a.y, b.y) > s.bbox.maxY) continue;
    if (segmentHitsPolygon(a, b, s.poly)) {
      light *= leafOff ? s.transmitLeafOff : s.transmitLeafOn;
      if (light < 0.01) return 0;
    }
  }
  return light;
}

/** The rings that make up the garden: its boundary, or else its areas. */
function gardenRings(g: Garden): LngLat[][] {
  if (g.boundary && g.boundary.length >= 3) return [g.boundary];
  return g.areas.filter((a) => a.ring.length >= 3).map((a) => a.ring);
}

export function computeSun(garden: Garden, options: SunOptions = {}, onProgress?: (done: number) => void): SunResult {
  const o = { ...DEFAULTS, ...options };
  const rings = gardenRings(garden);
  if (rings.length === 0) throw new Error("Draw the garden or at least one area first.");
  const origin = centroid(rings.flat());
  const frame = new LocalFrame(origin);
  const [lng, lat] = origin;

  const localRings = rings.map((r) => r.map((p) => frame.toLocal(p)));
  const box = bboxOf(localRings.flat());
  const w = box.maxX - box.minX;
  const h = box.maxY - box.minY;
  const cellM = Math.max(o.minCellM, Math.sqrt((w * h) / o.maxCells));
  const nx = Math.max(1, Math.ceil(w / cellM));
  const ny = Math.max(1, Math.ceil(h / cellM));
  const inside = new Uint8Array(nx * ny);
  const centres: Pt[] = [];
  const cellIndex: number[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const c = { x: box.minX + (i + 0.5) * cellM, y: box.minY + (j + 0.5) * cellM };
      if (localRings.some((r) => pointInPolygon(c, r))) {
        inside[j * nx + i] = 1;
        centres.push(c);
        cellIndex.push(j * nx + i);
      }
    }
  }

  const solids = castersToSolids(garden.casters, frame);
  const leafOff = new Set(leafOffMonths(lat));
  const hours: Float32Array[] = [];
  const openSkyHours: number[] = [];
  const stepH = o.stepMinutes / 60;

  for (let m = 0; m < 12; m++) {
    const acc = new Float32Array(nx * ny);
    let open = 0;
    for (const t of daylightSamples(o.year, m, o.dayOfMonth, lat, lng, o.stepMinutes)) {
      const pos = sunPosition(t, lat, lng);
      if (pos.altitudeDeg < o.minAltitudeDeg) continue;
      open += stepH;
      // Only solids whose shadow can reach the garden matter at this instant.
      const tanAlt = Math.tan((pos.altitudeDeg * Math.PI) / 180);
      const u = towardSun(pos.bearingDeg);
      const reach = solids.filter((s) => {
        const len = Math.min(s.z1 / tanAlt, 500);
        const sb = {
          minX: Math.min(s.bbox.minX, s.bbox.minX - u.x * len),
          maxX: Math.max(s.bbox.maxX, s.bbox.maxX - u.x * len),
          minY: Math.min(s.bbox.minY, s.bbox.minY - u.y * len),
          maxY: Math.max(s.bbox.maxY, s.bbox.maxY - u.y * len),
        };
        return !(sb.maxX < box.minX || sb.minX > box.maxX || sb.maxY < box.minY || sb.minY > box.maxY);
      });
      for (let k = 0; k < centres.length; k++) {
        acc[cellIndex[k]!]! += stepH * (reach.length ? lightAt(centres[k]!, reach, pos.altitudeDeg, pos.bearingDeg, leafOff.has(m)) : 1);
      }
    }
    hours.push(acc);
    openSkyHours.push(open);
    onProgress?.((m + 1) / 12);
  }

  const season = growingSeason(lat);
  const areas: AreaSun[] = garden.areas
    .filter((a) => a.ring.length >= 3)
    .map((a) => {
      const ring = a.ring.map((p) => frame.toLocal(p));
      const ids: number[] = [];
      for (let k = 0; k < centres.length; k++) if (pointInPolygon(centres[k]!, ring)) ids.push(cellIndex[k]!);
      // A sliver area smaller than a cell still gets a reading at its centre.
      const monthly = hours.map((arr, m) => {
        if (ids.length) return ids.reduce((sum, id) => sum + arr[id]!, 0) / ids.length;
        const c = frame.toLocal(centroid(a.ring));
        return pointSunHours(c, solids, lat, lng, m, o, leafOff.has(m));
      });
      const seasonMean = season.reduce((s, m) => s + monthly[m]!, 0) / season.length;
      return { areaId: a.id, monthly, season: seasonMean, label: sunLabel(seasonMean), cells: ids.length };
    });

  return {
    grid: { originLngLat: origin, x0: box.minX, y0: box.minY, cellM, nx, ny, inside, hours, openSkyHours },
    areas,
    seasonMonths: season,
  };
}

function pointSunHours(p: Pt, solids: Solid[], lat: number, lng: number, m: number, o: Required<SunOptions>, leafOff: boolean): number {
  let sum = 0;
  for (const t of daylightSamples(o.year, m, o.dayOfMonth, lat, lng, o.stepMinutes)) {
    const pos = sunPosition(t, lat, lng);
    if (pos.altitudeDeg < o.minAltitudeDeg) continue;
    sum += (o.stepMinutes / 60) * lightAt(p, solids, pos.altitudeDeg, pos.bearingDeg, leafOff);
  }
  return sum;
}
