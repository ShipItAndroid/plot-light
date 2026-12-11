import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_HEIGHT_M, emptyGarden, newId, type Area, type Caster, type Garden, type LngLat, type PlantLogEntry } from "@plotlight/garden-format";
import type { Climate } from "@plotlight/climate";
import type { SunResult } from "@plotlight/sun";
import { HAS_MAPBOX, MapView, type Imagery, type MapApi, type Selection, type Tool } from "./map/MapView";
import { FindPanel } from "./panels/FindPanel";
import { DrawPanel } from "./panels/DrawPanel";
import { ShadePanel } from "./panels/ShadePanel";
import { ReportPanel, type RunState } from "./panels/ReportPanel";
import { downloadGarden, loadGarden, readGardenFile, saveGarden } from "./store";
import { fetchShadeCasters, grow, tileFeaturesToCasters } from "./services/osm";
import { climateFor } from "./services/climate";
import { runSun } from "./sun/runSun";

type Step = "find" | "draw" | "shade" | "report";
const STEPS: { id: Step; name: string }[] = [
  { id: "find", name: "Find" },
  { id: "draw", name: "Draw" },
  { id: "shade", name: "Shade" },
  { id: "report", name: "Report" },
];

const openRing = (coords: LngLat[]) => {
  const a = coords[0];
  const b = coords[coords.length - 1];
  return a && b && a[0] === b[0] && a[1] === b[1] ? coords.slice(0, -1) : coords;
};

