// Tests for the scan engine in page-bridge.js. The script is loaded into a
// sandbox with a fake page and a fake site API, and driven with the same
// window events the content script uses.
//
// Run with: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SOURCE = fs.readFileSync(path.join(__dirname, "..", "page-bridge.js"), "utf8");
const DAY_MS = 24 * 60 * 60 * 1000;

const CITIES = [
  { id: 1, name: "ΑΘΗΝΑ" },
  { id: 2, name: "ΠΕΙΡΑΙΑΣ" },
  // The site pads some names with a space.
  { id: 3, name: "ΚΕΡΑΤΣΙΝΙ " }
];

const HOSPITALS = { id: 1, name: "Δημόσια Νοσοκομεία ΕΣΥ" };
const DOCTORS = { id: 20, name: "Ιδιώτες" };

function daysFromNow(days) {
  return new Date(Date.now() + days * DAY_MS).toISOString();
}

// A small fake of the site: two hospitals and two private doctors. Each test
// changes it as needed before the scan starts.
function createSite() {
  const site = {
    cities: CITIES,
    units: [
      { hunit: 11, name: "ΝΟΣΟΚΟΜΕΙΟ Α", citylnk: 1, city: "ΑΘΗΝΑ", zip: "104 31", lattitude: 37.98, longitude: 23.72 },
      { hunit: 21, name: "ΝΟΣΟΚΟΜΕΙΟ Β", citylnk: 2, city: "ΠΕΙΡΑΙΑΣ", zip: "18535", lattitude: 37.94, longitude: 23.64 }
    ],
    doctors: [
      // The city comes as a name here, in another letter case.
      { amka: "d1", fullName: "ΙΑΤΡΟΣ Α", cityId: null, cityName: "Κερατσίνι", inCity: 3 },
      { amka: "d2", fullName: "ΙΑΤΡΟΣ Β", cityId: null, cityName: "ΑΘΗΝΑ", inCity: 1 }
    ],
    // Provider id -> first available date, or null for none.
    firstAvailable: { 11: daysFromNow(3), 21: daysFromNow(9), d1: daysFromNow(5), d2: null },
    slots: { 11: ["09:00 - 12:00", "15:00 - 18:00"], 21: ["09:00 - 12:00"], d1: ["15:00 - 18:00"] },
    // Called before the normal answer. Return { status, data } to override it.
    intercept: null,
    calls: [],
    active: 0,
    maxActive: 0
  };

  function answer(name, body) {
    switch (name) {
      case "gen/getcity":
        return site.cities;
      case "gen/getHealthUnitTypes":
        return [{ hUnitType: 1, name: "x" }, { hUnitType: 20, name: "Ιδιώτες" }];
      case "rv/searchhunits":
        return site.units.filter((unit) => body.cityID === null || unit.citylnk === body.cityID);
      case "rv/searchdoctors":
        return site.doctors
          .filter((doctor) => body.cityID === null || doctor.inCity === body.cityID)
          .map(({ inCity, ...doctor }) => doctor);
      case "rv/firstavailableslot":
        return site.firstAvailable[body.hunit ?? body.i_amka] ?? null;
      case "rv/getslotsinit":
        return (site.slots[body.hunit ?? body.i_amka] || []).map((groupName) => ({ groupName, freeSlots: 2 }));
      default:
        return null;
    }
  }

  site.fetch = async (url, options = {}) => {
    const name = url.split("/api/v1/")[1].split("/").slice(0, 2).join("/");
    const body = options.body ? JSON.parse(options.body) : null;
    const call = { name, body };
    site.calls.push(call);
    site.active += 1;
    site.maxActive = Math.max(site.maxActive, site.active);

    try {
      // Let other requests start, so the test can see how many run together.
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, 1);
        options.signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
        });
      });

      const override = site.intercept ? site.intercept(call) : null;
      const status = override?.status ?? 200;
      const data = override && "data" in override ? override.data : answer(name, body);
      return {
        ok: status < 400,
        status,
        statusText: status < 400 ? "OK" : "Error",
        text: async () => (data === null || data === undefined ? "" : JSON.stringify(data))
      };
    } finally {
      site.active -= 1;
    }
  };

  site.count = (name, where = () => true) =>
    site.calls.filter((call) => call.name === name && where(call.body)).length;

  return site;
}

