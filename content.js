const READY_EVENT = "fd-city-sweep-ready";
const REQUEST_EVENT = "fd-city-sweep-request";
const RESPONSE_EVENT = "fd-city-sweep-response";
const PROGRESS_EVENT = "fd-city-sweep-progress";
const COMPLETE_EVENT = "fd-city-sweep-complete";
const CANCELLED_EVENT = "fd-city-sweep-cancelled";
const ERROR_EVENT = "fd-city-sweep-error";

let bridgeReadyPromise;
const pendingBridgeRequests = new Map();

function ensureBridgeReady() {
  if (document.documentElement.dataset.fdCitySweepBridgeReady === "1") {
    return Promise.resolve();
  }

  if (!bridgeReadyPromise) {
    bridgeReadyPromise = new Promise((resolve, reject) => {
      const timeoutId = window.setTimeout(() => {
        reject(new Error("Έληξε ο χρόνος αναμονής για τη γέφυρα της σελίδας."));
      }, 5000);

      window.addEventListener(
        READY_EVENT,
        () => {
          window.clearTimeout(timeoutId);
          resolve();
        },
        { once: true }
      );

      if (!document.getElementById("fd-city-sweep-bridge")) {
        const script = document.createElement("script");
        script.id = "fd-city-sweep-bridge";
        script.src = chrome.runtime.getURL("page-bridge.js");
        script.onload = () => {
          script.remove();
        };
        script.onerror = () => {
          window.clearTimeout(timeoutId);
          reject(new Error("Δεν ήταν δυνατή η φόρτωση της γέφυρας της σελίδας."));
        };
        (document.head || document.documentElement).appendChild(script);
      }
    });
  }

  return bridgeReadyPromise;
}

window.addEventListener(RESPONSE_EVENT, (event) => {
  const { requestId, ok, result, error } = event.detail || {};
  if (!requestId) {
    return;
  }

  const pending = pendingBridgeRequests.get(requestId);
  if (!pending) {
    return;
  }

  pendingBridgeRequests.delete(requestId);
  window.clearTimeout(pending.timeoutId);

  if (ok) {
    pending.resolve({ ok: true, result });
  } else {
    pending.reject(new Error(error || "Άγνωστο σφάλμα γέφυρας."));
  }
});

function bridgeCommand(command, payload, timeoutMs = 30000) {
  return ensureBridgeReady().then(
    () =>
      new Promise((resolve, reject) => {
        const requestId = `bridge-${Date.now()}-${Math.random().toString(16).slice(2)}`;
        const timeoutId = window.setTimeout(() => {
          pendingBridgeRequests.delete(requestId);
          reject(new Error(`Η εντολή της γέφυρας έληξε χρονικά: ${command}`));
        }, timeoutMs);

        pendingBridgeRequests.set(requestId, {
          resolve,
          reject,
          timeoutId
        });

        window.dispatchEvent(
          new CustomEvent(REQUEST_EVENT, {
            detail: {
              requestId,
              command,
              payload
            }
          })
        );
      })
  );
}

function forwardEventToExtension(eventType, messageType) {
  window.addEventListener(eventType, (event) => {
    chrome.runtime.sendMessage({
      type: messageType,
      ...event.detail
    });
  });
}

forwardEventToExtension(PROGRESS_EVENT, "FD_SCAN_PROGRESS");
forwardEventToExtension(COMPLETE_EVENT, "FD_SCAN_COMPLETE");
forwardEventToExtension(CANCELLED_EVENT, "FD_SCAN_CANCELLED");
forwardEventToExtension(ERROR_EVENT, "FD_SCAN_ERROR");

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "FD_BRIDGE_REQUEST") {
    bridgeCommand(message.command, message.payload, message.timeoutMs || 30000)
      .then((response) => {
        sendResponse(response);
      })
      .catch((error) => {
        sendResponse({ ok: false, error: error.message || String(error) });
      });

    return true;
  }

  if (message?.type === "FD_START_SCAN") {
    bridgeCommand(
      "startScan",
      {
        requestId: message.requestId,
        config: message.config
      },
      30000
    )
      .then((response) => {
        sendResponse(response);
      })
      .catch((error) => {
        sendResponse({ ok: false, error: error.message || String(error) });
      });

    return true;
  }

  if (message?.type === "FD_CANCEL_SCAN") {
    bridgeCommand(
      "cancelScan",
      {
        requestId: message.requestId
      },
      10000
    )
      .then((response) => {
        sendResponse(response);
      })
      .catch((error) => {
        sendResponse({ ok: false, error: error.message || String(error) });
      });

    return true;
  }

  return false;
});

ensureBridgeReady().catch(() => {
  // The popup can still retry later.
});
