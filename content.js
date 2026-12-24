const READY_EVENT = "fd-city-sweep-ready";
const REQUEST_EVENT = "fd-city-sweep-request";
const RESPONSE_EVENT = "fd-city-sweep-response";
const PROGRESS_EVENT = "fd-city-sweep-progress";
const COMPLETE_EVENT = "fd-city-sweep-complete";
const CANCELLED_EVENT = "fd-city-sweep-cancelled";
const ERROR_EVENT = "fd-city-sweep-error";
const CITY_EVENT = "fd-city-sweep-city";
const ACTION_ID = "fd-city-sweep-action";
const MODAL_ID = "fd-city-sweep-modal";
const BUTTON_POSITION_KEY = "fdCitySweepButtonPosition";
const DOCK_ID = "fd-city-sweep-dock";
const BUTTON_SIZE = 56;
// The round button plus the session clock under it.
const DOCK_HEIGHT = BUTTON_SIZE + 25;
const ACTIVITY_KEY = "fdCitySweepLastActivity";
const API_PATH = "/p-appointment/api/";
// How long the site keeps a session that sends nothing to its server. Measured
// on 23/12/2026: a session was alive after 6.85 idle minutes (411 seconds) and
// gone after 7.0 (420), so the site's limit is 7 minutes. Its scripts hold no
// idle timer and its replies name no limit. The clock counts from half a
// minute less, so it never promises more than the site gives.
const SESSION_IDLE_MINUTES = 6.5;
const DRAG_THRESHOLD = 5;
// Pages before the user is inside the appointment application.
const SIGN_IN_ROUTES = ["/patients-login", "/amka-input", "/patient-data-confirm"];

let bridgeReadyPromise;
const pendingBridgeRequests = new Map();
let modalReturnFocus = null;
// Distance of the floating button from the right and top edges of the window.
let buttonPosition = null;

function isAppRoute() {
  const hash = window.location.hash;
  return hash.includes("/patients/") && !SIGN_IN_ROUTES.some((route) => hash.includes(route));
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
  title.textContent = "Rantevou Radar";

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "fd-city-sweep-modal__close";
  closeButton.setAttribute("aria-label", "Κλείσιμο του παραθύρου «Rantevou Radar»");
  closeButton.title = "Κλείσιμο";
  closeButton.textContent = "×";
  closeButton.addEventListener("click", closeCitySweepModal);

  const iframe = document.createElement("iframe");
  iframe.className = "fd-city-sweep-modal__frame";
  iframe.title = "Rantevou Radar";
  iframe.src = chrome.runtime.getURL("popup.html?embedded=1");
  iframe.setAttribute("allow", "geolocation; clipboard-write");

  // The window covers the round button and its clock, so the clock and the
  // renew button are shown in its header too.
  const session = document.createElement("div");
  session.className = "fd-city-sweep-modal__session";
  const clock = document.createElement("span");
  clock.className = "fd-city-sweep-clock";
  clock.title = CLOCK_LABEL;
  session.append(clock, createRenewButton());

  header.append(title, session, closeButton);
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
  renderClock();
  closeButton.focus();
}

// The size of the page area without its scrollbars. A fixed element is placed
// inside this area, so window.innerWidth would be off by the scrollbar.
function viewportWidth() {
  return document.documentElement.clientWidth || window.innerWidth;
}

function viewportHeight() {
  return document.documentElement.clientHeight || window.innerHeight;
}

function clampButtonPosition(position) {
  const maxRight = Math.max(0, viewportWidth() - BUTTON_SIZE);
  const maxTop = Math.max(0, viewportHeight() - DOCK_HEIGHT);
  return {
    right: Math.min(maxRight, Math.max(0, Math.round(position.right))),
    top: Math.min(maxTop, Math.max(0, Math.round(position.top)))
  };
}

function placeButton(dock, position) {
  const clamped = clampButtonPosition(position);
  dock.style.right = `${clamped.right}px`;
  dock.style.top = `${clamped.top}px`;
  return clamped;
}

// ---------- Session clock ----------

