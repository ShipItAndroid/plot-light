import { useState } from "react";
import { searchAddress, type Place } from "../services/geocode";
import { HAS_MAPBOX, type Imagery } from "../map/MapView";

interface Props {
  imagery: Imagery;
  onImagery: (i: Imagery) => void;
  onPlace: (p: Place) => void;
}

export function FindPanel({ imagery, onImagery, onPlace }: Props) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Place[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!q.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await searchAddress(q.trim());
      setResults(r);
      if (r.length === 1) onPlace(r[0]!);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const locate = () => {
    if (!navigator.geolocation) return setError("This browser can't share its location. Search for the address instead.");
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setBusy(false);
        onPlace({ label: "My location", lat: p.coords.latitude, lng: p.coords.longitude });
      },
      () => {
        setBusy(false);
        setError("Location wasn't shared. Search for the address instead.");
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  return (
    <section className="panel">
      <h2>Find your garden</h2>
      <p className="lead">Search for the address, then zoom in until you can see the beds and paths.</p>
      <form onSubmit={submit} className="search">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Street address or town" aria-label="Address" autoFocus />
        <button type="submit" className="primary" disabled={busy || !q.trim()}>
          {busy ? "Searching…" : "Search"}
        </button>
      </form>
      <button className="link" onClick={locate} disabled={busy}>
        Use my location
      </button>
      {error && <p className="error">{error}</p>}
      {results && results.length === 0 && <p className="muted">No places found. Try adding the town or postcode.</p>}
      {results && results.length > 1 && (
        <ul className="results">
          {results.map((r) => (
            <li key={`${r.lat},${r.lng}`}>
              <button onClick={() => onPlace(r)}>{r.label}</button>
            </li>
          ))}
        </ul>
      )}
      <div className="field">
        <span className="label">Aerial photo</span>
        <div className="segmented">
          {HAS_MAPBOX && (
            <button className={imagery === "mapbox" ? "on" : ""} onClick={() => onImagery("mapbox")}>
              Mapbox, sharpest
            </button>
          )}
          <button className={imagery === "esri" ? "on" : ""} onClick={() => onImagery("esri")}>
            Esri
          </button>
          <button className={imagery === "usgs" ? "on" : ""} onClick={() => onImagery("usgs")}>
            USGS
          </button>
        </div>
        <p className="hint">Photos can be a few years old. Trust what you see in your garden over the photo.</p>
      </div>
    </section>
  );
}
