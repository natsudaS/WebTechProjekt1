//JavaScript-Code, um die Map-Darstellung und damit verknüpfte Funktionen zu ermöglichen

//nötige Imports
import {DefaultIcon, LayerGroup, LeafletMap, Marker, TileLayer} from 'leaflet';
import {initStationCards, showCityStations} from './stationCards.js';
  
  //Login-Abfrage
    //alert(Auth.isLoggedIn());
/** 
    if (Auth.isLoggedIn()) {
      console.log("User ist eingeloggt, Favoriten können gespeichert werden.");
    } else {
      console.log("Nicht eingeloggt! Speicher von Favoriten nicht möglich.");
    }*/

  //Map-Initialisierung
    const map = new LeafletMap('map').setView([51.1657, 10.4515], 6); //Deutschland
    //const map = new LeafletMap('map').setView([53.6288, 11.4148], 8); //Schwerin
    new TileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map); 
      
    const cityLayer = new LayerGroup().addTo(map);
    const stationsLayer = new LayerGroup();
  
    const defaultIcon = new DefaultIcon(); //normal
    const favoriteIcon = new DefaultIcon({color: 'crimson'}); //Favoriten
      
  //Arbeitsspeicher
    let citiesData = [];

    const cityStationLoads = new Map(); //Stadt-Slug -> Promise des Ladevorgangs (jede Stadt nur einmal laden)

    function loadFavoritesFromSession() {
      const saved = sessionStorage.getItem('favoritesMap');
      return saved ? new Map(JSON.parse(saved)) : new Map();
    }

    function saveFavoritesToSession() {
      const mapAsArray = Array.from(favoritesMap.entries());
      sessionStorage.setItem('favoritesMap', JSON.stringify(mapAsArray));
    }

    const favoritesMap = loadFavoritesFromSession();
    const stationMarkersMap = new Map();

  //Städte laden
    async function getCitiesData() { 
      if (Array.isArray(citiesData) && citiesData.length > 0) { return citiesData; } 
      
      try {
        const cachedCities = sessionStorage.getItem('citiesData'); 
        if (cachedCities) { 
          const parsed = JSON.parse(cachedCities);
          if (Array.isArray(parsed)) {
            citiesData = parsed;
            console.log('Städte aus sessionStorage geladen'); 
            return citiesData;
          }
        }
      } catch (e) { 
        console.error('Fehler beim Lesen aus sessionStorage:', e); 
      }  
      
      try { 
        const response = await fetch('https://infranode.dev/api/v1/cities'); 

        if (!response.ok) {
          throw new Error(`HTTP-Fehler! Status: ${response.status}`);
        }

        const responseData = await response.json(); 
        citiesData = Array.isArray(responseData?.data) ? responseData.data : [];

        if (citiesData.length > 0) {
          try {
            sessionStorage.setItem('citiesData', JSON.stringify(citiesData));
            console.log('Städte frisch von der API geladen und im sessionStorage gespeichert'); 
          } catch (storageError) {
            console.warn('Konnte nicht im sessionStorage speichern:', storageError);
          }
        }
      } catch (error) { 
        console.error('Fehler beim Laden der Städte-Daten:', error); 
        citiesData = [];
      }
      return citiesData; 
    }

  //Städtemarker anzeigen(Zoomstufe 6-10)
    async function loadCityMarkers() { 
      console.log("loadCityMarkers() called")
      
      try { 
        const cities = await getCitiesData();

        cities.forEach(city => {  
          if (city.geo && city.geo.lat && city.geo.lon) { 
            const cityMarker = new Marker([city.geo.lat, city.geo.lon]); 
            cityMarker.bindPopup(`<b>${city.name_de}</b><br />Klicke zum Heranzoomen`);

            cityMarker.on('pointerover', function () { this.openPopup(); });
            cityMarker.on('pointerout', function () { this.closePopup(); });

            cityMarker.on('click', () => selectCity(city));

            cityLayer.addLayer(cityMarker);
          }
        });

        fillCitySelect(cities);
      } catch (error) {
        console.error('Fehler beim Laden der Städte-Marker:', error);
      }

      if(Auth.isLoggedIn()){
        renderSidebar();
      }
    }

  //Stadt-Auswahl über den Kacheln: alphabetisch sortiert, Start mit der größten Stadt (erste in der API-Liste)
    const citySelect = document.getElementById("citySelect");

    function fillCitySelect(cities) {
      if (cities.length === 0) {
        citySelect.innerHTML = '<option value="">Städte konnten nicht geladen werden</option>';
        return;
      }

      citySelect.innerHTML = "";
      cities
        .slice()
        .sort((a, b) => a.name_de.localeCompare(b.name_de, "de"))
        .forEach((city) => citySelect.add(new Option(city.name_de, city.slug)));

      citySelect.disabled = false;
      citySelect.value = cities[0].slug;
      showCityStations(cities[0]);
    }

    citySelect.addEventListener("change", () => {
      const city = citiesData.find((c) => c.slug === citySelect.value);
      if (city) selectCity(city);
    });

    //Stadt wählen (Dropdown oder Städtemarker): Karte hinzoomen und Kacheln laden
    function selectCity(city) {
      citySelect.value = city.slug;
      if (city.geo?.lat && city.geo?.lon) {
        map.setView([city.geo.lat, city.geo.lon], 10);
      }
      showCityStations(city);
    }

    //Kachel angeklickt: zur Säule zoomen und ihren Marker hervorheben
    async function showStationOnMap(station, city) {
      if (!station?.lat || !station?.lon) return;

      document.getElementById("map").scrollIntoView({ behavior: "smooth", block: "center" });
      map.setView([station.lat, station.lon], 16);

      //Marker der Stadt laden (falls noch nicht geschehen) und Säulen-Ebene sofort zeigen
      await loadCityStations(city.slug);
      if (map.hasLayer(cityLayer)) map.removeLayer(cityLayer);
      if (!map.hasLayer(stationsLayer)) map.addLayer(stationsLayer);

      stationMarkersMap.get(station.station_id)?.openTooltip();
    }

    initStationCards(showStationOnMap);

  //Ladesäulenmarker (Zoomstufe > 9)
    //gibt ein Promise zurück, damit man auf das Laden warten kann (z.B. beim Klick auf eine Kachel)
    function loadCityStations(citySlug) {
      if (!cityStationLoads.has(citySlug)) {
        cityStationLoads.set(citySlug, fetchCityStations(citySlug));
      }
      return cityStationLoads.get(citySlug);
    }

    async function fetchCityStations(citySlug) {
      console.log("fetchCityStations called", citySlug);

      try {
        const responseCharging = await fetch(`https://infranode.dev/api/v1/cities/${citySlug}/charging`);

        if (!responseCharging.ok) {
          throw new Error(`HTTP-Fehler! Status: ${responseCharging.status}`);
        }

        const responseDataCharging = await responseCharging.json(); 
        const chargingStations = responseDataCharging.data.payload.stations; 

        console.log("Stations try-loop entered");
          
        chargingStations.forEach(station => { 
          if (station.lat && station.lon) { 
            const stationId = station.station_id;

            //Ladesäulenmarker
            const isFav = favoritesMap.has(stationId);
            const stationMarker = new Marker([station.lat, station.lon], { icon: isFav ? favoriteIcon : defaultIcon });

            stationMarkersMap.set(stationId, stationMarker);

            stationMarker.bindTooltip(`<b>${station.operator || 'Ladesäule'}, ID:${station.station_id || 'Unknown'}</b><br />${station.charging_type || ''}`); 

            stationMarker.on('pointerover', function () { this.openTooltip(); });  
            stationMarker.on('pointerout', function () { this.closeTooltip(); });
                
            stationMarker.on('click', () => { 
              if(Auth.isLoggedIn()){
                if (favoritesMap.has(stationId)) { //war schon Favorit -> nicht mehr Favorit
                  favoritesMap.delete(stationId); 
                  stationMarker.setIcon(defaultIcon); 
                  console.log(`Aus Favoriten entfernt: ${stationId}`);
                } else { // war kein Favorit -> Favorit
                  favoritesMap.set(stationId, station); 
                  stationMarker.setIcon(favoriteIcon); 
                  console.log(`Als Favorit gespeichert: ${stationId}`); 
                }

                saveFavoritesToSession()
                renderFavoritesList();
              } else {
                stationMarker.bindPopup('Melde Dich an, um Favoriten zu speichern: <a href="login.html">Zum Login</a>');
              }              
            });
            stationsLayer.addLayer(stationMarker); 
          }
        });
      } catch (err) { 
        console.error(`Fehler beim Laden der Säulen für ${citySlug}:`, err); 
      } 
    }

  //Favoriten-SideBar (Markup steht in index.html, hier nur einblenden und befüllen)
    function renderSidebar() {
      console.log("renderSidebar() called");

      //Sidebar-Spalte (ab "lg") und Herz-Button (darunter) einblenden
      document.getElementById("favoritesCol").classList.remove("d-none");
      document.getElementById("favoritesFab").classList.remove("d-none");

      //renderSidebar läuft nur einmal pro Seitenaufruf -> Listener wird nur einmal registriert
      document.getElementById("btn-delete").addEventListener('click', () => {
        favoritesMap.clear();
        stationMarkersMap.forEach((marker) => marker.setIcon(defaultIcon));
        saveFavoritesToSession();
        renderFavoritesList();
      });

      renderFavoritesList();

      //Karte ist durch die Sidebar schmaler geworden -> Leaflet die neue Größe mitteilen
      setTimeout(() => map.invalidateSize(), 0);
    }

    //Favoritenliste
    function renderFavoritesList(){
      console.log("renderFavoritesList() called")

      const clearAllBtn = document.getElementById("btn-delete");
      const ul = document.getElementById("fav-list");

      ul.innerHTML = "";
      clearAllBtn.classList.add("d-none");
      document.getElementById("favoritesCount").textContent = favoritesMap.size; //Zahl am Herz-Button

      if (favoritesMap.size === 0){
        const empty = document.createElement('p');
        empty.className = "text-muted small mb-0";
        empty.textContent = "Noch keine Favoriten gespeichert";
        ul.appendChild(empty);
        return;
      }

      favoritesMap.forEach((station, stationId) => {
        //List-Group-Eintrag mit zwei Buttons nebeneinander: Text (zur Säule springen) und Löschen-Kreuz
        const item = document.createElement('div');
        item.className = "list-group-item list-group-item-action d-flex align-items-center gap-2";

        //Text-Button: sieht aus wie normaler Text, ist aber per Maus und Tastatur bedienbar
        const showBtn = document.createElement('button');
        showBtn.type = "button";
        showBtn.className = "btn btn-link text-reset text-decoration-none text-start small p-0 flex-grow-1";
        showBtn.innerHTML = ` <b>${station.operator || 'Ladesäule'}, ID:${station.station_id || 'Unknown'}</b><br /> ${station.charging_type || ''}, ${station.post_code || ''} `;

        showBtn.addEventListener('click', () => {
          //mobil: ausgeklappte Seitenleiste schließen, damit die Karte sichtbar ist
          bootstrap.Offcanvas.getInstance(document.getElementById("favorites"))?.hide();

          if (station.lat && station.lon) {
            map.setView([station.lat, station.lon], 14);
            const marker = stationMarkersMap.get(stationId);
            if (marker) { marker.openTooltip(); }
          }
        });

        //Bootstrap-Schließen-Button (kleines ×) zum Entfernen dieses einen Favoriten
        const deleteBtn = document.createElement('button');
        deleteBtn.type = "button";
        deleteBtn.className = "btn-close fav-delete";
        deleteBtn.setAttribute('aria-label', 'Favorit entfernen');
        deleteBtn.title = "Favorit entfernen";

        deleteBtn.addEventListener('click', () => {
          favoritesMap.delete(stationId);
          const marker = stationMarkersMap.get(stationId);
          if (marker) { marker.setIcon(defaultIcon); }
          saveFavoritesToSession();
          renderFavoritesList();
        });

        item.append(showBtn, deleteBtn);
        ul.appendChild(item);
      });

      clearAllBtn.textContent = `Alle Einträge löschen (${favoritesMap.size})`;
      clearAllBtn.classList.remove("d-none");
    }

    //delay für weniger häufige API-Calls
    function debounce(func, delay) { 
      let timeoutId; 
      return function (...args) { 
        clearTimeout(timeoutId); 
        timeoutId = setTimeout(() => func.apply(this, args), delay); 
      }; 
    }

    map.on('moveend', debounce(() => {
      const currentZoom = map.getZoom(); 
      const bounds = map.getBounds(); 
        
      if (currentZoom < 10) { 
        if (!map.hasLayer(cityLayer)) map.addLayer(cityLayer); 
        if (map.hasLayer(stationsLayer)) map.removeLayer(stationsLayer); 
      } else { 
        if (map.hasLayer(cityLayer)) map.removeLayer(cityLayer); 
        if (!map.hasLayer(stationsLayer)) map.addLayer(stationsLayer);
          
        citiesData.forEach(city => { 
          if (city?.geo?.lat && city?.geo?.lon) { 
            if (bounds.contains([city.geo.lat, city.geo.lon])) { loadCityStations(city.slug); } 
          } 
        }); 
      } 
    }, 300));

    loadCityMarkers();