// The site has no inactivity timer of its own: the session lives on its server
// and is renewed only when the page talks to the server. Moving the mouse does
// nothing. So the clock counts down from the last request to the site's API.
// Zero until the first successful request is seen: a page that has only just
// loaded says nothing about whether the session is alive.
let lastActivityAt = 0;
// The last request the server refused, when it came after every success.
let refusedAt = 0;
let lastActivitySavedAt = 0;
let clockTimer = null;

function noteActivity(time) {
  if (time <= lastActivityAt) {
    return;
  }
  lastActivityAt = time;

  // Other tabs of the site share the session, so they share the clock too.
  if (time - lastActivitySavedAt > 5000) {
    lastActivitySavedAt = time;
    chrome.storage.local.set({ [ACTIVITY_KEY]: time }).catch(() => {});
  }
}

function watchActivity() {
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (!entry.name.includes(API_PATH)) {
        continue;
      }
      const time = Math.round(performance.timeOrigin + entry.responseEnd);
      // A request the server refused renewed nothing: the session is over.
      if (entry.responseStatus === 401 || entry.responseStatus === 403) {
        refusedAt = Math.max(refusedAt, time);
      } else {
        noteActivity(time);
      }
    }
  });
  observer.observe({ type: "resource", buffered: true });

  chrome.storage.onChanged?.addListener((changes, area) => {
    const time = changes[ACTIVITY_KEY]?.newValue;
    if (area === "local" && Number.isFinite(time) && time > lastActivityAt) {
      lastActivityAt = time;
    }
  });
  chrome.storage.local
    .get(ACTIVITY_KEY)
    .then((stored) => {
      const time = stored[ACTIVITY_KEY];
      if (Number.isFinite(time) && time > lastActivityAt && time <= Date.now()) {
        lastActivityAt = time;
      }
    })
    .catch(() => {});
}

// Draws every clock on the page: the one under the round button and, while
// the window is open, the one in its header.
function renderClock() {
  const clocks = document.querySelectorAll(".fd-city-sweep-clock");
  if (!clocks.length) {
    window.clearInterval(clockTimer);
    clockTimer = null;
    return;
  }

  const leftMs = SESSION_IDLE_MINUTES * 60000 - (Date.now() - lastActivityAt);
  const expired = refusedAt > lastActivityAt || (lastActivityAt > 0 && leftMs <= 0);
  const leftSeconds = expired || !lastActivityAt ? 0 : Math.ceil(leftMs / 1000);
  const minutes = Math.floor(leftSeconds / 60);
  const seconds = leftSeconds % 60;

  let text = `${minutes}:${String(seconds).padStart(2, "0")}`;
  if (expired) {
    text = "Έληξε";
  } else if (!lastActivityAt) {
    // Nothing seen yet, so there is no time to show.
    text = "–:––";
  }
  for (const clock of clocks) {
    clock.textContent = text;
    clock.classList.toggle("is-low", leftSeconds > 60 && leftSeconds <= 120);
    clock.classList.toggle("is-over", expired || (leftSeconds > 0 && leftSeconds <= 60));
  }

  // Once the time is up a renew button stays in sight and says what it will
  // do: it tries once more and, if the session is gone, opens the sign-in page.
  for (const renew of document.querySelectorAll(".fd-city-sweep-renew")) {
    if (renew.classList.contains("is-needed") !== expired) {
      renew.classList.toggle("is-needed", expired);
      const label = expired ? RENEW_LABEL_EXPIRED : RENEW_LABEL;
      renew.title = label;
      renew.setAttribute("aria-label", label);
    }
  }

  syncSessionLock(expired, refusedAt > lastActivityAt);
}

// ---------- Lock once the time is up ----------

const LOCK_ID = "fd-city-sweep-lock";
// A page that has only just loaded has not heard from the server yet, so the
// clock may still show the time of an older visit. The lock waits this long
// for the page's first requests before it trusts a clock that has run out.
const LOCK_GRACE_MS = 3000;
// The parts of the page that the lock switched off, to switch them on again.
let lockedElements = [];

// Once the time is up, whatever the user does next on the page would fail or
// be lost, so the page is covered and the only thing left to do is to load it
// again. The cover goes away by itself if the session turns out to be alive,
// for example after the page was loaded again in another tab.
function syncSessionLock(expired, refused) {
  const wanted =
    expired && isAppRoute() && (refused || performance.now() > LOCK_GRACE_MS);
  const lock = document.getElementById(LOCK_ID);
  if (wanted && !lock) {
    showSessionLock(refused);
  } else if (!wanted && lock) {
    hideSessionLock();
  }
}

