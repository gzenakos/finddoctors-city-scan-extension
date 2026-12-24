const SITE_URL = "https://www.finddoctors.gov.gr/p-appointment/";
// Pages of the site before the user is inside the appointment application.
const SIGN_IN_ROUTES = ["/patients-login", "/amka-input", "/patient-data-confirm"];
// Where the site is opened. Its bare address shows its own "page not found".
const SIGN_IN_URL = `${SITE_URL}#/patients/patients-login`;
const CONFIG_KEY = "fdCitySweepConfig";
const LOOKUPS_KEY = "fdCitySweepLookups";
const ZIP_KEY = "fdCitySweepZip";
const ZIP_POINTS_KEY = "fdCitySweepZipPoints";
// A postal code that no provider has is placed at the centre of the known
// codes that share at least this many leading digits with it.
const ZIP_MIN_PREFIX = 3;
const LOOKUPS_TTL_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const ACTIVE_STATUSES = new Set(["starting", "running", "cancelling"]);

const isEmbedded = new URLSearchParams(window.location.search).has("embedded");
document.body.classList.toggle("fd-embedded", isEmbedded);

const DEFAULT_CONFIG = {
  specialityId: null,
  prefectureId: null,
  foreaIds: null,
  rangePreset: "60",
  startDate: "",
  endDate: "",
  isCovid: false,
  isAfternoon: false
};

const STATUS_LABELS = {
  idle: "Αδράνεια",
  starting: "Εκκίνηση",
  running: "Σε εξέλιξη",
  cancelling: "Ακύρωση",
  cancelled: "Ακυρώθηκε",
  done: "Ολοκληρώθηκε",
  error: "Σφάλμα"
};

const elements = Object.fromEntries(
  [
    "statusPill",
    "notice",
    "noticeText",
    "openSiteButton",
    "searchForm",
    "formFields",
    "specialityInput",
    "specialityList",
    "prefectureInput",
    "prefectureList",
    "foreaSummary",
    "rangeSelect",
    "customRange",
    "startDate",
    "endDate",
    "startDatePicker",
    "endDatePicker",
    "startDateError",
    "endDateError",
    "specialityError",
    "prefectureError",
    "foreaError",
    "rangeHint",
    "isAfternoon",
    "isCovid",
    "formError",
    "runButton",
    "cancelButton",
    "progressPanel",
    "progressTitle",
    "durationText",
    "progressBar",
    "progressFill",
    "progressPercent",
    "progressProviders",
    "progressCities",
    "progressText",
    "toast",
    "messageText",
    "warningText",
    "resultsCount",
    "tabSearch",
    "tabResults",
    "tabCount",
    "exportButton",
    "newScanButton",
    "clearButton",
    "groupNameSelect",
    "sortSelect",
    "zipField",
    "zipInput",
    "locationStatus",
    "resultsBody",
    "listViewButton",
    "mapViewButton",
    "listPanel",
    "mapPanel",
    "mapNote",
    "mapCanvas"
  ].map((id) => [id, document.getElementById(id)])
);

let currentState = { status: "idle", results: [] };
let currentTab = null;
let lookups = { specialities: [], foreis: [], prefectures: [] };
let selectedForeaIds = new Set();
let rangePreset = DEFAULT_CONFIG.rangePreset;
let userLocation = null;
// Postal code -> [latitude, longitude], collected from every scan so far.
let zipPoints = {};
let zipPointsRequestId = null;
// The point distances are measured from: the user's position or a postal code.
let distanceFrom = null;
let durationTimer = null;
let renderedResultsKey = "";
let renderedGroupsKey = null;
let shownPercent = { requestId: null, value: 0 };
let wasRunning = false;
let activeTab = "search";
// Cities whose list of providers is open in the results table.
const expandedCities = new Set();
// The results are shown as a list or on a map.
let resultsView = "list";
let mapView = null;
let mapPinsKey = "";
let mapPlaces = new Map();
let selectedPlaceId = null;
let toastTimer = null;

// ---------- Dates ----------

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function endOfDay(date) {
  const end = new Date(date);
  end.setHours(23, 59, 0, 0);
  return end;
}

// The ready ranges run from today for that many days.
const RANGE_DAYS = { 7: 7, 14: 14, 30: 30, 60: 60 };

function rangeForPreset(preset, now = new Date()) {
  const days = RANGE_DAYS[preset];
  return days ? [now, addDays(now, days)] : null;
}

function pad(value) {
  return String(value).padStart(2, "0");
}

// The site's search form accepts dates up to this many days ahead.
const SITE_MAX_DAYS_AHEAD = 60;

function startOfDay(date) {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  return start;
}

