// Tests for the logic of the window in popup.js that does not need a page:
// dates, the type-to-pick lists, postal codes, distances and the CSV.
//
// popup.js is one script tied to its page, so the functions under test are
// lifted out of its text by name and run on their own.
//
// Run with: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SOURCE = fs.readFileSync(path.join(__dirname, "..", "popup.js"), "utf8");

// The text of `function name(...) { ... }`, found by matching its braces.
function functionSource(name) {
  const start = SOURCE.search(new RegExp(`^function ${name}\\(`, "m"));
  assert.notEqual(start, -1, `popup.js has no function ${name}`);

  let depth = 0;
  for (let index = SOURCE.indexOf("{", start); index < SOURCE.length; index += 1) {
    if (SOURCE[index] === "{") {
      depth += 1;
    } else if (SOURCE[index] === "}") {
      depth -= 1;
      if (depth === 0) {
        return SOURCE.slice(start, index + 1);
      }
    }
  }
  throw new Error(`function ${name} does not end`);
}

// The text of a one-line `const NAME = ...;`.
function constantSource(name) {
  const match = SOURCE.match(new RegExp(`^const ${name} = .*;$`, "m"));
  assert.ok(match, `popup.js has no constant ${name}`);
  return match[0];
}

const FUNCTIONS = [
  "addDays",
  "endOfDay",
  "startOfDay",
  "pad",
  "formatDateInput",
  "toIsoDay",
  "parseDateText",
  "toInputDateTime",
  "formatDay",
  "formatDuration",
  "rangeForPreset",
  "normalizeText",
  "comboItem",
  "distanceKm",
  "formatDistanceKm",
  "resolveZip",
  "providersWithZone",
  "toCsv",
  "isSiteTab",
  "isAppTab",
  "isSignInTab",
  "siteTabToShow",
  "blockedView"
];

const popup = vm.runInNewContext(
  [
    constantSource("SITE_URL"),
    constantSource("SIGN_IN_ROUTES"),
    constantSource("SIGN_IN_URL"),
    constantSource("ZIP_MIN_PREFIX"),
    constantSource("RANGE_DAYS"),
    "let zipPoints = {};",
    ...FUNCTIONS.map(functionSource),
    `({ ${FUNCTIONS.join(", ")}, SIGN_IN_URL, setZipPoints: (points) => { zipPoints = points; } })`
  ].join("\n\n"),
  {},
  { filename: "popup.js (functions)" }
);

// Dates made inside the sandbox are not instances of this file's Date, so
// they are compared through plain numbers and strings.
function dayOf(date) {
  return date === null ? null : [date.getFullYear(), date.getMonth() + 1, date.getDate()];
}

test("reads a date in the forms people type or paste", () => {
  for (const text of [
    "30/12/2026",
    "30.12.2026",
    "30-12-2026",
    "2026-12-30",
    "2026-12-30T09:15",
    "Τετ 30/12/2026",
    "  30/12/2026  "
  ]) {
    assert.deepEqual(dayOf(popup.parseDateText(text)), [2026, 12, 30], text);
  }
  assert.deepEqual(dayOf(popup.parseDateText("5/1/2027")), [2027, 1, 5]);
});

test("reads day before month, never the American order", () => {
  assert.deepEqual(dayOf(popup.parseDateText("06/12/2026")), [2026, 12, 6]);
  // There is no month 30, so this is not a date at all.
  assert.equal(popup.parseDateText("12/30/2026"), null);
});

test("refuses text that is not a real date", () => {
  for (const text of ["", "x", "31/02/2027", "32/01/2027", "00/01/2027", "30/12/26", "30/12"]) {
    assert.equal(popup.parseDateText(text), null, text);
  }
});

test("accepts 29 February only in a leap year", () => {
  assert.deepEqual(dayOf(popup.parseDateText("29/02/2028")), [2028, 2, 29]);
  assert.equal(popup.parseDateText("29/02/2027"), null);
});

