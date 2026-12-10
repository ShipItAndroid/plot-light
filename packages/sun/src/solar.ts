import SunCalc from "suncalc";

export interface SunPosition {
  /** Height above the horizon, in degrees. */
  altitudeDeg: number;
  /** Compass bearing of the sun, degrees clockwise from north. */
  bearingDeg: number;
}

const DEG = 180 / Math.PI;

export function sunPosition(date: Date, lat: number, lng: number): SunPosition {
  const p = SunCalc.getPosition(date, lat, lng);
  // SunCalc measures azimuth from south, positive toward west.
  let bearing = (p.azimuth * DEG + 180) % 360;
  if (bearing < 0) bearing += 360;
  return { altitudeDeg: p.altitude * DEG, bearingDeg: bearing };
}

/** Unit vector pointing from the ground toward the sun, in the local east/north frame. */
export function towardSun(bearingDeg: number): { x: number; y: number } {
  const b = bearingDeg / DEG;
  return { x: Math.sin(b), y: Math.cos(b) };
}

/**
 * Sample instants across one day, every `stepMinutes`, from sunrise to sunset.
 * The day is the calendar date in UTC; the garden's longitude decides which
 * part of that UTC date holds its daylight, so we scan a 36-hour window and
 * keep the instants whose local solar day matches.
 */
export function daylightSamples(year: number, month: number, day: number, lat: number, lng: number, stepMinutes: number): Date[] {
  // Local solar noon is roughly 12:00 minus longitude/15 hours in UTC.
  const noonUtc = Date.UTC(year, month, day, 12, 0, 0) - (lng / 15) * 3600_000;
  const out: Date[] = [];
  const stepMs = stepMinutes * 60_000;
  // Centre samples on solar noon, half a step either side, 12 hours each way.
  for (let t = noonUtc - 12 * 3600_000 + stepMs / 2; t < noonUtc + 12 * 3600_000; t += stepMs) {
    const d = new Date(t);
    if (sunPosition(d, lat, lng).altitudeDeg > 0) out.push(d);
  }
  return out;
}
