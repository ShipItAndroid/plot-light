import type { Area, Caster } from "@plotlight/garden-format";
import { castersToSolids, centroid, LocalFrame, pointInPolygon, segmentHitsPolygon, bboxOf, type Pt } from "@plotlight/sun";
import { compassDeg, type Compass } from "@plotlight/climate";

/**
 * Exposed or sheltered from a wind direction. A solid barrier shelters ground
 * downwind for roughly five times its height; we call a point sheltered when a
 * caster at least 1.5 m tall stands upwind within that distance. An area is
 * sheltered when most of its sample points are.
 */
export const MIN_SHELTER_HEIGHT_M = 1.5;
export const SHELTER_REACH = 5;

export function isSheltered(area: Area, casters: Caster[], from: Compass): boolean {
  if (area.ring.length < 3) return false;
  const frame = new LocalFrame(centroid(area.ring));
  const ring = area.ring.map((p) => frame.toLocal(p));
  const solids = castersToSolids(
    casters.filter((c) => c.heightM >= MIN_SHELTER_HEIGHT_M),
    frame,
  );
  if (solids.length === 0) return false;
  const b = bboxOf(ring);
  const pts: Pt[] = [];
  const n = 6;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const p = { x: b.minX + ((i + 0.5) / n) * (b.maxX - b.minX), y: b.minY + ((j + 0.5) / n) * (b.maxY - b.minY) };
      if (pointInPolygon(p, ring)) pts.push(p);
    }
  if (pts.length === 0) pts.push({ x: 0, y: 0 });
  const rad = (compassDeg(from) * Math.PI) / 180;
  const up = { x: Math.sin(rad), y: Math.cos(rad) }; // toward where the wind comes from
  let sheltered = 0;
  for (const p of pts) {
    const hit = solids.some((s) => {
      const reach = s.z1 * SHELTER_REACH;
      return segmentHitsPolygon(p, { x: p.x + up.x * reach, y: p.y + up.y * reach }, s.poly);
    });
    if (hit) sheltered += 1;
  }
  return sheltered / pts.length >= 0.5;
}
