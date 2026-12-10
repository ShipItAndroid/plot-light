import type { Garden } from "@plotlight/garden-format";
import type { SunResult } from "@plotlight/sun";

let worker: Worker | null = null;

/** Runs the sun model off the main thread so the map stays smooth. */
export function runSun(garden: Garden, onProgress: (done: number) => void, stepMinutes = 15): Promise<SunResult> {
  worker?.terminate();
  worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const w = worker;
  return new Promise((resolve, reject) => {
    w.onmessage = (e) => {
      const m = e.data as { type: string; done?: number; result?: SunResult; message?: string };
      if (m.type === "progress") onProgress(m.done ?? 0);
      else if (m.type === "done") {
        resolve(m.result!);
        w.terminate();
      } else {
        reject(new Error(m.message));
        w.terminate();
      }
    };
    w.onerror = (e) => reject(new Error(e.message));
    w.postMessage({ garden, stepMinutes });
  });
}
