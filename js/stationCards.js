//Ladesäulen als Kacheln (Bootstrap-Cards) mit Paginierung. Zwei Datenquellen:
// 1. Serverseitig (Standard): Die InfraNode-API liefert mit ?limit=…&offset=… nur die Säulen
//    der aktuellen Seite und in meta.pagination.total die Gesamtanzahl der Säulen der Stadt.
// 2. Clientseitig (Filter "Nur Schnelllader" bzw. "In meiner Nähe"): Die API kann weder filtern
//    noch nach Entfernung sortieren. Dann wird die komplette Säulenliste der Stadt (die auch die
//    Karte nutzt) im Browser gefiltert/sortiert und hier in Seiten aufgeteilt.

const API_BASE = 'https://infranode.dev/api/v1/cities';
const PAGE_SIZE = 12; //Kacheln pro Seite

const section = document.getElementById('stationsSection');
const heading = document.getElementById('stationsHeading');
const info = document.getElementById('stationsInfo');
const cardsEl = document.getElementById('stationCards');
const paginationEl = document.getElementById('stationsPagination');

let currentCity = null;
let currentPage = 1;
let currentStations = [];
let totalStations = 0;
let currentLabel = 'Ladesäulen'; //Wort in der Info-Zeile, z.B. "Schnelllader 1–12 von 815"
let loadPage = null;             //aktuelle Datenquelle: async (offset, limit) => ({ stations, total })
let requestId = 0;               //verhindert, dass eine veraltete (langsamere) Antwort die neue überschreibt
let onCardClick = () => {};      //wird von map.js gesetzt (Säule auf der Karte zeigen)
let favorites = {                //wird von map.js gesetzt (Herz-Button auf den Kacheln)
  enabled: false,                //nur eingeloggt
  isFavorite: () => false,
  toggle: () => {}
};

//Herz-Symbole (Bootstrap Icons "heart" und "heart-fill")
const HEART_OUTLINE = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true"><path d="m8 2.748-.717-.737C5.6.281 2.514.878 1.4 3.053c-.523 1.023-.641 2.5.314 4.385.92 1.815 2.834 3.989 6.286 6.357 3.452-2.368 5.365-4.542 6.286-6.357.955-1.886.838-3.362.314-4.385C13.486.878 10.4.28 8.717 2.01zM8 15C-7.333 4.868 3.279-3.04 7.824 1.143q.09.083.176.171a3 3 0 0 1 .176-.17C12.72-3.042 23.333 4.867 8 15"/></svg>';
const HEART_FILLED = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="currentColor" viewBox="0 0 16 16" aria-hidden="true"><path fill-rule="evenodd" d="M8 1.314C12.438-3.248 23.534 4.735 8 15-7.534 4.736 3.562-3.248 8 1.314"/></svg>';

