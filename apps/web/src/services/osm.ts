import { DEFAULT_HEIGHT_M, newId, type Caster, type LngLat } from "@plotlight/garden-format";

/**
 * Buildings, walls, fences, hedges and trees from OpenStreetMap through the
 * Overpass API (data ODbL: credit "© OpenStreetMap contributors").
 */
const ENDPOINTS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];

interface OsmElement {
  type: "node" | "way";
  id: number;
  lat?: number;
  lon?: number;
  geometry?: { lat: number; lon: number }[];
  tags?: Record<string, string>;
}

/** Parse heights like "12", "12 m", "12.5m", "40'" or "40 ft" into metres. */
export function parseHeight(v: string | undefined): number | null {
  if (!v) return null;
  const s = v.trim().toLowerCase();
  const n = parseFloat(s);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (s.includes("'") || s.includes("ft")) return n * 0.3048;
  return n;
}

export function elementsToCasters(elements: OsmElement[]): Caster[] {
  const out: Caster[] = [];
  for (const e of elements) {
    const t = e.tags ?? {};
    const osmId = `${e.type}/${e.id}`;
    if (e.type === "way" && t.building && e.geometry && e.geometry.length >= 4) {
      const tagged = parseHeight(t.height);
      const levels = t["building:levels"] ? Number(t["building:levels"]) : NaN;
      const h = tagged ?? (Number.isFinite(levels) && levels > 0 ? levels * 3 + 1 : null);
      const ring: LngLat[] = e.geometry.slice(0, -1).map((g) => [g.lon, g.lat]);
      out.push({
        id: newId("building"),
        kind: "building",
        ring,
        heightM: h ?? DEFAULT_HEIGHT_M.building,
        heightSource: h != null ? "mapped" : "guessed",
        osmId,
      });
    } else if (e.type === "way" && t.barrier && e.geometry && e.geometry.length >= 2) {
      const kind = t.barrier === "hedge" ? "hedge" : t.barrier === "fence" ? "fence" : "wall";
      const h = parseHeight(t.height);
      out.push({
        id: newId(kind),
        kind,
        line: e.geometry.map((g) => [g.lon, g.lat]),
        thicknessM: kind === "hedge" ? 0.8 : kind === "wall" ? 0.3 : 0.1,
        heightM: h ?? DEFAULT_HEIGHT_M[kind],
        heightSource: h != null ? "mapped" : "guessed",
        osmId,
      });
    } else if (e.type === "node" && t.natural === "tree" && e.lat != null && e.lon != null) {
      const h = parseHeight(t.height);
      const crown = parseHeight(t.diameter_crown);
      const evergreen = t.leaf_cycle === "evergreen" || (t.leaf_cycle == null && t.leaf_type === "needleleaved");
      out.push({
        id: newId("tree"),
        kind: "tree",
        center: [e.lon, e.lat],
        crownRadiusM: crown ? crown / 2 : Math.max(1.5, (h ?? DEFAULT_HEIGHT_M.tree) * 0.35),
        leafType: evergreen ? "evergreen" : "deciduous",
        heightM: h ?? DEFAULT_HEIGHT_M.tree,
        heightSource: h != null ? "mapped" : "guessed",
        osmId,
      });
    }
  }
  return out;
}

/** Bounding box [west, south, east, north] grown by `marginM` metres on every side. */
export function grow(bbox: [number, number, number, number], marginM: number): [number, number, number, number] {
  const [w, s, e, n] = bbox;
  const lat = (s + n) / 2;
  const dLat = marginM / 111_000;
  const dLng = marginM / (111_000 * Math.cos((lat * Math.PI) / 180));
  return [w - dLng, s - dLat, e + dLng, n + dLat];
}

export async function fetchShadeCasters(bbox: [number, number, number, number]): Promise<Caster[]> {
  const [w, s, e, n] = bbox;
  const b = `${s},${w},${n},${e}`;
  const query = `[out:json][timeout:25];(way["building"](${b});way["barrier"~"^(wall|fence|hedge|retaining_wall)$"](${b});node["natural"="tree"](${b}););out geom tags;`;
  let lastError: unknown = null;
  for (const url of ENDPOINTS) {
    try {
      const res = await fetch(url, { method: "POST", body: new URLSearchParams({ data: query }) });
      if (!res.ok) throw new Error(`Overpass ${res.status}`);
      const json = (await res.json()) as { elements: OsmElement[] };
      return elementsToCasters(json.elements ?? []);
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(`Couldn't reach OpenStreetMap to load buildings (${String(lastError)}). Try again, or draw them by hand.`);
}
