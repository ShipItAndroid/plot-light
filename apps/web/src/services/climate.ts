import { fetchClimate, type Climate } from "@plotlight/climate";

const KEY = "plotlight.climate.v1";

/** Climate changes slowly: cache it per ~1 km cell so reloads don't call Open-Meteo again. */
export async function climateFor(lat: number, lng: number): Promise<Climate> {
  const cell = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  try {
    const cached = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Climate>;
    if (cached[cell]) return cached[cell]!;
    const c = await fetchClimate(lat, lng);
    localStorage.setItem(KEY, JSON.stringify({ ...cached, [cell]: c }));
    return c;
  } catch (err) {
    if (err instanceof SyntaxError) localStorage.removeItem(KEY);
    throw err;
  }
}