function bboxOf(g: Garden): [number, number, number, number] | null {
  const pts = [...(g.boundary ?? []), ...g.areas.flatMap((a) => a.ring)];
  if (pts.length === 0) return null;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** Geometry signature: when it changes, the sun report is out of date. */
const shapeKey = (g: Garden) => JSON.stringify([g.boundary, g.areas.map((a) => a.ring), g.casters]);

export function App() {
  const [garden, setGardenState] = useState<Garden>(loadGarden);
  const [step, setStep] = useState<Step>(() => (garden.areas.length ? "report" : garden.center ? "draw" : "find"));
  const [tool, setTool] = useState<Tool>("none");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [imagery, setImagery] = useState<Imagery>(HAS_MAPBOX ? "mapbox" : "esri");
  const [flyTo, setFlyTo] = useState<{ center: LngLat; zoom: number; key: number } | null>(null);
  const [sun, setSun] = useState<SunResult | null>(null);
  const [sunKey, setSunKey] = useState<string | null>(null);
  const [run, setRun] = useState<RunState>({ running: false, progress: 0, error: null, stale: false });
  const [climate, setClimate] = useState<Climate | null>(null);
  const [climateError, setClimateError] = useState<string | null>(null);
  const [month, setMonth] = useState(() => new Date().getMonth());
  const fileInput = useRef<HTMLInputElement>(null);
  const mapApi = useRef<MapApi | null>(null);

  const setGarden = useCallback((update: (g: Garden) => Garden) => {
    setGardenState((g) => {
      const next = update(g);
      saveGarden(next);
      return next;
    });
  }, []);

  const stale = sun != null && sunKey !== shapeKey(garden);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setTool("none");
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const onDrawn = useCallback(
    (t: Tool, geom: { type: string; coordinates: unknown }) => {
      setTool("none");
      if (geom.type === "Polygon") {
        const ring = openRing((geom.coordinates as LngLat[][])[0] ?? []);
        if (ring.length < 3) return;
        if (t === "boundary") setGarden((g) => ({ ...g, boundary: ring }));
        else if (t === "area") {
          const id = newId("area");
          setGarden((g) => ({ ...g, areas: [...g.areas, { id, name: `Area ${g.areas.length + 1}`, ring, soil: "loam", drainage: "well", log: [] }] }));
          setSelection({ kind: "area", id });
        } else if (t === "building") {
          const id = newId("building");
          setGarden((g) => ({ ...g, casters: [...g.casters, { id, kind: "building", ring, heightM: DEFAULT_HEIGHT_M.building, heightSource: "guessed" }] }));
          setSelection({ kind: "caster", id });
        }
      } else if (geom.type === "LineString" && (t === "wall" || t === "fence" || t === "hedge")) {
        const id = newId(t);
        const line = geom.coordinates as LngLat[];
        setGarden((g) => ({
          ...g,
          casters: [...g.casters, { id, kind: t, line, thicknessM: t === "hedge" ? 0.8 : t === "wall" ? 0.3 : 0.1, heightM: DEFAULT_HEIGHT_M[t], heightSource: "guessed" }],
        }));
        setSelection({ kind: "caster", id });
      } else if (geom.type === "Point" && t === "tree") {
        const id = newId("tree");
        const center = geom.coordinates as LngLat;
        setGarden((g) => ({
          ...g,
          casters: [...g.casters, { id, kind: "tree", center, crownRadiusM: 3, leafType: "deciduous", heightM: DEFAULT_HEIGHT_M.tree, heightSource: "guessed" }],
        }));
        setSelection({ kind: "caster", id });
      }
    },
    [setGarden],
  );

  const onSelect = useCallback(
    (s: Selection | null) => {
      setSelection(s);
      if (!s) return;
      if (s.kind === "caster" && step !== "shade") setStep("shade");
      if (s.kind === "area" && step === "find") setStep("draw");
    },
    [step],
  );

  const loadOsm = async (): Promise<{ count: number; partial: boolean }> => {
    const box = bboxOf(garden);
    if (!box) return { count: 0, partial: false };
    // Shade can come from 40 m away: a 12 m tree in winter throws a long shadow.
    const area = grow(box, 40);
    let found: Caster[];
    let partial = false;
    try {
      found = await fetchShadeCasters(area);
    } catch (err) {
      // Overpass is down or refusing: fall back to buildings from the map tiles.
      const tiles = mapApi.current?.tileBuildings() ?? [];
      found = tileFeaturesToCasters(tiles, area);
      if (found.length === 0) throw err;
      partial = true;
    }
    const known = new Set(garden.casters.map((c) => c.osmId).filter(Boolean));
    const knownRings = new Set(garden.casters.filter((c) => c.kind === "building").map((c) => JSON.stringify((c as { ring: LngLat[] }).ring)));
    const added = found.filter((c) => !known.has(c.osmId) && !(c.kind === "building" && knownRings.has(JSON.stringify(c.ring))));
    setGarden((g) => ({ ...g, casters: [...g.casters, ...added] }));
    return { count: added.length, partial };
  };

  const runReport = async () => {
    const box = bboxOf(garden);
    if (!box) return;
    setRun({ running: true, progress: 0, error: null, stale: false });
    const lat = (box[1] + box[3]) / 2;
    const lng = (box[0] + box[2]) / 2;
    setClimateError(null);
    const climateP = climateFor(lat, lng)
      .then(setClimate)
      .catch((err) => setClimateError(`${err instanceof Error ? err.message : String(err)} Zone, frost and wind are missing; sun and plant picks by sun still work.`));
    const key = shapeKey(garden);
    try {
      const result = await runSun(garden, (done) => setRun((r) => ({ ...r, progress: done })));
      setSun(result);
      setSunKey(key);
      await climateP;
      setRun({ running: false, progress: 1, error: null, stale: false });
    } catch (err) {
      setRun({ running: false, progress: 0, error: err instanceof Error ? err.message : String(err), stale: false });
    }
  };

  const heatmap = useMemo(() => (sun && step === "report" ? { result: sun, month } : null), [sun, month, step]);

  const importFile = async (f: File) => {
    try {
      const g = await readGardenFile(f);
      setGarden(() => g);
      setSun(null);
      setClimate(null);
      const c = g.center ?? (g.boundary ? g.boundary[0]! : null);
      if (c) setFlyTo({ center: c, zoom: 19, key: Date.now() });
      setStep(g.areas.length ? "report" : "draw");
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    }
  };

  const startOver = () => {
    if (!confirm("Start a new garden? Export this one first if you want to keep it.")) return;
    setGarden(() => emptyGarden());
    setSun(null);
    setClimate(null);
    setSelection(null);
    setStep("find");
  };

  return (
    <div className="app">
      <aside className="sidebar">
        <header className="brand">
          <img src="/icon.svg" alt="" width={28} height={28} />
          <div>
            <h1>Plotlight</h1>
            <input className="garden-name" value={garden.name} onChange={(e) => setGarden((g) => ({ ...g, name: e.target.value }))} aria-label="Garden name" />
          </div>
          <div className="file-actions">
            <button onClick={() => downloadGarden(garden)} title="Save the garden as a file">
              Export
            </button>
            <button onClick={() => fileInput.current?.click()} title="Open a saved garden file">
              Import
            </button>
            <button onClick={startOver} title="Start a new garden">
              New
            </button>
            <input ref={fileInput} type="file" accept=".geojson,.json,application/geo+json" hidden onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
          </div>
        </header>

        <nav className="steps">
          {STEPS.map((s, i) => (
            <button
              key={s.id}
              className={step === s.id ? "on" : ""}
              onClick={() => {
                setTool("none");
                setStep(s.id);
              }}
            >
              <span className="n">{i + 1}</span> {s.name}
            </button>
          ))}
        </nav>

        <div className="scroll">
          {step === "find" && (
            <FindPanel
              imagery={imagery}
              onImagery={setImagery}
              onPlace={(p) => {
                setGarden((g) => ({ ...g, center: [p.lng, p.lat], address: p.label }));
                setFlyTo({ center: [p.lng, p.lat], zoom: 19, key: Date.now() });
                setStep("draw");
              }}
            />
          )}
          {step === "draw" && (
            <DrawPanel
              garden={garden}
              tool={tool}
              selection={selection}
              onTool={setTool}
              onSelect={onSelect}
              onArea={(id, patch) => setGarden((g) => ({ ...g, areas: g.areas.map((a) => (a.id === id ? ({ ...a, ...patch } as Area) : a)) }))}
              onDeleteArea={(id) => setGarden((g) => ({ ...g, areas: g.areas.filter((a) => a.id !== id) }))}
            />
          )}
          {step === "shade" && (
            <ShadePanel
              garden={garden}
              tool={tool}
              selection={selection}
              onTool={setTool}
              onSelect={onSelect}
              onLoadOsm={loadOsm}
              onCaster={(id, patch) => setGarden((g) => ({ ...g, casters: g.casters.map((c) => (c.id === id ? ({ ...c, ...patch } as Caster) : c)) }))}
              onDeleteCaster={(id) => setGarden((g) => ({ ...g, casters: g.casters.filter((c) => c.id !== id) }))}
            />
          )}
          {step === "report" && (
            <ReportPanel
              garden={garden}
              sun={sun}
              climate={climate}
              climateError={climateError}
              run={{ ...run, stale }}
              month={month}
              selection={selection}
              onMonth={setMonth}
              onRun={runReport}
              onSelect={onSelect}
              onLog={(areaId, log: PlantLogEntry[]) => setGarden((g) => ({ ...g, areas: g.areas.map((a) => (a.id === areaId ? { ...a, log } : a)) }))}
            />
          )}
        </div>
        <footer className="foot">
          Free and open source ·{" "}
          <a href="https://github.com/ShipItAndroid/plot-light" target="_blank" rel="noreferrer">
            GitHub
          </a>{" "}
          · Your garden stays in this browser
        </footer>
      </aside>
      <main className="map-wrap">
        <MapView onApi={(api) => (mapApi.current = api)} garden={garden} tool={tool} imagery={imagery} selection={selection} heatmap={heatmap} flyTo={flyTo} onDrawn={onDrawn} onSelect={onSelect} />
        {tool !== "none" && (
          <div className="map-banner">
            Drawing {tool === "boundary" ? "the garden outline" : `a ${tool}`} · Esc to cancel
          </div>
        )}
      </main>
    </div>
  );
}
