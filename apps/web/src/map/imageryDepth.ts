/**
 * How deep Esri World Imagery goes at a place. Most of the US has 30 cm
 * imagery (zoom 19); over 1,000 metro areas also have 15 cm (zoom 20 to 21).
 * Esri's tilemap endpoint says which levels exist, so the map can load the
 * sharpest tiles instead of stretching zoom-19 tiles.
 */
const TILEMAP = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tilemap";
export const BASE_LEVEL = 19;
const DEEPEST = 23;

function tileOf(lng: number, lat: number, z: number): [number, number] {
  const n = 2 ** z;
  const r = (lat * Math.PI) / 180;
  return [Math.floor(((lng + 180) / 360) * n), Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)];
}

async function has(z: number, lng: number, lat: number): Promise<boolean> {
  const [x, y] = tileOf(lng, lat, z);
  const res = await fetch(`${TILEMAP}/${z}/${y}/${x}/1/1`);
  if (!res.ok) return false;
  const json = (await res.json()) as { data?: number[] };
  return json.data?.[0] === 1;
}

const cache = new Map<string, number>();

/** The deepest Esri level with real imagery at this point; 19 when unsure. */
export async function esriDeepestLevel(lng: number, lat: number): Promise<number> {
  const key = tileOf(lng, lat, 15).join("/");
  const known = cache.get(key);
  if (known !== undefined) return known;
  let level = BASE_LEVEL;
  try {
    for (let z = BASE_LEVEL + 1; z <= DEEPEST; z++) {
      if (!(await has(z, lng, lat))) break;
      level = z;
    }
  } catch {
    // Network trouble: keep the level every US place has.
  }
  cache.set(key, level);
  return level;
}