function showSessionLock(refused) {
  const lock = document.createElement("div");
  lock.id = LOCK_ID;
  lock.className = "fd-city-sweep-lock";
  lock.setAttribute("role", "alertdialog");
  lock.setAttribute("aria-modal", "true");
  lock.setAttribute("aria-labelledby", "fd-city-sweep-lock-title");
  lock.setAttribute("aria-describedby", "fd-city-sweep-lock-text");

  const card = document.createElement("div");
  card.className = "fd-city-sweep-lock__card";

  const title = document.createElement("h2");
  title.id = "fd-city-sweep-lock-title";
  title.textContent = refused ? "Η συνεδρία έληξε" : "Ο χρόνος της συνεδρίας τελείωσε";

  const text = document.createElement("p");
  text.id = "fd-city-sweep-lock-text";
  text.textContent = refused
    ? "Το finddoctors.gov.gr έκλεισε τη συνεδρία σου. Για να συνεχίσεις, φόρτωσε ξανά τη σελίδα: θα ανοίξει η σελίδα σύνδεσης."
    : "Το finddoctors.gov.gr κλείνει τη συνεδρία όταν μείνει χωρίς ενέργεια, και ο χρόνος αυτός πέρασε. Για να συνεχίσεις, φόρτωσε ξανά τη σελίδα. Αν η συνεδρία έχει κλείσει, θα ανοίξει η σελίδα σύνδεσης.";

  const button = document.createElement("button");
  button.type = "button";
  button.className = "fd-city-sweep-lock__reload";
  button.textContent = "Επαναφόρτωση σελίδας";
  button.addEventListener("click", () => reloadLockedPage(button));

  card.append(title, text, button);
  lock.append(card);

  // Nothing else on the page can be clicked, typed into or reached with Tab.
  lockedElements = Array.from(document.body.children).filter((element) => !element.inert);
  for (const element of lockedElements) {
    element.inert = true;
  }
  document.body.appendChild(lock);
  document.documentElement.classList.add("fd-city-sweep-locked");
  document.addEventListener("focusin", keepFocusInLock, true);
  window.addEventListener("keydown", keepKeysInLock, true);
  button.focus();
}

function hideSessionLock() {
  document.getElementById(LOCK_ID)?.remove();
  for (const element of lockedElements) {
    element.inert = false;
  }
  lockedElements = [];
  document.documentElement.classList.remove("fd-city-sweep-locked");
  document.removeEventListener("focusin", keepFocusInLock, true);
  window.removeEventListener("keydown", keepKeysInLock, true);
}

// The site may add parts to the page after the lock went up.
function keepFocusInLock(event) {
  const lock = document.getElementById(LOCK_ID);
  if (lock && !lock.contains(event.target)) {
    lock.querySelector("button")?.focus();
  }
}

// Keys do not reach the page under the lock. They are not cancelled, so the
// browser's own keys, such as F5, keep working.
function keepKeysInLock(event) {
  const lock = document.getElementById(LOCK_ID);
  if (!lock) {
    return;
  }
  if (event.key === "Tab") {
    event.preventDefault();
    lock.querySelector("button")?.focus();
  }
  if (!lock.contains(event.target)) {
    event.stopImmediatePropagation();
  }
}

// Loads the page again. A session that the site has ended would leave the
// loaded page with nothing to show, so in that case it opens at sign-in.
async function reloadLockedPage(button) {
  button.disabled = true;
  button.textContent = "Φόρτωση...";

  let result = null;
  try {
    result = (await bridgeCommand("keepAlive", null, 8000)).result;
  } catch {
    result = null;
  }

  if (result?.status === 401 || result?.status === 403) {
    goToSignIn();
    return;
  }
  if (result?.renewed) {
    // The session is alive after all. The page that loads next reads the time
    // of the last request from storage, so it is saved before the page goes.
    const now = Date.now();
    noteActivity(now);
    try {
      await chrome.storage.local.set({ [ACTIVITY_KEY]: now });
    } catch {
      // The page loads again all the same.
    }
  }
  window.location.reload();
}

