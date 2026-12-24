// Takes the user from a scan result to the matching place in the site's own
// «Νέο Ραντεβού» wizard: it fills the search form, runs the search, opens the
// provider and picks the time range. It stops at the step where the site lists
// the exact times. It never presses «Δέσμευση»: booking stays with the user,
// and the site books at once, without asking, when that button is pressed.
const fdSiteNavigator = (() => {
  const STATUS_ID = "fd-city-sweep-status";

  let currentRun = 0;

  function sleep(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  function normalize(text) {
    return String(text || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toUpperCase();
  }

  function isVisible(element) {
    return Boolean(element && element.offsetParent !== null);
  }

  function visibleAll(selector, root = document) {
    return Array.from(root.querySelectorAll(selector)).filter(isVisible);
  }

  class StoppedError extends Error {}

  // Waits until find() returns something. A newer request stops the wait.
  async function waitFor(run, find, timeoutMs, problem) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      if (run !== currentRun) {
        throw new StoppedError();
      }
      const found = find();
      if (found) {
        return found;
      }
      if (Date.now() > deadline) {
        throw new Error(problem);
      }
      await sleep(100);
    }
  }

  // ---------- Status card on the page ----------

  function showStatus(text, { busy = false, onBack = null } = {}) {
    let card = document.getElementById(STATUS_ID);
    if (!card) {
      card = document.createElement("div");
      card.id = STATUS_ID;
      card.className = "fd-city-sweep-status";
      card.setAttribute("role", "status");
      card.setAttribute("aria-live", "polite");
      document.body.appendChild(card);
    }

    card.textContent = "";
    card.classList.toggle("is-busy", busy);

    const message = document.createElement("span");
    message.className = "fd-city-sweep-status__text";
    message.textContent = text;
    card.appendChild(message);

    if (onBack) {
      const back = document.createElement("button");
      back.type = "button";
      back.textContent = "Πίσω στα αποτελέσματα";
      back.addEventListener("click", onBack);
      card.appendChild(back);
    }

    if (!busy) {
      const close = document.createElement("button");
      close.type = "button";
      close.className = "fd-city-sweep-status__close";
      close.setAttribute("aria-label", "Κλείσιμο μηνύματος");
      close.textContent = "×";
      close.addEventListener("click", hideStatus);
      card.appendChild(close);
    }
  }

  function hideStatus() {
    document.getElementById(STATUS_ID)?.remove();
  }

  // ---------- Form controls of the site ----------

  function closeOpenList() {
    document.querySelector(".cdk-overlay-backdrop")?.click();
  }

  async function pickOption(run, controlName, label, wanted) {
    const select = await waitFor(
      run,
      () => visibleAll(`mat-select[formcontrolname="${controlName}"]`)[0],
      10000,
      `Δεν βρέθηκε το πεδίο «${label}» στη φόρμα του site.`
    );

    const target = normalize(wanted);
    if (normalize(select.querySelector(".mat-select-value")?.textContent) === target) {
      return;
    }

    const findOption = () =>
      Array.from(document.querySelectorAll(".cdk-overlay-container mat-option")).find(
        (option) => normalize(option.textContent) === target
      );

    // The list may still be loading (cities load after the prefecture), so
    // keep opening it until the wanted value shows up.
    const deadline = Date.now() + 10000;
    let option = null;
    while (!option) {
      if (run !== currentRun) {
        throw new StoppedError();
      }
      if (!document.querySelector(".cdk-overlay-container mat-option")) {
        select.querySelector(".mat-select-trigger")?.click();
      }
      await sleep(250);
      option = findOption();
      if (!option && Date.now() > deadline) {
        closeOpenList();
        throw new Error(`Η τιμή «${wanted}» δεν υπάρχει στο πεδίο «${label}» του site.`);
      }
    }

    option.click();
    await sleep(300);
  }

  async function setCheckbox(run, controlName, wanted) {
    const box = visibleAll(`mat-checkbox[formcontrolname="${controlName}"]`)[0];
    if (!box) {
      return;
    }
    if (box.classList.contains("mat-checkbox-checked") !== Boolean(wanted)) {
      box.querySelector("input[type='checkbox']")?.click();
      await sleep(150);
    }
  }

  function findButton(text) {
    const target = normalize(text);
    return visibleAll("button").find((button) => normalize(button.textContent) === target);
  }

  // ---------- The trip ----------

  // The site reloads the whole page when the address changes by hand, so the
  // trip uses the site's own buttons: home, then «Νέο Ραντεβού».
  async function openSearchForm(run) {
    const menuButton = () => findButton("Νέο Ραντεβού");

    if (!menuButton()) {
      const home = visibleAll("button.mat-mini-fab").find(
        (button) => normalize(button.textContent) === "HOME"
      );
      if (!home) {
        throw new Error("Δεν βρέθηκε το κουμπί αρχικής σελίδας του site.");
      }
      home.click();
    }

    const entry = await waitFor(run, menuButton, 10000, "Το site δεν έδειξε το κεντρικό μενού.");
    entry.click();

    await waitFor(
      run,
      () => visibleAll('mat-select[formcontrolname="hunitTypeBox"]')[0],
      12000,
      "Δεν άνοιξε η φόρμα «Νέο Ραντεβού» του site."
    );
    // The form fills in the user's prefecture a moment after it appears.
    await sleep(600);
  }

  // The words of a name that are long enough to tell one name from another.
  function nameWords(text) {
    return normalize(text)
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word.length >= 3);
  }

  // Which of the site's cards belongs to a provider, by the text of each card's
  // heading. The site does not always write a name the way its search does: a
  // doctor comes from the search as "SURNAME NAME, FATHER'S NAME" and stands on
  // the card as "SURNAME NAME". So the tries go from strict to loose:
  //   1. the heading holds the whole name,
  //   2. the heading holds the part of the name before its first comma,
  //   3. the heading holds every word of that part, in any order.
  // The loose tries decide only when exactly one card fits. With no card
  // decided the answer is null, and the choice stays with the user.
  function matchProviderPanel(panels, providerName) {
    const target = normalize(providerName);
    if (!target) {
      return null;
    }
    const titled = panels.map((panel) => {
      const heading =
        panel.querySelector("mat-panel-title") ||
        panel.querySelector("mat-expansion-panel-header") ||
        panel;
      return { panel, title: normalize(heading.textContent) };
    });
    const only = (list) => (list.length === 1 ? list[0].panel : null);

    const whole = titled.find(({ title }) => title.includes(target));
    if (whole) {
      return whole.panel;
    }

    const lead = normalize(target.split(",")[0]);
    const byLead = lead ? only(titled.filter(({ title }) => title.includes(lead))) : null;
    if (byLead) {
      return byLead;
    }

    const words = nameWords(lead);
    if (!words.length) {
      return null;
    }
    return only(
      titled.filter(({ title }) => {
        const found = new Set(nameWords(title));
        return words.every((word) => found.has(word));
      })
    );
  }

  function findProviderPanel(providerName) {
    return matchProviderPanel(visibleAll("mat-expansion-panel"), providerName);
  }

  async function run(target, onBack) {
    const runId = (currentRun += 1);
    const busy = (text) => showStatus(text, { busy: true });

    try {
      busy("Άνοιγμα του «Νέο Ραντεβού»...");
      await openSearchForm(runId);

      busy("Συμπλήρωση της φόρμας αναζήτησης...");
      await pickOption(runId, "hunitTypeBox", "Φορέας Ραντεβού", target.foreaName);
      await pickOption(runId, "specialityBox", "Ειδικότητα", target.specialityName);
      await pickOption(runId, "prefectureBox", "Νομός", target.prefectureName);
      if (target.cityName) {
        await pickOption(runId, "cityBox", "Πόλη", target.cityName);
      }
      await setCheckbox(runId, "afternoonAppointments", target.isAfternoon);
      await setCheckbox(runId, "onlyCovid", target.isCovid);

      const searchButton = await waitFor(
        runId,
        () => {
          const button = findButton("Αναζήτηση");
          return button && !button.disabled ? button : null;
        },
        6000,
        "Το κουμπί «Αναζήτηση» του site δεν ενεργοποιήθηκε."
      );
      searchButton.click();

      busy("Αναζήτηση στο site...");
      await waitFor(
        runId,
        () => visibleAll("mat-expansion-panel").length,
        25000,
        "Το site δεν έδειξε παρόχους για αυτή την αναζήτηση."
      );

      const panel = findProviderPanel(target.providerName);
      if (!panel) {
        showStatus(
          `Η αναζήτηση έγινε, αλλά δεν βρέθηκε στη λίστα ο πάροχος «${target.providerName}». Διάλεξε πάροχο από τη λίστα.`,
          { onBack }
        );
        return;
      }

      panel.scrollIntoView({ block: "center" });
      if (!panel.classList.contains("mat-expanded")) {
        panel.querySelector("mat-expansion-panel-header")?.click();
      }

      busy("Φόρτωση του προγράμματος του παρόχου...");
      await waitFor(
        runId,
        () => panel.querySelector("button[awnextstep]"),
        20000,
        "Το site δεν έδειξε το πρόγραμμα του παρόχου."
      );
      await sleep(300);

      // The buttons are listed day by day, so the first match is the earliest.
      const zone = normalize(target.zone);
      const zoneButton = Array.from(panel.querySelectorAll("button[awnextstep]")).find(
        (button) => !button.disabled && normalize(button.textContent) === zone
      );

      if (!zoneButton) {
        showStatus(
          `Άνοιξε το πρόγραμμα του παρόχου, αλλά η ζώνη ${target.zone} δεν είναι ελεύθερη αυτή την εβδομάδα. Διάλεξε ζώνη από το πρόγραμμα.`,
          { onBack }
        );
        return;
      }

      zoneButton.click();
      showStatus(
        `${target.providerName}, ζώνη ${target.zone}. Διάλεξε ώρα από τον πίνακα. Προσοχή: το «+» στη στήλη «Δέσμευση» κλείνει το ραντεβού αμέσως, χωρίς επιβεβαίωση. Αν χρειαστεί, το ακυρώνεις μετά από «Τα ραντεβού μου».`,
        { onBack }
      );
    } catch (error) {
      if (error instanceof StoppedError) {
        return;
      }
      showStatus(`${error.message} Συνέχισε από εδώ με το χέρι.`, { onBack });
    }
  }

  return { run, showStatus, hideStatus };
})();
