import { describe, expect, it } from "vitest";
import { emptyGarden, type Garden, type LngLat } from "@plotlight/garden-format";
import { computeSun, daylightSamples, LocalFrame, lightAt, castersToSolids, sunLabel, sunPosition } from "../src";

const LA: LngLat = [-118.25, 34.05];

/** A square of `size` metres whose south-west corner is `dx`,`dy` metres from origin. */
function square(frame: LocalFrame, dx: number, dy: number, size: number): LngLat[] {
  return [
    frame.toLngLat({ x: dx, y: dy }),
    frame.toLngLat({ x: dx + size, y: dy }),
    frame.toLngLat({ x: dx + size, y: dy + size }),
    frame.toLngLat({ x: dx, y: dy + size }),
  ];
}

describe("sun position", () => {
  it("puts the June solstice noon sun at 90 - latitude + 23.44 degrees, due south", () => {
    // Solar noon in Los Angeles on 2025-06-21 is about 12:56 PDT = 19:56 UTC.
    const p = sunPosition(new Date(Date.UTC(2025, 5, 21, 19, 56)), LA[1], LA[0]);
    expect(p.altitudeDeg).toBeCloseTo(90 - 34.05 + 23.44, 0);
    expect(Math.abs(p.bearingDeg - 180)).toBeLessThan(3);
  });

  it("puts the morning sun in the east", () => {
    const p = sunPosition(new Date(Date.UTC(2025, 2, 20, 15, 0)), LA[1], LA[0]); // 8:00 PDT
    expect(p.bearingDeg).toBeGreaterThan(80);
    expect(p.bearingDeg).toBeLessThan(120);
  });

  it("samples about 14.4 daylight hours on the June solstice in Los Angeles", () => {
    const n = daylightSamples(2025, 5, 21, LA[1], LA[0], 15).length;
    expect(n * 0.25).toBeGreaterThan(14);
    expect(n * 0.25).toBeLessThan(14.8);
  });
});

describe("shading", () => {
  const frame = new LocalFrame(LA);
  // A 2 m wall running east-west along y = 0.
  const solids = castersToSolids(
    [{ id: "w", kind: "wall", heightM: 2, heightSource: "typed", thicknessM: 0.2, line: [frame.toLngLat({ x: -20, y: 0 }), frame.toLngLat({ x: 20, y: 0 })] }],
    frame,
  );
  // Winter noon sun: 32.5 degrees high, due south. The shadow reaches 2 / tan(32.5) = 3.14 m north.
  it("shades ground just north of a wall at winter noon", () => {
    expect(lightAt({ x: 0, y: 1 }, solids, 32.5, 180, false)).toBe(0);
    expect(lightAt({ x: 0, y: 3 }, solids, 32.5, 180, false)).toBe(0);
  });
  it("leaves ground past the shadow's tip and south of the wall in sun", () => {
    expect(lightAt({ x: 0, y: 3.3 }, solids, 32.5, 180, false)).toBe(1);
    expect(lightAt({ x: 0, y: -1 }, solids, 32.5, 180, false)).toBe(1);
  });
  it("lets more light through a bare deciduous tree than a leafy one", () => {
    const tree = castersToSolids(
      [{ id: "t", kind: "tree", heightM: 10, heightSource: "typed", crownRadiusM: 3, leafType: "deciduous", center: frame.toLngLat({ x: 0, y: 0 }) }],
      frame,
    );
    // A point 8 m north of the trunk sees the sun through the crown at 45 degrees.
    const on = lightAt({ x: 0, y: -8 + 16 }, tree, 45, 180, false);
    const off = lightAt({ x: 0, y: -8 + 16 }, tree, 45, 180, true);
    expect(on).toBeLessThan(off);
  });
});

describe("computeSun", () => {
  function gardenWithWall(lat: number): Garden {
    const frame = new LocalFrame([LA[0], lat]);
    const g = emptyGarden();
    g.boundary = square(frame, -10, -10, 20);
    g.areas = [
      { id: "north", name: "North bed", ring: square(frame, -4, 1, 3), soil: "loam", drainage: "well", log: [] },
      { id: "south", name: "South bed", ring: square(frame, -4, -4, 3), soil: "loam", drainage: "well", log: [] },
    ];
    const y = 0.5; // wall between the two beds
    g.casters = [
      { id: "wall", kind: "wall", heightM: 3, heightSource: "typed", thicknessM: 0.3, line: [frame.toLngLat({ x: -10, y }), frame.toLngLat({ x: 10, y })] },
    ];
    return g;
  }

  it("shades the bed north of a wall in winter (north hemisphere)", () => {
    const r = computeSun(gardenWithWall(34.05), { stepMinutes: 30 });
    const north = r.areas.find((a) => a.areaId === "north")!;
    const south = r.areas.find((a) => a.areaId === "south")!;
    // December: the sun stays in the south and low, so the north bed sits in the wall's shadow.
    expect(north.monthly[11]!).toBeLessThan(1.5);
    // The south bed gets about the open-sky hours in December.
    expect(Math.abs(south.monthly[11]! - r.grid.openSkyHours[11]!)).toBeLessThan(0.6);
    // In June the sun rises and sets north of east and west, so the wall also shades
    // the south bed early and late: both beds get sun, neither is close to shade.
    expect(north.monthly[5]!).toBeGreaterThan(10);
  });

  it("flips in the southern hemisphere: the bed south of the wall is the shady one", () => {
    const r = computeSun(gardenWithWall(-34.05), { stepMinutes: 30 });
    const north = r.areas.find((a) => a.areaId === "north")!;
    const south = r.areas.find((a) => a.areaId === "south")!;
    // June is midwinter there: the sun stays in the north, so the south bed is shaded.
    expect(south.monthly[5]!).toBeLessThan(1.5);
    expect(north.monthly[5]!).toBeGreaterThan(south.monthly[5]! + 5);
  });

  it("finishes a 30 m garden with a dozen casters in a few seconds", () => {
    const frame = new LocalFrame(LA);
    const g = emptyGarden();
    g.boundary = square(frame, -15, -15, 30);
    g.areas = [{ id: "a", name: "A", ring: square(frame, -5, -5, 10), soil: "loam", drainage: "well", log: [] }];
    for (let i = 0; i < 12; i++) {
      g.casters.push({ id: `t${i}`, kind: "tree", heightM: 6 + i, heightSource: "typed", crownRadiusM: 2, leafType: "deciduous", center: frame.toLngLat({ x: -14 + i * 2.5, y: 13 - i }) });
    }
    const t0 = Date.now();
    computeSun(g, { stepMinutes: 15, maxCells: 8000 });
    expect(Date.now() - t0).toBeLessThan(15000);
  });

  it("labels 6+ hours full sun, 3 to 6 part sun, under 3 shade", () => {
    expect(sunLabel(6)).toBe("full sun");
    expect(sunLabel(4)).toBe("part sun");
    expect(sunLabel(2.9)).toBe("shade");
  });
});