test("writes dates with two-digit day and month", () => {
  const date = new Date(2027, 0, 5, 14, 7);

  assert.equal(popup.formatDateInput(date), "05/01/2027");
  assert.equal(popup.toIsoDay(date), "2027-01-05");
  assert.equal(popup.toInputDateTime(date), "2027-01-05T14:07");
});

test("a date survives being written and read back", () => {
  const written = popup.formatDateInput(new Date(2026, 11, 31));

  assert.deepEqual(dayOf(popup.parseDateText(written)), [2026, 12, 31]);
});

test("a ready range runs from now for that many days", () => {
  const now = new Date(2026, 11, 23, 18, 0);

  for (const days of [7, 14, 30, 60]) {
    const [start, end] = popup.rangeForPreset(String(days), now);
    assert.equal(start.getTime(), now.getTime());
    assert.equal(Math.round((end - start) / (24 * 60 * 60 * 1000)), days);
  }
});

test("a range the list does not have gives nothing", () => {
  // "week" and "120" are choices of older versions that may still be saved.
  for (const preset of ["custom", "week", "120", "", undefined]) {
    assert.equal(popup.rangeForPreset(preset), null, String(preset));
  }
});

test("the end of a day is its last minute", () => {
  const end = popup.endOfDay(new Date(2027, 1, 21, 9, 30));

  assert.deepEqual(dayOf(end), [2027, 2, 21]);
  assert.deepEqual([end.getHours(), end.getMinutes()], [23, 59]);
  assert.deepEqual(dayOf(popup.startOfDay(end)), [2027, 2, 21]);
  assert.equal(popup.startOfDay(end).getHours(), 0);
});

test("writes how long a scan took", () => {
  const start = "2026-12-23T16:00:00.000Z";

  assert.equal(popup.formatDuration(start, "2026-12-23T16:00:21.400Z"), "21 δευτ.");
  assert.equal(popup.formatDuration(start, "2026-12-23T16:02:43.000Z"), "2 λεπ. 43 δευτ.");
  assert.equal(popup.formatDuration("", "2026-12-23T16:00:21.000Z"), "");
  assert.equal(popup.formatDuration(start, "2026-12-23T15:59:00.000Z"), "");
});

const SPECIALITIES = [
  { id: 7, name: "ΚΑΡΔΙΟΛΟΓΟΣ" },
  { id: 14, name: "ΠΑΘΟΛΟΓΟΣ" },
  { id: 13, name: "ΟΦΘΑΛΜΙΑΤΡΟΣ" },
  { id: 20, name: "ΠΑΙΔΙΑΤΡΟΣ" }
];

function pick(text) {
  return popup.comboItem({ value: text }, SPECIALITIES)?.id ?? null;
}

test("finds a speciality whatever the case and accents", () => {
  assert.equal(pick("ΠΑΘΟΛΟΓΟΣ"), 14);
  assert.equal(pick("παθολόγος"), 14);
  assert.equal(pick("  Παθολογος "), 14);
});

test("part of a name is enough when it fits one item only", () => {
  assert.equal(pick("καρδ"), 7);
  assert.equal(pick("οφθαλμ"), 13);
  // "πα" fits both ΠΑΘΟΛΟΓΟΣ and ΠΑΙΔΙΑΤΡΟΣ.
  assert.equal(pick("πα"), null);
});

test("an exact name wins over other names that contain it", () => {
  const items = [
    { id: 1, name: "ΑΧΑΪΑΣ" },
    { id: 2, name: "ΑΧΑΪΑΣ ΚΑΙ ΗΛΕΙΑΣ" }
  ];

  assert.equal(popup.comboItem({ value: "αχαΐας" }, items).id, 1);
});

test("text that fits nothing picks nothing", () => {
  assert.equal(pick(""), null);
  assert.equal(pick("   "), null);
  assert.equal(pick("xyz"), null);
});

