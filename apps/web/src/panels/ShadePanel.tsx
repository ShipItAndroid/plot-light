import { useState } from "react";
import type { Caster, CasterKind, Garden } from "@plotlight/garden-format";
import type { Selection, Tool } from "../map/MapView";
import { DRAW_HINT } from "./DrawPanel";
import { ft } from "../ui/units";

interface Props {
  garden: Garden;
  tool: Tool;
  selection: Selection | null;
  onTool: (t: Tool) => void;
  onLoadOsm: () => Promise<{ count: number; partial: boolean }>;
  onCaster: (id: string, patch: Partial<Caster>) => void;
  onDeleteCaster: (id: string) => void;
  onSelect: (s: Selection | null) => void;
}

const KIND_NAME: Record<CasterKind, string> = { building: "Building", wall: "Wall", fence: "Fence", hedge: "Hedge", tree: "Tree" };
const SOURCE_NAME = { measured: "measured", mapped: "from map data", guessed: "guessed, check it", typed: "typed in" } as const;

export function ShadePanel({ garden, tool, selection, onTool, onLoadOsm, onCaster, onDeleteCaster, onSelect }: Props) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasGarden = !!garden.boundary || garden.areas.length > 0;
  const guessed = garden.casters.filter((c) => c.heightSource === "guessed").length;

  const load = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const { count, partial } = await onLoadOsm();
      if (partial)
        setNote(
          count
            ? `Added ${count} buildings from the map. Trees, walls and fences couldn't be loaded right now: draw them by hand, or try again later.`
            : "No new buildings on the map here. Trees, walls and fences couldn't be loaded right now: draw them by hand.",
        );
      else setNote(count ? `Added ${count} from OpenStreetMap. Check the heights marked "guessed".` : "OpenStreetMap has nothing new mapped here. Draw what casts shade by hand.");
    } catch (err) {
      setError(`${err instanceof Error ? err.message : String(err)} Draw what casts shade by hand, or try again later.`);
    } finally {
      setBusy(false);
    }
  };

  const sorted = [...garden.casters].sort((a, b) => a.kind.localeCompare(b.kind));

  return (
    <section className="panel">
      <h2>Add what casts shade</h2>
      <p className="lead">Buildings, walls, fences, hedges and trees, in and next to the garden. Height matters most: a 2 m fence shades about 3 m of ground at noon in winter.</p>

      <button className="primary wide" onClick={load} disabled={busy || !hasGarden}>
        {busy ? "Loading…" : "Load buildings and trees from OpenStreetMap"}
      </button>
      {!hasGarden && <p className="muted">Draw the garden outline first.</p>}
      {note && <p className="ok">{note}</p>}
      {error && <p className="error">{error}</p>}

      <div className="tool-grid" role="group" aria-label="Draw a shade caster">
        {(["building", "wall", "fence", "hedge", "tree"] as const).map((k) => (
          <button key={k} className={tool === k ? "active" : ""} onClick={() => onTool(tool === k ? "none" : k)} disabled={!hasGarden}>
            {tool === k ? "Cancel" : `+ ${KIND_NAME[k]}`}
          </button>
        ))}
      </div>
      {tool !== "none" && DRAW_HINT[tool] && <p className="callout">{DRAW_HINT[tool]}</p>}

      {guessed > 0 && <p className="warn">{guessed} heights are guessed. Measure or estimate them for a better sun map.</p>}

      <ul className="items">
        {sorted.map((c) => (
          <li key={c.id} className={selection?.id === c.id ? "selected" : ""} onClick={() => onSelect({ kind: "caster", id: c.id })}>
            <div className="row">
              <strong className="kind">{KIND_NAME[c.kind]}</strong>
              <span className={`badge ${c.heightSource}`}>{SOURCE_NAME[c.heightSource]}</span>
              <button
                className="icon danger"
                title="Delete"
                aria-label={`Delete ${KIND_NAME[c.kind]}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteCaster(c.id);
                }}
              >
                ×
              </button>
            </div>
            <div className="row">
              <label>
                Height, m
                <span className="row tight">
                <input
                  type="number"
                  min={0.2}
                  max={200}
                  step={0.1}
                  value={Math.round(c.heightM * 10) / 10}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v > 0) onCaster(c.id, { heightM: v, heightSource: "typed" });
                  }}
                />
                <span className="muted">≈ {ft(c.heightM)} ft</span>
                </span>
              </label>
              {c.kind === "tree" && (
                <>
                  <label>
                    Crown width, m
                    <input
                      type="number"
                      min={0.5}
                      max={60}
                      step={0.5}
                      value={Math.round(c.crownRadiusM * 20) / 10}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v > 0) onCaster(c.id, { crownRadiusM: v / 2 } as Partial<Caster>);
                      }}
                    />
                  </label>
                  <label>
                    Leaves
                    <select value={c.leafType} onChange={(e) => onCaster(c.id, { leafType: e.target.value as "deciduous" | "evergreen" } as Partial<Caster>)}>
                      <option value="deciduous">Drops in winter</option>
                      <option value="evergreen">Evergreen</option>
                    </select>
                  </label>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
      {garden.casters.length === 0 && hasGarden && <p className="empty">Nothing casts shade yet. Load from OpenStreetMap or draw by hand. An open garden with nothing nearby is fine too.</p>}
    </section>
  );
}
