// A small map for the results: street-map tiles, pins and controls.
//
// It is written here instead of taken from a map library, so that the
// extension carries no third-party code. The picture tiles come from
// Geoapify, and only while a map is on screen. OpenStreetMap's own tile
// server does not serve extension pages, which cannot say where they ask from.
const fdMapView = (() => {
  const TILE_SIZE = 256;
  const MIN_ZOOM = 5;
  const MAX_ZOOM = 18;
  const TILE_URL = "https://maps.geoapify.com/v1/tile/osm-carto/{z}/{x}/{y}{sharp}.png?apiKey={key}";
  // The API key of this project at Geoapify (myprojects.geoapify.com). It
  // travels in the address of every tile, so it is not a secret. Without it
  // the map asks for no tiles and shows the pins on a plain background.
  const TILE_KEY = "599431d3f2e44438b8045ca8f5237491";

  // The address of one tile, or nothing when there is no key to ask with. A
  // sharp tile has twice the dots for the same area, for dense screens.
  function tileUrl(zoom, x, y, key, sharp = false) {
    if (!key) {
      return "";
    }
    return TILE_URL.replace("{z}", zoom)
      .replace("{x}", x)
      .replace("{y}", y)
      .replace("{sharp}", sharp ? "@2x" : "")
      .replace("{key}", encodeURIComponent(key));
  }

  // Web Mercator: where a place falls, in pixels, on the whole-world picture
  // of one zoom level.
  function project(latitude, longitude, zoom) {
    const worldSize = TILE_SIZE * 2 ** zoom;
    const sine = Math.sin((latitude * Math.PI) / 180);
    return {
      x: ((longitude + 180) / 360) * worldSize,
      y: (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * worldSize
    };
  }

  function unproject(x, y, zoom) {
    const worldSize = TILE_SIZE * 2 ** zoom;
    const exponent = Math.exp((0.5 - y / worldSize) * 4 * Math.PI);
    return {
      latitude: (Math.asin((exponent - 1) / (exponent + 1)) * 180) / Math.PI,
      longitude: (x / worldSize) * 360 - 180
    };
  }

  // The closest view that still shows every point, with room around them.
  function viewToFit(points, width, height, padding = 48) {
    if (!points.length) {
      return null;
    }

    const latitudes = points.map((point) => point.latitude);
    const longitudes = points.map((point) => point.longitude);
    const north = Math.max(...latitudes);
    const south = Math.min(...latitudes);
    const east = Math.max(...longitudes);
    const west = Math.min(...longitudes);

    let zoom = MAX_ZOOM - 3;
    for (; zoom > MIN_ZOOM; zoom -= 1) {
      const topLeft = project(north, west, zoom);
      const bottomRight = project(south, east, zoom);
      const fits =
        bottomRight.x - topLeft.x <= width - padding * 2 &&
        bottomRight.y - topLeft.y <= height - padding * 2;
      if (fits) {
        break;
      }
    }

    // The middle is taken on the flat picture, not from the angles, so the
    // points end up centred on screen.
    const topLeft = project(north, west, zoom);
    const bottomRight = project(south, east, zoom);
    const middle = unproject((topLeft.x + bottomRight.x) / 2, (topLeft.y + bottomRight.y) / 2, zoom);
    return { ...middle, zoom };
  }

  // The tiles that cover a view: their numbers and where each one goes.
  function tilesFor(centre, zoom, width, height) {
    const middle = project(centre.latitude, centre.longitude, zoom);
    const left = middle.x - width / 2;
    const top = middle.y - height / 2;
    const count = 2 ** zoom;
    const tiles = [];

    for (let column = Math.floor(left / TILE_SIZE); column * TILE_SIZE < left + width; column += 1) {
      for (let row = Math.floor(top / TILE_SIZE); row * TILE_SIZE < top + height; row += 1) {
        if (row < 0 || row >= count) {
          continue;
        }
        tiles.push({
          // Stays the same while the map is dragged, so a tile is loaded once.
          key: `${zoom}/${column}/${row}`,
          // The map repeats sideways, so a column past the edge wraps round.
          x: ((column % count) + count) % count,
          y: row,
          left: Math.round(column * TILE_SIZE - left),
          top: Math.round(row * TILE_SIZE - top)
        });
      }
    }
    return tiles;
  }

  // onSelect(id) is told which pin was picked, or null when its window is
  // closed. renderPopup(id) gives the nodes shown in the window of a pin, or
  // null when it has nothing to show.
  function create(container, { onSelect, renderPopup } = {}) {
    const hasTiles = Boolean(TILE_KEY);
    const sharp = (globalThis.devicePixelRatio || 1) > 1;
    container.classList.add("map");
    container.classList.toggle("map--plain", !hasTiles);
    container.innerHTML = `
      <div class="map__tiles" aria-hidden="true"></div>
      <div class="map__pins"></div>
      <div class="map__popup" hidden>
        <div class="map__popup-box" role="dialog" aria-label="Πάροχοι σε αυτό το σημείο">
          <button type="button" class="map__popup-close" aria-label="Κλείσιμο" title="Κλείσιμο">×</button>
          <div class="map__popup-body"></div>
        </div>
      </div>
      <div class="map__controls">
        <button type="button" data-zoom="1" aria-label="Μεγέθυνση" title="Μεγέθυνση">+</button>
        <button type="button" data-zoom="-1" aria-label="Σμίκρυνση" title="Σμίκρυνση">−</button>
      </div>
      <div class="map__credit">Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer">Geoapify</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a></div>
    `;
    // Geoapify's free plan asks for its name on the map, next to
    // OpenStreetMap's. A map without their pictures owes them no credit.
    if (!hasTiles) {
      container.querySelector(".map__credit").remove();
    }

    const tileLayer = container.querySelector(".map__tiles");
    const pinLayer = container.querySelector(".map__pins");
    const popup = container.querySelector(".map__popup");
    const popupBody = container.querySelector(".map__popup-body");
    const popupBox = container.querySelector(".map__popup-box");
    const tileImages = new Map();
    let centre = { latitude: 37.98, longitude: 23.73 };
    let zoom = 10;
    let pins = [];
    let selectedId = null;

    function size() {
      return { width: container.clientWidth, height: container.clientHeight };
    }

    function draw() {
      const { width, height } = size();
      if (!width || !height) {
        return;
      }

      const wanted = new Set();
      for (const tile of hasTiles ? tilesFor(centre, zoom, width, height) : []) {
        wanted.add(tile.key);

        let image = tileImages.get(tile.key);
        if (!image) {
          image = document.createElement("img");
          image.alt = "";
          image.draggable = false;
          image.src = tileUrl(zoom, tile.x, tile.y, TILE_KEY, sharp);
          tileImages.set(tile.key, image);
          tileLayer.appendChild(image);
        }
        image.style.transform = `translate(${tile.left}px, ${tile.top}px)`;
      }
      for (const [key, image] of tileImages) {
        if (!wanted.has(key)) {
          image.remove();
          tileImages.delete(key);
        }
      }

      const middle = project(centre.latitude, centre.longitude, zoom);
      for (const pin of pins) {
        const place = project(pin.latitude, pin.longitude, zoom);
        pin.element.style.transform = `translate(${Math.round(place.x - middle.x + width / 2)}px, ${Math.round(
          place.y - middle.y + height / 2
        )}px)`;
        pin.element.classList.toggle("is-selected", pin.id === selectedId);
        // The window of the picked pin travels with it.
        if (pin.id === selectedId) {
          popup.style.transform = pin.element.style.transform;
        }
      }
    }

    // Fills the window of the picked pin, or puts it away when none is picked.
    function showPopup() {
      const nodes = selectedId === null ? null : renderPopup?.(selectedId) || null;
      popupBody.replaceChildren(...(nodes ? [nodes] : []));
      popup.hidden = !nodes;
      // The window fits between the top of the map and its pin.
      popupBox.style.maxHeight = `${Math.max(180, size().height - 110)}px`;
    }

    // Keeps the map where the person left it. It moves only when the window of
    // the picked pin would be cut off, and then only as far as needed.
    function makeRoomForPopup() {
      if (popup.hidden) {
        return;
      }
      const edge = 10;
      const map = container.getBoundingClientRect();
      const box = popupBox.getBoundingClientRect();
      // The window ends 26 px above its pin, and the pin reaches 18 px below.
      const pinBottom = box.bottom + 26 + 18;
      let dx = 0;
      let dy = 0;
      if (box.left < map.left + edge) {
        dx = box.left - (map.left + edge);
      } else if (box.right > map.right - edge) {
        dx = box.right - (map.right - edge);
      }
      if (box.top < map.top + edge) {
        dy = box.top - (map.top + edge);
      } else if (pinBottom > map.bottom - edge) {
        dy = pinBottom - (map.bottom - edge);
      }
      if (dx || dy) {
        const middle = project(centre.latitude, centre.longitude, zoom);
        centre = unproject(middle.x + dx, middle.y + dy, zoom);
        draw();
      }
    }

    function setZoom(next) {
      const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
      if (clamped !== zoom) {
        zoom = clamped;
        draw();
      }
    }

    // Each pin: { id, latitude, longitude, label, title, kind }. A pin of kind
    // "origin" marks where distances are measured from and cannot be picked.
    function setPins(nextPins) {
      pinLayer.innerHTML = "";
      pins = nextPins.map((pin) => {
        const isOrigin = pin.kind === "origin";
        const element = document.createElement(isOrigin ? "span" : "button");
        element.className = `map__pin${isOrigin ? " map__pin--origin" : ""}`;
        element.title = pin.title || "";
        if (!isOrigin) {
          element.type = "button";
          element.setAttribute("aria-label", pin.title || "");
          element.textContent = pin.label || "";
          element.addEventListener("click", () => {
            selectedId = pin.id;
            onSelect?.(pin.id);
            showPopup();
            draw();
            makeRoomForPopup();
          });
        }
        pinLayer.appendChild(element);
        return { ...pin, element };
      });

      if (!pins.some((pin) => pin.id === selectedId)) {
        selectedId = null;
      }
      showPopup();
      draw();
    }

    function fit() {
      const { width, height } = size();
      const view = viewToFit(pins, width, height);
      if (view) {
        centre = { latitude: view.latitude, longitude: view.longitude };
        zoom = view.zoom;
      }
      draw();
    }

    // Dragging moves the map. Pins and controls keep their own clicks.
    let drag = null;
    container.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || event.target.closest(".map__pin, .map__controls, .map__credit, .map__popup")) {
        return;
      }
      const middle = project(centre.latitude, centre.longitude, zoom);
      drag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, middle };
      container.setPointerCapture(event.pointerId);
      container.classList.add("is-dragging");
    });
    container.addEventListener("pointermove", (event) => {
      if (!drag || event.pointerId !== drag.pointerId) {
        return;
      }
      centre = unproject(
        drag.middle.x - (event.clientX - drag.startX),
        drag.middle.y - (event.clientY - drag.startY),
        zoom
      );
      draw();
    });
    const endDrag = (event) => {
      if (drag && event.pointerId === drag.pointerId) {
        drag = null;
        container.classList.remove("is-dragging");
      }
    };
    container.addEventListener("pointerup", endDrag);
    container.addEventListener("pointercancel", endDrag);

    container.addEventListener("dblclick", (event) => {
      if (!event.target.closest(".map__pin, .map__controls, .map__credit, .map__popup")) {
        setZoom(zoom + 1);
      }
    });
    container.querySelector(".map__popup-close").addEventListener("click", () => {
      selectedId = null;
      onSelect?.(null);
      showPopup();
      draw();
    });
    container.querySelector(".map__controls").addEventListener("click", (event) => {
      const step = Number(event.target.closest("[data-zoom]")?.dataset.zoom);
      if (step) {
        setZoom(zoom + step);
      }
    });

    // The window around the map can change size, and the map follows.
    if (globalThis.ResizeObserver) {
      let lastSize = "";
      new ResizeObserver(() => {
        const { width, height } = size();
        const now = `${width}x${height}`;
        if (width && height && now !== lastSize) {
          const first = !lastSize;
          lastSize = now;
          if (!first) {
            showPopup();
            draw();
            makeRoomForPopup();
          }
        }
      }).observe(container);
    }

    return {
      setPins,
      fit,
      draw,
      select(id) {
        selectedId = pins.some((pin) => pin.id === id) ? id : null;
        showPopup();
        draw();
        makeRoomForPopup();
      }
    };
  }

  return { create, project, unproject, viewToFit, tilesFor, tileUrl, hasTiles: Boolean(TILE_KEY) };
})();
