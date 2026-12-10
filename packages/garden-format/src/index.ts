/**
 * The Plotlight garden file: one GeoJSON FeatureCollection that holds the
 * garden outline, its areas, the things that cast shade, and the plant log.
 * Coordinates are [longitude, latitude] (WGS84), as GeoJSON requires.
 */

export const FORMAT_VERSION = 1;

export type LngLat = [number, number];
export type Ring = LngLat[];

export type Soil = "sandy" | "loam" | "clay";
export type Drainage = "well" | "moderate" | "poor";

/** Where a caster's height came from, so the report can say how sure it is. */
export type HeightSource = "measured" | "mapped" | "guessed" | "typed";

export type CasterKind = "building" | "wall" | "fence" | "hedge" | "tree";

export type Health = "thriving" | "ok" | "struggling" | "died";

export interface PlantLogEntry {
  id: string;
  /** Plant id from the plant list, or null for a plant not on the list. */
  plantId: string | null;
  name: string;
  /** ISO date (YYYY-MM-DD) the plant went in, when known. */
  since: string | null;
  health: Health;
  notes: string;
}

export interface Area {
  id: string;
  name: string;
  ring: Ring;
  soil: Soil;
  drainage: Drainage;
  log: PlantLogEntry[];
}

interface CasterBase {
  id: string;
  kind: CasterKind;
  heightM: number;
  heightSource: HeightSource;
  /** OpenStreetMap id when the caster came from OSM. */
  osmId?: string;
}

/** Buildings: a footprint polygon. */
export interface PolygonCaster extends CasterBase {
  kind: "building";
  ring: Ring;
}

/** Walls, fences and hedges: a line with a thickness. */
export interface LineCaster extends CasterBase {
  kind: "wall" | "fence" | "hedge";
  line: LngLat[];
  thicknessM: number;
}

/** Trees: a round crown. */
export interface TreeCaster extends CasterBase {
  kind: "tree";
  center: LngLat;
  crownRadiusM: number;
  /** Deciduous trees let more light through when bare. */
  leafType: "deciduous" | "evergreen";
}

export type Caster = PolygonCaster | LineCaster | TreeCaster;

export interface Garden {
  version: number;
  name: string;
  /** Garden outline. Null until drawn. */
  boundary: Ring | null;
  areas: Area[];
  casters: Caster[];
  /** Where the map was centred when the garden was found. */
  center: LngLat | null;
  address: string | null;
}

export function emptyGarden(): Garden {
  return {
    version: FORMAT_VERSION,
    name: "My garden",
    boundary: null,
    areas: [],
    casters: [],
    center: null,
    address: null,
  };
}

let counter = 0;
export function newId(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}`;
}

/** Default heights when a source gives none. Flagged "guessed" in the report. */
export const DEFAULT_HEIGHT_M: Record<CasterKind, number> = {
  building: 6,
  wall: 2,
  fence: 1.8,
  hedge: 1.5,
  tree: 8,
};

// ---------- GeoJSON export and import ----------

interface Feature {
  type: "Feature";
  geometry:
    | { type: "Polygon"; coordinates: Ring[] }
    | { type: "LineString"; coordinates: LngLat[] }
    | { type: "Point"; coordinates: LngLat };
  properties: Record<string, unknown>;
}

export interface GardenFile {
  type: "FeatureCollection";
  plotlight: { version: number; name: string; address: string | null; center: LngLat | null };
  attribution: string[];
  features: Feature[];
}

const closeRing = (r: Ring): Ring => {
  if (r.length === 0) return r;
  const a = r[0]!;
  const b = r[r.length - 1]!;
  return a[0] === b[0] && a[1] === b[1] ? r : [...r, a];
};

const openRing = (r: Ring): Ring => {
  if (r.length < 2) return r;
  const a = r[0]!;
  const b = r[r.length - 1]!;
  return a[0] === b[0] && a[1] === b[1] ? r.slice(0, -1) : r;
};

export function toGeoJSON(g: Garden): GardenFile {
  const features: Feature[] = [];
  if (g.boundary) {
    features.push({
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [closeRing(g.boundary)] },
      properties: { role: "boundary" },
    });
  }
  for (const a of g.areas) {
    const { ring, ...props } = a;
    features.push({
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [closeRing(ring)] },
      properties: { role: "area", ...props },
    });
  }
  for (const c of g.casters) {
    if (c.kind === "building") {
      const { ring, ...props } = c;
      features.push({ type: "Feature", geometry: { type: "Polygon", coordinates: [closeRing(ring)] }, properties: { role: "caster", ...props } });
    } else if (c.kind === "tree") {
      const { center, ...props } = c;
      features.push({ type: "Feature", geometry: { type: "Point", coordinates: center }, properties: { role: "caster", ...props } });
    } else {
      const { line, ...props } = c;
      features.push({ type: "Feature", geometry: { type: "LineString", coordinates: line }, properties: { role: "caster", ...props } });
    }
  }
  const attribution = g.casters.some((c) => c.osmId) ? ["Map data © OpenStreetMap contributors, ODbL"] : [];
  return {
    type: "FeatureCollection",
    plotlight: { version: FORMAT_VERSION, name: g.name, address: g.address, center: g.center },
    attribution,
    features,
  };
}

export function fromGeoJSON(raw: unknown): Garden {
  const file = raw as GardenFile;
  if (!file || file.type !== "FeatureCollection" || !Array.isArray(file.features)) {
    throw new Error("This file is not a Plotlight garden (expected a GeoJSON FeatureCollection).");
  }
  const g = emptyGarden();
  g.name = file.plotlight?.name ?? g.name;
  g.address = file.plotlight?.address ?? null;
  g.center = file.plotlight?.center ?? null;
  for (const f of file.features) {
    const p = f.properties ?? {};
    if (p.role === "boundary" && f.geometry.type === "Polygon") {
      g.boundary = openRing(f.geometry.coordinates[0] ?? []);
    } else if (p.role === "area" && f.geometry.type === "Polygon") {
      g.areas.push({
        id: String(p.id ?? newId("area")),
        name: String(p.name ?? "Area"),
        soil: (p.soil as Soil) ?? "loam",
        drainage: (p.drainage as Drainage) ?? "well",
        log: Array.isArray(p.log) ? (p.log as PlantLogEntry[]) : [],
        ring: openRing(f.geometry.coordinates[0] ?? []),
      });
    } else if (p.role === "caster") {
      const base = {
        id: String(p.id ?? newId("caster")),
        heightM: Number(p.heightM ?? 2),
        heightSource: (p.heightSource as HeightSource) ?? "typed",
        ...(p.osmId ? { osmId: String(p.osmId) } : {}),
      };
      if (p.kind === "building" && f.geometry.type === "Polygon") {
        g.casters.push({ ...base, kind: "building", ring: openRing(f.geometry.coordinates[0] ?? []) });
      } else if (p.kind === "tree" && f.geometry.type === "Point") {
        g.casters.push({
          ...base,
          kind: "tree",
          center: f.geometry.coordinates,
          crownRadiusM: Number(p.crownRadiusM ?? 3),
          leafType: p.leafType === "evergreen" ? "evergreen" : "deciduous",
        });
      } else if ((p.kind === "wall" || p.kind === "fence" || p.kind === "hedge") && f.geometry.type === "LineString") {
        g.casters.push({ ...base, kind: p.kind, line: f.geometry.coordinates, thicknessM: Number(p.thicknessM ?? 0.2) });
      }
    }
  }
  return g;
}