// What the «Από» and «Έως» fields show: dd/mm/yyyy.
function formatDateInput(date) {
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

function toIsoDay(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Reads a date someone typed or pasted: 30/12/2026, 30.12.2026, 30-12-2026 or
// 2026-12-30, also inside other text such as "Τετ 30/12/2026".
function parseDateText(text) {
  const value = String(text || "").trim();
  let match = value.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  let year;
  let month;
  let day;

  if (match) {
    [, year, month, day] = match.map(Number);
  } else {
    match = value.match(/(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})/);
    if (!match) {
      return null;
    }
    [, day, month, year] = match.map(Number);
  }

  const date = new Date(year, month - 1, day);
  const isReal =
    date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  return isReal ? date : null;
}

function toInputDateTime(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function formatDay(value, withWeekday = false) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }
  return date.toLocaleDateString("el-GR", {
    ...(withWeekday ? { weekday: "short" } : {}),
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
}

function formatDuration(startedAt, finishedAt) {
  const elapsedMs = new Date(finishedAt).getTime() - new Date(startedAt).getTime();
  if (!startedAt || !Number.isFinite(elapsedMs) || elapsedMs < 0) {
    return "";
  }

  const totalSeconds = Math.round(elapsedMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes ? `${minutes} λεπ. ${seconds} δευτ.` : `${seconds} δευτ.`;
}

// ---------- Small helpers ----------

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// Turns markup into page nodes without innerHTML. Values from the site are
// escaped where the markup is written. As a second guard the markup is parsed
// apart from the page, and whatever in it could run code is taken out before
// its nodes are used: scripts, frames, "on..." attributes, "javascript:" links.
function markupToNodes(html) {
  const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  for (const element of parsed.body.querySelectorAll(
    "script, iframe, object, embed, link, meta, style, base"
  )) {
    element.remove();
  }
  for (const element of parsed.body.querySelectorAll("*")) {
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      const runsCode =
        name.startsWith("on") ||
        (["href", "src", "xlink:href"].includes(name) && /^\s*javascript:/i.test(attribute.value));
      if (runsCode) {
        element.removeAttribute(attribute.name);
      }
    }
  }
  const fragment = document.createDocumentFragment();
  fragment.append(...parsed.body.childNodes);
  return fragment;
}

function setMarkup(element, html) {
  element.replaceChildren(markupToNodes(html));
}

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

function isSiteTab(tab) {
  return Boolean(tab?.id && tab.url?.startsWith(SITE_URL));
}

// A tab of the site that is past sign-in, inside the appointment application.
// Its address is all the window can see of that, and a scan needs it: before
// sign-in the site refuses every search.
function isAppTab(tab) {
  if (!isSiteTab(tab)) {
    return false;
  }
  const hash = tab.url.split("#")[1] || "";
  return hash.includes("/patients/") && !SIGN_IN_ROUTES.some((route) => hash.includes(route));
}

// A tab of the site on one of its pages before sign-in.
function isSignInTab(tab) {
  return isSiteTab(tab) && SIGN_IN_ROUTES.some((route) => tab.url.includes(route));
}

// Which of the browser's tabs to bring to the front when the user asks for the
// site: one that is past sign-in if there is one, so its session is used, or
// else one that is on a sign-in page. A tab of the site on any other page,
// such as its "page not found", is of no use as it is.
function siteTabToShow(tabs) {
  const siteTabs = (tabs || []).filter(isSiteTab);
  return siteTabs.find(isAppTab) || siteTabs.find(isSignInTab) || null;
}

// Takes the user to the site: to a tab of it that is already open, or to its
// sign-in page. That page opens in the tab the window belongs to when the tab
// is on the site but on a page of no use, and in a new tab otherwise.
async function openSite() {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({ url: `${SITE_URL}*` });
  } catch {
    // Without the list of tabs a new one is opened.
  }

  const tab = siteTabToShow(tabs);
  if (!tab) {
    if (isSiteTab(currentTab)) {
      await chrome.tabs.update(currentTab.id, { url: SIGN_IN_URL });
    } else {
      await chrome.tabs.create({ url: SIGN_IN_URL });
    }
  } else {
    await chrome.tabs.update(tab.id, { active: true });
    // Firefox for Android has no windows to bring forward.
    if (tab.windowId !== undefined) {
      await chrome.windows?.update(tab.windowId, { focused: true });
    }
  }
  // On a phone the toolbar window covers the page and does not go away when
  // the tab under it changes, so it is closed to show the site.
  window.close();
}

function isRunning() {
  return ACTIVE_STATUSES.has(currentState.status);
}

function showBanner(element, text, variant) {
  element.hidden = !text;
  element.textContent = text || "";
  if (variant) {
    element.className = `banner banner--${variant}`;
  }
}

function distanceKm(from, to) {
  const toRadians = (value) => (value * Math.PI) / 180;
  const deltaLat = toRadians(to.latitude - from.latitude);
  const deltaLng = toRadians(to.longitude - from.longitude);
  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(toRadians(from.latitude)) *
      Math.cos(toRadians(to.latitude)) *
      Math.sin(deltaLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function rowDistanceKm(row) {
  if (!distanceFrom || !Array.isArray(row.points)) {
    return null;
  }

  let best = null;
  for (const point of row.points) {
    if (!Number.isFinite(point?.latitude) || !Number.isFinite(point?.longitude)) {
      continue;
    }
    const candidate = distanceKm(distanceFrom, point);
    if (best === null || candidate < best) {
      best = candidate;
    }
  }
  return best;
}

function formatDistanceKm(value) {
  if (value === null || value === undefined) {
    return "-";
  }
  return value < 1 ? `${Math.round(value * 1000)} μ` : `${value.toFixed(1)} χλμ`;
}

// ---------- Form ----------

// Ignores case, accents and extra spaces, so "παθολόγος" finds "ΠΑΘΟΛΟΓΟΣ".
function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

// A text field with a list of suggestions: the user types part of a name and
// the browser narrows the list.
function fillCombo(input, list, items, selectedId) {
  list.innerHTML = "";
  for (const item of items) {
    const option = document.createElement("option");
    option.value = item.name;
    list.appendChild(option);
  }

  const selected = items.find((item) => item.id === selectedId);
  input.value = selected ? selected.name : "";
}

// The item the field means: the one with that exact name, or the only one that
// contains what was typed.
function comboItem(input, items) {
  const typed = normalizeText(input.value);
  if (!typed) {
    return null;
  }

  const exact = items.find((item) => normalizeText(item.name) === typed);
  if (exact) {
    return exact;
  }

  const partial = items.filter((item) => normalizeText(item.name).includes(typed));
  return partial.length === 1 ? partial[0] : null;
}

function renderForeaChips() {
  if (!lookups.foreis.length) {
    elements.foreaSummary.innerHTML = '<span class="hint">Οι φορείς φορτώνονται από το site.</span>';
    return;
  }

  setMarkup(
    elements.foreaSummary,
    lookups.foreis
      .map((forea) => {
        const isSelected = selectedForeaIds.has(forea.id);
        return `<button type="button" class="chip ${isSelected ? "chip--active" : ""}" data-forea-id="${escapeHtml(
          String(forea.id)
        )}" aria-pressed="${isSelected}">${escapeHtml(forea.name)}</button>`;
      })
      .join("")
  );
}

function setSelectedForeaIds(candidateIds) {
  const availableIds = new Set(lookups.foreis.map((forea) => forea.id));
  const ids = Array.isArray(candidateIds)
    ? candidateIds.map(Number).filter((id) => availableIds.has(id))
    : [];
  selectedForeaIds = new Set(ids.length ? ids : availableIds);
}

function applyRangePreset(preset) {
  const range = rangeForPreset(preset);
  rangePreset = range ? preset : "custom";

  if (range) {
    elements.startDate.value = formatDateInput(range[0]);
    elements.endDate.value = formatDateInput(range[1]);
    clearFieldError("startDate");
    clearFieldError("endDate");
  }
  syncDatePickers();

  // The two date fields are needed only for a range the list does not have.
  elements.rangeSelect.value = rangePreset;
  elements.customRange.hidden = rangePreset !== "custom";
}

function fillForm(config) {
  const merged = { ...DEFAULT_CONFIG, ...config };

  fillCombo(elements.specialityInput, elements.specialityList, lookups.specialities, merged.specialityId);
  fillCombo(elements.prefectureInput, elements.prefectureList, lookups.prefectures, merged.prefectureId);
  setSelectedForeaIds(merged.foreaIds);
  renderForeaChips();

  // A saved preset is recalculated from today. Saved custom dates are kept
  // only while they are still in the future.
  const customStillValid =
    merged.rangePreset === "custom" && new Date(merged.endDate).getTime() > Date.now();
  if (customStillValid) {
    elements.startDate.value = formatDateInput(new Date(merged.startDate));
    elements.endDate.value = formatDateInput(new Date(merged.endDate));
    applyRangePreset("custom");
  } else {
    applyRangePreset(rangeForPreset(merged.rangePreset) ? merged.rangePreset : DEFAULT_CONFIG.rangePreset);
  }

  elements.isCovid.checked = Boolean(merged.isCovid);
  elements.isAfternoon.checked = Boolean(merged.isAfternoon);
}

// Keeps the hidden calendars and the hint under the fields in step with what
// the two date fields say.
function syncDatePickers() {
  const today = startOfDay(new Date());
  const start = parseDateText(elements.startDate.value);
  const end = parseDateText(elements.endDate.value);

  elements.startDatePicker.min = toIsoDay(today);
  elements.endDatePicker.min = toIsoDay(start && start > today ? start : today);
  elements.startDatePicker.value = start ? toIsoDay(start) : "";
  elements.endDatePicker.value = end ? toIsoDay(end) : "";

  const lastBookable = addDays(today, SITE_MAX_DAYS_AHEAD);
  elements.rangeHint.textContent =
    end && end > lastBookable
      ? `Το site κλείνει ραντεβού ως τις ${formatDateInput(lastBookable)}. Πιο μακρινά ραντεβού θα φαίνονται στα αποτελέσματα, αλλά δεν θα ανοίγουν εκεί.`
      : "";
}

function readForm() {
  const foreas = lookups.foreis.filter((forea) => selectedForeaIds.has(forea.id));
  const start = parseDateText(elements.startDate.value);
  const end = parseDateText(elements.endDate.value);
  const speciality = comboItem(elements.specialityInput, lookups.specialities);
  const prefecture = comboItem(elements.prefectureInput, lookups.prefectures);

  return {
    specialityId: speciality?.id ?? null,
    specialityName: speciality?.name || "",
    prefectureId: prefecture?.id ?? null,
    prefectureName: prefecture?.name || "",
    foreaIds: foreas.map((forea) => forea.id),
    foreas: foreas.map((forea) => ({ id: forea.id, name: forea.name })),
    rangePreset,
    // The search covers whole days. A range that starts today starts now.
    startDate: start
      ? toInputDateTime(new Date(Math.max(startOfDay(start).getTime(), Date.now())))
      : "",
    endDate: end ? toInputDateTime(endOfDay(end)) : "",
    isCovid: elements.isCovid.checked,
    isAfternoon: elements.isAfternoon.checked
  };
}

// Each problem belongs to one field, so it can be shown next to it.
function validateForm(config) {
  const errors = {};

  if (!config.specialityId) {
    errors.speciality = elements.specialityInput.value.trim()
      ? "Δεν υπάρχει τέτοια ειδικότητα. Διάλεξε μία από τη λίστα."
      : "Επίλεξε ειδικότητα.";
  }
  if (!config.prefectureId) {
    errors.prefecture = elements.prefectureInput.value.trim()
      ? "Δεν υπάρχει τέτοιος νομός. Διάλεξε έναν από τη λίστα."
      : "Επίλεξε νομό.";
  }
  if (!config.foreaIds.length) {
    errors.forea = "Επίλεξε τουλάχιστον έναν φορέα.";
  }

  const today = startOfDay(new Date());
  const start = parseDateText(elements.startDate.value);
  const end = parseDateText(elements.endDate.value);
  const badFormat = "Γράψε την ημερομηνία ως ηη/μμ/εεεε, π.χ. 30/12/2026.";

  if (!elements.startDate.value.trim()) {
    errors.startDate = "Γράψε την ημερομηνία «Από».";
  } else if (!start) {
    errors.startDate = badFormat;
  } else if (start < today) {
    errors.startDate = "Η «Από» δεν μπορεί να είναι πριν από σήμερα.";
  }

  if (!elements.endDate.value.trim()) {
    errors.endDate = "Γράψε την ημερομηνία «Έως».";
  } else if (!end) {
    errors.endDate = badFormat;
  } else if (end < today) {
    errors.endDate = "Η «Έως» δεν μπορεί να είναι πριν από σήμερα.";
  } else if (start && end < start) {
    errors.endDate = "Η «Έως» πρέπει να είναι ίδια με την «Από» ή μετά από αυτήν.";
  }

  return errors;
}

// Field name -> the control that gets the red outline and its message.
function fieldParts(name) {
  return {
    speciality: [elements.specialityInput, elements.specialityError],
    prefecture: [elements.prefectureInput, elements.prefectureError],
    forea: [elements.foreaSummary, elements.foreaError],
    startDate: [elements.startDate, elements.startDateError],
    endDate: [elements.endDate, elements.endDateError]
  }[name];
}

function setFieldError(name, message) {
  const [control, error] = fieldParts(name);
  error.textContent = message || "";
  if (message) {
    control.setAttribute("aria-invalid", "true");
  } else {
    control.removeAttribute("aria-invalid");
  }
}

function clearFieldError(name) {
  setFieldError(name, "");
}

// Shows every problem and moves the keyboard to the first field that has one.
function showFieldErrors(errors) {
  let firstInvalid = null;
  for (const name of ["speciality", "prefecture", "forea", "startDate", "endDate"]) {
    setFieldError(name, errors[name]);
    if (errors[name] && !firstInvalid) {
      firstInvalid = name;
    }
  }

  if (firstInvalid === "forea") {
    elements.foreaSummary.querySelector("button")?.focus();
  } else if (firstInvalid) {
    fieldParts(firstInvalid)[0].focus();
  }
  return !firstInvalid;
}

// ---------- Results ----------

function timeGroupsOf(state) {
  if (Array.isArray(state.summary?.timeGroups)) {
    return state.summary.timeGroups;
  }

  const groups = new Set();
  for (const row of state.results || []) {
    for (const groupName of row.groupNames || []) {
      groups.add(groupName);
    }
  }
  return Array.from(groups).sort((left, right) => left.localeCompare(right, "el"));
}

function renderGroupFilter() {
  const groups = timeGroupsOf(currentState);
  const key = groups.join("\u0000");
  if (key === renderedGroupsKey) {
    return;
  }
  renderedGroupsKey = key;

  const selected = elements.groupNameSelect.value;
  elements.groupNameSelect.innerHTML = "";
  for (const [value, label] of [["", "Όλες"], ...groups.map((group) => [group, group])]) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    elements.groupNameSelect.appendChild(option);
  }
  elements.groupNameSelect.disabled = !groups.length;
  elements.groupNameSelect.value = groups.includes(selected) ? selected : "";
}

function byCityName(left, right) {
  return left.cityName.localeCompare(right.cityName, "el");
}

// Sorts by a value that may be missing; rows without it go last.
function byOptional(pick) {
  return (left, right) => {
    const a = pick(left);
    const b = pick(right);
    if (a === null && b === null) {
      return byCityName(left, right);
    }
    if (a === null) {
      return 1;
    }
    if (b === null) {
      return -1;
    }
    return a < b ? -1 : a > b ? 1 : byCityName(left, right);
  };
}

function visibleRows() {
  const groupName = elements.groupNameSelect.value;
  const rows = (currentState.results || [])
    .filter((row) => !groupName || (row.groupNames || []).includes(groupName))
    .map((row) => ({ ...row, distanceKm: rowDistanceKm(row) }));

  const sortBy = elements.sortSelect.value;
  if (sortBy === "date") {
    rows.sort(byOptional((row) => row.firstAvailable || null));
  } else if ((sortBy === "distance" || sortBy === "zip") && distanceFrom) {
    rows.sort(byOptional((row) => row.distanceKm));
  } else {
    rows.sort(byCityName);
  }
  return rows;
}

function emptyResultsText() {
  if ((currentState.results || []).length) {
    return "Καμία πόλη δεν ταιριάζει με την επιλεγμένη ζώνη ωρών.";
  }
  if (isRunning()) {
    return "Η σάρωση τρέχει. Οι πόλεις εμφανίζονται εδώ μόλις βρεθούν.";
  }
  if (currentState.status === "done") {
    return "Δεν βρέθηκαν πόλεις με ελεύθερα ραντεβού.";
  }
  return "Δεν έχει γίνει σάρωση ακόμα.";
}

const COPY_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3.5v-1a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h1"/></svg>';

// The date is a button: one click copies it as dd/mm/yyyy.
function dateCell(value) {
  if (!value) {
    return "-";
  }

  const day = formatDay(value);
  return `<button type="button" class="copy-date" data-copy="${escapeHtml(day)}" title="Αντιγραφή ημερομηνίας" aria-label="Αντιγραφή ημερομηνίας ${escapeHtml(
    day
  )}">${escapeHtml(formatDay(value, true))}${COPY_ICON}</button>`;
}

// An arrow at the end of a button says that it goes on to the site.
const OPEN_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg>';

// A result can be opened in the site's own search when the scan kept its
// providers, no scan is running and the window belongs to a tab of the site.
function canOpenBooking(row) {
  return (
    Array.isArray(row.providers) && row.providers.length > 0 && !isRunning() && isAppTab(currentTab)
  );
}

// The providers of a city to show: all of them, or with a time range chosen
// only those that have it. Each keeps its place in the row, which is how a
// button names its provider.
function providersWithZone(row, zone) {
  return (row.providers || [])
    .map((provider, index) => ({ provider, index }))
    .filter(({ provider }) => !zone || (provider.groupNames || []).includes(zone));
}

// One button for each time range of a provider. It says what it does, so the
// list needs no instructions.
function zoneButtons(row, zones, providerIndex) {
  return `<div class="zone-list">${zones
    .map(
      (zone) =>
        `<button type="button" class="book-button" data-city-id="${escapeHtml(
          String(row.cityId)
        )}" data-zone="${escapeHtml(zone)}" data-provider-index="${providerIndex}" title="Ανοίγει το «Νέο Ραντεβού» του site σε αυτόν τον πάροχο">Κλείσε ραντεβού · ${escapeHtml(
          zone
        )}${OPEN_ICON}</button>`
    )
    .join("")}</div>`;
}

