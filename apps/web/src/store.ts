import { emptyGarden, fromGeoJSON, toGeoJSON, type Garden } from "@plotlight/garden-format";

const KEY = "plotlight.garden.v1";

export function loadGarden(): Garden {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyGarden();
    return fromGeoJSON(JSON.parse(raw));
  } catch {
    // Keep the unreadable copy aside instead of losing it.
    const raw = localStorage.getItem(KEY);
    if (raw) localStorage.setItem(`${KEY}.unreadable.${Date.now()}`, raw);
    return emptyGarden();
  }
}

export function saveGarden(g: Garden): void {
  localStorage.setItem(KEY, JSON.stringify(toGeoJSON(g)));
}

export function downloadGarden(g: Garden): void {
  const blob = new Blob([JSON.stringify(toGeoJSON(g), null, 1)], { type: "application/geo+json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${(g.name || "garden").replace(/[^\w-]+/g, "-").toLowerCase()}.plotlight.geojson`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function readGardenFile(file: File): Promise<Garden> {
  return fromGeoJSON(JSON.parse(await file.text()));
}
