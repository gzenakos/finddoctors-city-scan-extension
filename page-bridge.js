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

  async function forEachConcurrent(items, limit, worker) {
    let nextIndex = 0;
    const workerCount = Math.min(items.length, Math.max(1, limit));

    async function runWorker() {
      while (nextIndex < items.length) {
        const index = nextIndex;
        nextIndex += 1;
        await worker(items[index], index);
      }
    }

    await Promise.all(Array.from({ length: workerCount }, runWorker));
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
          name,
          raw: item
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
          name,
          raw: item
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
          name,
          raw: item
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
          name,
          raw: item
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
          coordinate: extractCoordinate(item),
          raw: item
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
        throw new Error(`${response.status} ${response.statusText}${detail ? ` - ${detail}` : ""}`);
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

  async function loadCities(prefectureId) {
    const requestState = { controller: null };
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

  async function fetchGroupNamesForProvider(searchCriteria, provider, scan) {
    const slotCriteria = { ...searchCriteria };

    if (provider.kind === "doctor") {
      slotCriteria.i_amka = provider.providerId;
    } else {
      slotCriteria.hunit = provider.providerId;
    }

    let firstAvailable;
    try {
      firstAvailable = await fetchJson(
        `${API_BASE}/rv/firstavailableslot`,
        {
          method: "POST",
          body: JSON.stringify(slotCriteria)
        },
        scan
      );
    } catch {
      return [];
    }

    if (!firstAvailable) {
      return [];
    }

    const firstDate = new Date(firstAvailable);
    if (Number.isNaN(firstDate.getTime())) {
      return [];
    }

    const currentStart = new Date(slotCriteria.startDate);
    const currentEnd = new Date(slotCriteria.endDate);

    if (firstDate > currentEnd) {
      return [];
    }

    if (firstDate > currentStart) {
      slotCriteria.startDate = firstDate.toISOString();
    }

    let slotsRaw;
    try {
      slotsRaw = await fetchJson(
        `${API_BASE}/rv/getslotsinit`,
        {
          method: "POST",
          body: JSON.stringify(slotCriteria)
        },
        scan
      );
    } catch {
      return [];
    }

    return extractSlotGroupNames(slotsRaw);
  }

  function buildProgressLabel(city, forea, providerIndex, providerTotal) {
    if (providerTotal > 0) {
      return `Έλεγχος ${city.name} / ${forea.name} (${providerIndex}/${providerTotal})`;
    }

    return `Έλεγχος ${city.name} / ${forea.name}`;
  }

  async function runScan(requestId, config) {
    if (activeScan) {
      activeScan.cancelled = true;
      for (const controller of activeScan.controllers || []) {
        controller.abort();
      }
    }

    const scan = {
      requestId,
      cancelled: false,
      controllers: new Set()
    };
    activeScan = scan;

    try {
      const lookups = await loadBootstrapLookups();
      const selectedForeas = lookups.foreis.filter((forea) =>
        Array.isArray(config.foreaIds) && config.foreaIds.length
          ? config.foreaIds.includes(forea.id)
          : true
      );

      if (!selectedForeas.length) {
        throw new Error("Δεν βρέθηκαν φορείς για αναζήτηση.");
      }

      const cityLookup = await loadCities(config.prefectureId);
      const cities = cityLookup.cities;

      if (!cities.length) {
        throw new Error(`Δεν βρέθηκαν πόλεις για τον νομό ${config.prefectureId}.`);
      }

      const progressTotal = cities.length * selectedForeas.length;
      let progressCurrent = 0;
      let matchedCities = 0;
      const uniqueTimeGroups = new Set();
      const results = [];
      const pauseMs = Math.max(0, Number(config.delayMs || 0));
      const parallelRequests = Math.min(6, Math.max(1, Number(config.parallelRequests || 4)));

      for (const city of cities) {
        if (scan.cancelled) {
          emit(CANCELLED_EVENT, {
            requestId,
            message: "Η αναζήτηση ακυρώθηκε."
          });
          return;
        }

        const cityGroupNames = new Set();
        const cityForeaMatches = [];
        const cityPointMap = new Map();
        let cityProviderMatches = 0;

        for (const forea of selectedForeas) {
          if (scan.cancelled) {
            emit(CANCELLED_EVENT, {
              requestId,
              message: "Η αναζήτηση ακυρώθηκε."
            });
            return;
          }

          progressCurrent += 1;
          let providers = [];
          let searchCriteria = null;

          try {
            const providerResponse = await fetchProvidersForCity(city, forea, config, scan);
            providers = providerResponse.providers;
            searchCriteria = providerResponse.searchCriteria;
          } catch (error) {
            emit(PROGRESS_EVENT, {
              requestId,
              progress: {
                current: progressCurrent,
                total: progressTotal,
                cityId: city.id,
                cityName: city.name,
                foreaId: forea.id,
                foreaName: forea.name,
                label: `${buildProgressLabel(city, forea, 0, 0)} - ${error.message}`
              }
            });

            if (pauseMs > 0) {
              await sleep(pauseMs);
            }
            continue;
          }

          const foreaGroupNames = new Set();
          let foreaProviderMatches = 0;

          let providersCompleted = 0;
          await forEachConcurrent(providers, parallelRequests, async (provider) => {
            if (scan.cancelled) {
              return;
            }

            emit(PROGRESS_EVENT, {
              requestId,
              progress: {
                current: progressCurrent,
                total: progressTotal,
                cityId: city.id,
                cityName: city.name,
                foreaId: forea.id,
                foreaName: forea.name,
                providerCurrent: providersCompleted,
                providerTotal: providers.length,
                label: buildProgressLabel(city, forea, providersCompleted, providers.length)
              }
            });

            const groupNames = await fetchGroupNamesForProvider(searchCriteria, provider, scan);

            if (groupNames.length) {
              foreaProviderMatches += 1;
              cityProviderMatches += 1;

              if (provider.coordinate) {
                const pointKey = `${provider.coordinate.latitude},${provider.coordinate.longitude}`;
                if (!cityPointMap.has(pointKey)) {
                  cityPointMap.set(pointKey, {
                    latitude: provider.coordinate.latitude,
                    longitude: provider.coordinate.longitude
                  });
                }
              }

              for (const groupName of groupNames) {
                foreaGroupNames.add(groupName);
                cityGroupNames.add(groupName);
                uniqueTimeGroups.add(groupName);
              }
            }

            if (pauseMs > 0) {
              await sleep(pauseMs);
            }

            providersCompleted += 1;
          });

          if (scan.cancelled) {
            emit(CANCELLED_EVENT, {
              requestId,
              message: "Η αναζήτηση ακυρώθηκε."
            });
            return;
          }

          if (foreaGroupNames.size > 0) {
            cityForeaMatches.push({
              foreaId: forea.id,
              foreaName: forea.name,
              providerMatches: foreaProviderMatches,
              groupNames: Array.from(foreaGroupNames).sort((left, right) =>
                left.localeCompare(right, "el")
              )
            });
          }

          emit(PROGRESS_EVENT, {
            requestId,
            progress: {
              current: progressCurrent,
              total: progressTotal,
              cityId: city.id,
              cityName: city.name,
              foreaId: forea.id,
              foreaName: forea.name,
              label: `${city.name} / ${forea.name} - ${foreaGroupNames.size} groupName`
            }
          });
        }

        if (cityGroupNames.size > 0) {
          matchedCities += 1;
          results.push({
            cityId: city.id,
            cityName: city.name,
            providerMatches: cityProviderMatches,
            groupNames: Array.from(cityGroupNames).sort((left, right) =>
              left.localeCompare(right, "el")
            ),
            points: Array.from(cityPointMap.values()),
            foreas: cityForeaMatches
          });
        }
      }

      const sortedResults = results.sort((left, right) => left.cityName.localeCompare(right.cityName, "el"));
      const timeGroups = Array.from(uniqueTimeGroups).sort((left, right) => left.localeCompare(right, "el"));
      const summary = {
        totalCities: cities.length,
        citiesWithResults: matchedCities,
        totalForeas: selectedForeas.length,
        providerMatches: sortedResults.reduce((sum, row) => sum + row.providerMatches, 0),
        timeGroups,
        generatedAt: new Date().toISOString()
      };

      emit(COMPLETE_EVENT, {
        requestId,
        summary,
        results: sortedResults
      });
    } catch (error) {
      if (scan.cancelled || error?.name === "AbortError") {
        emit(CANCELLED_EVENT, {
          requestId,
          message: "Η αναζήτηση ακυρώθηκε."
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

          case "cancelScan": {
            const didCancel = Boolean(
              activeScan && activeScan.requestId === payload?.requestId
            );

            if (didCancel) {
              activeScan.cancelled = true;
              for (const controller of activeScan.controllers || []) {
                controller.abort();
              }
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
