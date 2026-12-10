/**
 * Climate for one garden from daily history: an estimated hardiness zone,
 * frost dates and prevailing wind. Data comes from Open-Meteo's historical
 * weather API (CC BY 4.0), which is reanalysis on a grid of about 10 to 25 km,
 * so the zone is an estimate, not the official USDA map.
 */

export interface DailyHistory {
  /** ISO dates, YYYY-MM-DD. */
  time: string[];
  /** Daily minimum air temperature, deg C. */
  tminC: (number | null)[];
  /** Dominant wind direction, degrees the wind blows FROM. */
  windDirDeg: (number | null)[];
  /** Daily maximum wind speed, km/h. */
  windMaxKmh: (number | null)[];
}

export interface Zone {
  /** e.g. "9b" */
  label: string;
  number: number;
  half: "a" | "b";
  /** Mean of each year's coldest night, deg C. */
  meanExtremeMinC: number;
  years: number;
}

export interface FrostDates {
  /** Day of year (1-366) of the median last spring frost, or null when frost is rare. */
  lastSpringMedian: number | null;
  /** 9 years in 10 the last frost is on or before this day. */
  lastSpring90: number | null;
  firstFallMedian: number | null;
  /** 9 years in 10 the first frost is on or after this day. */
  firstFall10: number | null;
  /** Median days between the last spring and first fall frost; 365 when frost is rare. */
  frostFreeDays: number;
  /** Share of years with at least one frost. */
  yearsWithFrost: number;
  years: number;
}

export const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
export type Compass = (typeof COMPASS)[number];

export interface Wind {
  /** Share of days the wind came mostly from each of the 8 directions. */
  rose: Record<Compass, number>;
  prevailing: Compass;
  /** Direction of the windiest tenth of days: the wind that does damage. */
  strongest: Compass;
  /** Typical daily top wind speed, km/h (median). */
  medianMaxKmh: number;
}

export interface Climate {
  zone: Zone;
  frost: FrostDates;
  wind: Wind;
  /** Source credit for the report and export. */
  attribution: string;
  firstYear: number;
  lastYear: number;
}

const cToF = (c: number) => (c * 9) / 5 + 32;

/** USDA zones: 10 deg F bands of the mean extreme minimum from -60 F (zone 1a), halves of 5 F. */
export function zoneFromExtremeMinC(c: number): { number: number; half: "a" | "b"; label: string } {
  const f = cToF(c);
  const steps = Math.floor((f + 60) / 5); // 5 F half-zones from -60 F
  const clamped = Math.min(Math.max(steps, 0), 25); // 1a .. 13b
  const number = Math.floor(clamped / 2) + 1;
  const half = clamped % 2 === 0 ? "a" : "b";
  return { number, half, label: `${number}${half}` };
}

export function computeZone(h: DailyHistory): Zone {
  const byYear = new Map<number, number>();
  h.time.forEach((t, i) => {
    const v = h.tminC[i];
    if (v == null) return;
    const y = Number(t.slice(0, 4));
    byYear.set(y, Math.min(byYear.get(y) ?? Infinity, v));
  });
  const mins = [...byYear.values()];
  if (mins.length === 0) throw new Error("No temperature history for this place.");
  const mean = mins.reduce((a, b) => a + b, 0) / mins.length;
  return { ...zoneFromExtremeMinC(mean), meanExtremeMinC: mean, years: mins.length };
}

function dayOfYear(iso: string): number {
  const d = Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  return Math.floor((d - Date.UTC(Number(iso.slice(0, 4)), 0, 1)) / 86400000) + 1;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))));
  return sorted[idx]!;
}

/**
 * Frost = a daily minimum at or below 0 C. In the north a "frost year" runs
 * January to December, spring frosts fall before August and fall frosts after.
 * In the south the year is shifted by six months.
 */
export function computeFrost(h: DailyHistory, lat: number): FrostDates {
  const south = lat < 0;
  const shift = south ? 182 : 0;
  const seasons = new Map<number, { last: number | null; first: number | null }>();
  h.time.forEach((t, i) => {
    const v = h.tminC[i];
    if (v == null) return;
    let doy = dayOfYear(t) + shift;
    let year = Number(t.slice(0, 4));
    if (doy > 365) {
      doy -= 365;
      year += 1;
    }
    const s = seasons.get(year) ?? { last: null, first: null };
    seasons.set(year, s);
    if (v <= 0) {
      if (doy <= 212) s.last = doy; // up to the end of July (shifted)
      else if (s.first == null) s.first = doy;
    }
  });
  // Drop partial seasons at the ends of the record.
  const years = [...seasons.keys()].sort((a, b) => a - b);
  if (years.length > 2) {
    seasons.delete(years[0]!);
    if (south) seasons.delete(years[years.length - 1]!);
  }
  const all = [...seasons.values()];
  const n = all.length;
  const lasts = all.map((s) => s.last).filter((x): x is number => x != null).sort((a, b) => a - b);
  const firsts = all.map((s) => s.first).filter((x): x is number => x != null).sort((a, b) => a - b);
  const withFrost = all.filter((s) => s.last != null || s.first != null).length / Math.max(1, n);
  const unshift = (d: number) => ((d - 1 - shift + 365 * 2) % 365) + 1;
  // Frost counts as rare when fewer than half the years see one in that season.
  const lastOk = lasts.length >= n / 2;
  const firstOk = firsts.length >= n / 2;
  const lastMed = lastOk ? percentile(lasts, 0.5) : null;
  const firstMed = firstOk ? percentile(firsts, 0.5) : null;
  return {
    lastSpringMedian: lastMed == null ? null : unshift(lastMed),
    lastSpring90: lastOk ? unshift(percentile(lasts, 0.9)) : null,
    firstFallMedian: firstMed == null ? null : unshift(firstMed),
    firstFall10: firstOk ? unshift(percentile(firsts, 0.1)) : null,
    frostFreeDays: frostFree(lastMed, firstMed),
    yearsWithFrost: withFrost,
    years: n,
  };
}