// One provider: its name, provider type, first date and a button for each time
// range. The map also says which city it is in, which a city card already shows.
function providerCard(row, provider, index, withCity) {
  const chosenZone = elements.groupNameSelect.value;
  const zones = (provider.groupNames || []).filter((zone) => !chosenZone || zone === chosenZone);
  const details = [withCity ? (row.cityName || "").trim() : "", provider.foreaName || ""]
    .filter(Boolean)
    .map(escapeHtml);
  details.push(`πρώτο ραντεβού ${dateCell(provider.firstAvailable)}`);

  return `<li class="provider">
    <div class="provider-main">
      <strong>${escapeHtml(provider.name || "")}</strong>
      <span class="hint">${details.join(" · ")}</span>
    </div>
    ${
      canOpenBooking(row)
        ? zoneButtons(row, zones, index)
        : `<span class="zone-text">${escapeHtml(zones.join(", "))}</span>`
    }
  </li>`;
}

// One city. It shows the provider with the earliest appointment, and a button
// brings out the rest, so the quickest way to book is in sight with the name
// of the provider on it.
function cityCard(row) {
  const cityId = String(row.cityId);
  const shown = providersWithZone(row, elements.groupNameSelect.value);
  const meta = [];
  if (shown.length) {
    meta.push(plural(shown.length, "πάροχος", "πάροχοι"));
  }
  if (distanceFrom && row.distanceKm !== null && row.distanceKm !== undefined) {
    meta.push(formatDistanceKm(row.distanceKm));
  }

  let body = "";
  if (shown.length) {
    const isOpen = expandedCities.has(cityId);
    const others = shown.length - 1;
    const cards = (isOpen ? shown : shown.slice(0, 1))
      .map(({ provider, index }) => providerCard(row, provider, index, false))
      .join("");
    const more = others
      ? `<button type="button" class="city-more" data-toggle-city="${escapeHtml(
          cityId
        )}" aria-expanded="${isOpen}">${
          isOpen ? "Μόνο ο νωρίτερος" : `+${plural(others, "ακόμη πάροχος", "ακόμη πάροχοι")}`
        }</button>`
      : "";
    body = `<ul class="providers">${cards}</ul>${more}`;
  } else {
    // A result of an older version has no providers, only the city's totals.
    const details = [
      `πρώτο ραντεβού ${dateCell(row.firstAvailable)}`,
      escapeHtml((row.groupNames || []).join(", ")),
      escapeHtml((row.foreas || []).map((forea) => forea.foreaName).join(", "))
    ].filter(Boolean);
    body = `<span class="hint">${details.join(" · ")}</span>`;
  }

  return `<li class="city">
    <div class="city-head">
      <strong>${escapeHtml(row.cityName || "")}</strong>
      <span class="hint">${escapeHtml(meta.join(" · "))}</span>
    </div>
    ${body}
  </li>`;
}

