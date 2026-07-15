const isEmbedded = new URLSearchParams(window.location.search).has("embedded");
document.body.classList.toggle("fd-embedded", isEmbedded);

const DEFAULT_CONFIG = {
  specialityId: 13,
  prefectureId: 5,
  startDate: toInputDateTime(new Date()),
  endDate: toInputDateTime(addDays(new Date(), 120)),
  delayMs: 0,
  parallelRequests: 4,
  isCovid: false,
  isAfternoon: false,
  selectedGroupName: ""
};

const elements = {
  specialitySelect: document.getElementById("specialitySelect"),
  prefectureSelect: document.getElementById("prefectureSelect"),
  startDate: document.getElementById("startDate"),
  endDate: document.getElementById("endDate"),
  nextWeekOnlyButton: document.getElementById("nextWeekOnlyButton"),
  nextTwoWeeksButton: document.getElementById("nextTwoWeeksButton"),
  delayMs: document.getElementById("delayMs"),
  parallelRequests: document.getElementById("parallelRequests"),
  isCovid: document.getElementById("isCovid"),
  isAfternoon: document.getElementById("isAfternoon"),
  groupNameSelect: document.getElementById("groupNameSelect"),
  foreaSummary: document.getElementById("foreaSummary"),
  foreaHint: document.getElementById("foreaHint"),
  locationSortButton: document.getElementById("locationSortButton"),
  locationStatus: document.getElementById("locationStatus"),
  runButton: document.getElementById("runButton"),
  cancelButton: document.getElementById("cancelButton"),
  exportButton: document.getElementById("exportButton"),
  statusText: document.getElementById("statusText"),
  progressText: document.getElementById("progressText"),
  summaryText: document.getElementById("summaryText"),
  durationText: document.getElementById("durationText"),
  messageText: document.getElementById("messageText"),
  resultsBody: document.getElementById("resultsBody"),
  resultsCount: document.getElementById("resultsCount")
};

let currentState = null;
let currentTab = null;
let lookups = {
  specialities: [],
  foreis: [],
  prefectures: []
};
let selectedForeaIds = new Set();
let locationSortState = {
  enabled: false,
  loading: false,
  coords: null,
  accuracy: null
};

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function startOfNextWeek(date) {
  const next = new Date(date);
  const day = next.getDay();
  const daysUntilNextMonday = ((8 - day) % 7) || 7;
  next.setDate(next.getDate() + daysUntilNextMonday);
  next.setHours(0, 0, 0, 0);
  return next;
}

function endOfNextWeek(date) {
  const end = addDays(startOfNextWeek(date), 6);
  end.setHours(23, 59, 0, 0);
  return end;
}

