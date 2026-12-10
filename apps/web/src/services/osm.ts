import { DEFAULT_HEIGHT_M, newId, type Caster, type LngLat } from "@plotlight/garden-format";

/**
 * Buildings, walls, fences, hedges and trees from OpenStreetMap through the
 * Overpass API (data ODbL: credit "© OpenStreetMap contributors").
 */
const ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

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
      // Overpass answers some failures with HTTP 200: an HTML page, or JSON
      // with an "error" or a runtime-error "remark" and no data. Treat those as failures.
      const text = await res.text();
      let json: { elements?: OsmElement[]; error?: string; remark?: string };
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error("Overpass sent an error page");
      }
      if (json.error || !Array.isArray(json.elements) || /error/i.test(json.remark ?? "")) {
        throw new Error(json.error ?? json.remark ?? "Overpass sent no data");
      }
      return elementsToCasters(json.elements);
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(`OpenStreetMap's Overpass servers didn't answer (${lastError instanceof Error ? lastError.message : String(lastError)}).`);
}

/** OpenMapTiles' fallback height when a building has neither height nor levels. */
const OMT_DEFAULT_HEIGHT = 5;

/**
 * Buildings with heights from the OpenFreeMap vector tiles the map already
 * loads (OpenMapTiles schema, OpenStreetMap data). A fallback for when
 * Overpass is down: it has buildings only, no trees, walls or fences.
 */
export function tileFeaturesToCasters(features: { geometry: GeoJSON.Geometry; properties: Record<string, unknown> }[], bbox: [number, number, number, number]): Caster[] {
  const [w, s, e, n] = bbox;
  const seen = new Set<string>();
  const out: Caster[] = [];
  for (const f of features) {
    const polys: LngLat[][][] = f.geometry.type === "Polygon" ? [f.geometry.coordinates as LngLat[][]] : f.geometry.type === "MultiPolygon" ? (f.geometry.coordinates as LngLat[][][]) : [];
    for (const poly of polys) {
      const outer = poly[0];
      if (!outer || outer.length < 4) continue;
      const key = outer.map((c) => `${c[0].toFixed(6)},${c[1].toFixed(6)}`).join(";");
      if (seen.has(key)) continue;
      seen.add(key);
      if (!outer.some(([x, y]) => x >= w && x <= e && y >= s && y <= n)) continue;
      const h = Number(f.properties.render_height);
      const known = Number.isFinite(h) && h > 0 && h !== OMT_DEFAULT_HEIGHT;
      out.push({
        id: newId("building"),
        kind: "building",
        ring: outer.slice(0, -1),
        heightM: known ? h : DEFAULT_HEIGHT_M.building,
        heightSource: known ? "mapped" : "guessed",
        osmId: `tile/${key.length}-${out.length}`,
      });
    }
  }
  return out;
}
