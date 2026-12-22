const SITE_URL = "https://www.finddoctors.gov.gr/p-appointment/";
const CONFIG_KEY = "fdCitySweepConfig";
const LOOKUPS_KEY = "fdCitySweepLookups";
const LOOKUPS_TTL_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const ACTIVE_STATUSES = new Set(["starting", "running", "cancelling"]);

const isEmbedded = new URLSearchParams(window.location.search).has("embedded");
document.body.classList.toggle("fd-embedded", isEmbedded);

const DEFAULT_CONFIG = {
  specialityId: null,
  prefectureId: null,
  foreaIds: null,
  rangePreset: "120",
  startDate: "",
  endDate: "",
  delayMs: 0,
  parallelRequests: 4,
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
    "specialitySelect",
    "prefectureSelect",
    "foreaSummary",
    "rangePresets",
    "startDate",
    "endDate",
    "isAfternoon",
    "isCovid",
    "parallelRequests",
    "delayMs",
    "formError",
    "runButton",
    "cancelButton",
    "progressPanel",
    "progressTitle",
    "durationText",
    "progressBar",
    "progressText",
    "messageText",
    "warningText",
    "resultsCount",
    "exportButton",
    "groupNameSelect",
    "sortSelect",
    "locationStatus",
    "resultsTable",
    "resultsBody"
  ].map((id) => [id, document.getElementById(id)])
);

let currentState = { status: "idle", results: [] };
let currentTab = null;
let lookups = { specialities: [], foreis: [], prefectures: [] };
let selectedForeaIds = new Set();
let rangePreset = DEFAULT_CONFIG.rangePreset;
let userLocation = null;
let durationTimer = null;
let renderedResultsKey = "";
let renderedGroupsKey = null;

// ---------- Dates ----------

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function startOfNextWeek(date) {
  const next = new Date(date);
  const daysUntilNextMonday = (8 - next.getDay()) % 7 || 7;
  next.setDate(next.getDate() + daysUntilNextMonday);
  next.setHours(0, 0, 0, 0);
  return next;
}

function endOfDay(date) {
  const end = new Date(date);
  end.setHours(23, 59, 0, 0);
  return end;
}

function rangeForPreset(preset, now = new Date()) {
  switch (preset) {
    case "week":
      return [startOfNextWeek(now), endOfDay(addDays(startOfNextWeek(now), 6))];
    case "twoWeeks":
      return [startOfNextWeek(now), endOfDay(addDays(startOfNextWeek(now), 13))];
    case "30":
      return [now, addDays(now, 30)];
    case "120":
      return [now, addDays(now, 120)];
    default:
      return null;
  }
}

