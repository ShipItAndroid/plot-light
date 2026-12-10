import { useEffect, useRef } from "react";
import maplibregl, { type GeoJSONSource, type ImageSource, type Map as MlMap, type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { TerraDraw, TerraDrawLineStringMode, TerraDrawPointMode, TerraDrawPolygonMode } from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import type { Garden, LngLat } from "@plotlight/garden-format";
import { circlePolygon, LocalFrame, type SunResult } from "@plotlight/sun";
import { renderHeatmap } from "./heatmap";
import { BASE_LEVEL, esriDeepestLevel } from "./imageryDepth";

export type Tool = "none" | "boundary" | "area" | "building" | "wall" | "fence" | "hedge" | "tree";
export type Imagery = "usgs" | "esri" | "mapbox";

/** A public Mapbox token (pk.…), set at build time. Without it Mapbox imagery is not offered. */
const MAPBOX_TOKEN: string | undefined = import.meta.env.VITE_MAPBOX_TOKEN || undefined;
export const HAS_MAPBOX = Boolean(MAPBOX_TOKEN);
const MAPBOX_MAXZOOM = 22;
export interface Selection {
  kind: "area" | "caster";
  id: string;
}

interface Props {
  garden: Garden;
  tool: Tool;
  imagery: Imagery;
  selection: Selection | null;
  heatmap: { result: SunResult; month: number } | null;
  flyTo: { center: LngLat; zoom: number; key: number } | null;
  onDrawn: (tool: Tool, geometry: { type: string; coordinates: unknown }) => void;
  onSelect: (s: Selection | null) => void;
  /** Gives the app a way to read building outlines from the loaded map tiles. */
  onApi?: (api: MapApi) => void;
}

export interface MapApi {
  tileBuildings: () => { geometry: GeoJSON.Geometry; properties: Record<string, unknown> }[];
}

const IMAGERY = {
  usgs: {
    tiles: ["https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}"],
    maxzoom: 16,
    attribution: "Imagery: USGS The National Map (public domain)",
  },
  esri: {
    tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
    maxzoom: 19,
    attribution: "Imagery: Powered by Esri. Sources: Esri, Maxar, Earthstar Geographics, and the GIS User Community",
  },
};

/**
 * Load Esri tiles as deep as they exist where the map is looking, and stop
 * zooming one level past that, so the picture is stretched at most 2x.
 */
const esriDepth = new WeakMap<maplibregl.Map, number>();

/** Stop zooming one level past the deepest real tiles of the imagery on screen. */
function capZoom(map: maplibregl.Map) {
  const shown = (id: string) => map.getLayer(id) && map.getLayoutProperty(id, "visibility") !== "none";
  const deepest = shown("mapbox") ? MAPBOX_MAXZOOM : shown("usgs") ? IMAGERY.usgs.maxzoom : (esriDepth.get(map) ?? BASE_LEVEL);
  map.setMaxZoom(deepest + 1);
}

function followImageryDepth(map: maplibregl.Map) {
  let level = BASE_LEVEL;
  let seq = 0;
  const check = async () => {
    if (map.getZoom() < 15) return;
    const { lng, lat } = map.getCenter();
    const mine = ++seq;
    const deepest = await esriDeepestLevel(lng, lat);
    if (mine !== seq) return;
    esriDepth.set(map, deepest);
    capZoom(map);
    if (deepest === level) return;
    level = deepest;
    const visibility = map.getLayoutProperty("esri", "visibility");
    map.removeLayer("esri");
    map.removeSource("esri");
    map.addSource("esri", { type: "raster", tileSize: 256, ...IMAGERY.esri, maxzoom: deepest });
    map.addLayer({ id: "esri", type: "raster", source: "esri", layout: { visibility } }, "usgs");
  };
  map.on("moveend", () => void check());
  void check();
}

const MAPBOX_ATTRIBUTION =
  '<a href="https://www.mapbox.com/about/maps/" target="_blank">© Mapbox</a> <a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap</a> <a href="https://apps.mapbox.com/feedback/" target="_blank"><strong>Improve this map</strong></a> <a href="https://www.maxar.com/" target="_blank">© Maxar</a>';

const STYLE: StyleSpecification = {
  version: 8,
  sources: {
    usgs: { type: "raster", tileSize: 256, ...IMAGERY.usgs },
    esri: { type: "raster", tileSize: 256, ...IMAGERY.esri },
    // @2x tiles drawn at 256 px stay sharp on high-density screens.
    ...(MAPBOX_TOKEN
      ? {
          mapbox: {
            type: "raster" as const,
            tileSize: 256,
            maxzoom: MAPBOX_MAXZOOM,
            tiles: [`https://api.mapbox.com/v4/mapbox.satellite/{z}/{x}/{y}@2x.jpg90?access_token=${MAPBOX_TOKEN}`],
            attribution: MAPBOX_ATTRIBUTION,
          },
        }
      : {}),
    // Building outlines and heights (OpenMapTiles schema), loaded but not drawn.
    ofm: { type: "vector", url: "https://tiles.openfreemap.org/planet", attribution: "OpenFreeMap © OpenMapTiles" },
  },
  layers: [
    { id: "bg", type: "background", paint: { "background-color": "#20302a" } },
    { id: "esri", type: "raster", source: "esri", layout: { visibility: "visible" } },
    { id: "usgs", type: "raster", source: "usgs", layout: { visibility: "none" } },
    ...(MAPBOX_TOKEN ? [{ id: "mapbox", type: "raster" as const, source: "mapbox", layout: { visibility: "none" as const } }] : []),
    { id: "ofm-buildings", type: "fill", source: "ofm", "source-layer": "building", paint: { "fill-opacity": 0 } },
  ],
};

const COLORS = {
  boundary: "#f2a93b",
  area: "#9be15d",
  building: "#e8e1d4",
  wall: "#f7f3ea",
  fence: "#d9a066",
  hedge: "#4caf50",
  tree: "#2e7d32",
  selected: "#ffffff",
};

/** Turns the garden into GeoJSON the map can draw, with trees as round crowns. */
function gardenFeatures(g: Garden): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  const close = (r: LngLat[]) => [...r, r[0]!];
  if (g.boundary && g.boundary.length >= 3) {
    features.push({ type: "Feature", properties: { role: "boundary" }, geometry: { type: "Polygon", coordinates: [close(g.boundary)] } });
  }
  for (const a of g.areas) {
    if (a.ring.length < 3) continue;
    features.push({ type: "Feature", properties: { role: "area", id: a.id, name: a.name }, geometry: { type: "Polygon", coordinates: [close(a.ring)] } });
  }
  for (const c of g.casters) {
    if (c.kind === "building") {
      features.push({ type: "Feature", properties: { role: "caster", kind: c.kind, id: c.id }, geometry: { type: "Polygon", coordinates: [close(c.ring)] } });
    } else if (c.kind === "tree") {
      const f = new LocalFrame(c.center);
      const ring = circlePolygon({ x: 0, y: 0 }, c.crownRadiusM, 24).map((p) => f.toLngLat(p));
      features.push({ type: "Feature", properties: { role: "caster", kind: c.kind, id: c.id, leaf: c.leafType }, geometry: { type: "Polygon", coordinates: [close(ring)] } });
    } else {
      features.push({ type: "Feature", properties: { role: "caster", kind: c.kind, id: c.id }, geometry: { type: "LineString", coordinates: c.line } });
    }
  }
  return { type: "FeatureCollection", features };
}