// ---------- Map ----------

// Providers at the same spot, such as two clinics in one building, share a pin.
function placesOf(rows) {
  const places = new Map();
  let withoutPosition = 0;

  for (const row of rows) {
    providersWithZone(row, elements.groupNameSelect.value).forEach(({ provider, index }) => {
      const latitude = Number(provider.coordinate?.latitude);
      const longitude = Number(provider.coordinate?.longitude);
      if (!provider.coordinate || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        withoutPosition += 1;
        return;
      }

      const id = `${latitude.toFixed(5)},${longitude.toFixed(5)}`;
      if (!places.has(id)) {
        places.set(id, { id, latitude, longitude, entries: [] });
      }
      places.get(id).entries.push({ row, provider, index });
    });
  }

  return { places, withoutPosition };
}

// What the window of a pin shows: the providers at that spot, each with its
// buttons for booking. Null when the pin is not on the map any more.
function placePopupNodes(id) {
  const place = mapPlaces.get(id);
  return place
    ? markupToNodes(
        `<ul class="providers">${place.entries
          .map(({ row, provider, index }) => providerCard(row, provider, index, true))
          .join("")}</ul>`
      )
    : null;
}

// Draws the map when it is the view on screen. The map asks Geoapify for its
// pictures, so nothing is requested until the user opens it.
function renderMap() {
  // A hidden map has no size to draw into; it is drawn when it is shown.
  if (resultsView !== "map" || !elements.mapCanvas.clientWidth) {
    return;
  }

  if (!mapView) {
    mapView = fdMapView.create(elements.mapCanvas, {
      onSelect: (id) => {
        selectedPlaceId = id;
      },
      renderPopup: placePopupNodes
    });
  }

  const { places, withoutPosition } = placesOf(visibleRows());
  mapPlaces = places;
  if (!places.has(selectedPlaceId)) {
    selectedPlaceId = null;
  }

  const pins = Array.from(places.values()).map((place) => ({
    id: place.id,
    latitude: place.latitude,
    longitude: place.longitude,
    label: place.entries.length > 1 ? String(place.entries.length) : "",
    title: place.entries.map((entry) => entry.provider.name).join(", ")
  }));
  if (distanceFrom && pins.length) {
    pins.push({
      id: "origin",
      kind: "origin",
      latitude: distanceFrom.latitude,
      longitude: distanceFrom.longitude,
      title: "Από εδώ μετριέται η απόσταση"
    });
  }

  mapView.setPins(pins);
  mapView.select(selectedPlaceId);

  // The view moves only when the pins change, so it stays where the user put it.
  const key = pins.map((pin) => pin.id).join("|");
  if (key !== mapPinsKey) {
    mapPinsKey = key;
    mapView.fit();
  }

  const hasProviders = (currentState.results || []).some((row) => (row.providers || []).length);
  let note = "";
  if (!places.size) {
    note = !(currentState.results || []).length
      ? "Ο χάρτης γεμίζει μετά από μια σάρωση."
      : hasProviders
        ? "Το site δεν έδωσε θέση για κανέναν από αυτούς τους παρόχους, οπότε δεν μπαίνουν στον χάρτη. Δες τους στη λίστα."
        : "Αυτά τα αποτελέσματα είναι από παλιότερη έκδοση. Κάνε νέα σάρωση για να μπουν στον χάρτη.";
  } else {
    note = `Πάτησε μια πινέζα για να δεις τους παρόχους της και να κλείσεις ραντεβού. ${plural(
      places.size,
      "σημείο",
      "σημεία"
    )} στον χάρτη.`;
    if (withoutPosition) {
      note += ` ${plural(
        withoutPosition,
        "πάροχος δεν έχει θέση και φαίνεται",
        "πάροχοι δεν έχουν θέση και φαίνονται"
      )} μόνο στη λίστα.`;
    }
    if (!fdMapView.hasTiles) {
      note += " Ο χάρτης δείχνει προς το παρόν μόνο τις θέσεις, χωρίς δρόμους.";
    }
  }
  elements.mapNote.textContent = note;
}