function pad(value) {
  return String(value).padStart(2, "0");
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

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

function isSiteTab(tab) {
  return Boolean(tab?.id && tab.url?.startsWith(SITE_URL));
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
  if (!userLocation || !Array.isArray(row.points)) {
    return null;
  }

  let best = null;
  for (const point of row.points) {
    if (!Number.isFinite(point?.latitude) || !Number.isFinite(point?.longitude)) {
      continue;
    }
    const candidate = distanceKm(userLocation, point);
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

function populateSelect(select, items, selectedValue, placeholder) {
  const selected = selectedValue === undefined || selectedValue === null ? "" : String(selectedValue);
  select.innerHTML = "";

  const placeholderOption = document.createElement("option");
  placeholderOption.value = "";
  placeholderOption.textContent = placeholder;
  select.appendChild(placeholderOption);

  for (const item of items) {
    const option = document.createElement("option");
    option.value = String(item.id);
    option.textContent = item.name;
    select.appendChild(option);
  }

  select.value = items.some((item) => String(item.id) === selected) ? selected : "";
}

function renderForeaChips() {
  if (!lookups.foreis.length) {
    elements.foreaSummary.innerHTML = '<span class="hint">Οι φορείς φορτώνονται από το site.</span>';
    return;
  }

  elements.foreaSummary.innerHTML = lookups.foreis
    .map((forea) => {
      const isSelected = selectedForeaIds.has(forea.id);
      return `<button type="button" class="chip ${isSelected ? "chip--active" : ""}" data-forea-id="${escapeHtml(
        String(forea.id)
      )}" aria-pressed="${isSelected}">${escapeHtml(forea.name)}</button>`;
    })
    .join("");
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
    elements.startDate.value = toInputDateTime(range[0]);
    elements.endDate.value = toInputDateTime(range[1]);
  }

  for (const button of elements.rangePresets.querySelectorAll("[data-range]")) {
    const isActive = button.dataset.range === rangePreset;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  }
}

function fillForm(config) {
  const merged = { ...DEFAULT_CONFIG, ...config };

  populateSelect(elements.specialitySelect, lookups.specialities, merged.specialityId, "Επίλεξε ειδικότητα");
  populateSelect(elements.prefectureSelect, lookups.prefectures, merged.prefectureId, "Επίλεξε νομό");
  setSelectedForeaIds(merged.foreaIds);
  renderForeaChips();

  // A saved preset is recalculated from today. Saved custom dates are kept
  // only while they are still in the future.
  const customStillValid =
    merged.rangePreset === "custom" && new Date(merged.endDate).getTime() > Date.now();
  if (customStillValid) {
    elements.startDate.value = merged.startDate;
    elements.endDate.value = merged.endDate;
    applyRangePreset("custom");
  } else {
    applyRangePreset(rangeForPreset(merged.rangePreset) ? merged.rangePreset : DEFAULT_CONFIG.rangePreset);
  }

  elements.delayMs.value = merged.delayMs;
  elements.parallelRequests.value = merged.parallelRequests;
  elements.isCovid.checked = Boolean(merged.isCovid);
  elements.isAfternoon.checked = Boolean(merged.isAfternoon);
}

function readForm() {
  const foreas = lookups.foreis.filter((forea) => selectedForeaIds.has(forea.id));

  return {
    specialityId: Number(elements.specialitySelect.value) || null,
    prefectureId: Number(elements.prefectureSelect.value) || null,
    foreaIds: foreas.map((forea) => forea.id),
    foreas: foreas.map((forea) => ({ id: forea.id, name: forea.name })),
    rangePreset,
    startDate: elements.startDate.value,
    endDate: elements.endDate.value,
    delayMs: Math.max(0, Number(elements.delayMs.value) || 0),
    parallelRequests: Math.min(6, Math.max(1, Number(elements.parallelRequests.value) || 4)),
    isCovid: elements.isCovid.checked,
    isAfternoon: elements.isAfternoon.checked
  };
}

function validateConfig(config) {
  if (!config.specialityId) {
    return "Επίλεξε ειδικότητα.";
  }
  if (!config.prefectureId) {
    return "Επίλεξε νομό.";
  }
  if (!config.foreaIds.length) {
    return "Επίλεξε τουλάχιστον έναν φορέα ραντεβού.";
  }

  const start = new Date(config.startDate).getTime();
  const end = new Date(config.endDate).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    return "Συμπλήρωσε τις ημερομηνίες «Από» και «Έως».";
  }
  if (end <= start) {
    return "Η ημερομηνία «Έως» πρέπει να είναι μετά την «Από».";
  }
  return "";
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
  } else if (sortBy === "distance" && userLocation) {
    rows.sort(byOptional((row) => row.distanceKm));
  } else {
    rows.sort(byCityName);
  }
  return rows;
}

function emptyResultsText() {
  if ((currentState.results || []).length) {
    return "Καμία πόλη δεν ταιριάζει με την επιλεγμένη ομάδα ωρών.";
  }
  if (isRunning()) {
    return "Η σάρωση τρέχει. Οι πόλεις εμφανίζονται εδώ μόλις βρεθούν.";
  }
  if (currentState.status === "done") {
    return "Δεν βρέθηκαν πόλεις με ελεύθερα ραντεβού.";
  }
  return "Δεν έχει γίνει σάρωση ακόμα.";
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
    userLocation ? `${userLocation.latitude},${userLocation.longitude}` : ""
  ].join("|");

  if (!force && key === renderedResultsKey) {
    return;
  }
  renderedResultsKey = key;

  const rows = visibleRows();
  elements.resultsCount.textContent = results.length ? `(${rows.length})` : "";
  elements.exportButton.disabled = !rows.length;
  elements.resultsTable.classList.toggle("has-distance", Boolean(userLocation));

  if (!rows.length) {
    elements.resultsBody.innerHTML = `<tr><td colspan="6" class="empty">${escapeHtml(
      emptyResultsText()
    )}</td></tr>`;
    return;
  }

  elements.resultsBody.innerHTML = rows
    .map(
      (row) => `
        <tr>
          <td><strong>${escapeHtml(row.cityName || "")}</strong></td>
          <td>${escapeHtml(row.firstAvailable ? formatDay(row.firstAvailable, true) : "-")}</td>
          <td class="col-distance">${escapeHtml(formatDistanceKm(row.distanceKm))}</td>
          <td>${escapeHtml((row.groupNames || []).join(", ") || "-")}</td>
          <td>${escapeHtml((row.foreas || []).map((forea) => forea.foreaName).join(", ") || "-")}</td>
          <td class="col-number">${escapeHtml(String(row.providerMatches ?? 0))}</td>
        </tr>`
    )
    .join("");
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

  return `Τα αποτελέσματα ίσως είναι ελλιπή. Απέτυχαν ${counts.join(", ")} (${reasonText}). Πόλεις που επηρεάστηκαν: ${cityText}. Δοκίμασε ξανά με λιγότερες παράλληλες κλήσεις ή μεγαλύτερη παύση.`;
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

