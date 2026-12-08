//Ladesäulen als Kacheln (Bootstrap-Cards) mit serverseitiger Paginierung:
//Die InfraNode-API liefert mit ?limit=…&offset=… nur die Säulen der aktuellen Seite
//und in meta.pagination.total die Gesamtanzahl der Säulen der Stadt.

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
let requestId = 0;           //verhindert, dass eine veraltete (langsamere) Antwort die neue überschreibt
let onCardClick = () => {};  //wird von map.js gesetzt (Säule auf der Karte zeigen)

//Text sicher in HTML einsetzen (Daten kommen von einer externen API)
function escapeHtml(value) {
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
      <div class="col-12">
        <div class="alert alert-secondary mb-0">Für ${escapeHtml(currentCity.name_de)} liegen keine Ladesäulen-Daten vor.</div>
      </div>`;
    return;
  }

  cardsEl.innerHTML = currentStations.map((station, index) => {
    const fast = station.charging_type === 'Schnellladeeinrichtung';
    const connectors = [...new Set((station.connectors || []).map((c) => shortConnectorName(c.type)))];
    const points = station.points || 0;

    return `
      <div class="col">
        <div class="card h-100 shadow-sm">
          <div class="card-body">
            <h3 class="h6 card-title mb-2">
              <!-- stretched-link: die ganze Kachel ist klickbar -->
              <button type="button" class="btn btn-link stretched-link p-0 text-start text-reset text-decoration-none fw-semibold"
                      data-index="${index}" title="Auf der Karte zeigen">
                ${escapeHtml(station.operator || 'Ladesäule')}
              </button>
            </h3>
            <p class="mb-2">
              <span class="badge ${fast ? 'text-bg-success' : 'text-bg-secondary'}">${station.power_kw != null ? `${escapeHtml(formatNumber(station.power_kw))} kW` : 'Leistung unbekannt'}</span>
              <span class="badge text-bg-light border">${fast ? 'Schnellladen' : 'Normalladen'}</span>
            </p>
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

//Säulen einer Stadt laden und anzeigen (Seite 1, wenn nichts anderes angegeben)
export async function showCityStations(city, page = 1) {
  currentCity = city;
  currentPage = page;
  const thisRequest = ++requestId;

  heading.textContent = `Ladesäulen in ${city.name_de}`;
  info.textContent = 'Ladesäulen werden geladen …';
  cardsEl.setAttribute('aria-busy', 'true');
  cardsEl.innerHTML = `
    <div class="col-12 text-center py-4">
      <div class="spinner-border text-primary" role="status"><span class="visually-hidden">Wird geladen …</span></div>
    </div>`;

  try {
    const offset = (page - 1) * PAGE_SIZE;
    const response = await fetch(`${API_BASE}/${encodeURIComponent(city.slug)}/charging?limit=${PAGE_SIZE}&offset=${offset}`);

    if (!response.ok) {
      throw new Error(`HTTP-Fehler! Status: ${response.status}`);
    }

    const responseData = await response.json();
    if (thisRequest !== requestId) return; //inzwischen wurde eine andere Seite/Stadt angefordert

    currentStations = responseData?.data?.payload?.stations ?? [];
    totalStations = responseData?.meta?.pagination?.total ?? currentStations.length;

    renderCards();
    renderPagination();

    if (totalStations > 0) {
      const from = offset + 1;
      const to = offset + currentStations.length;
      info.textContent = `Ladesäulen ${formatNumber(from)}–${formatNumber(to)} von ${formatNumber(totalStations)}`;
    } else {
      info.textContent = '';
    }
  } catch (error) {
    if (thisRequest !== requestId) return;
    console.error(`Fehler beim Laden der Kacheln für ${city.slug}:`, error);

    currentStations = [];
    paginationEl.innerHTML = '';
    info.textContent = '';
    cardsEl.innerHTML = `
      <div class="col-12">
        <div class="alert alert-danger d-flex flex-wrap align-items-center justify-content-between gap-2 mb-0" role="alert">
          <span>Die Ladesäulen konnten nicht geladen werden. Bitte versuchen Sie es später erneut.</span>
          <button type="button" class="btn btn-outline-danger btn-sm" data-retry>Erneut versuchen</button>
        </div>
      </div>`;
  } finally {
    if (thisRequest === requestId) cardsEl.setAttribute('aria-busy', 'false');
  }
}

//Klick-Handler einmalig registrieren; handler(station, city) zeigt die Säule auf der Karte
export function initStationCards(handler) {
  onCardClick = handler;

  cardsEl.addEventListener('click', (e) => {
    if (e.target.closest('[data-retry]')) {
      showCityStations(currentCity, currentPage);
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

    showCityStations(currentCity, Number(button.dataset.page));
    section.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}
