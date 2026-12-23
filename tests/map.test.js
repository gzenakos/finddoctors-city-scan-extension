// Tests for the arithmetic of the map in map-view.js: where a place falls on
// the map, which view shows a set of places, and which tiles cover a view.
//
// Run with: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SOURCE = fs.readFileSync(path.join(__dirname, "..", "map-view.js"), "utf8");
// The file only defines the map. Nothing in it touches a page until a map is
// created, so it loads without one.
const map = vm.runInNewContext(`${SOURCE}\nfdMapView;`, {}, { filename: "map-view.js" });

const ATHENS = { latitude: 37.9838, longitude: 23.7275 };
const PIRAEUS = { latitude: 37.9429, longitude: 23.6469 };
const THESSALONIKI = { latitude: 40.6401, longitude: 22.9444 };

function near(actual, expected, tolerance, message) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} is not near ${expected}`);
}

test("the middle of the world is the middle of the picture", () => {
  const place = map.project(0, 0, 0);

  near(place.x, 128, 1e-9, "x");
  near(place.y, 128, 1e-9, "y");
});

test("north is up and east is right", () => {
  const athens = map.project(ATHENS.latitude, ATHENS.longitude, 10);
  const thessaloniki = map.project(THESSALONIKI.latitude, THESSALONIKI.longitude, 10);
  const piraeus = map.project(PIRAEUS.latitude, PIRAEUS.longitude, 10);

  assert.ok(thessaloniki.y < athens.y, "Thessaloniki is north of Athens");
  assert.ok(piraeus.x < athens.x, "Piraeus is west of Athens");
});

test("each zoom level doubles the picture", () => {
  const at10 = map.project(ATHENS.latitude, ATHENS.longitude, 10);
  const at11 = map.project(ATHENS.latitude, ATHENS.longitude, 11);

  near(at11.x, at10.x * 2, 1e-6, "x");
  near(at11.y, at10.y * 2, 1e-6, "y");
});

test("a place survives the trip to pixels and back", () => {
  for (const zoom of [5, 10, 15]) {
    const pixels = map.project(ATHENS.latitude, ATHENS.longitude, zoom);
    const back = map.unproject(pixels.x, pixels.y, zoom);

    near(back.latitude, ATHENS.latitude, 1e-9, `latitude at zoom ${zoom}`);
    near(back.longitude, ATHENS.longitude, 1e-9, `longitude at zoom ${zoom}`);
  }
});

test("Athens falls in the tile that OpenStreetMap uses for it", () => {
  // At zoom 10 the centre of Athens is in tile 579/395, by the tile formula
  // of the OpenStreetMap wiki worked out by hand.
  const place = map.project(ATHENS.latitude, ATHENS.longitude, 10);

  assert.equal(Math.floor(place.x / 256), 579);
  assert.equal(Math.floor(place.y / 256), 395);
});

test("a tile is asked from Geoapify with the key of the project", () => {
  assert.equal(
    map.tileUrl(10, 579, 395, "abc123"),
    "https://maps.geoapify.com/v1/tile/osm-carto/10/579/395.png?apiKey=abc123"
  );
  assert.equal(
    map.tileUrl(10, 579, 395, "abc123", true),
    "https://maps.geoapify.com/v1/tile/osm-carto/10/579/395@2x.png?apiKey=abc123"
  );
});

test("without a key no tile is asked for", () => {
  assert.equal(map.tileUrl(10, 579, 395, ""), "");
});

test("no places give no view", () => {
  assert.equal(map.viewToFit([], 600, 380), null);
});

test("a single place is shown close up, in the middle", () => {
  const view = map.viewToFit([ATHENS], 600, 380);

  near(view.latitude, ATHENS.latitude, 1e-9, "latitude");
  near(view.longitude, ATHENS.longitude, 1e-9, "longitude");
  assert.equal(view.zoom, 15);
});

test("the view holds every place, with room around them", () => {
  const width = 600;
  const height = 380;
  const padding = 48;
  const places = [ATHENS, PIRAEUS, THESSALONIKI];
  const view = map.viewToFit(places, width, height, padding);
  const middle = map.project(view.latitude, view.longitude, view.zoom);

  for (const place of places) {
    const pixels = map.project(place.latitude, place.longitude, view.zoom);
    const x = pixels.x - middle.x + width / 2;
    const y = pixels.y - middle.y + height / 2;
    assert.ok(x >= padding - 1 && x <= width - padding + 1, `x ${x}`);
    assert.ok(y >= padding - 1 && y <= height - padding + 1, `y ${y}`);
  }
});

test("the view is as close as it can be", () => {
  const width = 600;
  const height = 380;
  const places = [ATHENS, THESSALONIKI];
  const view = map.viewToFit(places, width, height, 48);

  // One level closer, the two cities no longer fit.
  const a = map.project(ATHENS.latitude, ATHENS.longitude, view.zoom + 1);
  const b = map.project(THESSALONIKI.latitude, THESSALONIKI.longitude, view.zoom + 1);
  assert.ok(Math.abs(a.y - b.y) > height - 96 || Math.abs(a.x - b.x) > width - 96);
});

test("places close together zoom in further than places far apart", () => {
  const near1 = map.viewToFit([ATHENS, PIRAEUS], 600, 380);
  const far = map.viewToFit([ATHENS, THESSALONIKI], 600, 380);

  assert.ok(near1.zoom > far.zoom, `${near1.zoom} > ${far.zoom}`);
});

test("the tiles cover the whole view with no gap", () => {
  const width = 600;
  const height = 380;
  const tiles = map.tilesFor(ATHENS, 11, width, height);

  const left = Math.min(...tiles.map((tile) => tile.left));
  const top = Math.min(...tiles.map((tile) => tile.top));
  const right = Math.max(...tiles.map((tile) => tile.left + 256));
  const bottom = Math.max(...tiles.map((tile) => tile.top + 256));
  assert.ok(left <= 0 && top <= 0, `starts at ${left}, ${top}`);
  assert.ok(right >= width && bottom >= height, `ends at ${right}, ${bottom}`);

  // A full grid: every column has every row.
  const columns = new Set(tiles.map((tile) => tile.left));
  const rows = new Set(tiles.map((tile) => tile.top));
  assert.equal(tiles.length, columns.size * rows.size);
});

test("a tile keeps its name while the map is dragged", () => {
  const before = map.tilesFor(ATHENS, 11, 600, 380);
  const moved = map.tilesFor({ latitude: ATHENS.latitude, longitude: ATHENS.longitude + 0.01 }, 11, 600, 380);
  const shared = before.filter((tile) => moved.some((other) => other.key === tile.key));

  assert.ok(shared.length > 0);
  for (const tile of shared) {
    const other = moved.find((candidate) => candidate.key === tile.key);
    assert.equal(other.x, tile.x);
    assert.equal(other.y, tile.y);
    assert.notEqual(other.left, tile.left);
  }
});

test("tile numbers stay inside the world", () => {
  // A wide view at a low zoom runs past the edge of the map.
  const tiles = map.tilesFor({ latitude: 0, longitude: 179 }, 2, 1200, 380);

  for (const tile of tiles) {
    assert.ok(tile.x >= 0 && tile.x < 4, `column ${tile.x}`);
    assert.ok(tile.y >= 0 && tile.y < 4, `row ${tile.y}`);
  }
});