function renderProgress() {
  const running = isRunning();
  elements.progressPanel.hidden = !running;
  if (!running) {
    return;
  }

  const progress = currentState.progress;
  if (!progress) {
    elements.progressBar.removeAttribute("value");
    elements.progressTitle.textContent = "Η σάρωση ξεκινά";
    elements.progressText.textContent = "";
    return;
  }

  elements.progressBar.max = progress.total || 1;
  elements.progressBar.value = progress.current || 0;
  elements.progressTitle.textContent =
    currentState.status === "cancelling"
      ? "Ακύρωση σε εξέλιξη"
      : progress.providersTotal
        ? `Πάροχοι ${progress.providersChecked ?? 0} από ${progress.providersTotal}`
        : "Αναζήτηση παρόχων στον νομό";
  elements.progressText.textContent = [
    `${plural(progress.citiesWithResults ?? 0, "πόλη", "πόλεις")} με ραντεβού`,
    progress.label ? `τελευταίο: ${progress.label}` : ""
  ]
    .filter(Boolean)
    .join(" · ");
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

  elements.statusPill.textContent = STATUS_LABELS[status] || STATUS_LABELS.idle;
  elements.statusPill.className = `pill pill--${STATUS_LABELS[status] ? status : "idle"}`;

  elements.formFields.disabled = running;
  elements.runButton.hidden = running;
  elements.runButton.disabled = !isSiteTab(currentTab) || !lookups.specialities.length;
  elements.cancelButton.hidden = !running;
  elements.cancelButton.disabled = status === "cancelling";

  renderProgress();
  syncDurationTimer();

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

function render() {
  renderStatus();
  renderGroupFilter();
  renderResults();
}

function renderNotice(text) {
  elements.notice.hidden = !text;
  elements.noticeText.textContent = text || "";
  elements.openSiteButton.hidden = isEmbedded || isSiteTab(currentTab);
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
  const problem = validateConfig(config);
  elements.formError.textContent = problem;
  if (problem || !isSiteTab(currentTab)) {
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

async function changeSort() {
  elements.locationStatus.textContent = "";

  if (elements.sortSelect.value === "distance" && !userLocation) {
    elements.sortSelect.disabled = true;
    elements.locationStatus.textContent = "Εντοπισμός τοποθεσίας...";

    const response = await sendBridgeRequest("getCurrentLocation", null, 15000);
    elements.sortSelect.disabled = false;

    if (response?.ok) {
      userLocation = {
        latitude: Number(response.result.latitude),
        longitude: Number(response.result.longitude)
      };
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

function toCsv(rows) {
  const header = [
    "cityName",
    "firstAvailable",
    "distanceKm",
    "cityId",
    "groupNames",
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

elements.searchForm.addEventListener("submit", runSweep);
elements.cancelButton.addEventListener("click", cancelSweep);
elements.exportButton.addEventListener("click", exportCsv);
elements.sortSelect.addEventListener("change", changeSort);
elements.groupNameSelect.addEventListener("change", () => renderResults());
elements.openSiteButton.addEventListener("click", () => chrome.tabs.create({ url: SITE_URL }));

elements.rangePresets.addEventListener("click", (event) => {
  const button = event.target.closest("[data-range]");
  if (button) {
    applyRangePreset(button.dataset.range);
  }
});

for (const input of [elements.startDate, elements.endDate]) {
  input.addEventListener("input", () => applyRangePreset("custom"));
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
  renderForeaChips();
});

async function bootstrap() {
  const [stateResponse, tabs, stored] = await Promise.all([
    chrome.runtime.sendMessage({ type: "FD_GET_STATE" }).catch(() => null),
    chrome.tabs.query({ active: true, currentWindow: true }),
    chrome.storage.local.get(CONFIG_KEY)
  ]);

  if (stateResponse?.ok && stateResponse.state) {
    currentState = stateResponse.state;
  }
  currentTab = tabs[0] || null;

  fillForm(stored[CONFIG_KEY]);
  render();

  await loadLookups(stored[CONFIG_KEY]);
  render();
}

bootstrap();