function selectResultsView(view) {
  resultsView = view;
  for (const [button, name] of [
    [elements.listViewButton, "list"],
    [elements.mapViewButton, "map"]
  ]) {
    button.classList.toggle("is-active", name === view);
    button.setAttribute("aria-pressed", String(name === view));
  }
  elements.listPanel.hidden = view !== "list";
  elements.mapPanel.hidden = view !== "map";
  syncWindowWidth();
  renderMap();
}

// A form and a list read best in a narrow window, while a map wants room. So
// the window on the page grows while the map is on screen, and only then.
let windowIsWide = false;
function syncWindowWidth() {
  const wide = isEmbedded && activeTab === "results" && resultsView === "map";
  if (wide === windowIsWide || !currentTab?.id) {
    return;
  }
  windowIsWide = wide;
  chrome.tabs.sendMessage(currentTab.id, { type: "FD_SET_WIDE", wide }).catch(() => {});
}

async function openBooking(button) {
  const row = (currentState.results || []).find(
    (candidate) => String(candidate.cityId) === button.dataset.cityId
  );
  const zone = button.dataset.zone;
  const provider = (row?.providers || [])[Number(button.dataset.providerIndex)];
  if (!provider) {
    showToast("Δεν βρέθηκε πάροχος για αυτή τη ζώνη ωρών.");
    return;
  }

  const firstDay = new Date(provider.firstAvailable).getTime();
  if (firstDay > Date.now() + SITE_MAX_DAYS_AHEAD * DAY_MS) {
    showToast(
      `Το site ανοίγει ραντεβού ως ${SITE_MAX_DAYS_AHEAD} ημέρες μπροστά. Εδώ το πρώτο είναι στις ${formatDay(
        provider.firstAvailable
      )}.`
    );
    return;
  }

  const config = currentState.config || {};
  const nameOf = (items, id) => items.find((item) => item.id === id)?.name || "";
  const target = {
    foreaName: provider.foreaName,
    specialityName: config.specialityName || nameOf(lookups.specialities, config.specialityId),
    prefectureName: config.prefectureName || nameOf(lookups.prefectures, config.prefectureId),
    // The row for providers without a city has no city to search for.
    cityName: row.cityId === -1 ? "" : row.cityName,
    isAfternoon: Boolean(config.isAfternoon),
    isCovid: Boolean(config.isCovid),
    providerName: provider.name,
    zone
  };

  let response = null;
  try {
    response = await chrome.tabs.sendMessage(currentTab.id, { type: "FD_OPEN_BOOKING", target });
  } catch {
    response = null;
  }

  if (!response?.ok) {
    showToast("Η σελίδα δεν απαντά. Ανανέωσέ τη και δοκίμασε ξανά.");
    return;
  }

  // The embedded window is closed by the page. The results stay saved.
  if (!isEmbedded) {
    window.close();
  }
}

function showToast(text) {
  elements.toast.textContent = text;
  elements.toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    elements.toast.hidden = true;
  }, 2000);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // The embedded window may not be allowed to use the clipboard API, so
    // fall back to copying a selection.
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    field.remove();
    return copied;
  }
}

async function handleResultsClick(event) {
  const toggle = event.target.closest("[data-toggle-city]");
  if (toggle) {
    const cityId = toggle.dataset.toggleCity;
    if (!expandedCities.delete(cityId)) {
      expandedCities.add(cityId);
    }
    renderResults(true);
    // The list was redrawn, so put the keyboard back on the same button.
    elements.resultsBody.querySelector(`[data-toggle-city="${CSS.escape(cityId)}"]`)?.focus();
    return;
  }

  const zoneButton = event.target.closest("[data-zone]");
  if (zoneButton) {
    openBooking(zoneButton);
    return;
  }

  const button = event.target.closest("[data-copy]");
  if (!button) {
    return;
  }

  const day = button.dataset.copy;
  const copied = await copyText(day);
  showToast(copied ? `Αντιγράφηκε: ${day}` : "Η αντιγραφή δεν ήταν δυνατή.");
}

function renderResults(force = false) {
  const results = currentState.results || [];
  const key = [
    currentState.requestId,
    currentState.status,
    results.length,
    results.reduce((total, row) => total + (row.providerMatches || 0), 0),
    elements.groupNameSelect.value,
    elements.sortSelect.value,
    distanceFrom ? `${distanceFrom.latitude},${distanceFrom.longitude}` : "",
    Array.from(expandedCities).join(",")
  ].join("|");

  if (!force && key === renderedResultsKey) {
    return;
  }
  renderedResultsKey = key;

  const rows = visibleRows();
  renderMap();
  elements.resultsCount.textContent = results.length ? `(${rows.length})` : "";
  elements.tabCount.textContent = String(results.length);
  elements.tabCount.hidden = !results.length;
  // A list exported in the middle of a scan would look complete without being so.
  elements.exportButton.disabled = !rows.length || isRunning();

  if (!rows.length) {
    setMarkup(elements.resultsBody, `<li class="empty">${escapeHtml(emptyResultsText())}</li>`);
    return;
  }

  setMarkup(elements.resultsBody, rows.map(cityCard).join(""));
}

// ---------- Tabs ----------

function selectTab(name, moveFocus = false) {
  activeTab = name;
  for (const tab of [elements.tabSearch, elements.tabResults]) {
    const isActive = tab.dataset.tab === name;
    tab.classList.toggle("is-active", isActive);
    tab.setAttribute("aria-selected", String(isActive));
    tab.tabIndex = isActive ? 0 : -1;
    if (isActive && moveFocus) {
      tab.focus();
    }
  }
  for (const panel of document.querySelectorAll("[data-panel]")) {
    panel.hidden = panel.dataset.panel !== name;
  }
  syncWindowWidth();
  if (name === "results") {
    renderMap();
  }
}

// ---------- Status ----------

function failureWarning(summary) {
  const { searches = 0, providers = 0, cities = [], reasons = {} } = summary?.failures || {};
  if (!searches && !providers) {
    return "";
  }

  const counts = [];
  if (searches) {
    counts.push(`αναζητήσεις φορέων: ${searches}`);
  }
  if (providers) {
    counts.push(`έλεγχοι παρόχων: ${providers}`);
  }

  const reasonText = Object.entries(reasons)
    .map(([reason, count]) => `${reason} ×${count}`)
    .join(", ");
  const cityText =
    cities.slice(0, 10).join(", ") + (cities.length > 10 ? ` και ${cities.length - 10} ακόμα` : "");

  return `Τα αποτελέσματα ίσως είναι ελλιπή. Απέτυχαν ${counts.join(", ")} (${reasonText}). Πόλεις που επηρεάστηκαν: ${cityText}. Δοκίμασε ξανά σε λίγα λεπτά.`;
}

