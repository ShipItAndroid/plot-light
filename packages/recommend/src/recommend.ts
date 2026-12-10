import type { Area } from "@plotlight/garden-format";
import type { Climate } from "@plotlight/climate";
import type { Plant } from "./plants";

export interface Site {
  /** Mean growing-season sun hours a day. */
  sunHours: number;
  /** Zone as a number with halves: 8a = 8, 8b = 8.5. */
  zone: number | null;
  /** Median frost-free days; 365 where frost is rare. */
  frostFreeDays: number | null;
  soil: Area["soil"];
  drainage: Area["drainage"];
  /** Exposed to the strongest wind. */
  exposed: boolean | null;
}

export interface Verdict {
  plant: Plant;
  fits: boolean;
  /** Why it fits, in plain words. */
  reasons: string[];
  /** Why it doesn't, or what to watch. */
  problems: string[];
  cautions: string[];
}

const fmt = (n: number) => (Math.round(n * 10) / 10).toString();

export function siteFor(area: Area, sunHours: number, climate: Climate | null, exposed: boolean | null): Site {
  return {
    sunHours,
    zone: climate ? climate.zone.number + (climate.zone.half === "b" ? 0.5 : 0) : null,
    frostFreeDays: climate ? climate.frost.frostFreeDays : null,
    soil: area.soil,
    drainage: area.drainage,
    exposed,
  };
}

export function judge(plant: Plant, site: Site): Verdict {
  const reasons: string[] = [];
  const problems: string[] = [];
  const cautions: string[] = [];

  // Sun
  if (site.sunHours + 0.05 < plant.sunMinHours) {
    problems.push(`Gets ${fmt(site.sunHours)} sun hours; needs ${plant.sunMinHours}`);
  } else if (plant.sunMaxHours != null && site.sunHours > plant.sunMaxHours + 1) {
    problems.push(`Gets ${fmt(site.sunHours)} sun hours; scorches above about ${plant.sunMaxHours}`);
  } else {
    reasons.push(
      plant.sunMaxHours != null
        ? `${fmt(site.sunHours)} sun hours suits it (${plant.sunMinHours} to ${plant.sunMaxHours})`
        : `${fmt(site.sunHours)} sun hours; needs ${plant.sunMinHours}`,
    );
  }

  // Cold and season length
  if (plant.life === "perennial" && plant.zoneMin != null && plant.zoneMax != null && site.zone != null) {
    if (site.zone < plant.zoneMin) problems.push(`Too cold: zone ${zoneLabel(site.zone)}, survives zone ${plant.zoneMin} and warmer`);
    else if (site.zone >= plant.zoneMax + 1) problems.push(`Too warm: zone ${zoneLabel(site.zone)}, does well up to zone ${plant.zoneMax}`);
    else reasons.push(`Zone ${zoneLabel(site.zone)} is within ${plant.zoneMin} to ${plant.zoneMax}`);
  }
  if (plant.life === "annual" && plant.frostTender && plant.daysToHarvest != null && site.frostFreeDays != null) {
    if (site.frostFreeDays >= 365) reasons.push("Frost is rare here");
    else if (site.frostFreeDays < plant.daysToHarvest) problems.push(`${site.frostFreeDays} frost-free days; needs about ${plant.daysToHarvest}`);
    else reasons.push(`${site.frostFreeDays} frost-free days; needs about ${plant.daysToHarvest}`);
  }

  // Soil and water
  if (!plant.soils.includes(site.soil)) problems.push(`Prefers ${plant.soils.join(" or ")} soil, not ${site.soil}`);
  if (plant.drainage === "well" && site.drainage === "poor") problems.push("Needs good drainage; this area stays wet");
  if (plant.drainage === "poor" && site.drainage === "well" && site.soil === "sandy") cautions.push("Likes moist soil; water often in sandy ground");

  // Wind
  if (site.exposed && !plant.windTolerant && plant.heightM >= 1) cautions.push("Exposed to strong wind; stake it or plant behind shelter");

  return { plant, fits: problems.length === 0, reasons, problems, cautions };
}

export function zoneLabel(z: number): string {
  return `${Math.floor(z)}${z % 1 >= 0.5 ? "b" : "a"}`;
}

/**
 * Plants that fit, best uses of the area's light first: a plant that needs
 * most of the sun the area has ranks above one that would grow in shade.
 */
export function recommend(plants: Plant[], site: Site): { fits: Verdict[]; misses: Verdict[] } {
  const all = plants.map((p) => judge(p, site));
  const fits = all
    .filter((v) => v.fits)
    .sort((a, b) => a.cautions.length - b.cautions.length || b.plant.sunMinHours - a.plant.sunMinHours || a.plant.name.localeCompare(b.plant.name));
  const misses = all.filter((v) => !v.fits);
  return { fits, misses };
}