// Loads a fresh copy of the bridge that talks to the given fake site.
function loadBridge(site) {
  const target = new EventTarget();
  const window = {
    location: { origin: "https://site.test" },
    addEventListener: target.addEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
    // The waits before a retry end at once, so the tests stay fast.
    setTimeout: (callback) => setTimeout(callback, 0)
  };

  vm.runInNewContext(
    SOURCE,
    {
      window,
      document: { documentElement: { dataset: {} } },
      navigator: {},
      CustomEvent,
      AbortController,
      fetch: site.fetch,
      console
    },
    { filename: "page-bridge.js" }
  );

  const send = (command, payload) =>
    window.dispatchEvent(
      new CustomEvent("fd-city-sweep-request", {
        detail: { requestId: `request-${command}-${Math.random()}`, command, payload }
      })
    );

  return { window, send };
}

function scanConfig(overrides = {}) {
  return {
    startDate: new Date().toISOString(),
    endDate: daysFromNow(30),
    prefectureId: 5,
    prefectureName: "ΑΤΤΙΚΗΣ",
    specialityId: 14,
    isCovid: false,
    isAfternoon: false,
    foreas: [HOSPITALS, DOCTORS],
    ...overrides
  };
}

// Runs one scan and resolves with everything it reported.
function runScan(site, config = scanConfig(), { onProgress } = {}) {
  const { window, send } = loadBridge(site);
  const requestId = "scan-1";
  const report = { progress: [], cityEvents: [] };

  return new Promise((resolve) => {
    const listen = (type, handle) =>
      window.addEventListener(`fd-city-sweep-${type}`, (event) => {
        if (event.detail?.requestId === requestId) {
          // A plain copy: objects made inside the sandbox have their own
          // Array and Object, which strict comparisons treat as different.
          handle(JSON.parse(JSON.stringify(event.detail)));
        }
      });

    listen("progress", (detail) => {
      report.progress.push(detail.progress);
      onProgress?.({ send, requestId });
    });
    listen("city", (detail) => report.cityEvents.push(detail.row));
    for (const outcome of ["complete", "cancelled", "error"]) {
      listen(outcome, (detail) => resolve({ ...report, outcome, ...detail }));
    }

    send("startScan", { requestId, config });
  });
}

function rowFor(result, cityName) {
  return result.results.find((row) => row.cityName.trim() === cityName);
}

test("searches the whole prefecture once per provider type", async () => {
  const site = createSite();
  const result = await runScan(site);

  assert.equal(result.outcome, "complete");
  assert.equal(site.count("rv/searchhunits"), 1);
  assert.equal(site.count("rv/searchdoctors"), 1);
  assert.equal(site.count("rv/searchhunits", (body) => body.cityID !== null), 0);
  assert.equal(result.summary.totalCities, 3);
});

test("puts each provider in its city and keeps the earliest date", async () => {
  const site = createSite();
  // A second hospital in Athens with a later date.
  site.units.push({ hunit: 12, name: "ΝΟΣΟΚΟΜΕΙΟ Γ", citylnk: 1, city: "ΑΘΗΝΑ" });
  site.firstAvailable[12] = daysFromNow(6);
  site.slots[12] = ["18:00 - 21:00"];

  const result = await runScan(site);
  const athens = rowFor(result, "ΑΘΗΝΑ");

  assert.deepEqual(
    result.results.map((row) => row.cityName.trim()),
    ["ΑΘΗΝΑ", "ΚΕΡΑΤΣΙΝΙ", "ΠΕΙΡΑΙΑΣ"]
  );
  assert.equal(athens.providerMatches, 2);
  assert.equal(athens.firstAvailable, site.firstAvailable[11]);
  assert.deepEqual(athens.groupNames, ["09:00 - 12:00", "15:00 - 18:00", "18:00 - 21:00"]);
  assert.deepEqual(
    athens.providers.map((provider) => provider.name),
    ["ΝΟΣΟΚΟΜΕΙΟ Α", "ΝΟΣΟΚΟΜΕΙΟ Γ"]
  );
  assert.deepEqual(athens.points, [{ latitude: 37.98, longitude: 23.72 }]);
});

