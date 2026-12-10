import { describe, expect, it } from "vitest";
import { emptyGarden, type Area } from "@plotlight/garden-format";
import { LocalFrame } from "@plotlight/sun";
import plantList from "../../../data/plants/plants.json";
import { isSheltered, judge, recommend, type Plant, type Site } from "../src";

const plants = plantList.plants as Plant[];
const byId = (id: string) => plants.find((p) => p.id === id)!;
const site = (s: Partial<Site>): Site => ({ sunHours: 8, zone: 9, frostFreeDays: 300, soil: "loam", drainage: "well", exposed: false, ...s });

describe("plant list", () => {
  it("has unique ids and sane values", () => {
    expect(new Set(plants.map((p) => p.id)).size).toBe(plants.length);
    for (const p of plants) {
      expect(p.sunMinHours).toBeGreaterThanOrEqual(0);
      if (p.sunMaxHours != null) expect(p.sunMaxHours).toBeGreaterThan(p.sunMinHours);
      if (p.life === "perennial") expect(p.zoneMin).not.toBeNull();
      if (p.frostTender && p.life === "annual") expect(p.daysToHarvest).not.toBeNull();
      expect(p.soils.length).toBeGreaterThan(0);
      expect(p.source).toMatch(/^https:\/\//);
    }
  });
});

describe("judge", () => {
  it("rejects a sun lover in shade and says why", () => {
    const v = judge(byId("tomato"), site({ sunHours: 2 }));
    expect(v.fits).toBe(false);
    expect(v.problems[0]).toContain("needs 6");
  });
  it("rejects a shade plant in full sun", () => {
    expect(judge(byId("hosta"), site({ sunHours: 9 })).fits).toBe(false);
    expect(judge(byId("hosta"), site({ sunHours: 3 })).fits).toBe(true);
  });
  it("checks zones for perennials", () => {
    expect(judge(byId("rosemary"), site({ zone: 6 })).fits).toBe(false);
    expect(judge(byId("rosemary"), site({ zone: 9.5 })).fits).toBe(true);
    expect(judge(byId("blueberry"), site({ zone: 10 })).fits).toBe(false);
  });
  it("checks the frost-free season for tender annuals", () => {
    expect(judge(byId("winter-squash"), site({ frostFreeDays: 90 })).fits).toBe(false);
    expect(judge(byId("tomato"), site({ frostFreeDays: 365 })).reasons).toContain("Frost is rare here");
  });
  it("keeps plants that need drainage out of wet ground", () => {
    expect(judge(byId("lavender"), site({ drainage: "poor" })).fits).toBe(false);
    expect(judge(byId("astilbe"), site({ drainage: "poor", sunHours: 3, zone: 6 })).fits).toBe(true);
  });
  it("warns, but does not reject, tall wind-tender plants in exposed spots", () => {
    const v = judge(byId("sweet-corn"), site({ exposed: true }));
    expect(v.fits).toBe(true);
    expect(v.cautions.length).toBe(1);
  });
});

describe("recommend", () => {
  it("ranks plants that use the area's sun first", () => {
    const { fits } = recommend(plants, site({ sunHours: 8 }));
    expect(fits[0]!.plant.sunMinHours).toBe(6);
    expect(fits.some((v) => v.plant.id === "hosta")).toBe(false);
  });
  it("offers shade plants in shade", () => {
    const { fits } = recommend(plants, site({ sunHours: 1.5, zone: 6 }));
    const ids = fits.map((v) => v.plant.id);
    expect(ids).toContain("hosta");
    expect(ids).toContain("lady-fern");
    expect(ids).not.toContain("tomato");
  });
});

describe("wind shelter", () => {
  const frame = new LocalFrame([-118.25, 34.05]);
  const area: Area = {
    id: "a", name: "Bed", soil: "loam", drainage: "well", log: [],
    ring: [frame.toLngLat({ x: 0, y: 0 }), frame.toLngLat({ x: 2, y: 0 }), frame.toLngLat({ x: 2, y: 2 }), frame.toLngLat({ x: 0, y: 2 })],
  };
  // A 2 m fence 1 m west of the bed.
  const fence = [{ id: "f", kind: "fence" as const, heightM: 2, heightSource: "typed" as const, thicknessM: 0.1, line: [frame.toLngLat({ x: -1, y: -5 }), frame.toLngLat({ x: -1, y: 7 })] }];
  it("is sheltered from the west behind a fence on its west side", () => {
    expect(isSheltered(area, fence, "W")).toBe(true);
  });
  it("is exposed to the east", () => {
    expect(isSheltered(area, fence, "E")).toBe(false);
  });
  it("is exposed with no casters", () => {
    expect(isSheltered(area, emptyGarden().casters, "W")).toBe(false);
  });
});