function doneMessage(state) {
  const { summary, config, startedAt, finishedAt } = state;
  const duration = formatDuration(startedAt, finishedAt);
  // The duration text already ends with a full stop ("δευτ.").
  const suffix = duration ? ` Διάρκεια: ${duration}` : "";

  if (!summary) {
    return `Η σάρωση ολοκληρώθηκε.${suffix}`;
  }

  if (summary.citiesWithResults > 0) {
    return `Βρέθηκαν ραντεβού σε ${summary.citiesWithResults} από ${plural(
      summary.totalCities,
      "πόλη",
      "πόλεις"
    )}, σε ${plural(summary.providerMatches, "πάροχο", "παρόχους")}.${suffix}`;
  }

  let text = `Δεν βρέθηκαν ελεύθερα ραντεβού σε καμία από τις ${summary.totalCities} πόλεις`;
  if (config?.startDate && config?.endDate) {
    text += ` από ${formatDay(config.startDate)} έως ${formatDay(config.endDate)}`;
    const days = (new Date(config.endDate) - new Date(config.startDate)) / DAY_MS;
    if (days < 7) {
      text += `. Το διάστημα είναι μικρό (${plural(Math.max(1, Math.round(days)), "ημέρα", "ημέρες")}): δοκίμασε μεγαλύτερο`;
    }
  }
  return `${text}.${suffix}`;
}

// The percentage never goes back and reaches 100 only when the scan is done.
function percentToShow(progress) {
  if (shownPercent.requestId !== currentState.requestId) {
    shownPercent = { requestId: currentState.requestId, value: 0 };
  }
  const percent = Math.min(99, Math.max(0, Math.floor(Number(progress?.percent) || 0)));
  shownPercent.value = Math.max(shownPercent.value, percent);
  return shownPercent.value;
}

function renderProgress() {
  const running = isRunning();
  elements.progressPanel.hidden = !running;
  if (!running) {
    return;
  }

  const progress = currentState.progress;
  const cancelling = currentState.status === "cancelling";
  const percent = percentToShow(progress);
  const hasNumber = Boolean(progress) && percent > 0;

  elements.progressTitle.textContent = cancelling
    ? "Ακύρωση σε εξέλιξη"
    : progress
      ? "Σάρωση σε εξέλιξη"
      : "Η σάρωση ξεκινά";

  elements.progressBar.classList.toggle("is-indeterminate", !hasNumber);
  elements.progressFill.style.width = hasNumber ? `${percent}%` : "";
  elements.progressPercent.textContent = `${percent}%`;
  if (hasNumber) {
    elements.progressBar.setAttribute("aria-valuenow", String(percent));
  } else {
    elements.progressBar.removeAttribute("aria-valuenow");
  }

  elements.progressProviders.textContent = progress?.providersTotal
    ? `${progress.providersChecked ?? 0} από ${progress.providersTotal}`
    : "-";
  elements.progressCities.textContent = String(progress?.citiesWithResults ?? 0);
  elements.progressText.textContent = cancelling
    ? "Οι κλήσεις που εκκρεμούν διακόπτονται."
    : progress?.label
      ? `Τώρα: ${progress.label}`
      : "Αναζήτηση παρόχων στον νομό";
  elements.cancelButton.textContent = cancelling ? "Ακύρωση..." : "Ακύρωση σάρωσης";
}

function renderDuration() {
  elements.durationText.textContent = isRunning()
    ? formatDuration(currentState.startedAt, new Date().toISOString())
    : "";
}

function syncDurationTimer() {
  if (isRunning() && !durationTimer) {
    durationTimer = window.setInterval(renderDuration, 1000);
  } else if (!isRunning() && durationTimer) {
    window.clearInterval(durationTimer);
    durationTimer = null;
  }
  renderDuration();
}

function renderStatus() {
  const { status } = currentState;
  const running = isRunning();
  const cancelHadFocus = document.activeElement === elements.cancelButton;

  const label = STATUS_LABELS[status] || STATUS_LABELS.idle;
  elements.statusPill.className = `pill pill--${STATUS_LABELS[status] ? status : "idle"}`;

  elements.formFields.disabled = running;
  elements.runButton.disabled =
    running || !isAppTab(currentTab) || !lookups.specialities.length;
  elements.cancelButton.disabled = status === "cancelling";
  elements.newScanButton.disabled = running;
  elements.clearButton.disabled = running;

  renderProgress();
  syncDurationTimer();

  // Cancel is the only action during a scan, so the keyboard starts there and
  // goes back to the start button when the scan ends.
  // The percentage is also on the pill, so it shows on the results tab too.
  elements.statusPill.textContent =
    status === "running" && shownPercent.value ? `${label} ${shownPercent.value}%` : label;

  if (running && !wasRunning) {
    // The progress card is on the search tab.
    selectTab("search");
    elements.cancelButton.focus();
  } else if (!running && wasRunning) {
    // A scan that found something ends on its results.
    const hasResults = (currentState.results || []).length > 0;
    if (hasResults && status !== "error") {
      selectTab("results", cancelHadFocus);
    } else if (cancelHadFocus && !elements.runButton.disabled) {
      elements.runButton.focus();
    }
  }
  wasRunning = running;

  if (status === "error") {
    showBanner(
      elements.messageText,
      [currentState.message, currentState.error].filter(Boolean).join(" "),
      "error"
    );
  } else if (status === "done") {
    const found = currentState.summary?.citiesWithResults > 0;
    showBanner(elements.messageText, doneMessage(currentState), found ? "success" : "info");
  } else if (status === "cancelled") {
    showBanner(elements.messageText, currentState.message || "Η σάρωση ακυρώθηκε.", "info");
  } else {
    showBanner(elements.messageText, "");
  }

  showBanner(elements.warningText, status === "done" ? failureWarning(currentState.summary) : "");
}

// What the window shows when no scan can start from the tab it belongs to: none
// of the search form, and the results only if an earlier scan left some. Null
// when a scan can start or is running, and then everything shows.
function blockedView(tab, embedded, running, hasResults) {
  if (embedded || running || isAppTab(tab)) {
    return null;
  }
  return { results: hasResults };
}

// Away from the site, or before sign-in, a form that cannot be sent is only
// noise next to the notice that says what to do. So it is put away.
function renderAvailability() {
  const view = blockedView(
    currentTab,
    isEmbedded,
    isRunning(),
    (currentState.results || []).length > 0
  );
  elements.tabSearch.parentElement.hidden = Boolean(view);
  if (!view) {
    return;
  }
  for (const panel of document.querySelectorAll("[data-panel]")) {
    panel.hidden = !(panel.dataset.panel === "results" && view.results);
  }
  // A new scan starts from the form, which is not there.
  elements.newScanButton.disabled = true;
}

function render() {
  // A scan that just finished may know the postal code the user asked for.
  if (rememberZipPoints() && elements.sortSelect.value === "zip") {
    applyZip();
  }
  renderStatus();
  renderGroupFilter();
  renderResults();
  renderAvailability();
}

function renderNotice(text) {
  elements.notice.hidden = !text;
  elements.noticeText.textContent = text || "";
  // No button where the page in front already is the place to be.
  elements.openSiteButton.hidden =
    isEmbedded || isAppTab(currentTab) || isSignInTab(currentTab);
}

// ---------- Talking to the page ----------

async function sendBridgeRequest(command, payload, timeoutMs = 30000) {
  if (!isSiteTab(currentTab)) {
    return { ok: false, error: "Η ενεργή καρτέλα δεν είναι η σελίδα ραντεβού." };
  }

  try {
    return await chrome.tabs.sendMessage(currentTab.id, {
      type: "FD_BRIDGE_REQUEST",
      command,
      payload,
      timeoutMs
    });
  } catch {
    return { ok: false, error: "Η σελίδα δεν απαντά. Ανανέωσέ τη και δοκίμασε ξανά." };
  }
}

