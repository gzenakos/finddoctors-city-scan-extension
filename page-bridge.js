(function () {
  if (window.__fdCitySweepBridgeInstalled) {
    return;
  }

  window.__fdCitySweepBridgeInstalled = true;

  const READY_EVENT = "fd-city-sweep-ready";
  const REQUEST_EVENT = "fd-city-sweep-request";
  const RESPONSE_EVENT = "fd-city-sweep-response";
  const PROGRESS_EVENT = "fd-city-sweep-progress";
  const COMPLETE_EVENT = "fd-city-sweep-complete";
  const CANCELLED_EVENT = "fd-city-sweep-cancelled";
  const ERROR_EVENT = "fd-city-sweep-error";
  const CITY_EVENT = "fd-city-sweep-city";
  const PROGRESS_INTERVAL_MS = 200;
  const API_BASE = `${window.location.origin}/p-appointment/api/v1`;
  const DOCTOR_FOREAS = new Set([19, 20]);

  let activeScan = null;

  function emit(type, detail) {
    window.dispatchEvent(new CustomEvent(type, { detail }));
  }

  function respond(requestId, ok, payload) {
    window.dispatchEvent(
      new CustomEvent(RESPONSE_EVENT, {
        detail: ok
          ? { requestId, ok: true, result: payload }
          : { requestId, ok: false, error: payload }
      })
    );
  }

  function sleep(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  // Runs tasks with bounded concurrency. Urgent tasks jump the queue so a city
  // whose providers are being checked finishes before new searches start.
  function createLimiter(limit) {
    let active = 0;
    const urgent = [];
    const normal = [];

    function next() {
      while (active < limit) {
        const run = urgent.shift() || normal.shift();
        if (!run) {
          return;
        }
        active += 1;
        run();
      }
    }

    return function schedule(task, isUrgent) {
      return new Promise((resolve, reject) => {
        (isUrgent ? urgent : normal).push(() => {
          Promise.resolve()
            .then(task)
            .then(resolve, reject)
            .finally(() => {
              active -= 1;
              next();
            });
        });
        next();
      });
    };
  }

  function toNumber(value) {
    if (value === null || value === undefined || value === "") {
      return null;
    }

    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function toFlag(value) {
    return value ? 1 : 0;
  }

  function toIsoString(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new Error(`Μη έγκυρη τιμή ημερομηνίας: ${value}`);
    }
    return date.toISOString();
  }

  function getFirstValue(source, keys, fallback = "") {
    for (const key of keys) {
      if (source && source[key] !== undefined && source[key] !== null && source[key] !== "") {
        return source[key];
      }
    }

    return fallback;
  }

  function extractArray(rawValue) {
    if (Array.isArray(rawValue)) {
      return rawValue;
    }

    if (Array.isArray(rawValue?.data)) {
      return rawValue.data;
    }

    if (Array.isArray(rawValue?.items)) {
      return rawValue.items;
    }

    if (Array.isArray(rawValue?.results)) {
      return rawValue.results;
    }

    return [];
  }

  function normalizeSpecialities(rawValue) {
    return extractArray(rawValue)
      .map((item, index) => {
        const id = toNumber(getFirstValue(item, ["speciality", "id", "specialityID"], null));
        const name = String(
          getFirstValue(item, ["name", "description", "label"], `Ειδικότητα ${index + 1}`)
        );

        if (id === null) {
          return null;
        }

        return {
          id,
          name
        };
      })
      .filter(Boolean)
      .sort((left, right) => left.name.localeCompare(right.name, "el"));
  }

  function normalizeForeis(rawValue) {
    return extractArray(rawValue)
      .map((item, index) => {
        const id = toNumber(getFirstValue(item, ["hUnitType", "id", "type"], null));
        let name = String(
          getFirstValue(item, ["name", "description", "label"], `Φορέας ${index + 1}`)
        );

        if (id === 18) {
          name = "Δημόσιες Δομές ΠΦΥ";
        } else if (id === 1) {
          name = "Δημόσια Νοσοκομεία ΕΣΥ";
        }

        if (id === null) {
          return null;
        }

        return {
          id,
          name
        };
      })
      .filter(Boolean)
      .sort((left, right) => left.name.localeCompare(right.name, "el"));
  }

  function normalizePrefectures(rawValue) {
    return extractArray(rawValue)
      .map((item, index) => {
        const id = toNumber(getFirstValue(item, ["id", "prefectureID", "prefecture"], null));
        const name = String(
          getFirstValue(item, ["name", "description", "label"], `Νομός ${index + 1}`)
        );

        if (id === null) {
          return null;
        }

        return {
          id,
          name
        };
      })
      .filter(Boolean)
      .sort((left, right) => left.name.localeCompare(right.name, "el"));
  }

  function normalizeCities(rawValue) {
    return extractArray(rawValue)
      .map((item, index) => {
        const id = toNumber(getFirstValue(item, ["id", "cityID", "cityId", "cid"], null));
        const name = String(
          getFirstValue(item, ["name", "description", "city", "label"], `Πόλη ${index + 1}`)
        );

        if (id === null) {
          return null;
        }

        return {
          id,
          name
        };
      })
      .filter(Boolean)
      .sort((left, right) => left.name.localeCompare(right.name, "el"));
  }

  function normalizeProviders(rawValue, mode, forea, city) {
    return extractArray(rawValue)
      .map((item, index) => {
        const providerId =
          mode === "doctor"
            ? getFirstValue(item, ["amka", "i_amka"], null)
            : getFirstValue(item, ["hunit", "id"], null);

        if (!providerId) {
          return null;
        }

        const name =
          mode === "doctor"
            ? String(
                getFirstValue(
                  item,
                  [
                    "fullName",
                    "doctorName",
                    "name"
                  ],
                  `${getFirstValue(item, ["lastName"], "")} ${getFirstValue(item, ["firstName"], "")}`.trim() ||
                    `Πάροχος ${index + 1}`
                )
              )
            : String(getFirstValue(item, ["name", "description"], `Μονάδα ${index + 1}`));

        return {
          providerId: String(providerId),
          providerName: name,
          kind: mode,
          foreaId: forea.id,
          foreaName: forea.name,
          cityId: city.id,
          cityName: city.name,
          coordinate: extractCoordinate(item)
        };
      })
      .filter(Boolean);
  }

  function extractCoordinate(item) {
    const latitude = toNumber(
      getFirstValue(item, ["lattitude", "latitude", "lat", "geoLat"], null)
    );
    const longitude = toNumber(
      getFirstValue(item, ["longitude", "longtitude", "lng", "lon", "geoLng"], null)
    );

    if (
      latitude === null ||
      longitude === null ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    ) {
      return null;
    }

    return {
      latitude,
      longitude
    };
  }

  function extractSlotGroupNames(rawValue) {
    const groups = new Set();

    for (const item of extractArray(rawValue)) {
      const groupName = String(getFirstValue(item, ["groupName"], "")).trim();
      const freeSlots = toNumber(getFirstValue(item, ["freeSlots"], 0)) || 0;

      if (groupName && freeSlots > 0) {
        groups.add(groupName);
      }
    }

    return Array.from(groups).sort((left, right) => left.localeCompare(right, "el"));
  }

  function createAbortController(scan) {
    if (!scan) {
      return null;
    }

    const controller = new AbortController();
    if (!scan.controllers) {
      scan.controllers = new Set();
    }
    scan.controllers.add(controller);
    return controller;
  }

  async function fetchJson(url, options, scan) {
    const controller = createAbortController(scan);
    try {
      const response = await fetch(url, {
        method: options?.method || "GET",
        body: options?.body,
        credentials: "include",
        headers: {
          authorization: "no-auth",
          accept: "application/json",
          ...(options?.body ? { "content-type": "application/json" } : {})
        },
        signal: controller?.signal
      });

      const text = await response.text();
      let data = null;

      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = text;
        }
      }

      if (!response.ok) {
        const detail = typeof data === "string" ? data.slice(0, 300) : JSON.stringify(data).slice(0, 300);
        const error = new Error(`${response.status} ${response.statusText}${detail ? ` - ${detail}` : ""}`);
        error.status = response.status;
        throw error;
      }

      return data;
    } finally {
      scan?.controllers?.delete(controller);
    }
  }

  async function loadBootstrapLookups() {
    const requestState = { controller: null };
    const [specialitiesRaw, foreisRaw, prefecturesRaw] = await Promise.all([
      fetchJson(`${API_BASE}/gen/getspecialities`, null, requestState),
      fetchJson(`${API_BASE}/gen/getHealthUnitTypes/`, null, requestState),
      fetchJson(`${API_BASE}/gen/getprefectures`, null, requestState)
    ]);

    return {
      specialities: normalizeSpecialities(specialitiesRaw),
      foreis: normalizeForeis(foreisRaw),
      prefectures: normalizePrefectures(prefecturesRaw)
    };
  }

  async function loadCities(prefectureId, scan) {
    const requestState = scan || { controller: null };
    const citiesRaw = await fetchJson(
      `${API_BASE}/gen/getcity/${encodeURIComponent(prefectureId)}`,
      null,
      requestState
    );

    return {
      cities: normalizeCities(citiesRaw)
    };
  }

  function buildSearchCriteria(config, cityId, foreaId) {
    return {
      cDoorId: null,
      startDate: toIsoString(config.startDate),
      endDate: toIsoString(config.endDate),
      prefectureID: toNumber(config.prefectureId),
      cityID: cityId,
      regionalUnitID: null,
      municipalityID: null,
      foreasID: foreaId,
      specialityID: toNumber(config.specialityId),
      isCovid: toFlag(config.isCovid),
      isAfternoon: toFlag(config.isAfternoon),
      isOnlyFd: 0,
      isMachine: 0
    };
  }

  async function fetchProvidersForCity(city, forea, config, scan) {
    const searchCriteria = buildSearchCriteria(config, city.id, forea.id);
    const mode = DOCTOR_FOREAS.has(forea.id) ? "doctor" : "hunit";
    const endpoint = mode === "doctor" ? "searchdoctors" : "searchhunits";
    const rawResult = await fetchJson(
      `${API_BASE}/rv/${endpoint}`,
      {
        method: "POST",
        body: JSON.stringify(searchCriteria)
      },
      scan
    );

    return {
      mode,
      searchCriteria,
      providers: normalizeProviders(rawResult, mode, forea, city)
    };
  }

  async function fetchAvailabilityForProvider(searchCriteria, provider, scan) {
    const slotCriteria = { ...searchCriteria };

    if (provider.kind === "doctor") {
      slotCriteria.i_amka = provider.providerId;
    } else {
      slotCriteria.hunit = provider.providerId;
    }

    // Request errors propagate so the scan can report them instead of
    // treating the provider as having no availability.
    const firstAvailable = await fetchJson(
      `${API_BASE}/rv/firstavailableslot`,
      {
        method: "POST",
        body: JSON.stringify(slotCriteria)
      },
      scan
    );

    if (!firstAvailable) {
      return null;
    }

    const firstDate = new Date(firstAvailable);
    if (Number.isNaN(firstDate.getTime())) {
      return null;
    }

    const currentStart = new Date(slotCriteria.startDate);
    const currentEnd = new Date(slotCriteria.endDate);

    if (firstDate > currentEnd) {
      return null;
    }

    if (firstDate > currentStart) {
      slotCriteria.startDate = firstDate.toISOString();
    }

    const slotsRaw = await fetchJson(
      `${API_BASE}/rv/getslotsinit`,
      {
        method: "POST",
        body: JSON.stringify(slotCriteria)
      },
      scan
    );

    const groupNames = extractSlotGroupNames(slotsRaw);
    if (!groupNames.length) {
      return null;
    }

    return {
      groupNames,
      firstAvailable: (firstDate > currentStart ? firstDate : currentStart).toISOString()
    };
  }

  function abortScan(scan) {
    scan.cancelled = true;
    for (const controller of scan.controllers || []) {
      controller.abort();
    }
  }

  // The popup already has the provider types, so it sends them along and the
  // scan does not have to reload the lookups.
  async function resolveForeas(config, scan) {
    if (Array.isArray(config.foreas) && config.foreas.length) {
      return config.foreas
        .map((forea) => ({ id: toNumber(forea.id), name: String(forea.name || "") }))
        .filter((forea) => forea.id !== null);
    }

    const foreis = normalizeForeis(
      await fetchJson(`${API_BASE}/gen/getHealthUnitTypes/`, null, scan)
    );
    return Array.isArray(config.foreaIds) && config.foreaIds.length
      ? foreis.filter((forea) => config.foreaIds.includes(forea.id))
      : foreis;
  }

  function sortedNames(values) {
    return Array.from(values).sort((left, right) => left.localeCompare(right, "el"));
  }

  async function runScan(requestId, config) {
    if (activeScan) {
      abortScan(activeScan);
    }

    const scan = {
      requestId,
      cancelled: false,
      controllers: new Set()
    };
    activeScan = scan;

    try {
      const [selectedForeas, cityLookup] = await Promise.all([
        resolveForeas(config, scan),
        loadCities(config.prefectureId, scan)
      ]);

      if (!selectedForeas.length) {
        throw new Error("Δεν βρέθηκαν φορείς για αναζήτηση.");
      }

      const cities = cityLookup.cities;
      if (!cities.length) {
        throw new Error(`Δεν βρέθηκαν πόλεις για τον νομό ${config.prefectureId}.`);
      }

      const pauseMs = Math.max(0, Number(config.delayMs || 0));
      const parallelRequests = Math.min(6, Math.max(1, Number(config.parallelRequests || 4)));
      const schedule = createLimiter(parallelRequests);
      const results = [];
      const uniqueTimeGroups = new Set();
      const failures = { searches: 0, providers: 0, cities: new Set(), reasons: {} };
      const progress = {
        current: 0,
        total: cities.length * selectedForeas.length,
        citiesDone: 0,
        citiesTotal: cities.length,
        citiesWithResults: 0,
        providersChecked: 0,
        providerMatches: 0,
        label: ""
      };
      let lastProgressAt = 0;

      const recordFailure = (kind, city, error) => {
        const reason = error?.status ? `HTTP ${error.status}` : "Σφάλμα δικτύου";
        failures[kind] += 1;
        failures.cities.add(city.name);
        failures.reasons[reason] = (failures.reasons[reason] || 0) + 1;
      };

      const emitProgress = (force) => {
        const now = Date.now();
        if (!force && now - lastProgressAt < PROGRESS_INTERVAL_MS) {
          return;
        }
        lastProgressAt = now;
        emit(PROGRESS_EVENT, { requestId, progress: { ...progress } });
      };

      // Every request to the site goes through the limiter, so the number of
      // simultaneous requests never exceeds the configured limit.
      const runLimited = (task, isUrgent) =>
        schedule(async () => {
          if (scan.cancelled) {
            return null;
          }
          try {
            return await task();
          } finally {
            if (pauseMs > 0 && !scan.cancelled) {
              await sleep(pauseMs);
            }
          }
        }, isUrgent);

      const scanForea = async (city, forea, cityState) => {
        let providers = [];
        let searchCriteria = null;

        try {
          const response = await runLimited(
            () => fetchProvidersForCity(city, forea, config, scan),
            false
          );
          if (response) {
            providers = response.providers;
            searchCriteria = response.searchCriteria;
          }
        } catch (error) {
          if (scan.cancelled) {
            return;
          }
          recordFailure("searches", city, error);
        }

        const foreaGroupNames = new Set();
        let foreaProviderMatches = 0;

        await Promise.all(
          providers.map(async (provider) => {
            let availability = null;
            try {
              availability = await runLimited(
                () => fetchAvailabilityForProvider(searchCriteria, provider, scan),
                true
              );
            } catch (error) {
              if (scan.cancelled) {
                return;
              }
              recordFailure("providers", city, error);
            }

            if (scan.cancelled) {
              return;
            }

            progress.providersChecked += 1;

            if (availability) {
              foreaProviderMatches += 1;
              cityState.providerMatches += 1;
              progress.providerMatches += 1;

              if (
                !cityState.firstAvailable ||
                availability.firstAvailable < cityState.firstAvailable
              ) {
                cityState.firstAvailable = availability.firstAvailable;
              }

              if (provider.coordinate) {
                const { latitude, longitude } = provider.coordinate;
                cityState.points.set(`${latitude},${longitude}`, { latitude, longitude });
              }

              for (const groupName of availability.groupNames) {
                foreaGroupNames.add(groupName);
                cityState.groupNames.add(groupName);
                uniqueTimeGroups.add(groupName);
              }
            }

            emitProgress(false);
          })
        );

        if (scan.cancelled) {
          return;
        }

        if (foreaGroupNames.size > 0) {
          cityState.foreas.push({
            foreaId: forea.id,
            foreaName: forea.name,
            providerMatches: foreaProviderMatches,
            groupNames: sortedNames(foreaGroupNames)
          });
        }

        progress.current += 1;
        progress.label = `${city.name} / ${forea.name}`;
        emitProgress(false);
      };

      const scanCity = async (city) => {
        const cityState = {
          groupNames: new Set(),
          foreas: [],
          points: new Map(),
          providerMatches: 0,
          firstAvailable: null
        };

        await Promise.all(selectedForeas.map((forea) => scanForea(city, forea, cityState)));

        if (scan.cancelled) {
          return;
        }

        progress.citiesDone += 1;

        if (cityState.groupNames.size > 0) {
          const row = {
            cityId: city.id,
            cityName: city.name,
            providerMatches: cityState.providerMatches,
            firstAvailable: cityState.firstAvailable,
            groupNames: sortedNames(cityState.groupNames),
            points: Array.from(cityState.points.values()),
            foreas: cityState.foreas.sort((left, right) =>
              left.foreaName.localeCompare(right.foreaName, "el")
            )
          };
          results.push(row);
          progress.citiesWithResults += 1;
          // Send each city as soon as it is complete so the popup can show it.
          emit(CITY_EVENT, { requestId, row });
        }

        emitProgress(false);
      };

      await Promise.all(cities.map(scanCity));

      if (scan.cancelled) {
        emit(CANCELLED_EVENT, {
          requestId,
          message: "Η σάρωση ακυρώθηκε."
        });
        return;
      }

      const sortedResults = results.sort((left, right) =>
        left.cityName.localeCompare(right.cityName, "el")
      );
      const summary = {
        totalCities: cities.length,
        citiesWithResults: sortedResults.length,
        totalForeas: selectedForeas.length,
        providersChecked: progress.providersChecked,
        providerMatches: progress.providerMatches,
        timeGroups: sortedNames(uniqueTimeGroups),
        failures: {
          searches: failures.searches,
          providers: failures.providers,
          cities: Array.from(failures.cities),
          reasons: failures.reasons
        },
        generatedAt: new Date().toISOString()
      };

      emit(COMPLETE_EVENT, {
        requestId,
        summary,
        results: sortedResults
      });
    } catch (error) {
      const wasCancelled = scan.cancelled || error?.name === "AbortError";
      // Stop whatever is still queued or in flight.
      abortScan(scan);

      if (wasCancelled) {
        emit(CANCELLED_EVENT, {
          requestId,
          message: "Η σάρωση ακυρώθηκε."
        });
        return;
      }

      emit(ERROR_EVENT, {
        requestId,
        error: error?.message || String(error)
      });
    } finally {
      if (activeScan === scan) {
        activeScan = null;
      }
    }
  }

  window.addEventListener(REQUEST_EVENT, (event) => {
    const { requestId, command, payload } = event.detail || {};

    if (!requestId || !command) {
      return;
    }

    (async () => {
      try {
        switch (command) {
          case "bootstrap": {
            respond(requestId, true, await loadBootstrapLookups());
            return;
          }

          case "loadCities": {
            respond(requestId, true, await loadCities(payload?.prefectureId));
            return;
          }

          case "getCurrentLocation": {
            if (!navigator.geolocation) {
              throw new Error("Η γεωεντόπιση δεν υποστηρίζεται από τον browser.");
            }

            const position = await new Promise((resolve, reject) => {
              navigator.geolocation.getCurrentPosition(
                resolve,
                (error) => {
                  switch (error.code) {
                    case error.PERMISSION_DENIED:
                      reject(new Error("Δεν δόθηκε άδεια πρόσβασης στην τοποθεσία."));
                      break;
                    case error.POSITION_UNAVAILABLE:
                      reject(new Error("Η τοποθεσία δεν είναι διαθέσιμη αυτή τη στιγμή."));
                      break;
                    case error.TIMEOUT:
                      reject(new Error("Ο εντοπισμός τοποθεσίας έληξε χρονικά."));
                      break;
                    default:
                      reject(new Error(error.message || "Αποτυχία εντοπισμού τοποθεσίας."));
                  }
                },
                {
                  enableHighAccuracy: true,
                  timeout: 10000,
                  maximumAge: 60000
                }
              );
            });

            respond(requestId, true, {
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
              accuracy: position.coords.accuracy
            });
            return;
          }

          case "startScan": {
            respond(requestId, true, { started: true });
            runScan(payload?.requestId, payload?.config);
            return;
          }

          case "scanStatus": {
            respond(requestId, true, { activeRequestId: activeScan?.requestId || null });
            return;
          }

          case "cancelScan": {
            const didCancel = Boolean(
              activeScan && activeScan.requestId === payload?.requestId
            );

            if (didCancel) {
              abortScan(activeScan);
            }

            respond(requestId, true, { cancelled: didCancel });
            return;
          }

          default:
            respond(requestId, false, `Άγνωστη εντολή γέφυρας: ${command}`);
        }
      } catch (error) {
        respond(requestId, false, error?.message || String(error));
      }
    })();
  });

  document.documentElement.dataset.fdCitySweepBridgeReady = "1";
  emit(READY_EVENT, {});
})();
