// A small map for the results: OpenStreetMap tiles, pins and controls.
//
// It is written here instead of taken from a map library, so that the
// extension carries no third-party code. The picture tiles come from
// tile.openstreetmap.org, and only while a map is on screen.
const fdMapView = (() => {
  const TILE_SIZE = 256;
  const MIN_ZOOM = 5;
  const MAX_ZOOM = 18;
  const TILE_HOST = "https://tile.openstreetmap.org";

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

  function create(container, { onSelect } = {}) {
    container.classList.add("map");
    container.innerHTML = `
      <div class="map__tiles" aria-hidden="true"></div>
      <div class="map__pins"></div>
      <div class="map__controls">
        <button type="button" data-zoom="1" aria-label="Μεγέθυνση" title="Μεγέθυνση">+</button>
        <button type="button" data-zoom="-1" aria-label="Σμίκρυνση" title="Σμίκρυνση">−</button>
      </div>
      <a class="map__credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
    `;

    const tileLayer = container.querySelector(".map__tiles");
    const pinLayer = container.querySelector(".map__pins");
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
      for (const tile of tilesFor(centre, zoom, width, height)) {
        wanted.add(tile.key);

        let image = tileImages.get(tile.key);
        if (!image) {
          image = document.createElement("img");
          image.alt = "";
          image.draggable = false;
          image.src = `${TILE_HOST}/${zoom}/${tile.x}/${tile.y}.png`;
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
            draw();
            onSelect?.(pin.id);
          });
        }
        pinLayer.appendChild(element);
        return { ...pin, element };
      });

      if (!pins.some((pin) => pin.id === selectedId)) {
        selectedId = null;
      }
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
      if (event.button !== 0 || event.target.closest(".map__pin, .map__controls, .map__credit")) {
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
      if (!event.target.closest(".map__pin, .map__controls, .map__credit")) {
        setZoom(zoom + 1);
      }
    });
    container.querySelector(".map__controls").addEventListener("click", (event) => {
      const step = Number(event.target.closest("[data-zoom]")?.dataset.zoom);
      if (step) {
        setZoom(zoom + step);
      }
    });

    return {
      setPins,
      fit,
      draw,
      select(id) {
        selectedId = id;
        draw();
      }
    };
  }

  return { create, project, unproject, viewToFit, tilesFor };
})();
