/**
 * Address search through OpenStreetMap's Nominatim. Its usage policy allows
 * light use: at most one request a second, searches only when the person
 * submits (no search-as-you-type), and credit to OpenStreetMap.
 * https://operations.osmfoundation.org/policies/nominatim/
 */
export interface Place {
  label: string;
  lng: number;
  lat: number;
}

let last = 0;

export async function searchAddress(q: string): Promise<Place[]> {
  const wait = 1100 - (Date.now() - last);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
  const url = `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q, format: "jsonv2", limit: "5", addressdetails: "0" })}`;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Address search is unavailable right now (${res.status}). Try again in a minute.`);
  const rows = (await res.json()) as { display_name: string; lat: string; lon: string }[];
  return rows.map((r) => ({ label: r.display_name, lat: Number(r.lat), lng: Number(r.lon) }));
}
