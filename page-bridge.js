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
  const PARALLEL_REQUESTS = 4;
  // Responses that mean "too busy, try later". A scan request that gets one,
  // or fails on the network, is repeated after each of these waits.
  const RETRY_STATUSES = new Set([429, 502, 503, 504]);
  const RETRY_DELAYS_MS = [1000, 3000];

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

  function normalizeCityName(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toUpperCase();
  }

  function createCityIndex(cities) {
    const byId = new Map();
    const byName = new Map();

    for (const city of cities) {
      byId.set(city.id, city);
      const key = normalizeCityName(city.name);
      if (key && !byName.has(key)) {
        byName.set(key, city);
      }
    }

    return { byId, byName };
  }

  // A prefecture-wide search returns providers from every city, so the city
  // comes from the provider record: the id when it exists, otherwise the name.
  function resolveProviderCity(item, mode, cityIndex) {
    const idKeys = mode === "doctor" ? ["cityId", "cityID"] : ["citylnk", "cityId", "cityID"];
    const nameKeys = mode === "doctor" ? ["cityName", "city"] : ["city", "cityName"];
    const cityId = toNumber(getFirstValue(item, idKeys, null));

    if (cityId !== null && cityIndex.byId.has(cityId)) {
      return cityIndex.byId.get(cityId);
    }

    const cityName = normalizeCityName(getFirstValue(item, nameKeys, ""));
    return (cityName && cityIndex.byName.get(cityName)) || null;
  }

  // Pass a city when the search was for that city. Pass a city index when the
  // search covered the whole prefecture; providers without a known city get
  // cityId null.
  function normalizeProviders(rawValue, mode, forea, city, cityIndex) {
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
        const providerCity = city || (cityIndex ? resolveProviderCity(item, mode, cityIndex) : null);

        return {
          providerId: String(providerId),
          providerName: name,
          kind: mode,
          foreaId: forea.id,
          foreaName: forea.name,
          cityId: providerCity ? providerCity.id : null,
          cityName: providerCity ? providerCity.name : "",
          zip: normalizeZip(getFirstValue(item, ["zip", "postalCode", "tk"], "")),
          coordinate: extractCoordinate(item)
        };
      })
      .filter(Boolean);
  }

  // Greek postal codes have 5 digits and are often written as "153 43".
  function normalizeZip(value) {
    const digits = String(value).replace(/\D/g, "");
    return digits.length === 5 ? digits : "";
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
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await fetchJsonOnce(url, options, scan);
      } catch (error) {
        const isTemporary = error?.status === undefined || RETRY_STATUSES.has(error.status);
        const canRetry =
          scan?.retries &&
          !scan.cancelled &&
          error?.name !== "AbortError" &&
          isTemporary &&
          attempt < RETRY_DELAYS_MS.length;

        if (!canRetry) {
          throw error;
        }

        // The request keeps its place in the limiter while it waits, so the
        // scan slows down when the site is busy.
        await sleep(RETRY_DELAYS_MS[attempt]);
        if (scan.cancelled) {
          throw error;
        }
      }
    }
  }

  async function fetchJsonOnce(url, options, scan) {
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

  // With a city the search covers that city only. Without one (city null) it
  // covers the whole prefecture in a single request.
  async function fetchProviders(city, forea, config, scan, cityIndex) {
    const searchCriteria = buildSearchCriteria(config, city ? city.id : null, forea.id);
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
      providers: normalizeProviders(rawResult, mode, forea, city, cityIndex)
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
      retries: true,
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

      const schedule = createLimiter(PARALLEL_REQUESTS);
      const cityIndex = createCityIndex(cities);
      const cityStates = new Map();
      // Postal code -> where its providers are. The popup uses it to measure
      // distances from a postal code without asking an outside service.
      const zipPoints = new Map();
      const uniqueTimeGroups = new Set();
      const failures = { searches: 0, providers: 0, cities: new Set(), reasons: {} };
      const progress = {
        percent: 0,
        searchesDone: 0,
        searchesTotal: selectedForeas.length,
        citiesTotal: cities.length,
        citiesWithResults: 0,
        providersChecked: 0,
        providersTotal: 0,
        providerMatches: 0,
        label: ""
      };
      let lastProgressAt = 0;

      const recordFailure = (kind, placeName, error) => {
        const reason = error?.status ? `HTTP ${error.status}` : "Σφάλμα δικτύου";
        failures[kind] += 1;
        failures.cities.add(placeName);
        failures.reasons[reason] = (failures.reasons[reason] || 0) + 1;
      };

      const emitProgress = (force) => {
        const now = Date.now();
        if (!force && now - lastProgressAt < PROGRESS_INTERVAL_MS) {
          return;
        }
        lastProgressAt = now;

        // The searches are worth 10% and the provider checks 90%. The number of
        // providers is known only after the searches return, so the checks
        // count in proportion to the searches that are done.
        const searchShare = progress.searchesTotal
          ? progress.searchesDone / progress.searchesTotal
          : 0;
        const searchesFinished = progress.searchesDone >= progress.searchesTotal;
        const checkShare = progress.providersTotal
          ? progress.providersChecked / progress.providersTotal
          : searchesFinished
            ? 1
            : 0;
        progress.percent = Math.floor(searchShare * (10 + 90 * checkShare));

        emit(PROGRESS_EVENT, { requestId, progress: { ...progress } });
      };

      // Every request to the site goes through the limiter, so the number of
      // simultaneous requests never exceeds the limit.
      const runLimited = (task, isUrgent) =>
        schedule(() => (scan.cancelled ? null : task()), isUrgent);

      const cityStateFor = (city) => {
        let cityState = cityStates.get(city.id);
        if (!cityState) {
          cityState = {
            city,
            groupNames: new Set(),
            foreas: new Map(),
            points: new Map(),
            providers: [],
            providerMatches: 0,
            firstAvailable: null
          };
          cityStates.set(city.id, cityState);
        }
        return cityState;
      };

      const buildRow = (cityState) => ({
        cityId: cityState.city.id,
        cityName: cityState.city.name,
        providerMatches: cityState.providerMatches,
        firstAvailable: cityState.firstAvailable,
        groupNames: sortedNames(cityState.groupNames),
        points: Array.from(cityState.points.values()),
        // Kept so a result can be opened in the site's own search.
        providers: cityState.providers
          .slice()
          .sort((left, right) => left.firstAvailable.localeCompare(right.firstAvailable)),
        foreas: Array.from(cityState.foreas.entries())
          .map(([foreaId, foreaState]) => ({
            foreaId,
            foreaName: foreaState.foreaName,
            providerMatches: foreaState.providerMatches,
            groupNames: sortedNames(foreaState.groupNames)
          }))
          .sort((left, right) => left.foreaName.localeCompare(right.foreaName, "el"))
      });

      const addMatch = (city, forea, provider, availability) => {
        const cityState = cityStateFor(city);
        let foreaState = cityState.foreas.get(forea.id);
        if (!foreaState) {
          foreaState = { foreaName: forea.name, providerMatches: 0, groupNames: new Set() };
          cityState.foreas.set(forea.id, foreaState);
        }

        if (cityState.groupNames.size === 0) {
          progress.citiesWithResults += 1;
        }

        cityState.providers.push({
          name: provider.providerName,
          foreaId: forea.id,
          foreaName: forea.name,
          firstAvailable: availability.firstAvailable,
          groupNames: availability.groupNames,
          // For the map. Null when the site gave no position.
          coordinate: provider.coordinate
        });
        foreaState.providerMatches += 1;
        cityState.providerMatches += 1;
        progress.providerMatches += 1;

        if (!cityState.firstAvailable || availability.firstAvailable < cityState.firstAvailable) {
          cityState.firstAvailable = availability.firstAvailable;
        }

        if (provider.coordinate) {
          const { latitude, longitude } = provider.coordinate;
          cityState.points.set(`${latitude},${longitude}`, { latitude, longitude });
        }

        for (const groupName of availability.groupNames) {
          foreaState.groupNames.add(groupName);
          cityState.groupNames.add(groupName);
          uniqueTimeGroups.add(groupName);
        }

        // Send the city as soon as it has a match, and again whenever it
        // gains one, so the popup shows it before the scan ends.
        emit(CITY_EVENT, { requestId, row: buildRow(cityState) });
      };

      // Checks the providers of one search. Returns the ones with free
      // appointments together with their availability.
      const checkProviders = async (providers, searchCriteria, forea, placeName) => {
        const matches = [];

        for (const provider of providers) {
          if (provider.zip && provider.coordinate) {
            const entry = zipPoints.get(provider.zip) || { latitude: 0, longitude: 0, count: 0 };
            entry.latitude += provider.coordinate.latitude;
            entry.longitude += provider.coordinate.longitude;
            entry.count += 1;
            zipPoints.set(provider.zip, entry);
          }
        }

        progress.providersTotal += providers.length;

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
              recordFailure("providers", provider.cityName || placeName, error);
            }

            if (scan.cancelled) {
              return;
            }

            progress.providersChecked += 1;
            progress.label = `${provider.cityName || placeName} / ${forea.name}`;

            if (availability) {
              matches.push({ provider, availability });
            }

            emitProgress(false);
          })
        );

        return matches;
      };

      // City by city search for one provider type. It is the fallback when the
      // prefecture-wide search fails (pending is null: every provider is
      // checked) and it locates the providers whose record has no city
      // (pending holds them: nothing else is checked and the searches stop as
      // soon as all of them are located).
      const scanForeaByCity = async (forea, pending) => {
        // Locating providers stops early and comes last, so it is left out of
        // the percentage. Otherwise the bar would jump back near the end.
        if (pending) {
          progress.label = `Εντοπισμός πόλης παρόχου / ${forea.name}`;
          emitProgress(true);
        } else {
          progress.searchesTotal += cities.length;
        }

        await Promise.all(
          cities.map(async (city) => {
            let response = null;

            try {
              response = await runLimited(() => {
                if (pending && pending.size === 0) {
                  return null;
                }
                return fetchProviders(city, forea, config, scan, null);
              }, false);
            } catch (error) {
              if (scan.cancelled) {
                return;
              }
              recordFailure("searches", city.name, error);
            }

            if (scan.cancelled) {
              return;
            }

            if (!pending) {
              progress.searchesDone += 1;
            }

            if (response && pending) {
              for (const provider of response.providers) {
                const match = pending.get(provider.providerId);
                if (match) {
                  pending.delete(provider.providerId);
                  addMatch(city, forea, match.provider, match.availability);
                }
              }
            } else if (response) {
              const matches = await checkProviders(
                response.providers,
                response.searchCriteria,
                forea,
                city.name
              );
              for (const match of matches) {
                addMatch(city, forea, match.provider, match.availability);
              }
            }

            emitProgress(false);
          })
        );
      };

      const prefectureLabel = String(config.prefectureName || "Όλος ο νομός");
      const unknownCity = { id: -1, name: "Χωρίς καταχωρημένη πόλη" };

      const scanForea = async (forea) => {
        let response = null;

        try {
          response = await runLimited(
            () => fetchProviders(null, forea, config, scan, cityIndex),
            false
          );
        } catch (error) {
          if (scan.cancelled) {
            return;
          }
          // The fallback below repeats the search city by city, so this
          // failure is not reported on its own.
        }

        if (scan.cancelled) {
          return;
        }

        progress.searchesDone += 1;
        progress.label = `${prefectureLabel} / ${forea.name}`;
        emitProgress(false);

        if (!response) {
          await scanForeaByCity(forea, null);
          return;
        }

        const matches = await checkProviders(
          response.providers,
          response.searchCriteria,
          forea,
          prefectureLabel
        );
        const pending = new Map();

        for (const match of matches) {
          const city = cityIndex.byId.get(match.provider.cityId);
          if (city) {
            addMatch(city, forea, match.provider, match.availability);
          } else {
            pending.set(match.provider.providerId, match);
          }
        }

        if (pending.size > 0 && !scan.cancelled) {
          await scanForeaByCity(forea, pending);
        }

        if (scan.cancelled) {
          return;
        }

        for (const match of pending.values()) {
          addMatch(unknownCity, forea, match.provider, match.availability);
        }
      };

      await Promise.all(selectedForeas.map(scanForea));

      const results = [];
      if (!scan.cancelled) {
        for (const cityState of cityStates.values()) {
          results.push(buildRow(cityState));
        }
        emitProgress(true);
      }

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
        zipPoints: Array.from(zipPoints.entries()).map(([zip, entry]) => [
          zip,
          Number((entry.latitude / entry.count).toFixed(5)),
          Number((entry.longitude / entry.count).toFixed(5))
        ]),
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

          case "keepAlive": {
            // One light request is enough for the site's server to count the
            // session as active again.
            const response = await fetch(`${API_BASE}/gen/getprefectures`, {
              credentials: "include",
              headers: { authorization: "no-auth", accept: "application/json" }
            });
            // Reading the answer to the end lets the browser record the request
            // as finished, which is what restarts the session clock.
            await response.text();
            respond(requestId, true, { renewed: response.ok, status: response.status });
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