test("measures the distance between two points", () => {
  const athens = { latitude: 37.9838, longitude: 23.7275 };
  const thessaloniki = { latitude: 40.6401, longitude: 22.9444 };
  const distance = popup.distanceKm(athens, thessaloniki);

  // About 300 km in a straight line.
  assert.ok(distance > 295 && distance < 305, String(distance));
  assert.equal(popup.distanceKm(athens, athens), 0);
});

test("writes short distances in metres and long ones in kilometres", () => {
  assert.equal(popup.formatDistanceKm(0.42), "420 μ");
  assert.equal(popup.formatDistanceKm(8.64), "8.6 χλμ");
  assert.equal(popup.formatDistanceKm(null), "-");
  assert.equal(popup.formatDistanceKm(undefined), "-");
});

test("shows all the providers of a city when no time range is chosen", () => {
  const row = {
    providers: [
      { name: "A", groupNames: ["09:00-12:00"] },
      { name: "B", groupNames: ["15:00-18:00"] }
    ]
  };

  const shown = popup.providersWithZone(row, "");

  assert.equal(JSON.stringify(shown.map((entry) => [entry.provider.name, entry.index])), '[["A",0],["B",1]]');
});

test("shows only the providers with the chosen time range, each with its own place", () => {
  const row = {
    providers: [
      { name: "A", groupNames: ["09:00-12:00"] },
      { name: "B", groupNames: ["15:00-18:00"] },
      { name: "C", groupNames: ["09:00-12:00", "15:00-18:00"] }
    ]
  };

  const shown = popup.providersWithZone(row, "15:00-18:00");

  // The place is what a button uses to name its provider, so B stays 1 and C stays 2.
  assert.equal(JSON.stringify(shown.map((entry) => [entry.provider.name, entry.index])), '[["B",1],["C",2]]');
});

test("a result of an older version has no providers to show", () => {
  assert.equal(popup.providersWithZone({}, "").length, 0);
  assert.equal(popup.providersWithZone({ providers: [{ name: "A" }] }, "09:00-12:00").length, 0);
});

test("places a postal code that a provider has exactly", () => {
  popup.setZipPoints({ 15301: [38.03, 23.6], 15343: [38.01, 23.82], 18535: [37.94, 23.64] });

  const place = popup.resolveZip("15343");

  assert.equal(place.prefix, "15343");
  assert.equal(place.latitude, 38.01);
  assert.equal(place.longitude, 23.82);
});

test("places an unknown postal code at the centre of its neighbours", () => {
  popup.setZipPoints({ 15301: [38.0, 23.6], 15343: [38.2, 23.8], 18535: [37.94, 23.64] });

  const place = popup.resolveZip("15399");

  assert.equal(place.prefix, "153");
  assert.ok(Math.abs(place.latitude - 38.1) < 1e-9);
  assert.ok(Math.abs(place.longitude - 23.7) < 1e-9);
});

test("prefers the neighbours that share more digits", () => {
  popup.setZipPoints({ 15341: [38.5, 23.5], 15301: [38.0, 23.0] });

  assert.equal(popup.resolveZip("15349").prefix, "1534");
  assert.equal(popup.resolveZip("15349").latitude, 38.5);
});

test("gives no place when only the first two digits match", () => {
  popup.setZipPoints({ 15301: [38.0, 23.6] });

  assert.equal(popup.resolveZip("15901"), null);
  assert.equal(popup.resolveZip("99999"), null);
});