function addGardenLayers(map: MlMap) {
  map.addSource("garden", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addSource("heat", {
    type: "image",
    url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    coordinates: [[0, 0.0001], [0.0001, 0.0001], [0.0001, 0], [0, 0]],
  });
  map.addLayer({ id: "heat", type: "raster", source: "heat", paint: { "raster-opacity": 0.78, "raster-resampling": "nearest", "raster-fade-duration": 0 }, layout: { visibility: "none" } });
  const isCaster = (k: string) => ["all", ["==", ["get", "role"], "caster"], ["==", ["get", "kind"], k]] as maplibregl.FilterSpecification;
  map.addLayer({ id: "areas-fill", type: "fill", source: "garden", filter: ["==", ["get", "role"], "area"], paint: { "fill-color": COLORS.area, "fill-opacity": 0.18 } });
  map.addLayer({ id: "areas-line", type: "line", source: "garden", filter: ["==", ["get", "role"], "area"], paint: { "line-color": COLORS.area, "line-width": 2 } });
  map.addLayer({ id: "buildings-fill", type: "fill", source: "garden", filter: isCaster("building"), paint: { "fill-color": COLORS.building, "fill-opacity": 0.35 } });
  map.addLayer({ id: "buildings-line", type: "line", source: "garden", filter: isCaster("building"), paint: { "line-color": COLORS.building, "line-width": 1.5 } });
  map.addLayer({ id: "trees-fill", type: "fill", source: "garden", filter: isCaster("tree"), paint: { "fill-color": ["match", ["get", "leaf"], "evergreen", "#1b5e20", COLORS.tree], "fill-opacity": 0.45 } });
  map.addLayer({ id: "trees-line", type: "line", source: "garden", filter: isCaster("tree"), paint: { "line-color": "#c5e1a5", "line-width": 1.2, "line-dasharray": [2, 1] } });
  map.addLayer({
    id: "barriers",
    type: "line",
    source: "garden",
    filter: ["all", ["==", ["get", "role"], "caster"], ["in", ["get", "kind"], ["literal", ["wall", "fence", "hedge"]]]],
    paint: {
      "line-color": ["match", ["get", "kind"], "wall", COLORS.wall, "fence", COLORS.fence, COLORS.hedge],
      "line-width": ["match", ["get", "kind"], "hedge", 6, "wall", 4, 3],
    },
  });
  map.addLayer({ id: "boundary", type: "line", source: "garden", filter: ["==", ["get", "role"], "boundary"], paint: { "line-color": COLORS.boundary, "line-width": 2.5, "line-dasharray": [3, 2] } });
  map.addLayer({ id: "selected", type: "line", source: "garden", filter: ["==", ["get", "id"], "__none__"], paint: { "line-color": COLORS.selected, "line-width": 4 } });
}

const CLICKABLE = ["areas-fill", "buildings-fill", "trees-fill", "barriers"];

export function MapView({ garden, tool, imagery, selection, heatmap, flyTo, onDrawn, onSelect, onApi }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const drawRef = useRef<TerraDraw | null>(null);
  const readyRef = useRef(false);
  const labelsRef = useRef<maplibregl.Marker[]>([]);
  const toolRef = useRef(tool);
  // The click that finishes a drawing also reaches the map; ignore it.
  const lastFinishRef = useRef(0);
  const cb = useRef({ onDrawn, onSelect });
  cb.current = { onDrawn, onSelect };
  toolRef.current = tool;

  useEffect(() => {
    if (!el.current) return;
    const map = new maplibregl.Map({
      container: el.current,
      style: STYLE,
      center: garden.center ?? [-98.5, 39.5],
      zoom: garden.center ? 19 : 3.5,
      maxZoom: BASE_LEVEL + 1,
      attributionControl: false,
    });
    mapRef.current = map;
    onApi?.({
      tileBuildings: () => map.querySourceFeatures("ofm", { sourceLayer: "building" }).map((f) => ({ geometry: f.geometry, properties: f.properties ?? {} })),
    });
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");
    map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: "© OpenStreetMap contributors" }), "bottom-right");
    map.on("load", () => {
      // Start with the attribution folded to its (i) button on small screens.
      if (window.innerWidth < 820) el.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
      addGardenLayers(map);
      followImageryDepth(map);
      const draw = new TerraDraw({
        adapter: new TerraDrawMapLibreGLAdapter({ map }),
        modes: [
          new TerraDrawPolygonMode({ styles: { fillColor: "#f2a93b", fillOpacity: 0.2, outlineColor: "#f2a93b", outlineWidth: 2, closingPointColor: "#ffffff", closingPointOutlineColor: "#f2a93b" } }),
          new TerraDrawLineStringMode({ styles: { lineStringColor: "#f2a93b", lineStringWidth: 3, closingPointColor: "#ffffff" } }),
          new TerraDrawPointMode({ styles: { pointColor: "#2e7d32", pointWidth: 8, pointOutlineColor: "#ffffff", pointOutlineWidth: 2 } }),
        ],
      });
      draw.start();
      draw.on("finish", (id) => {
        const f = draw.getSnapshotFeature(id);
        draw.removeFeatures([id]);
        lastFinishRef.current = Date.now();
        if (f) cb.current.onDrawn(toolRef.current, f.geometry as { type: string; coordinates: unknown });
      });
      drawRef.current = draw;
      readyRef.current = true;
      map.fire("plotlight:ready");
    });
    map.on("click", (e) => {
      if (toolRef.current !== "none" || !readyRef.current || Date.now() - lastFinishRef.current < 400) return;
      const hit = map.queryRenderedFeatures(e.point, { layers: CLICKABLE })[0];
      if (!hit) return cb.current.onSelect(null);
      const p = hit.properties as { role: string; id: string };
      cb.current.onSelect({ kind: p.role === "area" ? "area" : "caster", id: p.id });
    });
    for (const layer of CLICKABLE) {
      map.on("mouseenter", layer, () => toolRef.current === "none" && (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
    }
    return () => {
      readyRef.current = false;
      drawRef.current?.stop();
      map.remove();
    };
    // The map is created once; later props are applied by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Run `fn` now if the map is ready, or as soon as it is. */
  const whenReady = (fn: (map: MlMap) => void) => {
    const map = mapRef.current;
    if (!map) return;
    if (readyRef.current) fn(map);
    else map.once("plotlight:ready", () => fn(map));
  };

  useEffect(() => {
    whenReady((map) => {
      (map.getSource("garden") as GeoJSONSource).setData(gardenFeatures(garden));
      for (const m of labelsRef.current) m.remove();
      labelsRef.current = garden.areas
        .filter((a) => a.ring.length >= 3)
        .map((a) => {
          const div = document.createElement("div");
          div.className = "area-label";
          div.textContent = a.name;
          const c = a.ring.reduce((s, p) => [s[0] + p[0] / a.ring.length, s[1] + p[1] / a.ring.length] as LngLat, [0, 0] as LngLat);
          return new maplibregl.Marker({ element: div }).setLngLat(c).addTo(map);
        });
    });
  }, [garden]);

  useEffect(() => {
    whenReady((map) => map.setFilter("selected", ["==", ["get", "id"], selection?.id ?? "__none__"]));
  }, [selection]);

  useEffect(() => {
    whenReady((map) => {
      map.setLayoutProperty("usgs", "visibility", imagery === "usgs" ? "visible" : "none");
      map.setLayoutProperty("esri", "visibility", imagery === "esri" ? "visible" : "none");
      if (map.getLayer("mapbox")) map.setLayoutProperty("mapbox", "visibility", imagery === "mapbox" ? "visible" : "none");
      capZoom(map);
      let logo = map.getContainer().querySelector<HTMLAnchorElement>(".mapbox-logo");
      if (!logo && imagery === "mapbox") {
        logo = document.createElement("a");
        logo.className = "mapbox-logo";
        logo.href = "https://www.mapbox.com/";
        logo.target = "_blank";
        logo.setAttribute("aria-label", "Mapbox");
        map.getContainer().appendChild(logo);
      }
      if (logo) logo.style.display = imagery === "mapbox" ? "block" : "none";
    });
  }, [imagery]);

  useEffect(() => {
    whenReady(() => {
      const draw = drawRef.current!;
      const mode = tool === "boundary" || tool === "area" || tool === "building" ? "polygon" : tool === "tree" ? "point" : tool === "none" ? "static" : "linestring";
      draw.setMode(mode);
    });
  }, [tool]);

  useEffect(() => {
    if (!flyTo) return;
    whenReady((map) => map.flyTo({ center: flyTo.center, zoom: flyTo.zoom, speed: 2.2 }));
  }, [flyTo]);

  useEffect(() => {
    whenReady((map) => {
      if (!heatmap) return map.setLayoutProperty("heat", "visibility", "none");
      const { url, corners } = renderHeatmap(heatmap.result, heatmap.month);
      (map.getSource("heat") as ImageSource).updateImage({ url, coordinates: corners });
      map.setLayoutProperty("heat", "visibility", "visible");
    });
  }, [heatmap]);

  return <div ref={el} className="map" data-tool={tool} />;
}
