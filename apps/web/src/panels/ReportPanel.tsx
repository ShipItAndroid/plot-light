import { useMemo, useState } from "react";
import type { Area, Garden, PlantLogEntry } from "@plotlight/garden-format";
import { formatDayOfYear, type Climate } from "@plotlight/climate";
import { isSheltered, recommend, siteFor, zoneLabel, type Site, type Verdict } from "@plotlight/recommend";
import type { AreaSun, SunResult } from "@plotlight/sun";
import type { Selection } from "../map/MapView";
import { HEAT_STOPS } from "../map/heatmap";
import { MonthBars } from "../ui/MonthBars";
import { WindRose } from "../ui/WindRose";
import { MONTHS, fmtH } from "../ui/units";
import { GROUPS, PLANTS, PLANT_LIST_STATUS } from "../plants";
import { PlantLog } from "./PlantLog";

export interface RunState {
  running: boolean;
  progress: number;
  error: string | null;
  stale: boolean;
}

interface Props {
  garden: Garden;
  sun: SunResult | null;
  climate: Climate | null;
  climateError: string | null;
  run: RunState;
  month: number;
  selection: Selection | null;
  onMonth: (m: number) => void;
  onRun: () => void;
  onSelect: (s: Selection | null) => void;
  onLog: (areaId: string, log: PlantLogEntry[]) => void;
}

const LABEL_CLASS = { "full sun": "sun-full", "part sun": "sun-part", shade: "sun-shade" } as const;

export function ReportPanel(p: Props) {
  const { garden, sun, climate, run } = p;
  const [group, setGroup] = useState<(typeof GROUPS)[number]["id"]>("all");
  const ready = !!garden.boundary || garden.areas.length > 0;
  const maxOpen = sun ? Math.max(...sun.grid.openSkyHours) : 14;

  const exposure = useMemo(() => {
    const m = new Map<string, boolean>();
    if (!climate) return m;
    for (const a of garden.areas) m.set(a.id, !isSheltered(a, garden.casters, climate.wind.strongest));
    return m;
  }, [garden.areas, garden.casters, climate]);

  return (
    <section className="panel report">
      <div className="report-head">
        <h2>Sun and plant report</h2>
        <button className="primary" onClick={p.onRun} disabled={!ready || run.running}>
          {run.running ? `Working… ${Math.round(run.progress * 100)}%` : sun ? "Run again" : "Run the report"}
        </button>
      </div>
      {!ready && <p className="empty">Draw the garden and its areas first.</p>}
      {ready && !sun && !run.running && <p className="lead">Works out the sun on every half metre of the garden, for every month, from the shade casters you added. Takes a few seconds.</p>}
      {run.running && (
        <div className="progress" role="progressbar" aria-valuenow={Math.round(run.progress * 100)}>
          <div style={{ width: `${run.progress * 100}%` }} />
        </div>
      )}
      {run.error && <p className="error">{run.error}</p>}
      {run.stale && sun && !run.running && <p className="warn">The garden changed since this report. Run it again to update.</p>}

      {(climate || p.climateError) && <ClimateCards climate={climate} error={p.climateError} />}

      {sun && (
        <>
          <div className="month-picker">
            <div className="row">
              <strong>Sun map: {MONTHS[p.month]}</strong>
              <span className="muted">{fmtH(sun.grid.openSkyHours[p.month]!)} h of sun with nothing in the way</span>
            </div>
            <input type="range" min={0} max={11} value={p.month} onChange={(e) => p.onMonth(Number(e.target.value))} aria-label="Month" />
            <Legend />
          </div>

          <div className="group-filter" role="group" aria-label="Plant type">
            {GROUPS.map((g) => (
              <button key={g.id} className={group === g.id ? "on" : ""} onClick={() => setGroup(g.id)}>
                {g.name}
              </button>
            ))}
          </div>

          {sun.areas.length === 0 && <p className="empty">Add areas in the Draw step to get plant picks for each one.</p>}
          {sun.areas.map((s) => {
            const area = garden.areas.find((a) => a.id === s.areaId);
            if (!area) return null;
            const site = siteFor(area, s.season, climate, exposure.get(area.id) ?? null);
            return (
              <AreaCard
                key={area.id}
                area={area}
                sunArea={s}
                site={site}
                maxOpen={maxOpen}
                month={p.month}
                seasonMonths={sun.seasonMonths}
                group={group}
                open={p.selection?.id === area.id}
                onOpen={() => p.onSelect(p.selection?.id === area.id ? null : { kind: "area", id: area.id })}
                onLog={(log) => p.onLog(area.id, log)}
              />
            );
          })}

          <details className="about">
            <summary>How this is worked out, and its limits</summary>
            <ul>
              <li>Sun is sampled every 15 minutes on the 21st of each month. Sun lower than 2° is ignored; hills and trees far away usually block it.</li>
              <li>Shade comes only from what is drawn or loaded. Heights marked "guessed" can be off by metres. Deciduous trees let in more light from November to March (May to September south of the equator).</li>
              <li>Labels use the growing season ({sun.seasonMonths.map((m) => MONTHS[m]).join(", ")}): 6+ hours is full sun, 3 to 6 is part sun, under 3 is shade.</li>
              <li>Zone and frost dates are estimated from 30 years of weather history on a grid about 10 to 25 km wide. They are not the official USDA map; your yard can be a zone warmer or colder.</li>
              <li>Wind: an area is sheltered when a caster at least 1.5 m tall stands upwind within five times its height.</li>
              <li>The plant list is a first draft: {PLANT_LIST_STATUS}.</li>
            </ul>
          </details>
        </>
      )}
    </section>
  );
}