// Until the user moves it, the button sits right under the site's home button,
// centred on it: it is a little wider, so that the logo can be read.
function defaultButtonPosition() {
  const home = Array.from(document.querySelectorAll("button.mat-mini-fab")).find(
    (candidate) => candidate.textContent.trim() === "home"
  );
  if (!home) {
    return null;
  }

  const rect = home.getBoundingClientRect();
  return {
    right: Math.max(0, viewportWidth() - rect.right - (BUTTON_SIZE - rect.width) / 2),
    top: rect.bottom + window.scrollY + 8
  };
}

function createFloatingButton() {
  const dock = document.createElement("div");
  dock.id = DOCK_ID;
  dock.className = "fd-city-sweep-dock";

  const clock = document.createElement("span");
  clock.className = "fd-city-sweep-clock";
  clock.title = CLOCK_LABEL;

  const button = document.createElement("button");
  button.id = ACTION_ID;
  button.type = "button";
  button.className = "fd-city-sweep-action";
  button.title = "Rantevou Radar. Σύρε το κουμπί για να το μετακινήσεις.";
  button.setAttribute("aria-label", "Rantevou Radar");
  button.setAttribute("aria-haspopup", "dialog");
  button.setAttribute("aria-controls", MODAL_ID);
  // The button is the logo of the extension.
  const logo = document.createElement("img");
  logo.src = chrome.runtime.getURL("icons/icon128.png");
  logo.alt = "";
  logo.draggable = false;
  button.appendChild(logo);

  let drag = null;
  let justDragged = false;

  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) {
      return;
    }
    const rect = button.getBoundingClientRect();
    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      moved: false
    };
    button.setPointerCapture(event.pointerId);
  });

  button.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    if (!drag.moved && distance < DRAG_THRESHOLD) {
      return;
    }

    drag.moved = true;
    button.classList.add("is-dragging");
    buttonPosition = placeButton(dock, {
      right: viewportWidth() - (event.clientX - drag.offsetX) - BUTTON_SIZE,
      top: event.clientY - drag.offsetY
    });
  });

  const endDrag = (event) => {
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    if (drag.moved) {
      // The click that follows a drag must not open the window.
      justDragged = true;
      window.setTimeout(() => {
        justDragged = false;
      }, 0);
      chrome.storage.local.set({ [BUTTON_POSITION_KEY]: buttonPosition }).catch(() => {});
    }
    button.classList.remove("is-dragging");
    drag = null;
  };
  button.addEventListener("pointerup", endDrag);
  button.addEventListener("pointercancel", endDrag);

  // The arrow keys move the button for people who do not use a mouse.
  button.addEventListener("keydown", (event) => {
    const steps = {
      ArrowLeft: [16, 0],
      ArrowRight: [-16, 0],
      ArrowUp: [0, -16],
      ArrowDown: [0, 16]
    }[event.key];
    if (!steps || !buttonPosition) {
      return;
    }
    event.preventDefault();
    buttonPosition = placeButton(dock, {
      right: buttonPosition.right + steps[0],
      top: buttonPosition.top + steps[1]
    });
    chrome.storage.local.set({ [BUTTON_POSITION_KEY]: buttonPosition }).catch(() => {});
  });

  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (justDragged) {
      return;
    }
    openCitySweepModal(button);
  });

  // Shown only while the pointer is on the clock, or on keyboard focus.
  dock.append(button, clock, createRenewButton());
  return dock;
}

const CLOCK_LABEL =
  "Ελάχιστος χρόνος ως τη λήξη της συνεδρίας αν δεν κάνεις καμία ενέργεια. Το site μπορεί να δώσει λίγο ακόμα. Ανανεώνεται όταν το site επικοινωνεί με τον server, π.χ. σε αναζήτηση ή αλλαγή σελίδας, όχι με κίνηση του ποντικιού.";