//Herz-Button in den passenden Zustand bringen (Symbol, Beschriftung für Screenreader)
function updateHeart(button, isFav) {
  button.innerHTML = isFav ? HEART_FILLED : HEART_OUTLINE;
  button.setAttribute('aria-pressed', String(isFav));
  button.setAttribute('aria-label', isFav ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen');
  button.title = isFav ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen';
}

//Text sicher in HTML einsetzen (Daten kommen von einer externen API)
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

//lange Stecker-Bezeichnungen der BNetzA kurz anzeigen, z.B. "DC Fahrzeugkupplung Typ Combo 2 (CCS)" -> "CCS"
function shortConnectorName(type) {
  if (/CCS/i.test(type)) return 'CCS';
  if (/CHAdeMO/i.test(type)) return 'CHAdeMO';
  if (/Typ 2/i.test(type)) return 'Typ 2';
  if (/Schuko/i.test(type)) return 'Schuko';
  return type;
}

function formatNumber(value) {
  return Number(value).toLocaleString('de-DE');
}

//Entfernung lesbar machen: unter 1 km in Metern, sonst mit einer Nachkommastelle
function formatDistance(km) {
  if (km < 1) return `${Math.round(km * 1000 / 10) * 10} m`;
  return `${km.toLocaleString('de-DE', { maximumFractionDigits: 1 })} km`;
}

//Badges für Leistung, Ladeart und ggf. Entfernung (auch von der Favoritenliste in map.js genutzt)
export function stationBadges(station) {
  const fast = station.charging_type === 'Schnellladeeinrichtung';
  const power = station.power_kw != null ? `${escapeHtml(formatNumber(station.power_kw))} kW` : 'Leistung unbekannt';
  return `
    <span class="badge ${fast ? 'text-bg-success' : 'text-bg-secondary'}">${power}</span>
    <span class="badge text-bg-light border">${fast ? 'Schnellladen' : 'Normalladen'}</span>
    ${station.distanceKm != null ? `<span class="badge text-bg-primary">${formatDistance(station.distanceKm)} entfernt</span>` : ''}`;
}

//Seitenzahlen mit Auslassungen: z.B. 1 … 4 5 6 … 444
function pageList(current, last) {
  const pages = [...new Set([1, current - 1, current, current + 1, last])]
    .filter((p) => p >= 1 && p <= last)
    .sort((a, b) => a - b);

  const result = [];
  pages.forEach((p, i) => {
    if (i > 0 && p - pages[i - 1] > 1) result.push('…');
    result.push(p);
  });
  return result;
}

function renderCards() {
  if (currentStations.length === 0) {
    cardsEl.innerHTML = `
      <div class="col-12 w-100">
        <div class="alert alert-secondary mb-0">${currentCity
          ? `Für ${escapeHtml(currentCity.name_de)} wurden keine passenden ${escapeHtml(currentLabel)} gefunden.`
          : `Keine passenden ${escapeHtml(currentLabel)} gefunden.`}</div>
      </div>`;
    return;
  }

  cardsEl.innerHTML = currentStations.map((station, index) => {
    const connectors = [...new Set((station.connectors || []).map((c) => shortConnectorName(c.type)))];
    const points = station.points || 0;

    //Herz-Button (nur eingeloggt): position-relative z-2 legt ihn über den stretched-link,
    //damit ein Klick aufs Herz nicht die Kachel auswählt
    const heart = favorites.enabled
      ? `<button type="button" class="btn btn-link text-danger p-0 lh-1 position-relative z-2 flex-shrink-0" data-fav-index="${index}"></button>`
      : '';

    return `
      <div class="col">
        <div class="card h-100 shadow-sm">
          <div class="card-body">
            <div class="d-flex align-items-start justify-content-between gap-2 mb-2">
              <h3 class="h6 card-title mb-0">
                <!-- stretched-link: die ganze Kachel ist klickbar -->
                <button type="button" class="btn btn-link stretched-link p-0 text-start text-reset text-decoration-none fw-semibold"
                        data-index="${index}" title="Auf der Karte zeigen">
                  ${escapeHtml(station.operator || 'Ladesäule')}
                </button>
              </h3>
              ${heart}
            </div>
            <p class="mb-2">${stationBadges(station)}</p>
            <p class="mb-2">
              ${connectors.map((c) => `<span class="badge rounded-pill text-bg-light border fw-normal">${escapeHtml(c)}</span>`).join(' ')}
            </p>
            <p class="card-text small text-muted mb-0">
              ${escapeHtml(station.post_code)} ${escapeHtml(station.place)} · ${points} ${points === 1 ? 'Ladepunkt' : 'Ladepunkte'}
            </p>
          </div>
        </div>
      </div>`;
  }).join('');

  refreshFavoriteHearts();
}

//Herzen der sichtbaren Kacheln aktualisieren (z.B. nachdem ein Favorit über Karte oder Sidebar geändert wurde)
export function refreshFavoriteHearts() {
  cardsEl.querySelectorAll('button[data-fav-index]').forEach((button) => {
    const station = currentStations[Number(button.dataset.favIndex)];
    if (station) updateHeart(button, favorites.isFavorite(station.station_id));
  });
}

function renderPagination() {
  const lastPage = Math.ceil(totalStations / PAGE_SIZE);
  if (lastPage <= 1) {
    paginationEl.innerHTML = '';
    return;
  }

  const item = (label, page, { active = false, disabled = false, ariaLabel = '' } = {}) => `
    <li class="page-item${active ? ' active' : ''}${disabled ? ' disabled' : ''}">
      <button type="button" class="page-link" data-page="${page}"
              ${active ? 'aria-current="page"' : ''} ${disabled ? 'disabled' : ''}
              ${ariaLabel ? `aria-label="${ariaLabel}"` : ''}>${label}</button>
    </li>`;

  let html = item('&laquo;', currentPage - 1, { disabled: currentPage === 1, ariaLabel: 'Vorherige Seite' });
  pageList(currentPage, lastPage).forEach((p) => {
    html += p === '…'
      ? '<li class="page-item disabled"><span class="page-link">…</span></li>'
      : item(p, p, { active: p === currentPage, ariaLabel: `Seite ${p}` });
  });
  html += item('&raquo;', currentPage + 1, { disabled: currentPage === lastPage, ariaLabel: 'Nächste Seite' });

  paginationEl.innerHTML = html;
}

//Standard: Säulen einer Stadt seitenweise vom Server laden (limit/offset)
export function showCityStations(city) {
  currentCity = city;
  currentLabel = 'Ladesäulen';
  heading.textContent = `Ladesäulen in ${city.name_de}`;

  loadPage = async (offset, limit) => {
    const response = await fetch(`${API_BASE}/${encodeURIComponent(city.slug)}/charging?limit=${limit}&offset=${offset}`);
    if (!response.ok) {
      throw new Error(`HTTP-Fehler! Status: ${response.status}`);
    }
    const responseData = await response.json();
    const stations = responseData?.data?.payload?.stations ?? [];
    return { stations, total: responseData?.meta?.pagination?.total ?? stations.length };
  };

  return showPage(1);
}

//Gefilterte/sortierte Liste im Browser in Seiten aufteilen (clientseitige Paginierung).
//loadStations: async () => Array – liefert die komplette, schon gefilterte Liste (wird nur einmal aufgerufen)
export function showStationList(city, { title, label }, loadStations) {
  currentCity = city;
  currentLabel = label;
  heading.textContent = title;

  let listPromise = null;
  loadPage = async (offset, limit) => {
    listPromise ??= loadStations();
    try {
      const list = await listPromise;
      return { stations: list.slice(offset, offset + limit), total: list.length };
    } catch (error) {
      listPromise = null; //beim nächsten Versuch ("Erneut versuchen") neu laden
      throw error;
    }
  };

  return showPage(1);
}

//keine Stadt gewählt (Deutschland-Übersicht): statt Kacheln einen Hinweis zeigen
export function showCityPrompt() {
  ++requestId; //noch laufende Anfragen sollen nichts mehr anzeigen
  currentCity = null;
  loadPage = null;
  currentStations = [];
  totalStations = 0;

  heading.textContent = 'Ladesäulen';
  info.textContent = '';
  paginationEl.innerHTML = '';
  cardsEl.setAttribute('aria-busy', 'false');
  cardsEl.innerHTML = `
    <div class="col-12 w-100">
      <div class="alert alert-light border text-center mb-0">
        Bitte wählen Sie oben eine Stadt aus oder zoomen Sie auf der Karte in eine Stadt hinein.
      </div>
    </div>`;
}

//eine Seite der aktuellen Datenquelle anzeigen
async function showPage(page) {
  currentPage = page;
  const thisRequest = ++requestId;
  const offset = (page - 1) * PAGE_SIZE;

  info.textContent = `${currentLabel} werden geladen …`;
  cardsEl.setAttribute('aria-busy', 'true');
  cardsEl.innerHTML = `
    <div class="col-12 w-100 text-center py-4">
      <div class="spinner-border text-primary" role="status"><span class="visually-hidden">Wird geladen …</span></div>
    </div>`;

  try {
    const result = await loadPage(offset, PAGE_SIZE);
    if (thisRequest !== requestId) return; //inzwischen wurde eine andere Seite/Stadt angefordert

    currentStations = result.stations;
    totalStations = result.total;

    renderCards();
    renderPagination();

    if (totalStations > 0) {
      const from = offset + 1;
      const to = offset + currentStations.length;
      info.textContent = `${currentLabel} ${formatNumber(from)}–${formatNumber(to)} von ${formatNumber(totalStations)}`;
    } else {
      info.textContent = '';
    }
  } catch (error) {
    if (thisRequest !== requestId) return;
    console.error(`Fehler beim Laden der Kacheln für ${currentCity?.slug}:`, error);

    currentStations = [];
    paginationEl.innerHTML = '';
    info.textContent = '';
    cardsEl.innerHTML = `
      <div class="col-12 w-100">
        <div class="alert alert-danger d-flex flex-wrap align-items-center justify-content-between gap-2 mb-0" role="alert">
          <span>Die Ladesäulen konnten nicht geladen werden. Bitte versuchen Sie es später erneut.</span>
          <button type="button" class="btn btn-outline-danger btn-sm" data-retry>Erneut versuchen</button>
        </div>
      </div>`;
  } finally {
    if (thisRequest === requestId) cardsEl.setAttribute('aria-busy', 'false');
  }
}

//Klick-Handler einmalig registrieren.
//onSelect(station, city): Säule auf der Karte zeigen
//favoriteOptions: { enabled, isFavorite(stationId), toggle(station, city) } für den Herz-Button
export function initStationCards(onSelect, favoriteOptions) {
  onCardClick = onSelect;
  if (favoriteOptions) favorites = favoriteOptions;

  cardsEl.addEventListener('click', (e) => {
    if (e.target.closest('[data-retry]')) {
      showPage(currentPage);
      return;
    }

    //Herz angeklickt: Favorit umschalten (Kachel dabei nicht auswählen)
    const heart = e.target.closest('button[data-fav-index]');
    if (heart) {
      favorites.toggle(currentStations[Number(heart.dataset.favIndex)], currentCity);
      return;
    }

    const button = e.target.closest('button[data-index]');
    if (!button) return;

    //angeklickte Kachel hervorheben
    cardsEl.querySelectorAll('.card.border-primary').forEach((card) => card.classList.remove('border-primary', 'bg-primary-subtle'));
    button.closest('.card').classList.add('border-primary', 'bg-primary-subtle');

    onCardClick(currentStations[Number(button.dataset.index)], currentCity);
  });

  paginationEl.addEventListener('click', (e) => {
    const button = e.target.closest('button[data-page]');
    if (!button || button.disabled) return;

    showPage(Number(button.dataset.page));
    section.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}