test("matches a doctor's city by name when the record has no city id", async () => {
  const result = await runScan(createSite());
  const keratsini = rowFor(result, "ΚΕΡΑΤΣΙΝΙ");

  assert.equal(keratsini.cityId, 3);
  assert.equal(keratsini.providers[0].name, "ΙΑΤΡΟΣ Α");
  assert.equal(keratsini.providers[0].foreaName, "Ιδιώτες");
});

test("leaves out a provider with no free appointment in the range", async () => {
  const site = createSite();
  site.firstAvailable[21] = daysFromNow(45);

  const result = await runScan(site);

  assert.equal(rowFor(result, "ΠΕΙΡΑΙΑΣ"), undefined);
  // The second request is skipped when the first date is out of range.
  assert.equal(site.count("rv/getslotsinit", (body) => body.hunit === "21"), 0);
  assert.equal(result.summary.providersChecked, 4);
  assert.equal(result.summary.providerMatches, 2);
});

test("finds the city of a provider whose record has none", async () => {
  const site = createSite();
  site.doctors[1] = { amka: "d2", fullName: "ΙΑΤΡΟΣ Β", cityId: null, cityName: null, inCity: 2 };
  site.firstAvailable.d2 = daysFromNow(2);
  site.slots.d2 = ["12:00 - 15:00"];

  const result = await runScan(site);
  const piraeus = rowFor(result, "ΠΕΙΡΑΙΑΣ");

  assert.ok(piraeus.providers.some((provider) => provider.name === "ΙΑΤΡΟΣ Β"));
  // Only that provider type is searched city by city.
  assert.equal(site.count("rv/searchhunits", (body) => body.cityID !== null), 0);
  assert.ok(site.count("rv/searchdoctors", (body) => body.cityID !== null) <= CITIES.length);
});

test("keeps a provider that no city search returns in a row of its own", async () => {
  const site = createSite();
  site.doctors[1] = { amka: "d2", fullName: "ΙΑΤΡΟΣ Β", cityId: null, cityName: null, inCity: 99 };
  site.firstAvailable.d2 = daysFromNow(2);
  site.slots.d2 = ["12:00 - 15:00"];

  const result = await runScan(site);
  const unknown = result.results.find((row) => row.cityId === -1);

  assert.ok(unknown);
  assert.equal(unknown.providers[0].name, "ΙΑΤΡΟΣ Β");
});

test("does not look for the city of a provider with no free appointment", async () => {
  const site = createSite();
  site.doctors[1] = { amka: "d2", fullName: "ΙΑΤΡΟΣ Β", cityId: null, cityName: null, inCity: 2 };

  await runScan(site);

  assert.equal(site.count("rv/searchdoctors", (body) => body.cityID !== null), 0);
});

test("scans city by city when the prefecture search fails", async () => {
  const site = createSite();
  site.intercept = (call) =>
    call.name === "rv/searchhunits" && call.body.cityID === null ? { status: 500, data: "down" } : null;

  const result = await runScan(site);

  assert.equal(site.count("rv/searchhunits", (body) => body.cityID !== null), CITIES.length);
  assert.equal(rowFor(result, "ΑΘΗΝΑ").providers[0].name, "ΝΟΣΟΚΟΜΕΙΟ Α");
  assert.equal(rowFor(result, "ΠΕΙΡΑΙΑΣ").providers[0].name, "ΝΟΣΟΚΟΜΕΙΟ Β");
  assert.equal(result.summary.failures.searches, 0);
});

test("repeats a request that fails for a moment", async () => {
  const site = createSite();
  let failed = false;
  site.intercept = (call) => {
    if (call.name === "rv/firstavailableslot" && call.body.hunit === "11" && !failed) {
      failed = true;
      return { status: 429, data: "slow down" };
    }
    return null;
  };

  const result = await runScan(site);

  assert.equal(site.count("rv/firstavailableslot", (body) => body.hunit === "11"), 2);
  assert.equal(result.summary.failures.providers, 0);
  assert.ok(rowFor(result, "ΑΘΗΝΑ"));
});