// The lists of specialities, provider types and prefectures rarely change, so
// they are cached instead of being requested every time the popup opens.
async function loadLookups(savedConfig) {
  const stored = (await chrome.storage.local.get(LOOKUPS_KEY))[LOOKUPS_KEY];
  const hasCache = Boolean(stored?.data?.specialities?.length);
  const isFresh = hasCache && Date.now() - stored.savedAt < LOOKUPS_TTL_MS;

  if (hasCache) {
    lookups = stored.data;
    fillForm(savedConfig);
  }

  if (!isSiteTab(currentTab)) {
    renderNotice(
      "Άνοιξε τη σελίδα ραντεβού του finddoctors.gov.gr και συνδέσου, για να ξεκινήσεις σάρωση."
    );
    return;
  }

  if (!isAppTab(currentTab)) {
    // On the site, but not signed in yet: nothing can be searched from here.
    renderNotice(
      "Δεν έχεις συνδεθεί ακόμα στο finddoctors.gov.gr. Συνδέσου πρώτα στη σελίδα, και μετά άνοιξε ξανά το Rantevou Radar για να ξεκινήσεις σάρωση."
    );
    return;
  }

  if (isFresh) {
    return;
  }

  const response = await sendBridgeRequest("bootstrap", null, 30000);
  if (!response?.ok || !response.result?.specialities?.length) {
    if (!hasCache) {
      renderNotice(
        `Δεν φορτώθηκαν οι λίστες από το site (${
          response?.error || "κενή απάντηση"
        }). Βεβαιώσου ότι έχεις συνδεθεί και ανανέωσε τη σελίδα.`
      );
    }
    return;
  }

  // Keep whatever the user picked while the lists were loading.
  const picked = hasCache ? readForm() : savedConfig;
  lookups = response.result;
  await chrome.storage.local.set({ [LOOKUPS_KEY]: { savedAt: Date.now(), data: lookups } });
  fillForm(picked);
}

async function runSweep(event) {
  event.preventDefault();

  const config = readForm();
  elements.formError.textContent = "";
  if (!showFieldErrors(validateForm(config)) || !isAppTab(currentTab)) {
    return;
  }

  await chrome.storage.local.set({ [CONFIG_KEY]: config });

  const response = await chrome.runtime.sendMessage({
    type: "FD_START_SCAN",
    tabId: currentTab.id,
    config
  });

  if (!response?.ok && currentState.status !== "error") {
    currentState = {
      ...currentState,
      status: "error",
      message: "Δεν ήταν δυνατή η εκκίνηση της σάρωσης.",
      error: response?.error || ""
    };
    render();
  }
}

async function cancelSweep() {
  elements.cancelButton.disabled = true;
  const response = await chrome.runtime.sendMessage({ type: "FD_CANCEL_SCAN" });
  if (!response?.ok) {
    elements.formError.textContent = response?.error || "Δεν ήταν δυνατή η ακύρωση.";
    renderStatus();
  }
}

// Keeps the postal codes of the finished scan, so later scans and other
// prefectures add to what is known.
function rememberZipPoints() {
  const found = currentState.summary?.zipPoints;
  if (!Array.isArray(found) || !found.length || zipPointsRequestId === currentState.requestId) {
    return false;
  }

  zipPointsRequestId = currentState.requestId;
  for (const [zip, latitude, longitude] of found) {
    zipPoints[zip] = [latitude, longitude];
  }
  chrome.storage.local.set({ [ZIP_POINTS_KEY]: zipPoints });
  return true;
}

function resolveZip(zip) {
  for (let digits = 5; digits >= ZIP_MIN_PREFIX; digits -= 1) {
    const prefix = zip.slice(0, digits);
    const matches = Object.entries(zipPoints).filter(([known]) => known.startsWith(prefix));
    if (matches.length) {
      return {
        latitude: matches.reduce((sum, [, point]) => sum + point[0], 0) / matches.length,
        longitude: matches.reduce((sum, [, point]) => sum + point[1], 0) / matches.length,
        prefix
      };
    }
  }
  return null;
}

// Reads the postal code field and makes it the point distances start from.
function applyZip() {
  const zip = elements.zipInput.value.replace(/\D/g, "");
  distanceFrom = null;

  if (zip.length !== 5) {
    elements.locationStatus.textContent = zip.length
      ? "Γράψε τον ΤΚ με 5 ψηφία."
      : "Γράψε τον ΤΚ από τον οποίο θα μετρηθεί η απόσταση.";
    return;
  }

  chrome.storage.local.set({ [ZIP_KEY]: zip });
  distanceFrom = resolveZip(zip);

  if (!distanceFrom) {
    elements.locationStatus.textContent = `Δεν υπάρχουν ακόμα δεδομένα για την περιοχή του ΤΚ ${zip}. Κάνε μια σάρωση στον νομό του και δοκίμασε ξανά.`;
  } else if (distanceFrom.prefix.length === 5) {
    elements.locationStatus.textContent = `Η απόσταση μετριέται από τον ΤΚ ${zip} ως τον κοντινότερο πάροχο με ραντεβού.`;
  } else {
    elements.locationStatus.textContent = `Κανένας πάροχος δεν έχει τον ΤΚ ${zip}, οπότε η απόσταση είναι κατά προσέγγιση: μετριέται από το κέντρο των γνωστών ΤΚ που αρχίζουν με ${distanceFrom.prefix}.`;
  }
}

async function changeSort() {
  const sortBy = elements.sortSelect.value;
  elements.locationStatus.textContent = "";
  elements.zipField.hidden = sortBy !== "zip";

  if (sortBy === "zip") {
    applyZip();
  } else if (sortBy === "distance" && userLocation) {
    distanceFrom = userLocation;
  }

  if (sortBy === "distance" && !userLocation) {
    elements.sortSelect.disabled = true;
    elements.locationStatus.textContent = "Εντοπισμός τοποθεσίας...";

    const response = await sendBridgeRequest("getCurrentLocation", null, 15000);
    elements.sortSelect.disabled = false;

    if (response?.ok) {
      userLocation = {
        latitude: Number(response.result.latitude),
        longitude: Number(response.result.longitude)
      };
      distanceFrom = userLocation;
      const accuracy = Number(response.result.accuracy);
      elements.locationStatus.textContent = Number.isFinite(accuracy)
        ? `Η απόσταση μετριέται από τη θέση σου (ακρίβεια περίπου ${Math.round(accuracy)} μ) ως τον κοντινότερο πάροχο με ραντεβού.`
        : "";
    } else {
      elements.sortSelect.value = "city";
      elements.locationStatus.textContent =
        response?.error || "Δεν ήταν δυνατός ο εντοπισμός τοποθεσίας.";
    }
  }

  renderResults(true);
}

