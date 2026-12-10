/// <reference lib="webworker" />
import { computeSun } from "@plotlight/sun";
import type { Garden } from "@plotlight/garden-format";

self.onmessage = (e: MessageEvent<{ garden: Garden; stepMinutes: number }>) => {
  try {
    const result = computeSun(e.data.garden, { stepMinutes: e.data.stepMinutes }, (done) => self.postMessage({ type: "progress", done }));
    self.postMessage({ type: "done", result }, { transfer: [...result.grid.hours.map((h) => h.buffer), result.grid.inside.buffer] });
  } catch (err) {
    self.postMessage({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