function endOfNextTwoWeeks(date) {
  const end = addDays(startOfNextWeek(date), 13);
  end.setHours(23, 59, 0, 0);
  return end;
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function toInputDateTime(date) {
  return [
    date.getFullYear(),
    "-",
    pad(date.getMonth() + 1),
    "-",
    pad(date.getDate()),
    "T",
    pad(date.getHours()),
    ":",
    pad(date.getMinutes())
  ].join("");
}

function statusLabel(status) {
  switch (status) {
    case "starting":
      return "Εκκίνηση";
    case "running":
      return "Σε εξέλιξη";
    case "cancelling":
      return "Ακύρωση";
    case "cancelled":
      return "Ακυρώθηκε";
    case "done":
      return "Ολοκληρώθηκε";
    case "error":
      return "Σφάλμα";
    default:
      return "Αδράνεια";
  }
}

function formatDuration(startedAt, finishedAt) {
  if (!startedAt || !finishedAt) {
    return "-";
  }

  const elapsedMs = new Date(finishedAt).getTime() - new Date(startedAt).getTime();
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
    return "-";
  }

  const totalSeconds = Math.max(1, Math.round(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  if (!minutes) {
    return `${seconds} δευτ.`;
  }

  return `${minutes} λεπ. ${seconds} δευτ.`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function setMessage(text, isError = false) {
  elements.messageText.textContent = text || "";
  elements.messageText.className = isError ? "message error" : "message";
}

function setForeaHint(text, isError = false) {
  elements.foreaHint.textContent = text || "";
  elements.foreaHint.className = isError ? "hint error" : "hint";
}

function toRadians(value) {
  return (value * Math.PI) / 180;
}

function distanceKm(from, to) {
  const earthRadiusKm = 6371;
  const deltaLat = toRadians(to.latitude - from.latitude);
  const deltaLng = toRadians(to.longitude - from.longitude);
  const a =
    Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
    Math.cos(toRadians(from.latitude)) *
      Math.cos(toRadians(to.latitude)) *
      Math.sin(deltaLng / 2) *
      Math.sin(deltaLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusKm * c;
}

function getRowDistanceKm(row) {
  if (!locationSortState.coords || !Array.isArray(row.points) || !row.points.length) {
    return null;
  }

  let bestDistance = null;
  for (const point of row.points) {
    if (
      !point ||
      !Number.isFinite(point.latitude) ||
      !Number.isFinite(point.longitude)
    ) {
      continue;
    }

    const candidate = distanceKm(locationSortState.coords, point);
    if (bestDistance === null || candidate < bestDistance) {
      bestDistance = candidate;
    }
  }

  return bestDistance;
}

function formatDistanceKm(value) {
  if (value === null || value === undefined) {
    return "-";
  }

  if (value < 1) {
    return `${Math.round(value * 1000)} μ`;
  }

  return `${value.toFixed(1)} χλμ`;
}

function populateSelect(select, items, selectedValue, placeholder) {
  const selected = selectedValue === undefined || selectedValue === null ? "" : String(selectedValue);
  select.innerHTML = "";

  if (placeholder) {
    const placeholderOption = document.createElement("option");
    placeholderOption.value = "";
    placeholderOption.textContent = placeholder;
    select.appendChild(placeholderOption);
  }

  for (const item of items) {
    const option = document.createElement("option");
    option.value = String(item.id);
    option.textContent = item.name;
    option.selected = String(item.id) === selected;
    select.appendChild(option);
  }

  if (!select.value && items.length && !placeholder) {
    select.value = String(items[0].id);
  }
}

function renderForeaSummary() {
  if (!lookups.foreis.length) {
    elements.foreaSummary.innerHTML = '<span class="chip">Δεν φορτώθηκαν φορείς.</span>';
    setForeaHint("");
    return;
  }

  if (!selectedForeaIds.size) {
    setForeaHint("Επίλεξε τουλάχιστον έναν Φορέα Ραντεβού για να ξεκινήσει η αναζήτηση.", true);
  } else {
    setForeaHint(
      `Πάτησε σε chip για προσθήκη ή αφαίρεση από την αναζήτηση. Επιλεγμένοι: ${selectedForeaIds.size}/${lookups.foreis.length}`
    );
  }

  elements.foreaSummary.innerHTML = lookups.foreis
    .map((forea) => {
      const isSelected = selectedForeaIds.has(forea.id);
      return `
        <button
          type="button"
          class="chip chip-toggle ${isSelected ? "chip--active" : "chip--inactive"}"
          data-forea-id="${escapeHtml(String(forea.id))}"
          aria-pressed="${isSelected ? "true" : "false"}"
          title="${isSelected ? "Αφαίρεση από την αναζήτηση" : "Προσθήκη στην αναζήτηση"}"
        >
          ${escapeHtml(forea.name)}
        </button>
      `;
    })
    .join("");
}

function normalizeSelectedForeaIds(candidateIds) {
  const availableIds = new Set(lookups.foreis.map((forea) => forea.id));
  const ids = Array.isArray(candidateIds)
    ? candidateIds
        .map((value) => Number(value))
        .filter((value) => Number.isFinite(value) && availableIds.has(value))
    : [];

  return ids.length ? ids : lookups.foreis.map((forea) => forea.id);
}

function setSelectedForeaIds(candidateIds) {
  selectedForeaIds = new Set(normalizeSelectedForeaIds(candidateIds));
}

function fillForm(config) {
  const merged = { ...DEFAULT_CONFIG, ...config };
  setSelectedForeaIds(merged.foreaIds);
  populateSelect(elements.specialitySelect, lookups.specialities, merged.specialityId, "Επιλέξτε ειδικότητα");
  populateSelect(elements.prefectureSelect, lookups.prefectures, merged.prefectureId, "Επιλέξτε νομό");
  elements.startDate.value = merged.startDate;
  elements.endDate.value = merged.endDate;
  elements.delayMs.value = merged.delayMs;
  elements.parallelRequests.value = merged.parallelRequests;
  elements.isCovid.checked = Boolean(merged.isCovid);
  elements.isAfternoon.checked = Boolean(merged.isAfternoon);
  renderForeaSummary();
}

function readForm() {
  return {
    specialityId: Number(elements.specialitySelect.value),
    prefectureId: Number(elements.prefectureSelect.value),
    foreaIds: Array.from(selectedForeaIds),
    startDate: elements.startDate.value,
    endDate: elements.endDate.value,
    delayMs: Number(elements.delayMs.value || 0),
    parallelRequests: Math.min(6, Math.max(1, Number(elements.parallelRequests.value || 4))),
    isCovid: elements.isCovid.checked,
    isAfternoon: elements.isAfternoon.checked
  };
}

function normalizeTimeGroupsFromState(state) {
  if (Array.isArray(state?.summary?.timeGroups)) {
    return state.summary.timeGroups;
  }

  const groups = new Set();
  for (const row of state?.results || []) {
    for (const groupName of row.groupNames || []) {
      groups.add(groupName);
    }
  }

  return Array.from(groups).sort((left, right) => left.localeCompare(right, "el"));
}

function populateGroupNameSelect(timeGroups) {
  const selected = elements.groupNameSelect.value || "";
  elements.groupNameSelect.innerHTML = "";

  const allOption = document.createElement("option");
  allOption.value = "";
  allOption.textContent = "Όλα";
  elements.groupNameSelect.appendChild(allOption);

  for (const groupName of timeGroups) {
    const option = document.createElement("option");
    option.value = groupName;
    option.textContent = groupName;
    elements.groupNameSelect.appendChild(option);
  }

  elements.groupNameSelect.disabled = !timeGroups.length;
  elements.groupNameSelect.value = timeGroups.includes(selected) ? selected : "";
}

function filteredResults() {
  const groupName = elements.groupNameSelect.value;
  const rows = Array.isArray(currentState?.results) ? currentState.results : [];

  const filtered = groupName
    ? rows.filter((row) => Array.isArray(row.groupNames) && row.groupNames.includes(groupName))
    : rows.slice();

  const decorated = filtered.map((row) => ({
    ...row,
    distanceKm: getRowDistanceKm(row)
  }));

  if (locationSortState.enabled && locationSortState.coords) {
    decorated.sort((left, right) => {
      if (left.distanceKm === null && right.distanceKm === null) {
        return left.cityName.localeCompare(right.cityName, "el");
      }
      if (left.distanceKm === null) {
        return 1;
      }
      if (right.distanceKm === null) {
        return -1;
      }
      if (left.distanceKm !== right.distanceKm) {
        return left.distanceKm - right.distanceKm;
      }
      return left.cityName.localeCompare(right.cityName, "el");
    });
  }

  return decorated;
}

function renderResults(rows) {
  elements.resultsCount.textContent = `${rows.length} πόλεις`;

  if (!rows.length) {
    elements.resultsBody.innerHTML = '<tr><td colspan="6" class="empty">Δεν βρέθηκαν πόλεις για το τρέχον φίλτρο.</td></tr>';
    return;
  }

  elements.resultsBody.innerHTML = rows
    .map((row) => {
      const groupNames = Array.isArray(row.groupNames) && row.groupNames.length
        ? row.groupNames.join(", ")
        : "-";
      const foreaNames = Array.isArray(row.foreas) && row.foreas.length
        ? row.foreas.map((forea) => forea.foreaName).join(", ")
        : "-";

      return `
        <tr>
          <td>${escapeHtml(row.cityName || "")}</td>
          <td>${escapeHtml(formatDistanceKm(row.distanceKm))}</td>
          <td>${escapeHtml(String(row.cityId ?? ""))}</td>
          <td>${escapeHtml(groupNames)}</td>
          <td>${escapeHtml(foreaNames)}</td>
          <td>${escapeHtml(String(row.providerMatches ?? 0))}</td>
        </tr>
      `;
    })
    .join("");
}

function renderState(state) {
  currentState = state || {
    status: "idle",
    results: []
  };

  elements.statusText.textContent = statusLabel(currentState.status);

  if (currentState.progress) {
    const { current, total, label } = currentState.progress;
    elements.progressText.textContent = label || `${current}/${total}`;
  } else {
    elements.progressText.textContent = "-";
  }

  if (currentState.summary) {
    const { citiesWithResults, totalCities, providerMatches, timeGroups } = currentState.summary;
    elements.summaryText.textContent = `${citiesWithResults}/${totalCities} πόλεις, ${providerMatches} ευρήματα, ${(timeGroups || []).length} groupName`;
  } else {
    elements.summaryText.textContent = "-";
  }

  elements.durationText.textContent = formatDuration(
    currentState.startedAt,
    currentState.finishedAt
  );

  if (currentState.error) {
    setMessage(currentState.error, true);
  } else {
    setMessage(currentState.message || "");
  }

  const isRunning =
    currentState.status === "starting" ||
    currentState.status === "running" ||
    currentState.status === "cancelling";

  elements.runButton.disabled = isRunning || !currentTab || !selectedForeaIds.size;
  elements.cancelButton.disabled = !isRunning;
  elements.exportButton.disabled = !filteredResults().length;

  renderForeaSummary();
  renderLocationControls();
  populateGroupNameSelect(normalizeTimeGroupsFromState(currentState));
  renderResults(filteredResults());
}

function renderLocationControls() {
  const hasResults = Array.isArray(currentState?.results) && currentState.results.length > 0;
  elements.locationSortButton.disabled = locationSortState.loading || !hasResults;
  elements.locationSortButton.classList.toggle("button-active", locationSortState.enabled);

  if (locationSortState.loading) {
    elements.locationSortButton.textContent = "Εντοπισμός...";
  } else if (locationSortState.enabled) {
    elements.locationSortButton.textContent = "Κανονική ταξινόμηση";
  } else {
    elements.locationSortButton.textContent = "Ταξινόμηση κοντά μου";
  }

  if (locationSortState.enabled && locationSortState.coords) {
    const accuracy = Number.isFinite(locationSortState.accuracy)
      ? `Ακρίβεια ~${Math.round(locationSortState.accuracy)} μ`
      : "Η τοποθεσία μου είναι ενεργή";
    elements.locationStatus.textContent = accuracy;
  } else {
    elements.locationStatus.textContent = "";
  }
}

function toCsv(rows) {
  const header = ["cityName", "distanceKm", "cityId", "groupNames", "foreas", "providerMatches"];
  const lines = [header.join(",")];

  for (const row of rows) {
    const values = [
      row.cityName || "",
      row.distanceKm ?? "",
      row.cityId ?? "",
      Array.isArray(row.groupNames) ? row.groupNames.join(" | ") : "",
      Array.isArray(row.foreas) ? row.foreas.map((forea) => forea.foreaName).join(" | ") : "",
      row.providerMatches ?? 0
    ].map((value) => `"${String(value).replaceAll('"', '""')}"`);

    lines.push(values.join(","));
  }

  return lines.join("\r\n");
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

async function sendBridgeRequest(command, payload, timeoutMs = 30000) {
  if (!currentTab?.id) {
    return { ok: false, error: "Δεν βρέθηκε ενεργή καρτέλα." };
  }

  return chrome.tabs.sendMessage(currentTab.id, {
    type: "FD_BRIDGE_REQUEST",
    command,
    payload,
    timeoutMs
  });
}

async function loadLookups() {
  if (!currentTab?.id || !currentTab.url?.startsWith("https://www.finddoctors.gov.gr/p-appointment/")) {
    setMessage("Άνοιξε πρώτα τη σελίδα ραντεβού στην ενεργή καρτέλα.", true);
    elements.runButton.disabled = true;
    return;
  }

  const response = await sendBridgeRequest("bootstrap", null, 30000);
  if (!response?.ok) {
    setMessage(response?.error || "Δεν φορτώθηκαν τα δεδομένα επιλογών.", true);
    return;
  }

  lookups = response.result || {
    specialities: [],
    foreis: [],
    prefectures: []
  };

  const stored = await chrome.storage.local.get("fdCitySweepConfig");
  const nextConfig = {
    ...DEFAULT_CONFIG,
    ...(currentState?.config || {}),
    ...(stored.fdCitySweepConfig || {})
  };

  fillForm(nextConfig);
  renderState(currentState);
}

async function runSweep() {
  if (!currentTab?.id || !currentTab.url?.startsWith("https://www.finddoctors.gov.gr/p-appointment/")) {
    setMessage("Άνοιξε πρώτα τη σελίδα ραντεβού στην ενεργή καρτέλα.", true);
    return;
  }

  const config = readForm();
  await chrome.storage.local.set({ fdCitySweepConfig: config });

  const response = await chrome.runtime.sendMessage({
    type: "FD_START_SCAN",
    tabId: currentTab.id,
    config
  });

  if (!response?.ok) {
    renderState({
      ...(currentState || {}),
      status: "error",
      error: response?.error || "Δεν ήταν δυνατή η εκκίνηση της αναζήτησης."
    });
  }
}

async function cancelSweep() {
  const response = await chrome.runtime.sendMessage({ type: "FD_CANCEL_SCAN" });
  if (!response?.ok) {
    renderState({
      ...(currentState || {}),
      status: "error",
      error: response?.error || "Δεν ήταν δυνατή η ακύρωση της αναζήτησης."
    });
  }
}

function applyNextWeekOnlyPreset() {
  const now = new Date();
  elements.startDate.value = toInputDateTime(startOfNextWeek(now));
  elements.endDate.value = toInputDateTime(endOfNextWeek(now));
}

function applyNextTwoWeeksPreset() {
  const now = new Date();
  elements.startDate.value = toInputDateTime(startOfNextWeek(now));
  elements.endDate.value = toInputDateTime(endOfNextTwoWeeks(now));
}

async function toggleLocationSort() {
  if (locationSortState.enabled) {
    locationSortState.enabled = false;
    renderState(currentState);
    return;
  }

  if (locationSortState.coords) {
    locationSortState.enabled = true;
    renderState(currentState);
    return;
  }

  locationSortState.loading = true;
  renderLocationControls();

  try {
    const response = await sendBridgeRequest("getCurrentLocation", null, 15000);
    if (!response?.ok) {
      throw new Error(response?.error || "Δεν ήταν δυνατός ο εντοπισμός τοποθεσίας.");
    }

    locationSortState = {
      enabled: true,
      loading: false,
      coords: {
        latitude: Number(response.result.latitude),
        longitude: Number(response.result.longitude)
      },
      accuracy: Number(response.result.accuracy)
    };
  } catch (error) {
    locationSortState.loading = false;
    locationSortState.enabled = false;
    setMessage(error.message || String(error), true);
  }

  renderState(currentState);
}

function exportCsv() {
  const rows = filteredResults();
  if (!rows.length) {
    return;
  }

  const blob = new Blob([toCsv(rows)], {
    type: "text/csv;charset=utf-8"
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `finddoctors-city-groups-${Date.now()}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

async function bootstrap() {
  const stateResponse = await chrome.runtime.sendMessage({ type: "FD_GET_STATE" });
  if (stateResponse?.ok) {
    currentState = stateResponse.state;
  }

  renderState(currentState);
  currentTab = await getActiveTab();
  await loadLookups();
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "FD_STATE_UPDATE") {
    renderState(message.state);
  }
});

elements.runButton.addEventListener("click", runSweep);
elements.cancelButton.addEventListener("click", cancelSweep);
elements.exportButton.addEventListener("click", exportCsv);
elements.nextWeekOnlyButton.addEventListener("click", applyNextWeekOnlyPreset);
elements.nextTwoWeeksButton.addEventListener("click", applyNextTwoWeeksPreset);
elements.locationSortButton.addEventListener("click", toggleLocationSort);
elements.foreaSummary.addEventListener("click", (event) => {
  const target = event.target.closest("[data-forea-id]");
  if (!target) {
    return;
  }

  const foreaId = Number(target.getAttribute("data-forea-id"));
  if (!Number.isFinite(foreaId)) {
    return;
  }

  if (selectedForeaIds.has(foreaId)) {
    selectedForeaIds.delete(foreaId);
  } else {
    selectedForeaIds.add(foreaId);
  }

  renderState(currentState);
});
elements.groupNameSelect.addEventListener("change", () => {
  renderResults(filteredResults());
  elements.exportButton.disabled = !filteredResults().length;
});

bootstrap();
