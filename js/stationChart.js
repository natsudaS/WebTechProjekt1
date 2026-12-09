//Doughnut-Diagramm (Chart.js): Normal- vs. Schnellladen in der gewählten Stadt.
//Die Zahlen kommen aus der kompletten Säulenliste der Stadt (dieselbe, die auch die Karte lädt).
//Interaktion: Klick auf "Schnellladen" (im Diagramm oder in der Legende) schaltet den Filter
//"Nur Schnelllader" um; ist der Filter aktiv, wird das Schnellladen-Stück hervorgehoben.
//Chart.js wird in index.html per CDN geladen und stellt das globale Objekt "Chart" bereit.

const toggleBtn = document.getElementById('chartToggle');
const toggleText = document.getElementById('chartToggleText');
const collapseEl = document.getElementById('chartCollapse');
const canvas = document.getElementById('chargingChart');
const titleEl = document.getElementById('chartTitle');
const summaryEl = document.getElementById('chartSummary');
const statusEl = document.getElementById('chartStatus');

const FAST_INDEX = 1;      //Reihenfolge der Diagramm-Stücke: 0 = Normalladen, 1 = Schnellladen
const HIGHLIGHT_OFFSET = 16;

let chart = null;
let stats = null;          //Zahlen der aktuellen Stadt
let currentCity = null;
let highlightFast = false;
let requestId = 0;
let loadStations = async () => [];
let onFastSliceClick = () => {};

function formatNumber(value) {
  return Number(value).toLocaleString('de-DE');
}

function percent(part, total) {
  return total > 0 ? Math.round(part / total * 100) : 0;
}

//Bootstrap-Farben aus den CSS-Variablen lesen (passen dann zu den Badges auf den Kacheln)
function bootstrapColor(name, fallback) {
  return getComputedStyle(document.documentElement).getPropertyValue(`--bs-${name}`).trim() || fallback;
}

function computeStats(stations) {
  const fast = stations.filter((s) => s.charging_type === 'Schnellladeeinrichtung').length;
  return {
    total: stations.length,
    fast,
    normal: stations.length - fast,
    points: stations.reduce((sum, s) => sum + (s.points || 0), 0),
    maxPower: stations.reduce((max, s) => Math.max(max, s.power_kw || 0), 0)
  };
}

function renderSummary() {
  const rows = [
    ['Ladesäulen gesamt', formatNumber(stats.total)],
    ['davon Schnelllader', `${formatNumber(stats.fast)} (${percent(stats.fast, stats.total)} %)`],
    ['Ladepunkte gesamt', formatNumber(stats.points)],
    ['Höchste Ladeleistung', `${formatNumber(stats.maxPower)} kW`]
  ];
  summaryEl.innerHTML = rows.map(([label, value]) => `
    <dt class="col-7 fw-normal text-muted">${label}</dt>
    <dd class="col-5 mb-1 fw-semibold">${value}</dd>`).join('');
}

//Diagramm erstellen bzw. mit neuen Zahlen aktualisieren
function renderChart() {
  if (!stats || typeof Chart === 'undefined') return;

  const data = [stats.normal, stats.fast];
  const offset = [0, highlightFast ? HIGHLIGHT_OFFSET : 0];

  canvas.setAttribute('aria-label',
    `${currentCity.name_de}: ${formatNumber(stats.normal)} Normallader und ${formatNumber(stats.fast)} Schnelllader`);

  if (chart) {
    chart.data.datasets[0].data = data;
    chart.data.datasets[0].offset = offset;
    chart.update();
    return;
  }

  chart = new Chart(canvas, {
    type: 'doughnut',
    data: {
      labels: ['Normalladen', 'Schnellladen'],
      datasets: [{
        data,
        offset,
        backgroundColor: [bootstrapColor('secondary', '#6c757d'), bootstrapColor('success', '#198754')],
        borderColor: '#fff',
        borderWidth: 2,
        hoverOffset: 8
      }]
    },
    options: {
      layout: { padding: HIGHLIGHT_OFFSET }, //Platz, damit das hervorgehobene Stück nicht abgeschnitten wird
      plugins: {
        legend: {
          position: 'bottom',
          //Legende: "Schnellladen" schaltet ebenfalls den Filter um (statt das Stück auszublenden)
          onClick: (event, item) => {
            if (item.index === FAST_INDEX) onFastSliceClick();
          }
        },
        tooltip: {
          callbacks: {
            label: (ctx) => ` ${formatNumber(ctx.parsed)} Säulen (${percent(ctx.parsed, stats.total)} %)`
          }
        }
      },
      onClick: (event, elements) => {
        if (elements[0]?.index === FAST_INDEX) onFastSliceClick();
      },
      onHover: (event, elements) => {
        event.native.target.style.cursor = elements[0]?.index === FAST_INDEX ? 'pointer' : 'default';
      }
    }
  });
}

function isOpen() {
  return collapseEl.classList.contains('show');
}

//Stadt wechseln (oder null in der Übersicht) und Hervorhebung an den Schnelllader-Filter anpassen
export async function updateStationChart(city, fastOnly) {
  highlightFast = fastOnly;

  //Übersicht: keine Stadt -> Statistik nicht verfügbar
  if (!city) {
    currentCity = null;
    stats = null;
    ++requestId;
    toggleBtn.disabled = true;
    toggleBtn.title = 'Wählen Sie zuerst eine Stadt aus';
    bootstrap.Collapse.getOrCreateInstance(collapseEl, { toggle: false }).hide();
    return;
  }

  toggleBtn.disabled = false;
  toggleBtn.title = '';

  //gleiche Stadt: nur die Hervorhebung aktualisieren
  if (city === currentCity && stats) {
    if (isOpen()) renderChart();
    return;
  }

  currentCity = city;
  stats = null;
  const thisRequest = ++requestId;

  titleEl.textContent = `Normal- und Schnellladen in ${city.name_de}`;
  summaryEl.innerHTML = '';
  statusEl.className = 'small text-muted mb-0';
  statusEl.textContent = 'Statistik wird geladen …';

  try {
    const stations = await loadStations(city.slug);
    if (thisRequest !== requestId) return; //inzwischen andere Stadt gewählt

    stats = computeStats(stations);
    statusEl.textContent = '';
    renderSummary();
    if (isOpen()) renderChart();
  } catch (error) {
    if (thisRequest !== requestId) return;
    console.error(`Fehler beim Laden der Statistik für ${city.slug}:`, error);
    currentCity = null; //beim nächsten Aufruf erneut versuchen
    statusEl.className = 'small text-danger mb-0';
    statusEl.textContent = 'Die Statistik konnte nicht geladen werden.';
  }
}

//einmalig aufrufen: options.loadStations(slug) liefert alle Säulen einer Stadt,
//options.onFastSliceClick() schaltet den Filter "Nur Schnelllader" um
export function initStationChart(options) {
  loadStations = options.loadStations;
  onFastSliceClick = options.onFastSliceClick;

  //Diagramm erst zeichnen, wenn der Bereich aufgeklappt ist (im zugeklappten Zustand hat er keine Größe)
  collapseEl.addEventListener('shown.bs.collapse', () => {
    toggleText.textContent = 'Statistik ausblenden';
    renderChart();
  });
  collapseEl.addEventListener('hidden.bs.collapse', () => {
    toggleText.textContent = 'Statistik anzeigen';
  });
}
