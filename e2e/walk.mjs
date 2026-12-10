// End-to-end walk of Plotlight with the network faked: map tiles, address
// search, OpenStreetMap and Open-Meteo answer from fixtures, so the walk runs
// offline and gives the same result every time.
// Usage: node e2e/walk.mjs [baseUrl] [outDir]
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

// Playwright may be installed globally; NODE_PATH=$(npm root -g) finds it.
const { chromium } = createRequire(import.meta.url)("playwright");

const base = process.argv[2] ?? "http://localhost:4173";
const out = process.argv[3] ?? "e2e/screens";
fs.mkdirSync(out, { recursive: true });

const LNG = -118.1445, LAT = 34.1478; // a street in Pasadena, CA

// A small grass-green PNG for every map tile.
const TILE = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR4nGOIqXIjCTGMahjVMHw1AAASjRwQYkGNSgAAAABJRU5ErkJggg==", "base64");

function climateFixture() {
  const time = [], tmin = [], dir = [], wind = [];
  for (let t = Date.UTC(1995, 0, 1); t < Date.UTC(2025, 0, 1); t += 86400000) {
    const d = new Date(t);
    const doy = Math.floor((t - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000) + 1;
    time.push(d.toISOString().slice(0, 10));
    tmin.push(10 - 8 * Math.cos((2 * Math.PI * (doy - 15)) / 365)); // coldest ~2 C: frost rare
    dir.push(doy % 10 === 0 ? 0 : 250);
    wind.push(doy % 10 === 0 ? 45 : 15);
  }
  return { daily: { time, temperature_2m_min: tmin, wind_direction_10m_dominant: dir, wind_speed_10m_max: wind } };
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

await page.route(/arcgisonline|nationalmap/, (r) => r.fulfill({ body: TILE, contentType: "image/png" }));
await page.route(/nominatim/, (r) => r.fulfill({ json: [{ display_name: "Test Street, Pasadena, CA", lat: String(LAT), lon: String(LNG) }] }));
await page.route(/archive-api\.open-meteo/, (r) => r.fulfill({ json: climateFixture() }));
await page.route(/openfreemap/, (r) => r.fulfill({ status: 404, body: "" }));
// The first Overpass server refuses with HTTP 200, as overpass-api.de does; the app must try the next.
await page.route(/overpass-api\.de/, (r) => r.fulfill({ json: { error: "Your queries are permanently banned" } }));
await page.route(/overpass\.kumi/, (r) => {
  // A 7 m house south of the garden and a 10 m tree to its west.
  const m = 1 / 111000, mx = 1 / (111000 * Math.cos((LAT * Math.PI) / 180));
  const sq = (cx, cy, s) => [[cx - s, cy - s], [cx + s, cy - s], [cx + s, cy + s], [cx - s, cy + s], [cx - s, cy - s]].map(([x, y]) => ({ lon: LNG + x * mx, lat: LAT + y * m }));
  r.fulfill({
    json: {
      elements: [
        { type: "way", id: 1, tags: { building: "house", height: "7" }, geometry: sq(0, -14, 5) },
        { type: "node", id: 2, tags: { natural: "tree" }, lat: LAT + 2 * m, lon: LNG - 16 * mx },
        { type: "way", id: 3, tags: { barrier: "fence" }, geometry: [{ lon: LNG + 12 * mx, lat: LAT - 8 * m }, { lon: LNG + 12 * mx, lat: LAT + 12 * m }] },
      ],
    },
  });
});

const shot = async (name) => page.screenshot({ path: path.join(out, `${name}.png`) });
const step = (s) => console.log(`- ${s}`);

await page.goto(base);
await page.waitForSelector(".maplibregl-canvas");
await shot("01-find");
step("find: empty state shown");

await page.fill('input[aria-label="Address"]', "Test Street Pasadena");
await page.click('button:has-text("Search")');
await page.waitForSelector('h2:has-text("Draw the garden")');
await page.waitForTimeout(2500); // fly to the garden
step("search moves to the Draw step");

const box = await page.locator(".map").boundingBox();
const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
const poly = async (pts) => {
  for (const [x, y] of pts) {
    await page.mouse.click(cx + x, cy + y);
    await page.waitForTimeout(120);
  }
  await page.mouse.click(cx + pts[0][0], cy + pts[0][1]);
  await page.waitForTimeout(300);
};

await page.click('button:has-text("Draw outline")');
await shot("02-draw-outline");
await poly([[-140, -110], [140, -110], [140, 110], [-140, 110]]);
await page.waitForSelector("text=Drawn. Sun is worked out");
step("outline drawn");

await page.click('button:has-text("Add area")');
await poly([[-120, -95], [-20, -95], [-20, -20], [-120, -20]]);
await page.click('button:has-text("Add area")');
await poly([[20, 30], [120, 30], [120, 95], [20, 95]]);
const areas = await page.locator(".items li").count();
if (areas !== 2) throw new Error(`expected 2 areas, got ${areas}`);
await page.locator(".items li").nth(0).locator("input.name").fill("Veg bed");
await page.locator(".items li").nth(1).locator("input.name").fill("Shady corner");
await page.locator(".items li").nth(1).locator("select").nth(0).selectOption("clay");
await shot("03-areas");
step("two areas drawn and named");

await page.click('nav.steps button:has-text("Shade")');
await page.click('button:has-text("Load buildings and trees")');
await page.waitForSelector("text=Added 3 from OpenStreetMap");
await page.click('button:has-text("+ Wall")');
await page.mouse.click(cx + 10, cy + 20);
await page.waitForTimeout(150);
await page.mouse.click(cx + 130, cy + 20);
await page.waitForTimeout(150);
await page.mouse.click(cx + 130, cy + 20);
await page.waitForTimeout(300);
const casters = await page.locator(".items li").count();
if (casters !== 4) throw new Error(`expected 4 casters, got ${casters}`);
await page.screenshot({ path: path.join(out, "04a-before-edit.png") });
await page.locator(".items li.selected input[type=number]").first().fill("2.5");
await shot("04-shade");
step("OSM casters loaded, wall drawn, height edited");

await page.click('nav.steps button:has-text("Report")');
await page.click('button:has-text("Run the report")');
await page.waitForSelector(".area-card", { timeout: 60000 });
await page.waitForSelector(".card .big");
await shot("05-report");
const zone = await page.locator(".card .big").first().textContent();
step(`report ran: zone ${zone}`);

await page.locator('input[aria-label="Month"]').fill("11");
await page.waitForTimeout(400);
await shot("06-report-december");
await page.locator(".area-card").nth(1).locator("header").click();
await page.waitForSelector(".plant-log");
await page.locator('.plant-log select[aria-label="Plant"]').selectOption("tomato");
await page.locator('.plant-log select[aria-label="Health"]').selectOption("struggling");
await page.click('.plant-log button:has-text("Add")');
await page.waitForSelector(".plant-log li");
await page.locator(".area-card.open").scrollIntoViewIfNeeded();
await shot("07-area-detail");
step("area detail and plant log work");

await page.reload();
await page.waitForSelector('h2:has-text("Sun and plant report")');
const kept = await page.locator(".garden-name").inputValue();
step(`reload keeps the garden (${kept}), report needs a re-run`);
await shot("08-after-reload");

const [download] = await Promise.all([page.waitForEvent("download"), page.click('button:has-text("Export")')]);
const file = path.join(out, "export.geojson");
await download.saveAs(file);
const exported = JSON.parse(fs.readFileSync(file, "utf8"));
const roles = exported.features.map((f) => f.properties.role);
step(`export: ${roles.filter((r) => r === "area").length} areas, ${roles.filter((r) => r === "caster").length} casters, attribution ${JSON.stringify(exported.attribution)}`);

await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(500);
await shot("09-phone");

await browser.close();
if (errors.length) {
  console.log("Console errors:\n" + errors.join("\n"));
  process.exit(1);
}
console.log("Walk passed.");