/** Days from the median last spring frost to the median first fall frost (shifted frame). */
function frostFree(last: number | null, first: number | null): number {
  if (last != null && first != null) return first - last;
  if (last == null && first == null) return 365;
  return last == null ? first! : 365 - last!;
}

export function compassOf(deg: number): Compass {
  return COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]!;
}

export function computeWind(h: DailyHistory): Wind {
  const counts: Record<Compass, number> = { N: 0, NE: 0, E: 0, SE: 0, S: 0, SW: 0, W: 0, NW: 0 };
  const days: { dir: Compass; speed: number }[] = [];
  h.time.forEach((_, i) => {
    const d = h.windDirDeg[i];
    const s = h.windMaxKmh[i];
    if (d == null || s == null) return;
    const c = compassOf(d);
    counts[c] += 1;
    days.push({ dir: c, speed: s });
  });
  const total = days.length || 1;
  const rose = Object.fromEntries(COMPASS.map((c) => [c, counts[c] / total])) as Record<Compass, number>;
  const top = (r: Record<Compass, number>) => COMPASS.reduce((a, b) => (r[b] > r[a] ? b : a));
  const speeds = days.map((d) => d.speed).sort((a, b) => a - b);
  const strongCounts: Record<Compass, number> = { N: 0, NE: 0, E: 0, SE: 0, S: 0, SW: 0, W: 0, NW: 0 };
  const windiest = [...days].sort((a, b) => b.speed - a.speed).slice(0, Math.max(1, Math.ceil(days.length / 10)));
  for (const d of windiest) strongCounts[d.dir] += 1;
  return { rose, prevailing: top(rose), strongest: top(strongCounts), medianMaxKmh: percentile(speeds, 0.5) };
}

export function computeClimate(h: DailyHistory, lat: number): Climate {
  return {
    zone: computeZone(h),
    frost: computeFrost(h, lat),
    wind: computeWind(h),
    attribution: "Weather history: Open-Meteo.com (CC BY 4.0), ERA5 reanalysis by Copernicus/ECMWF",
    firstYear: Number(h.time[0]?.slice(0, 4)),
    lastYear: Number(h.time[h.time.length - 1]?.slice(0, 4)),
  };
}

/** Bearing in degrees the compass point blows from. */
export function compassDeg(c: Compass): number {
  return COMPASS.indexOf(c) * 45;
}

export function formatDayOfYear(doy: number): string {
  const d = new Date(Date.UTC(2025, 0, doy));
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

export const HISTORY_YEARS = { first: 1995, last: 2024 };

/** Open-Meteo historical API URL for 30 years of daily history at a point. */
export function openMeteoUrl(lat: number, lng: number): string {
  const q = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lng.toFixed(4),
    start_date: `${HISTORY_YEARS.first}-01-01`,
    end_date: `${HISTORY_YEARS.last}-12-31`,
    daily: "temperature_2m_min,wind_direction_10m_dominant,wind_speed_10m_max",
    timezone: "auto",
  });
  return `https://archive-api.open-meteo.com/v1/archive?${q}`;
}

export function parseOpenMeteo(json: unknown): DailyHistory {
  const d = (json as { daily?: Record<string, unknown[]> }).daily;
  if (!d || !Array.isArray(d.time)) throw new Error("Open-Meteo returned no daily data.");
  return {
    time: d.time as string[],
    tminC: (d.temperature_2m_min ?? []) as (number | null)[],
    windDirDeg: (d.wind_direction_10m_dominant ?? []) as (number | null)[],
    windMaxKmh: (d.wind_speed_10m_max ?? []) as (number | null)[],
  };
}

export async function fetchClimate(lat: number, lng: number, fetchFn: typeof fetch = fetch): Promise<Climate> {
  const res = await fetchFn(openMeteoUrl(lat, lng));
  if (!res.ok) throw new Error(`Weather history is unavailable right now (Open-Meteo ${res.status}).`);
  return computeClimate(parseOpenMeteo(await res.json()), lat);
}