function ClimateCards({ climate, error }: { climate: Climate | null; error: string | null }) {
  if (!climate) return <p className="error">{error}</p>;
  const f = climate.frost;
  return (
    <div className="cards">
      <div className="card">
        <span className="label">Hardiness zone</span>
        <strong className="big">{climate.zone.label}</strong>
        <span className="muted">estimate · coldest night averages {Math.round(climate.zone.meanExtremeMinC)} °C ({Math.round((climate.zone.meanExtremeMinC * 9) / 5 + 32)} °F)</span>
      </div>
      <div className="card">
        <span className="label">Frost</span>
        {f.lastSpringMedian == null && f.firstFallMedian == null ? (
          <>
            <strong className="big">{f.yearsWithFrost < 0.5 ? "Rare" : "Some years"}</strong>
            <span className="muted">{f.yearsWithFrost === 0 ? `no frost in ${f.years} years` : `frost in ${Math.round(f.yearsWithFrost * 100)}% of years`}</span>
          </>
        ) : (
          <>
            <strong>Last: {f.lastSpringMedian ? formatDayOfYear(f.lastSpringMedian) : "rare"}</strong>
            <strong>First: {f.firstFallMedian ? formatDayOfYear(f.firstFallMedian) : "rare"}</strong>
            <span className="muted">
              {f.frostFreeDays} frost-free days{f.lastSpring90 ? ` · safe after ${formatDayOfYear(f.lastSpring90)} in 9 years of 10` : ""}
            </span>
          </>
        )}
      </div>
      <div className="card wind">
        <span className="label">Wind</span>
        <WindRose wind={climate.wind} />
        <span className="muted">
          Mostly from the {climate.wind.prevailing}; strongest from the {climate.wind.strongest}
        </span>
      </div>
      <p className="source">
        {climate.attribution}, {climate.firstYear} to {climate.lastYear}.
      </p>
    </div>
  );
}

function Legend() {
  return (
    <div className="legend" aria-label="Sun hours colour key">
      <div
        className="ramp"
        style={{
          background: `linear-gradient(to right, ${HEAT_STOPS.map(([h, [r, g, b]]) => `rgb(${r},${g},${b}) ${(h / 14) * 100}%`).join(", ")})`,
        }}
      />
      <div className="ticks">
        <span>0 h</span>
        <span>3</span>
        <span>6</span>
        <span>10</span>
        <span>14 h</span>
      </div>
    </div>
  );
}

interface CardProps {
  area: Area;
  sunArea: AreaSun;
  site: Site;
  maxOpen: number;
  month: number;
  seasonMonths: number[];
  group: (typeof GROUPS)[number]["id"];
  open: boolean;
  onOpen: () => void;
  onLog: (log: PlantLogEntry[]) => void;
}

function AreaCard({ area, sunArea, site, maxOpen, month, group, open, onOpen, onLog }: CardProps) {
  const match = GROUPS.find((g) => g.id === group)!.match;
  const { fits, misses } = useMemo(() => recommend(PLANTS.filter((pl) => match(pl.group)), site), [site, match]);
  const shown = open ? fits : fits.slice(0, 6);

  return (
    <article className={`area-card ${open ? "open" : ""}`}>
      <header onClick={onOpen}>
        <div>
          <h3>{area.name}</h3>
          <span className={`chip ${LABEL_CLASS[sunArea.label]}`}>{sunArea.label}</span>
          <span className="muted"> {fmtH(sunArea.season)} h a day in the growing season</span>
        </div>
        <span className="chev" aria-hidden>
          {open ? "−" : "+"}
        </span>
      </header>
      <MonthBars monthly={sunArea.monthly} max={maxOpen} highlight={month} />
      <div className="facts">
        {site.zone != null && <span>Zone {zoneLabel(site.zone)}</span>}
        <span>
          {area.soil}, {area.drainage === "well" ? "drains fast" : area.drainage === "poor" ? "stays wet" : "average drainage"}
        </span>
        {site.exposed != null && <span>{site.exposed ? "Exposed to strong wind" : "Sheltered from strong wind"}</span>}
      </div>
      <h4>
        {fits.length} plants fit{group !== "all" ? ` (${GROUPS.find((g) => g.id === group)!.name.toLowerCase()})` : ""}
      </h4>
      {fits.length === 0 && <p className="empty">Nothing on the list fits these conditions. Try another plant type, or check the soil and drainage settings.</p>}
      <ul className="picks">
        {shown.map((v) => (
          <Pick key={v.plant.id} v={v} detailed={open} />
        ))}
      </ul>
      {!open && fits.length > shown.length && (
        <button className="link" onClick={onOpen}>
          Show all {fits.length}, and the plant log
        </button>
      )}
      {open && (
        <>
          {misses.length > 0 && (
            <details className="misses">
              <summary>{misses.length} plants that don't fit, and why</summary>
              <ul className="picks">
                {misses.map((v) => (
                  <Pick key={v.plant.id} v={v} detailed />
                ))}
              </ul>
            </details>
          )}
          <PlantLog area={area} site={site} onChange={onLog} />
        </>
      )}
    </article>
  );
}

function Pick({ v, detailed }: { v: Verdict; detailed: boolean }) {
  return (
    <li className={v.fits ? "fit" : "miss"}>
      <div className="row">
        <a href={v.plant.source} target="_blank" rel="noreferrer">
          {v.plant.name}
        </a>
        <span className="sci">{v.plant.scientific}</span>
      </div>
      {detailed && (
        <ul className="why">
          {(v.fits ? v.reasons : v.problems).map((r) => (
            <li key={r}>{r}</li>
          ))}
          {v.cautions.map((c) => (
            <li key={c} className="caution">
              {c}
            </li>
          ))}
        </ul>
      )}
      {!detailed && v.cautions.length > 0 && <span className="caution small">{v.cautions[0]}</span>}
    </li>
  );
}