// Removes what the extension keeps about the user's searches: the results,
// the chosen speciality and prefecture, and the postal code. The lists of
// specialities and the postal codes of providers say nothing about the user
// and stay.
async function clearStoredData() {
  const agreed = window.confirm(
    "Να σβηστούν τα αποτελέσματα, η ειδικότητα, ο νομός και ο ΤΚ που είναι αποθηκευμένα σε αυτόν τον browser;"
  );
  if (!agreed) {
    return;
  }

  const response = await chrome.runtime.sendMessage({ type: "FD_CLEAR_STATE" }).catch(() => null);
  if (!response?.ok) {
    showToast(response?.error || "Ο καθαρισμός δεν έγινε.");
    return;
  }

  await chrome.storage.local.set({ [CONFIG_KEY]: null, [ZIP_KEY]: "" });

  currentState = { status: "idle", results: [] };
  expandedCities.clear();
  distanceFrom = null;
  elements.zipInput.value = "";
  elements.sortSelect.value = "city";
  elements.zipField.hidden = true;
  elements.locationStatus.textContent = "";
  fillForm(null);
  showFieldErrors({});
  selectTab("search");
  render();
  showToast("Τα αποθηκευμένα στοιχεία σβήστηκαν.");
}

function toCsv(rows) {
  const header = [
    "cityName",
    "firstAvailable",
    "distanceKm",
    "cityId",
    "timeRanges",
    "foreas",
    "providerMatches"
  ];
  const lines = rows.map((row) => [
    row.cityName || "",
    row.firstAvailable ? formatDay(row.firstAvailable) : "",
    row.distanceKm === null || row.distanceKm === undefined ? "" : row.distanceKm.toFixed(2),
    row.cityId ?? "",
    (row.groupNames || []).join(" | "),
    (row.foreas || []).map((forea) => forea.foreaName).join(" | "),
    row.providerMatches ?? 0
  ]);

  return [header, ...lines]
    .map((values) => values.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","))
    .join("\r\n");
}

function exportCsv() {
  const rows = visibleRows();
  if (!rows.length) {
    return;
  }

  // The byte order mark makes Excel read the Greek text as UTF-8.
  const blob = new Blob(["\ufeff", toCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `finddoctors-city-groups-${Date.now()}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

// ---------- Start ----------

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "FD_STATE_UPDATE" && message.state) {
    currentState = message.state;
    render();
  } else if (
    message?.type === "FD_PROGRESS_UPDATE" &&
    message.requestId === currentState.requestId
  ) {
    // Progress arrives several times a second, so only the progress area is redrawn.
    currentState = { ...currentState, status: message.status, progress: message.progress };
    renderStatus();
  }
});

for (const tab of [elements.tabSearch, elements.tabResults]) {
  tab.addEventListener("click", () => selectTab(tab.dataset.tab));
  tab.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      selectTab(activeTab === "search" ? "results" : "search", true);
    }
  });
}

elements.searchForm.addEventListener("submit", runSweep);
elements.cancelButton.addEventListener("click", cancelSweep);
elements.exportButton.addEventListener("click", exportCsv);
elements.clearButton.addEventListener("click", clearStoredData);
// Back to the filters, which are as the user left them.
elements.newScanButton.addEventListener("click", () => {
  selectTab("search");
  if (!elements.runButton.disabled) {
    elements.runButton.focus();
  }
});
elements.resultsBody.addEventListener("click", handleResultsClick);
elements.mapCanvas.addEventListener("click", handleResultsClick);
elements.listViewButton.addEventListener("click", () => selectResultsView("list"));
elements.mapViewButton.addEventListener("click", () => selectResultsView("map"));
elements.sortSelect.addEventListener("change", changeSort);
elements.zipInput.addEventListener("input", () => {
  applyZip();
  renderResults(true);
});
elements.groupNameSelect.addEventListener("change", () => renderResults());
elements.openSiteButton.addEventListener("click", openSite);

elements.rangeSelect.addEventListener("change", () => {
  applyRangePreset(elements.rangeSelect.value);
  if (rangePreset === "custom") {
    elements.startDate.focus();
  }
});

for (const name of ["startDate", "endDate"]) {
  const input = elements[name];
  const picker = elements[`${name}Picker`];

  input.addEventListener("input", () => {
    clearFieldError(name);
    applyRangePreset("custom");
  });

  // On leaving the field, a date typed or pasted in another form is rewritten
  // as dd/mm/yyyy.
  input.addEventListener("change", () => {
    const date = parseDateText(input.value);
    if (date) {
      input.value = formatDateInput(date);
    }
    syncDatePickers();
  });

  picker.addEventListener("change", () => {
    const date = parseDateText(picker.value);
    if (date) {
      input.value = formatDateInput(date);
      clearFieldError(name);
      applyRangePreset("custom");
    }
  });
}

for (const [name, input, items] of [
  ["speciality", elements.specialityInput, () => lookups.specialities],
  ["prefecture", elements.prefectureInput, () => lookups.prefectures]
]) {
  input.addEventListener("input", () => clearFieldError(name));

  // The browser narrows the list by what the field holds, so a field that
  // already names an item would offer only that one. On entry the name steps
  // aside into the hint of the field and the whole list shows. Leaving without
  // choosing or typing puts it back.
  const hint = input.placeholder;
  const putBack = () => {
    if (input.dataset.previous !== undefined) {
      if (!input.value) {
        input.value = input.dataset.previous;
      }
      delete input.dataset.previous;
      input.placeholder = hint;
    }
  };
  const stepAside = () => {
    const item = comboItem(input, items());
    if (item && normalizeText(item.name) === normalizeText(input.value)) {
      input.dataset.previous = item.name;
      input.placeholder = item.name;
      input.value = "";
      return true;
    }
    return false;
  };
  input.addEventListener("focus", () => {
    if (!stepAside() && input.value) {
      // Text that names nothing yet is kept, selected for typing over.
      input.select();
    }
  });
  // After a pick the field still has the keyboard, so a click on it or on its
  // arrow is no new entry. It asks for the list again all the same.
  input.addEventListener("pointerdown", () => {
    if (document.activeElement === input) {
      stepAside();
    }
  });
  input.addEventListener("blur", putBack);
  // Enter starts the scan without leaving the field, so the name goes back first.
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      putBack();
    }
  });
  // On leaving the field, what was typed becomes the full name from the list.
  input.addEventListener("change", () => {
    const item = comboItem(input, items());
    if (item) {
      input.value = item.name;
    }
  });
}

elements.foreaSummary.addEventListener("click", (event) => {
  const foreaId = Number(event.target.closest("[data-forea-id]")?.dataset.foreaId);
  if (!Number.isFinite(foreaId)) {
    return;
  }

  if (selectedForeaIds.has(foreaId)) {
    selectedForeaIds.delete(foreaId);
  } else {
    selectedForeaIds.add(foreaId);
  }
  clearFieldError("forea");
  renderForeaChips();
});

async function bootstrap() {
  const [stateResponse, tabs, stored, storedZip, storedZipPoints] = await Promise.all([
    chrome.runtime.sendMessage({ type: "FD_GET_STATE" }).catch(() => null),
    chrome.tabs.query({ active: true, currentWindow: true }),
    chrome.storage.local.get(CONFIG_KEY),
    chrome.storage.local.get(ZIP_KEY),
    chrome.storage.local.get(ZIP_POINTS_KEY)
  ]);

  zipPoints = storedZipPoints[ZIP_POINTS_KEY] || {};
  elements.zipInput.value = storedZip[ZIP_KEY] || "";

  if (stateResponse?.ok && stateResponse.state) {
    currentState = stateResponse.state;
  }
  currentTab = tabs[0] || null;

  fillForm(stored[CONFIG_KEY]);
  // Results from an earlier scan are what the user comes back for.
  if (!isRunning() && (currentState.results || []).length) {
    selectTab("results");
  }
  render();

  await loadLookups(stored[CONFIG_KEY]);
  render();
}

bootstrap();
