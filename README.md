# Plotlight

Map your garden, see how many hours of sun each spot gets in every month, and get plants that fit each area. Free, open source, and runs in your browser.

1. **Find** your garden by address on an aerial photo.
2. **Draw** the garden outline and each bed or area. Set its soil and drainage.
3. **Shade:** load nearby buildings, walls, fences, hedges and trees from OpenStreetMap, or draw them, each with a height.
4. **Report:** sun hours per area for every month, a sun map you can scrub through the year, an estimated hardiness zone, frost dates, prevailing wind, and plant picks for each area with the reasons they fit.

Log what already grows in each area and how it is doing. When a plant struggles where the model says it should thrive, the app points to a likely missing shade caster or a wrong setting.

Your garden is saved in your browser. Export it as a GeoJSON file to back it up or move it.

## How it works

- **Sun.** The garden is split into cells about half a metre across. For the 21st of every month, the sun's position is computed every 15 minutes ([SunCalc](https://github.com/mourner/suncalc)), and each cell checks whether a building, wall, fence, hedge or tree crown stands between it and the sun. Trees let some light through, and deciduous trees more in winter.
- **Climate.** 30 years of daily weather from [Open-Meteo](https://open-meteo.com) give an estimated USDA hardiness zone (mean of each year's coldest night), median frost dates, and the prevailing and strongest wind directions. These come from a grid 10 to 25 km wide: they are estimates, not the official USDA map.
- **Wind.** An area is sheltered from the strongest wind when something at least 1.5 m tall stands upwind within five times its height.
- **Plants.** Each plant on the list has sun needs, a zone range or season length, soils and drainage. A plant fits an area when all of them match. The list is a first draft; see [data/plants](data/plants).

## Run it

Needs Node 20 or newer.

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests for sun, climate and plant matching
npm run build      # static site in apps/web/dist
npm run e2e        # walks the app in a headless browser with the network faked
```

`npm run e2e` expects a preview server (`npm run preview`, port 4173) and Playwright.

## Layout

```
apps/web/                 the app: map, drawing, report (React, MapLibre GL, Terra Draw)
packages/sun/             sun position and shadow casting
packages/climate/         zone, frost dates and wind from daily weather history
packages/recommend/       plant matching and wind shelter
packages/garden-format/   the garden file (GeoJSON)
data/plants/              the plant list (CC BY-SA 4.0)
e2e/                      browser walk
```

## Data and credits

| What | Source | Terms |
| --- | --- | --- |
| Aerial photos | Mapbox Satellite (when `VITE_MAPBOX_TOKEN` is set); Esri World Imagery; USGS The National Map | Mapbox terms; Esri terms; public domain |
| Address search | Nominatim, OpenStreetMap | ODbL; light use only |
| Buildings, walls, fences, trees | OpenStreetMap via Overpass | ODbL |
| Weather history | Open-Meteo, ERA5 | CC BY 4.0 |
| Plant list | Plotlight contributors | CC BY-SA 4.0 |

## Limits

- Shade is only as good as the heights. Heights marked "guessed" should be measured.
- Hills and anything outside the loaded area are not modelled; sun under 2° is ignored.
- The plant list is short (74 plants) and its values need review against sources.
- Soil comes from what you choose, not from soil data.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Plant data corrections with a source are especially welcome.

## License

Code: [Apache-2.0](LICENSE). Plant list: [CC BY-SA 4.0](data/plants/LICENSE.md).
