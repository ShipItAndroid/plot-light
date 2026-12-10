import { useState } from "react";
import { newId, type Area, type Health, type PlantLogEntry } from "@plotlight/garden-format";
import { judge, type Site } from "@plotlight/recommend";
import { PLANTS } from "../plants";

const HEALTH: Record<Health, string> = { thriving: "Thriving", ok: "Doing OK", struggling: "Struggling", died: "Died" };

/** What the model says about a logged plant, so a gardener can spot a wrong input. */
function insight(e: PlantLogEntry, site: Site | null): string | null {
  if (!site || !e.plantId) return null;
  const plant = PLANTS.find((p) => p.id === e.plantId);
  if (!plant) return null;
  const v = judge(plant, site);
  if ((e.health === "struggling" || e.health === "died") && v.fits)
    return "The model says this spot suits it. Look for shade the map is missing, or check water and soil.";
  if ((e.health === "struggling" || e.health === "died") && !v.fits) return `Likely cause: ${v.problems[0]!.toLowerCase()}.`;
  if ((e.health === "thriving" || e.health === "ok") && !v.fits)
    return `Doing well despite: ${v.problems[0]!.toLowerCase()}. A height or soil setting may be off.`;
  return null;
}

export function PlantLog({ area, site, onChange }: { area: Area; site: Site | null; onChange: (log: PlantLogEntry[]) => void }) {
  const [plantId, setPlantId] = useState("");
  const [other, setOther] = useState("");
  const [since, setSince] = useState("");
  const [health, setHealth] = useState<Health>("ok");

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const plant = PLANTS.find((p) => p.id === plantId);
    const name = plant?.name ?? other.trim();
    if (!name) return;
    onChange([...area.log, { id: newId("log"), plantId: plant?.id ?? null, name, since: since || null, health, notes: "" }]);
    setPlantId("");
    setOther("");
    setSince("");
    setHealth("ok");
  };

  const update = (id: string, patch: Partial<PlantLogEntry>) => onChange(area.log.map((e) => (e.id === id ? { ...e, ...patch } : e)));

  return (
    <div className="plant-log">
      <h4>Growing here now</h4>
      {area.log.length === 0 && <p className="empty">Nothing logged. Add what already grows here; how it does helps check the sun map.</p>}
      <ul>
        {area.log.map((e) => {
          const note = insight(e, site);
          return (
            <li key={e.id}>
              <div className="row">
                <strong>{e.name}</strong>
                <span className="muted">{e.since ? `since ${e.since}` : ""}</span>
                <select value={e.health} onChange={(ev) => update(e.id, { health: ev.target.value as Health })} aria-label={`Health of ${e.name}`}>
                  {Object.entries(HEALTH).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <button className="icon danger" aria-label={`Remove ${e.name}`} onClick={() => onChange(area.log.filter((x) => x.id !== e.id))}>
                  ×
                </button>
              </div>
              <input className="notes" placeholder="Notes: yellow leaves, first fruit…" value={e.notes} onChange={(ev) => update(e.id, { notes: ev.target.value })} />
              {note && <p className="insight">{note}</p>}
            </li>
          );
        })}
      </ul>
      <form className="log-form" onSubmit={add}>
        <select value={plantId} onChange={(e) => setPlantId(e.target.value)} aria-label="Plant">
          <option value="">Other plant…</option>
          {[...PLANTS].sort((a, b) => a.name.localeCompare(b.name)).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        {!plantId && <input placeholder="Plant name" value={other} onChange={(e) => setOther(e.target.value)} aria-label="Plant name" />}
        <input type="date" value={since} onChange={(e) => setSince(e.target.value)} aria-label="Planted on" />
        <select value={health} onChange={(e) => setHealth(e.target.value as Health)} aria-label="Health">
          {Object.entries(HEALTH).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <button type="submit" disabled={!plantId && !other.trim()}>
          Add
        </button>
      </form>
    </div>
  );
}
