const STATE_KEY = "fdCitySweepState";
const ACTIVE_STATUSES = ["starting", "running", "cancelling"];
const SAVE_INTERVAL_MS = 1500;

const DEFAULT_STATE = {
  status: "idle",
  requestId: null,
  tabId: null,
  startedAt: null,
  finishedAt: null,
  config: null,
  progress: null,
  results: [],
  summary: null,
  error: null,
  message: null
};

let scanState = { ...DEFAULT_STATE };
let saveTimer = null;

// The service worker can be restarted at any time. Every handler waits for the
// stored state first, so messages from a running scan still match its request.
const ready = loadState();

async function loadState() {
  const stored = await chrome.storage.local.get(STATE_KEY);
  if (stored[STATE_KEY]) {
    scanState = { ...DEFAULT_STATE, ...stored[STATE_KEY] };
  }
}

function send(message) {
  // Nobody is listening when the popup is closed; that is fine.
  chrome.runtime.sendMessage(message).catch(() => {});
}

function saveNow() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  return chrome.storage.local.set({ [STATE_KEY]: scanState });
}

// Progress arrives several times a second; writing each one to storage is wasted work.
function saveSoon() {
  if (saveTimer) {
    return;
  }
  saveTimer = setTimeout(() => {
    saveTimer = null;
    chrome.storage.local.set({ [STATE_KEY]: scanState });
  }, SAVE_INTERVAL_MS);
}

async function commit(patch) {
  scanState = { ...scanState, ...patch };
  await saveNow();
  send({ type: "FD_STATE_UPDATE", state: scanState });
}

function isActive() {
  return ACTIVE_STATUSES.includes(scanState.status);
}

async function startScan(tabId, config) {
  const requestId = `fd-${Date.now()}`;
  await commit({
    ...DEFAULT_STATE,
    status: "starting",
    requestId,
    tabId,
    startedAt: new Date().toISOString(),
    config
  });

  try {
    const response = await chrome.tabs.sendMessage(tabId, {
      type: "FD_START_SCAN",
      requestId,
      config
    });

    if (!response?.ok) {
      throw new Error(response?.error || "Η σελίδα δεν απάντησε.");
    }

    // The scan may already have reported progress or even finished.
    if (scanState.requestId === requestId && scanState.status === "starting") {
      await commit({ status: "running" });
    }

    return { ok: true, requestId };
  } catch (error) {
    await commit({
      status: "error",
      finishedAt: new Date().toISOString(),
      error: error.message || String(error),
      message: "Δεν ήταν δυνατή η εκκίνηση της σάρωσης στην ενεργή καρτέλα."
    });

    return { ok: false, error: scanState.error };
  }
}

async function cancelScan() {
  if (!scanState.requestId || !scanState.tabId || !isActive()) {
    return { ok: false, error: "Δεν υπάρχει ενεργή σάρωση." };
  }

  try {
    const response = await chrome.tabs.sendMessage(scanState.tabId, {
      type: "FD_CANCEL_SCAN",
      requestId: scanState.requestId
    });

    if (!response?.ok) {
      throw new Error(response?.error || "Δεν ήταν δυνατή η ακύρωση της σάρωσης.");
    }

    if (response.result?.cancelled) {
      if (isActive()) {
        await commit({ status: "cancelling", error: null });
      }
      return { ok: true, cancelled: true };
    }

    await markInterrupted("Η σάρωση είχε ήδη σταματήσει.");
    return { ok: true, cancelled: false };
  } catch {
    // The tab is gone or was reloaded, so nothing is running any more.
    await markInterrupted("Η σάρωση σταμάτησε επειδή η καρτέλα έκλεισε ή ανανεώθηκε.");
    return { ok: true, cancelled: false };
  }
}

function markInterrupted(message) {
  return commit({
    status: "cancelled",
    finishedAt: new Date().toISOString(),
    progress: null,
    error: null,
    message
  });
}

// A scan dies silently when its tab is closed or reloaded. Check with the page
// before telling the popup that a scan is still running.
async function reconcileActiveScan() {
  if (!isActive()) {
    return;
  }

  let activeRequestId = null;
  try {
    const response = await chrome.tabs.sendMessage(scanState.tabId, {
      type: "FD_BRIDGE_REQUEST",
      command: "scanStatus",
      timeoutMs: 3000
    });
    activeRequestId = response?.ok ? response.result?.activeRequestId : null;
  } catch {
    activeRequestId = null;
  }

  if (isActive() && activeRequestId !== scanState.requestId) {
    await markInterrupted("Η σάρωση σταμάτησε επειδή η καρτέλα έκλεισε ή ανανεώθηκε.");
  }
}

async function handleMessage(message) {
  await ready;

  const isCurrentScan = message?.requestId && message.requestId === scanState.requestId;

  switch (message?.type) {
    case "FD_GET_STATE":
      await reconcileActiveScan();
      return { ok: true, state: scanState };

    case "FD_START_SCAN":
      return startScan(message.tabId, message.config);

    case "FD_CANCEL_SCAN":
      return cancelScan();

    case "FD_CLEAR_STATE":
      if (isActive()) {
        return { ok: false, error: "Τρέχει σάρωση. Ακύρωσέ την πρώτα." };
      }
      await commit({ ...DEFAULT_STATE });
      return { ok: true };

    case "FD_SCAN_PROGRESS":
      if (isCurrentScan && isActive()) {
        scanState = {
          ...scanState,
          status: scanState.status === "starting" ? "running" : scanState.status,
          progress: message.progress
        };
        saveSoon();
        send({
          type: "FD_PROGRESS_UPDATE",
          requestId: scanState.requestId,
          status: scanState.status,
          progress: scanState.progress
        });
      }
      return { ok: true };

    case "FD_SCAN_CITY":
      if (
        isCurrentScan &&
        isActive() &&
        message.row
      ) {
        // A city is sent again when it gains a match, so replace its row.
        const index = scanState.results.findIndex((row) => row.cityId === message.row.cityId);
        const results = [...scanState.results];
        if (index === -1) {
          results.push(message.row);
        } else {
          results[index] = message.row;
        }
        scanState = { ...scanState, results };
        saveSoon();
        send({ type: "FD_STATE_UPDATE", state: scanState });
      }
      return { ok: true };

    case "FD_SCAN_COMPLETE":
      if (isCurrentScan) {
        await commit({
          status: "done",
          finishedAt: new Date().toISOString(),
          progress: null,
          results: message.results || [],
          summary: message.summary || null,
          error: null,
          message: null
        });
      }
      return { ok: true };

    case "FD_SCAN_CANCELLED":
      if (isCurrentScan) {
        await commit({
          status: "cancelled",
          finishedAt: new Date().toISOString(),
          progress: null,
          error: null,
          message: message.message || "Η σάρωση ακυρώθηκε."
        });
      }
      return { ok: true };

    case "FD_SCAN_ERROR":
      if (isCurrentScan) {
        await commit({
          status: "error",
          finishedAt: new Date().toISOString(),
          progress: null,
          error: message.error || "Άγνωστο σφάλμα",
          message: "Η σάρωση απέτυχε."
        });
      }
      return { ok: true };

    default:
      return { ok: false, error: "Άγνωστος τύπος μηνύματος." };
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Updates that this worker broadcasts are meant for the popup only.
  if (message?.type === "FD_STATE_UPDATE" || message?.type === "FD_PROGRESS_UPDATE") {
    return false;
  }

  handleMessage(message).then(sendResponse, (error) => {
    sendResponse({ ok: false, error: error?.message || String(error) });
  });

  return true;
});
