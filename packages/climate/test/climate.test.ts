import { describe, expect, it } from "vitest";
import { computeFrost, computeWind, computeZone, compassOf, parseOpenMeteo, zoneFromExtremeMinC, type DailyHistory } from "../src";

/** Ten synthetic years with a cosine yearly cycle of daily minimums. */
function synthetic(coldestDoy: number, minC: number, maxC: number): DailyHistory {
  const h: DailyHistory = { time: [], tminC: [], windDirDeg: [], windMaxKmh: [] };
  for (let t = Date.UTC(1995, 0, 1); t < Date.UTC(2005, 0, 1); t += 86400000) {
    const d = new Date(t);
    const iso = d.toISOString().slice(0, 10);
    const doy = Math.floor((t - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000) + 1;
    const mid = (minC + maxC) / 2;
    const amp = (maxC - minC) / 2;
    h.time.push(iso);
    h.tminC.push(mid - amp * Math.cos((2 * Math.PI * (doy - coldestDoy)) / 365));
    const windy = doy % 10 === 0;
    h.windDirDeg.push(windy ? 0 : 270);
    h.windMaxKmh.push(windy ? 60 : 20);
  }
  return h;
}

describe("hardiness zone", () => {
  it("maps mean extreme minimums to USDA half zones", () => {
    expect(zoneFromExtremeMinC(-10).label).toBe("8a"); // 14 F
    expect(zoneFromExtremeMinC(-1.1).label).toBe("10a"); // 30 F
    expect(zoneFromExtremeMinC(-51.1).label).toBe("1a"); // -60 F
    expect(zoneFromExtremeMinC(20).label).toBe("13b"); // capped
  });
  it("averages each year's coldest night", () => {
    const z = computeZone(synthetic(15, -10, 15));
    expect(z.label).toBe("8a");
    expect(z.years).toBe(10);
  });
});

describe("frost dates", () => {
  it("finds last spring frost near day 94 and first fall frost near day 300 in the north", () => {
    const f = computeFrost(synthetic(15, -10, 15), 40);
    expect(Math.abs(f.lastSpringMedian! - 94)).toBeLessThanOrEqual(2);
    expect(Math.abs(f.firstFallMedian! - 300)).toBeLessThanOrEqual(2);
    expect(Math.abs(f.frostFreeDays - 206)).toBeLessThanOrEqual(3);
  });
  it("flips the seasons in the south", () => {
    const f = computeFrost(synthetic(197, -10, 15), -40);
    expect(Math.abs(f.lastSpringMedian! - 276)).toBeLessThanOrEqual(2);
    expect(Math.abs(f.firstFallMedian! - 117)).toBeLessThanOrEqual(2);
  });
  it("reports frost as rare where minimums stay above freezing", () => {
    const f = computeFrost(synthetic(15, 4, 18), 34);
    expect(f.lastSpringMedian).toBeNull();
    expect(f.frostFreeDays).toBe(365);
  });
});

describe("wind", () => {
  it("finds the prevailing and the strongest direction", () => {
    const w = computeWind(synthetic(15, -10, 15));
    expect(w.prevailing).toBe("W");
    expect(w.strongest).toBe("N");
  });
  it("names compass points", () => {
    expect(compassOf(350)).toBe("N");
    expect(compassOf(200)).toBe("S");
    expect(compassOf(-45)).toBe("NW");
  });
});

it("parses an Open-Meteo response", () => {
  const h = parseOpenMeteo({ daily: { time: ["2020-01-01"], temperature_2m_min: [-1], wind_direction_10m_dominant: [90], wind_speed_10m_max: [12] } });
  expect(h.tminC[0]).toBe(-1);
});