test("reports a request that keeps failing, after three tries", async () => {
  const site = createSite();
  site.intercept = (call) =>
    call.name === "rv/firstavailableslot" && call.body.hunit === "11"
      ? { status: 429, data: "slow down" }
      : null;

  const result = await runScan(site);

  assert.equal(site.count("rv/firstavailableslot", (body) => body.hunit === "11"), 3);
  assert.equal(result.outcome, "complete");
  assert.equal(result.summary.failures.providers, 1);
  assert.deepEqual(result.summary.failures.cities, ["ΑΘΗΝΑ"]);
  assert.deepEqual(result.summary.failures.reasons, { "HTTP 429": 1 });
  // The failed provider is not counted as "no appointment".
  assert.equal(rowFor(result, "ΑΘΗΝΑ"), undefined);
});

test("does not repeat a request the site refused", async () => {
  const site = createSite();
  site.intercept = (call) =>
    call.name === "rv/firstavailableslot" && call.body.hunit === "11"
      ? { status: 403, data: "no" }
      : null;

  const result = await runScan(site);

  assert.equal(site.count("rv/firstavailableslot", (body) => body.hunit === "11"), 1);
  assert.deepEqual(result.summary.failures.reasons, { "HTTP 403": 1 });
});

test("never runs more than four requests at once", async () => {
  const site = createSite();
  for (let index = 0; index < 30; index += 1) {
    const id = 100 + index;
    site.units.push({ hunit: id, name: `ΜΟΝΑΔΑ ${id}`, citylnk: 1, city: "ΑΘΗΝΑ" });
    site.firstAvailable[id] = daysFromNow(4);
    site.slots[id] = ["09:00 - 12:00"];
  }

  const result = await runScan(site);

  assert.equal(result.summary.providersChecked, 34);
  assert.ok(site.maxActive <= 4, `ran ${site.maxActive} at once`);
  assert.ok(site.maxActive >= 2, "requests should overlap");
});

test("the percentage never goes back and ends at 100", async () => {
  const site = createSite();
  for (let index = 0; index < 12; index += 1) {
    const id = 200 + index;
    site.units.push({ hunit: id, name: `ΜΟΝΑΔΑ ${id}`, citylnk: 2, city: "ΠΕΙΡΑΙΑΣ" });
    site.firstAvailable[id] = daysFromNow(4);
    site.slots[id] = ["09:00 - 12:00"];
  }

  const result = await runScan(site);
  const percents = result.progress.map((progress) => progress.percent);

  assert.ok(percents.length > 1);
  for (let index = 1; index < percents.length; index += 1) {
    assert.ok(percents[index] >= percents[index - 1], `went back: ${percents.join(", ")}`);
  }
  assert.equal(percents.at(-1), 100);
});

test("sends each city as soon as it has a match", async () => {
  const result = await runScan(createSite());

  assert.deepEqual(
    [...new Set(result.cityEvents.map((row) => row.cityId))].sort(),
    result.results.map((row) => row.cityId).sort()
  );
  // The last event of a city is the row the scan ends with.
  for (const row of result.results) {
    const last = result.cityEvents.filter((event) => event.cityId === row.cityId).at(-1);
    assert.equal(last.providerMatches, row.providerMatches);
  }
});

test("collects postal codes with coordinates, written as five digits", async () => {
  const result = await runScan(createSite());

  assert.deepEqual(
    result.summary.zipPoints.sort(),
    [
      ["10431", 37.98, 23.72],
      ["18535", 37.94, 23.64]
    ]
  );
});

test("cancelling stops the scan", async () => {
  const site = createSite();
  let cancelled = false;

  const result = await runScan(site, scanConfig(), {
    onProgress: ({ send, requestId }) => {
      if (!cancelled) {
        cancelled = true;
        send("cancelScan", { requestId });
      }
    }
  });

  assert.equal(result.outcome, "cancelled");
  const callsAtCancel = site.calls.length;
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(site.calls.length, callsAtCancel);
});

test("a prefecture without cities ends in an error", async () => {
  const site = createSite();
  site.cities = [];

  const result = await runScan(site);

  assert.equal(result.outcome, "error");
  assert.match(result.error, /πόλεις/);
});
