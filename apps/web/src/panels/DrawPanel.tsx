import type { Area, Drainage, Garden, Soil } from "@plotlight/garden-format";
import type { Selection, Tool } from "../map/MapView";

interface Props {
  garden: Garden;
  tool: Tool;
  selection: Selection | null;
  onTool: (t: Tool) => void;
  onArea: (id: string, patch: Partial<Area>) => void;
  onDeleteArea: (id: string) => void;
  onSelect: (s: Selection | null) => void;
}

export const DRAW_HINT: Partial<Record<Tool, string>> = {
  boundary: "Click each corner of the garden. Click the first point again to finish. Esc cancels.",
  area: "Click each corner of the bed or area. Click the first point again to finish. Esc cancels.",
  building: "Click each corner of the building. Click the first point to finish.",
  wall: "Click along the wall. Click the last point again to finish.",
  fence: "Click along the fence. Click the last point again to finish.",
  hedge: "Click along the hedge. Click the last point again to finish.",
  tree: "Click the centre of the tree's crown.",
};

export function DrawPanel({ garden, tool, selection, onTool, onArea, onDeleteArea, onSelect }: Props) {
  return (
    <section className="panel">
      <h2>Draw the garden</h2>
      <p className="lead">Outline the whole garden, then each bed or area you want advice for.</p>

      <div className="step-row">
        <div>
          <strong>Garden outline</strong>
          <p className="muted">{garden.boundary ? "Drawn. Sun is worked out for everything inside it." : "Not drawn yet."}</p>
        </div>
        <button className={tool === "boundary" ? "primary active" : garden.boundary ? "" : "primary"} onClick={() => onTool(tool === "boundary" ? "none" : "boundary")}>
          {tool === "boundary" ? "Cancel" : garden.boundary ? "Redraw" : "Draw outline"}
        </button>
      </div>

      <div className="step-row">
        <div>
          <strong>Areas</strong>
          <p className="muted">{garden.areas.length ? `${garden.areas.length} drawn` : "Beds, borders, lawn, a corner for a tree."}</p>
        </div>
        <button className={tool === "area" ? "primary active" : "primary"} onClick={() => onTool(tool === "area" ? "none" : "area")}>
          {tool === "area" ? "Cancel" : "Add area"}
        </button>
      </div>

      {tool !== "none" && DRAW_HINT[tool] && <p className="callout">{DRAW_HINT[tool]}</p>}

      <ul className="items">
        {garden.areas.map((a) => (
          <li key={a.id} className={selection?.id === a.id ? "selected" : ""} onClick={() => onSelect({ kind: "area", id: a.id })}>
            <input className="name" value={a.name} onChange={(e) => onArea(a.id, { name: e.target.value })} aria-label="Area name" />
            <div className="row">
              <label>
                Soil
                <select value={a.soil} onChange={(e) => onArea(a.id, { soil: e.target.value as Soil })}>
                  <option value="sandy">Sandy</option>
                  <option value="loam">Loam</option>
                  <option value="clay">Clay</option>
                </select>
              </label>
              <label>
                Drainage
                <select value={a.drainage} onChange={(e) => onArea(a.id, { drainage: e.target.value as Drainage })}>
                  <option value="well">Drains fast</option>
                  <option value="moderate">Average</option>
                  <option value="poor">Stays wet</option>
                </select>
              </label>
              <button
                className="icon danger"
                title="Delete area"
                aria-label={`Delete ${a.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (a.log.length === 0 || confirm(`Delete ${a.name} and its ${a.log.length} logged plants?`)) onDeleteArea(a.id);
                }}
              >
                ×
              </button>
            </div>
          </li>
        ))}
      </ul>
      {garden.areas.length === 0 && garden.boundary && <p className="empty">No areas yet. Add one for each bed or spot you want plant ideas for.</p>}
      <p className="hint">Not sure of the soil? Squeeze a damp handful: gritty and falls apart is sandy, sticky and holds a shape is clay, in between is loam.</p>
    </section>
  );
}
