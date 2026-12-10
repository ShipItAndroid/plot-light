import { LocalFrame, type SunResult } from "@plotlight/sun";

/** Colour stops in sun hours: blues for shade, orange for part sun, yellows for full sun. */
export const HEAT_STOPS: [number, [number, number, number]][] = [
  [0, [34, 48, 90]],
  [3, [75, 108, 183]],
  [4.5, [224, 122, 63]],
  [6, [242, 169, 59]],
  [10, [255, 224, 102]],
  [14, [255, 248, 196]],
];

export function heatColor(h: number): [number, number, number] {
  for (let i = 1; i < HEAT_STOPS.length; i++) {
    const [h1, c1] = HEAT_STOPS[i]!;
    const [h0, c0] = HEAT_STOPS[i - 1]!;
    if (h <= h1) {
      const t = Math.max(0, (h - h0) / (h1 - h0));
      return [0, 1, 2].map((k) => Math.round(c0[k]! + t * (c1[k]! - c0[k]!))) as [number, number, number];
    }
  }
  return HEAT_STOPS[HEAT_STOPS.length - 1]![1];
}

export function renderHeatmap(result: SunResult, month: number): { url: string; corners: [[number, number], [number, number], [number, number], [number, number]] } {
  const g = result.grid;
  const canvas = document.createElement("canvas");
  canvas.width = g.nx;
  canvas.height = g.ny;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(g.nx, g.ny);
  const hours = g.hours[month]!;
  for (let j = 0; j < g.ny; j++) {
    for (let i = 0; i < g.nx; i++) {
      const src = j * g.nx + i;
      const dst = ((g.ny - 1 - j) * g.nx + i) * 4; // canvas rows run north to south
      if (!g.inside[src]) continue;
      const [r, gg, b] = heatColor(hours[src]!);
      img.data[dst] = r;
      img.data[dst + 1] = gg;
      img.data[dst + 2] = b;
      img.data[dst + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const f = new LocalFrame(g.originLngLat);
  const w = g.x0;
  const e = g.x0 + g.nx * g.cellM;
  const s = g.y0;
  const n = g.y0 + g.ny * g.cellM;
  const ll = (x: number, y: number) => f.toLngLat({ x, y }) as [number, number];
  return { url: canvas.toDataURL("image/png"), corners: [ll(w, n), ll(e, n), ll(e, s), ll(w, s)] };
}