test("writes the table as CSV that survives commas and quotes", () => {
  const csv = popup.toCsv([
    {
      cityName: "ΑΘΗΝΑ",
      firstAvailable: "2026-12-30T07:00:00.000Z",
      distanceKm: 3.456,
      cityId: 1,
      groupNames: ["09:00 - 12:00", "15:00 - 18:00"],
      foreas: [{ foreaName: "Ιδιώτες" }, { foreaName: 'Δομές "ΠΦΥ", Αττικής' }],
      providerMatches: 4
    },
    { cityName: "ΠΕΙΡΑΙΑΣ", cityId: 2 }
  ]);
  const lines = csv.split("\r\n");

  assert.equal(lines.length, 3);
  assert.equal(
    lines[0],
    '"cityName","firstAvailable","distanceKm","cityId","timeRanges","foreas","providerMatches"'
  );
  assert.equal(
    lines[1],
    '"ΑΘΗΝΑ","30/12/2026","3.46","1","09:00 - 12:00 | 15:00 - 18:00","Ιδιώτες | Δομές ""ΠΦΥ"", Αττικής","4"'
  );
  // Missing values are written as empty, and the count as zero.
  assert.equal(lines[2], '"ΠΕΙΡΑΙΑΣ","","","2","","","0"');
});

test("a scan is offered only on pages of the site after sign-in", () => {
  const site = "https://www.finddoctors.gov.gr/p-appointment/";
  const tab = (url) => ({ id: 7, url });

  assert.equal(popup.isAppTab(tab(`${site}#/patients/main-menu`)), true);
  assert.equal(popup.isAppTab(tab(`${site}#/patients/search-appointment`)), true);

  // Pages before sign-in belong to the site, but nothing can be searched there.
  for (const route of ["patients-login", "amka-input", "patient-data-confirm"]) {
    assert.equal(popup.isSiteTab(tab(`${site}#/patients/${route}`)), true, route);
    assert.equal(popup.isAppTab(tab(`${site}#/patients/${route}`)), false, route);
  }
  assert.equal(popup.isAppTab(tab(site)), false);

  assert.equal(popup.isAppTab(tab("https://example.com/#/patients/main-menu")), false);
  assert.equal(popup.isAppTab(null), false);
});

test("asking for the site prefers a tab of it that is already open", () => {
  const site = "https://www.finddoctors.gov.gr/p-appointment/";
  const menu = { id: 1, url: `${site}#/patients/main-menu` };
  const signIn = { id: 2, url: `${site}#/patients/patients-login` };
  const notFound = { id: 3, url: `${site}#/` };
  const other = { id: 4, url: "https://example.com/" };

  assert.equal(popup.siteTabToShow([other, signIn, menu]).id, 1);
  assert.equal(popup.siteTabToShow([notFound, signIn]).id, 2);

  // The site's "page not found" is no place to send anyone, so a new tab opens.
  assert.equal(popup.siteTabToShow([notFound, other]), null);
  assert.equal(popup.siteTabToShow([]), null);
});

test("the site is opened at its sign-in page, not at its bare address", () => {
  const address = popup.SIGN_IN_URL;
  assert.equal(address, "https://www.finddoctors.gov.gr/p-appointment/#/patients/patients-login");
});

test("the search form is put away where no scan can start", () => {
  const site = "https://www.finddoctors.gov.gr/p-appointment/";
  const menu = { id: 1, url: `${site}#/patients/main-menu` };
  const signIn = { id: 2, url: `${site}#/patients/patients-login` };
  const other = { id: 3, url: "chrome://extensions/" };
  const plain = (value) => JSON.parse(JSON.stringify(value));

  // Away from the site and before sign-in only the notice is left, plus the
  // results of an earlier scan when there are some.
  assert.deepEqual(plain(popup.blockedView(other, false, false, false)), { results: false });
  assert.deepEqual(plain(popup.blockedView(other, false, false, true)), { results: true });
  assert.deepEqual(plain(popup.blockedView(signIn, false, false, false)), { results: false });
  assert.deepEqual(plain(popup.blockedView(null, false, false, false)), { results: false });

  // Everything shows inside the application, in the window on the page, and
  // while a scan that started elsewhere is still running.
  assert.equal(popup.blockedView(menu, false, false, false), null);
  assert.equal(popup.blockedView(other, true, false, false), null);
  assert.equal(popup.blockedView(other, false, true, false), null);
});
