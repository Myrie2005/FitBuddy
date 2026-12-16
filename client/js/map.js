// Live OpenStreetMap maps (Leaflet). Needs Leaflet loaded first; socket.io is optional.

const MAP_DEFAULT_CENTER = [31.7683, 35.2137]; // Jerusalem
const MAP_DEFAULT_ZOOM = 13;
const OSM_TILES = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';

function createOsmMap(elementId) {
    const map = L.map(elementId).setView(MAP_DEFAULT_CENTER, MAP_DEFAULT_ZOOM);
    L.tileLayer(OSM_TILES, { maxZoom: 19, attribution: OSM_ATTRIBUTION }).addTo(map);
    return map;
}

function hasCoords(w) {
    return typeof w.lat === 'number' && typeof w.lng === 'number';
}

function workoutPopupHTML(w) {
    const { displayDate, timeStr } = formatWorkoutDateTime(w.startTime);
    const categoryHe = CATEGORY_TO_HE[w.category] || w.category;
    return `
        <div style="direction:rtl; text-align:right; font-family:Rubik, sans-serif;">
            <strong>${escapeHTML(w.title)}</strong> · ${escapeHTML(categoryHe)}<br>
            📅 ${escapeHTML(displayDate)} • ⏰ ${escapeHTML(timeStr)}<br>
            📍 ${escapeHTML(w.location)}<br>
            👥 ${w.participants ?? 0}/${w.maxParticipants}<br>
            <a href="${escapeHTML(getWazeLink(w))}" target="_blank" rel="noopener">🚗 ניווט ב-Waze</a>
        </div>`;
}

/**
 * A map of all upcoming workouts that have coordinates.
 * Stays in sync with the server through socket.io when it is loaded.
 */
async function initWorkoutsMap(elementId) {
    const el = document.getElementById(elementId);
    if (!el || typeof L === 'undefined') return;

    const map = createOsmMap(elementId);
    const markers = new Map(); // workout id -> marker

    function upsert(w) {
        removeMarker(w.id);
        if (!hasCoords(w) || new Date(w.startTime) < new Date()) return;
        const marker = L.marker([w.lat, w.lng]).bindPopup(workoutPopupHTML(w)).addTo(map);
        markers.set(w.id, marker);
    }

    function removeMarker(id) {
        const marker = markers.get(id);
        if (marker) {
            map.removeLayer(marker);
            markers.delete(id);
        }
    }

    try {
        const workouts = await apiFetch('/api/workouts');
        workouts.forEach(upsert);
        const points = [...markers.values()].map((m) => m.getLatLng());
        if (points.length > 0) {
            map.fitBounds(L.latLngBounds(points), { padding: [30, 30], maxZoom: 15 });
        }
    } catch (error) {
        console.error('Failed to load workouts for the map:', error);
    }

    if (typeof io !== 'undefined') {
        const socket = io(FITBUDDY_API_URL);
        socket.on('workout:created', upsert);
        socket.on('workout:updated', upsert);
        socket.on('workout:deleted', ({ id }) => removeMarker(id));
    }

    return map;
}

/**
 * A map for choosing a meeting point: search an address (Nominatim), click the map
 * or drag the pin. Returns { getCoords(), setCoords(latlng | null), search(query), refresh() }.
 */
function initLocationPicker(elementId, onChange) {
    const map = createOsmMap(elementId);
    let marker = null;

    function placeMarker(latlng) {
        if (!marker) {
            marker = L.marker(latlng, { draggable: true }).addTo(map);
            marker.on('dragend', () => onChange?.(marker.getLatLng()));
        } else {
            marker.setLatLng(latlng);
        }
    }

    function setPoint(latlng, { pan = false } = {}) {
        placeMarker(latlng);
        if (pan) map.setView(latlng, 16);
        onChange?.(marker.getLatLng());
    }

    map.on('click', (e) => setPoint(e.latlng));

    async function search(query) {
        const params = new URLSearchParams({
            q: query, format: 'json', limit: '1', countrycodes: 'il', 'accept-language': 'he'
        });
        const response = await fetch(`${NOMINATIM_URL}?${params}`);
        if (!response.ok) throw new Error('Address search failed');
        const [place] = await response.json();
        if (!place) return false;
        setPoint(L.latLng(Number(place.lat), Number(place.lon)), { pan: true });
        return true;
    }

    /** Shows a saved point (or none) without calling onChange. */
    function setCoords(latlng) {
        if (latlng) {
            placeMarker(latlng);
            map.setView(latlng, 16);
        } else {
            if (marker) map.removeLayer(marker);
            marker = null;
            map.setView(MAP_DEFAULT_CENTER, MAP_DEFAULT_ZOOM);
        }
    }

    return {
        getCoords: () => (marker ? marker.getLatLng() : null),
        setCoords,
        search,
        // Leaflet must re-measure a map that was hidden (e.g. inside a closed modal).
        refresh: () => map.invalidateSize()
    };
}

const PICKER_HINT_DEFAULT = 'חפשי כתובת או לחצי על המפה כדי לסמן את נקודת המפגש (אפשר לגרור את הסיכה).';

function pickerHintText(latlng) {
    if (!latlng) return PICKER_HINT_DEFAULT;
    return `📍 נקודת המפגש סומנה (\u200E${latlng.lat.toFixed(5)}, ${latlng.lng.toFixed(5)}\u200E)`;
}

/**
 * A location picker wired to an address input, a search button and a hint line.
 * Editing the address searches again and moves the pin.
 */
function setupLocationPickerForm({ mapId, inputId, buttonId, hintId }) {
    const hint = document.getElementById(hintId);
    const button = document.getElementById(buttonId);
    const input = document.getElementById(inputId);

    const picker = initLocationPicker(mapId, (latlng) => {
        hint.textContent = pickerHintText(latlng);
    });

    async function findLocation() {
        const query = input.value.trim();
        if (!query) return;
        button.disabled = true;
        try {
            const found = await picker.search(query);
            if (!found) hint.textContent = 'לא מצאנו את הכתובת. נסי ניסוח אחר או לחצי על המפה.';
        } catch {
            hint.textContent = 'חיפוש הכתובת נכשל. אפשר לסמן ידנית על המפה.';
        } finally {
            button.disabled = false;
        }
    }

    button.addEventListener('click', findLocation);
    input.addEventListener('change', findLocation);

    return {
        ...picker,
        setCoords(latlng) {
            picker.setCoords(latlng);
            hint.textContent = pickerHintText(latlng);
        }
    };
}
