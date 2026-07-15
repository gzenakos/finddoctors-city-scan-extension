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

async function persistState() {
  await chrome.storage.local.set({ fdCitySweepState: scanState });
  try {
    await chrome.runtime.sendMessage({ type: "FD_STATE_UPDATE", state: scanState });
  } catch {
    // No popup listener is fine.
  }
}

async function setState(nextState) {
  scanState = nextState;
  await persistState();
}

async function patchState(patch) {
  scanState = { ...scanState, ...patch };
  await persistState();
}

async function loadState() {
  const stored = await chrome.storage.local.get("fdCitySweepState");
  if (stored.fdCitySweepState) {
    scanState = { ...DEFAULT_STATE, ...stored.fdCitySweepState };
  }
}

async function startScan(tabId, config) {
  const requestId = `fd-${Date.now()}`;
  await setState({
    ...DEFAULT_STATE,
    status: "starting",
    requestId,
    tabId,
    startedAt: new Date().toISOString(),
    config
  });

  try {
    await chrome.tabs.sendMessage(tabId, {
      type: "FD_START_SCAN",
      requestId,
      config
    });

    await patchState({
      status: "running",
      message: "Η αναζήτηση ξεκίνησε."
    });

    return { ok: true, requestId };
  } catch (error) {
    await patchState({
      status: "error",
      finishedAt: new Date().toISOString(),
      error: error.message || String(error),
      message: "Δεν ήταν δυνατή η εκκίνηση της αναζήτησης στην ενεργή καρτέλα."
    });

    return { ok: false, error: scanState.error };
  }
}

async function cancelScan() {
  if (
    !scanState.requestId ||
    !scanState.tabId ||
    !["starting", "running", "cancelling"].includes(scanState.status)
  ) {
    return { ok: false, error: "Δεν υπάρχει ενεργή αναζήτηση." };
  }

  try {
    const response = await chrome.tabs.sendMessage(scanState.tabId, {
      type: "FD_CANCEL_SCAN",
      requestId: scanState.requestId
    });

    if (!response?.ok) {
      throw new Error(response?.error || "Δεν ήταν δυνατή η ακύρωση της αναζήτησης.");
    }

    if (response.result?.cancelled) {
      await patchState({
        status: "cancelling",
        message: "Ακύρωση αναζήτησης...",
        error: null
      });

      return { ok: true, cancelled: true };
    }

    await patchState({
      status: "cancelled",
      finishedAt: new Date().toISOString(),
      progress: null,
      error: null,
      message: "Η αναζήτηση είχε ήδη σταματήσει."
    });

    return { ok: true, cancelled: false };
  } catch (error) {
    await patchState({
      status: "error",
      finishedAt: new Date().toISOString(),
      error: error.message || String(error),
      message: "Δεν ήταν δυνατή η ακύρωση της αναζήτησης στην ενεργή καρτέλα."
    });

    return { ok: false, error: scanState.error };
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  await loadState();
  await persistState();
});

chrome.runtime.onStartup.addListener(async () => {
  await loadState();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    switch (message?.type) {
      case "FD_GET_STATE":
        await loadState();
        sendResponse({ ok: true, state: scanState });
        return;

      case "FD_START_SCAN":
        sendResponse(await startScan(message.tabId, message.config));
        return;

      case "FD_CANCEL_SCAN":
        sendResponse(await cancelScan());
        return;

      case "FD_SCAN_PROGRESS":
        if (message.requestId === scanState.requestId) {
          await patchState({
            status: "running",
            progress: message.progress,
            message:
              message.progress?.label ||
              `Processed ${message.progress.current} of ${message.progress.total} steps.`
          });
        }
        sendResponse({ ok: true });
        return;

      case "FD_SCAN_COMPLETE":
        if (message.requestId === scanState.requestId) {
          await patchState({
            status: "done",
            finishedAt: new Date().toISOString(),
            progress: null,
            results: message.results || [],
            summary: message.summary || null,
            error: null,
            message: "Η αναζήτηση ολοκληρώθηκε."
          });
        }
        sendResponse({ ok: true });
        return;

      case "FD_SCAN_CANCELLED":
        if (message.requestId === scanState.requestId) {
          await patchState({
            status: "cancelled",
            finishedAt: new Date().toISOString(),
            progress: null,
            error: null,
            message: message.message || "Η αναζήτηση ακυρώθηκε."
          });
        }
        sendResponse({ ok: true });
        return;

      case "FD_SCAN_ERROR":
        if (message.requestId === scanState.requestId) {
          await patchState({
            status: "error",
            finishedAt: new Date().toISOString(),
            progress: null,
            error: message.error || "Άγνωστο σφάλμα",
            message: "Η αναζήτηση απέτυχε."
          });
        }
        sendResponse({ ok: true });
        return;

      default:
        sendResponse({ ok: false, error: "Άγνωστος τύπος μηνύματος." });
    }
  })();

  return true;
});