// The round button that renews the session. There is one under the clock of
// the round button and one in the header of the window.
function createRenewButton() {
  const renew = document.createElement("button");
  renew.type = "button";
  renew.className = "fd-city-sweep-renew";
  renew.setAttribute("aria-label", RENEW_LABEL);
  renew.title = RENEW_LABEL;
  renew.innerHTML = `
    <svg viewBox="0 0 16 16" focusable="false" aria-hidden="true">
      <path d="M13 8a5 5 0 1 1-1.6-3.7" />
      <path d="M13 2.5v3h-3" />
    </svg>
  `;
  renew.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    renewSession(renew);
  });
  return renew;
}

const RENEW_LABEL =
  "Ανανέωση της συνεδρίας: στέλνει μία κλήση στο site, ώστε ο χρόνος να ξεκινήσει από την αρχή.";
const RENEW_LABEL_EXPIRED =
  "Ο χρόνος τελείωσε. Πάτησε για έλεγχο: αν η συνεδρία έχει λήξει, ανοίγει η σελίδα σύνδεσης.";

// A session that has ended cannot be renewed, so the only way on is to sign in
// again. The address changes only after the "#", which loads nothing by
// itself, so the page is loaded again to start clean.
function goToSignIn() {
  window.location.hash = "#/patients/patients-login";
  window.location.reload();
}

async function renewSession(renew) {
  renew.disabled = true;
  renew.classList.add("is-busy");

  let result = null;
  try {
    result = (await bridgeCommand("keepAlive", null, 15000)).result;
  } catch {
    result = null;
  }

  renew.disabled = false;
  renew.classList.remove("is-busy");

  if (result?.renewed) {
    noteActivity(Date.now());
    renderClock();
  } else if (result?.status === 401 || result?.status === 403) {
    goToSignIn();
  } else {
    fdSiteNavigator.showStatus("Η ανανέωση δεν έγινε: το site δεν απάντησε. Δοκίμασε ξανά.");
  }
}

async function syncFloatingButton() {
  const existing = document.getElementById(DOCK_ID);

  if (!isAppRoute()) {
    existing?.remove();
    closeCitySweepModal();
    fdSiteNavigator.hideStatus();
    hideSessionLock();
    return;
  }

  if (existing) {
    return;
  }

  const button = createFloatingButton();
  document.body.appendChild(button);
  renderClock();
  if (!clockTimer) {
    clockTimer = window.setInterval(renderClock, 1000);
  }

  let saved = null;
  try {
    saved = (await chrome.storage.local.get(BUTTON_POSITION_KEY))[BUTTON_POSITION_KEY] || null;
  } catch {
    saved = null;
  }

  if (Number.isFinite(saved?.right) && Number.isFinite(saved?.top)) {
    buttonPosition = placeButton(button, saved);
    return;
  }

  // The site draws its header a little after the page changes.
  buttonPosition = placeButton(button, { right: 35, top: 68 });
  for (let attempt = 0; attempt < 30 && button.isConnected; attempt += 1) {
    const position = defaultButtonPosition();
    if (position) {
      buttonPosition = placeButton(button, position);
      return;
    }
    await new Promise((resolve) => window.setTimeout(resolve, 200));
  }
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

  if (message?.type === "FD_SET_WIDE") {
    // The window asks for more room while it shows the map.
    document
      .querySelector(`#${MODAL_ID} .fd-city-sweep-modal__surface`)
      ?.classList.toggle("is-wide", Boolean(message.wide));
    sendResponse({ ok: true });
    return false;
  }

  if (message?.type === "FD_OPEN_BOOKING") {
    // The results stay in the extension, so the window can be opened again
    // from the status card or the floating button.
    closeCitySweepModal();
    fdSiteNavigator.run(message.target, () => openCitySweepModal(null));
    sendResponse({ ok: true });
    return false;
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

// The site moves between its pages without loading a new document and without
// a "hashchange" event, so the address is checked a couple of times a second.
// Without this the button would not appear after sign-in until a reload.
let lastAddress = window.location.href;
window.setInterval(() => {
  if (window.location.href !== lastAddress) {
    lastAddress = window.location.href;
    syncFloatingButton();
  }
}, 500);
window.addEventListener("hashchange", syncFloatingButton);
window.addEventListener("resize", () => {
  const dock = document.getElementById(DOCK_ID);
  if (dock && buttonPosition) {
    placeButton(dock, buttonPosition);
  }
});
watchActivity();
syncFloatingButton();
