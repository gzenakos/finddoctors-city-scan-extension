const READY_EVENT = "fd-city-sweep-ready";
const REQUEST_EVENT = "fd-city-sweep-request";
const RESPONSE_EVENT = "fd-city-sweep-response";
const PROGRESS_EVENT = "fd-city-sweep-progress";
const COMPLETE_EVENT = "fd-city-sweep-complete";
const CANCELLED_EVENT = "fd-city-sweep-cancelled";
const ERROR_EVENT = "fd-city-sweep-error";
const CITY_EVENT = "fd-city-sweep-city";
const MAIN_MENU_HASH = "/patients/main-menu";
const ACTION_ID = "fd-city-sweep-action";
const MODAL_ID = "fd-city-sweep-modal";

let bridgeReadyPromise;
const pendingBridgeRequests = new Map();
let menuInjectionScheduled = false;
let modalReturnFocus = null;

function isMainMenuRoute() {
  return window.location.hash.includes(MAIN_MENU_HASH);
}

function closeCitySweepModal() {
  const modal = document.getElementById(MODAL_ID);
  if (!modal) {
    return;
  }

  modal.remove();
  document.documentElement.classList.remove("fd-city-sweep-modal-open");
  document.removeEventListener("keydown", handleModalKeydown);

  if (modalReturnFocus?.isConnected) {
    modalReturnFocus.focus();
  }
  modalReturnFocus = null;
}

function handleModalKeydown(event) {
  if (event.key === "Escape") {
    event.preventDefault();
    closeCitySweepModal();
  }
}

function openCitySweepModal(trigger) {
  const existing = document.getElementById(MODAL_ID);
  if (existing) {
    existing.querySelector(".fd-city-sweep-modal__close")?.focus();
    return;
  }

  modalReturnFocus = trigger || document.activeElement;

  const modal = document.createElement("div");
  modal.id = MODAL_ID;
  modal.className = "fd-city-sweep-modal";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-labelledby", "fd-city-sweep-modal-title");

  const surface = document.createElement("div");
  surface.className = "fd-city-sweep-modal__surface";

  const header = document.createElement("div");
  header.className = "fd-city-sweep-modal__header";

  const title = document.createElement("h2");
  title.id = "fd-city-sweep-modal-title";
  title.textContent = "FindDoctors Σάρωση Πόλεων";

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "fd-city-sweep-modal__close";
  closeButton.setAttribute("aria-label", "Κλείσιμο σάρωσης πόλεων");
  closeButton.title = "Κλείσιμο";
  closeButton.textContent = "×";
  closeButton.addEventListener("click", closeCitySweepModal);

  const iframe = document.createElement("iframe");
  iframe.className = "fd-city-sweep-modal__frame";
  iframe.title = "FindDoctors Σάρωση Πόλεων";
  iframe.src = chrome.runtime.getURL("popup.html?embedded=1");
  iframe.setAttribute("allow", "geolocation");

  header.append(title, closeButton);
  surface.append(header, iframe);
  modal.append(surface);
  modal.addEventListener("click", (event) => {
    if (event.target === modal) {
      closeCitySweepModal();
    }
  });

  document.body.appendChild(modal);
  document.documentElement.classList.add("fd-city-sweep-modal-open");
  document.addEventListener("keydown", handleModalKeydown);
  closeButton.focus();
}

function createMainMenuAction() {
  const button = document.createElement("button");
  button.id = ACTION_ID;
  button.type = "button";
  button.className = "fd-city-sweep-action";
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-controls", MODAL_ID);
  button.innerHTML = `
    <span class="fd-city-sweep-action__icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" focusable="false">
        <path d="M11 4a7 7 0 1 0 4.9 12l4.55 4.55 1.4-1.4-4.55-4.55A7 7 0 0 0 11 4Zm0 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10Zm-1 2v3H7v2h3v3h2v-3h3v-2h-3V8h-2Z" />
      </svg>
    </span>
    <span>Σάρωση Πόλεων</span>
  `;
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    openCitySweepModal(button);
  });
  return button;
}

function syncMainMenuAction() {
  menuInjectionScheduled = false;

  if (!isMainMenuRoute()) {
    document.getElementById(ACTION_ID)?.remove();
    closeCitySweepModal();
    return;
  }

  if (document.getElementById(ACTION_ID)) {
    return;
  }

  const menuBody = document.querySelector("section.login-div .card .body");
  if (!menuBody) {
    return;
  }

  menuBody.prepend(createMainMenuAction());
}

function scheduleMainMenuActionSync() {
  if (menuInjectionScheduled) {
    return;
  }

  menuInjectionScheduled = true;
  window.queueMicrotask(syncMainMenuAction);
}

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
    chrome.runtime
      .sendMessage({
        type: messageType,
        ...event.detail
      })
      .catch(() => {
        // The extension was reloaded or updated; this page keeps an old copy.
      });
  });
}

forwardEventToExtension(PROGRESS_EVENT, "FD_SCAN_PROGRESS");
forwardEventToExtension(CITY_EVENT, "FD_SCAN_CITY");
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

const mainMenuObserver = new MutationObserver(scheduleMainMenuActionSync);
mainMenuObserver.observe(document.documentElement, {
  childList: true,
  subtree: true
});
window.addEventListener("hashchange", scheduleMainMenuActionSync);
scheduleMainMenuActionSync();
