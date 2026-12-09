//JavaScript-Code, um die Map-Darstellung und damit verknüpfte Funktionen zu ermöglichen

//nötige Imports
import {CircleMarker, DefaultIcon, LayerGroup, LeafletMap, Marker, TileLayer} from 'leaflet';
import {escapeHtml, initStationCards, refreshFavoriteHearts, showCityPrompt, showCityStations, showStationList, stationBadges} from './stationCards.js';
import {initStationChart, updateStationChart} from './stationChart.js';
  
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
    new TileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> | Ladesäulen: <a href="https://www.bundesnetzagentur.de/">Bundesnetzagentur</a>, <a href="https://creativecommons.org/licenses/by/4.0/deed.de">CC BY 4.0</a>' }).addTo(map);
      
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

  //Favoriten an einer Stelle ändern, damit Marker, Herzen auf den Kacheln und Sidebar zusammenpassen
    function favoritesChanged() {
      saveFavoritesToSession();
      renderFavoritesList();
      refreshFavoriteHearts();

      //bei "Nur Favoriten" verschwinden entfernte Favoriten aus Karte und Kacheln (neue kommen hinzu)
      if (filters.favoritesOnly) {
        applyMarkerFilter();
        refreshCards();
      }
    }

    function removeFavorite(stationId) {
      favoritesMap.delete(stationId);
      stationMarkersMap.get(stationId)?.setIcon(defaultIcon);
      favoritesChanged();
    }

    //citySlug wird mitgespeichert, damit der Filter "Nur Favoriten in …" weiß, zu welcher Stadt die Säule gehört
    function toggleFavorite(station, citySlug) {
      const stationId = station.station_id;
      if (favoritesMap.has(stationId)) {
        removeFavorite(stationId);
        return;
      }
      const { distanceKm, ...stationData } = station; //Entfernung gehört nicht in den gespeicherten Favoriten
      favoritesMap.set(stationId, { ...stationData, citySlug });
      stationMarkersMap.get(stationId)?.setIcon(favoriteIcon);
      favoritesChanged();
    }

    //ältere Favoriten ohne citySlug über den Ortsnamen zuordnen
    function favoriteInCity(favorite, city) {
      return favorite.citySlug ? favorite.citySlug === city.slug : favorite.place === city.name_de;
    }
    const stationDataById = new Map(); //Säulen-ID -> Säulendaten (für den Schnelllader-Filter der Marker)

  //Filter für Karte und Kacheln
    const filters = {
      fastOnly: false,      //Schalter "Nur Schnelllader"
      favoritesOnly: false, //Schalter "Nur Favoriten" (nur eingeloggt)
      userPosition: null  //{lat, lon}, solange "In meiner Nähe" aktiv ist
    };
    let selectedCity = null;

    function isFastCharger(station) {
      return station.charging_type === 'Schnellladeeinrichtung';
    }

    //Luftlinie zwischen zwei Punkten in km (Haversine-Formel)
    function distanceKm(a, b) {
      const toRad = (deg) => deg * Math.PI / 180;
      const dLat = toRad(b.lat - a.lat);
      const dLon = toRad(b.lon - a.lon);
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
      return 6371 * 2 * Math.asin(Math.sqrt(h));
    }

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

      //erster Eintrag als Platzhalter für die Deutschland-Übersicht (nicht selbst auswählbar)
      citySelect.innerHTML = '<option value="" disabled>– Stadt wählen –</option>';
      cities
        .slice()
        .sort((a, b) => a.name_de.localeCompare(b.name_de, "de"))
        .forEach((city) => citySelect.add(new Option(city.name_de, city.slug)));

      citySelect.disabled = false;
      syncCitySelect();
      refreshCards(); //Start in der Übersicht: noch keine Stadt -> Hinweis statt Kacheln
    }

    //Dropdown zeigt die gewählte Stadt, ohne Stadt (Übersicht) den Platzhalter
    function syncCitySelect() {
      citySelect.value = selectedCity ? selectedCity.slug : "";
    }

    //Stadt setzen, wenn sie sich durch Zoomen/Verschieben der Karte ändert (Kacheln nur bei Wechsel neu laden)
    function setSelectedCity(city) {
      if (city === selectedCity) return;
      selectedCity = city;
      syncCitySelect();
      refreshCards();
    }

    //Stadt, deren Mittelpunkt im mittleren Bereich der Karte liegt (30 % der Höhe/Breite um die Kartenmitte).
    //Liegen mehrere dort, bleibt die bisherige Stadt; sonst gewinnt die der Mitte nächstgelegene.
    function cityInMapCenter(bounds) {
      const center = map.getCenter();
      const ne = bounds.getNorthEast();
      const sw = bounds.getSouthWest();
      const halfLat = (ne.lat - sw.lat) * 0.15;
      const halfLng = (ne.lng - sw.lng) * 0.15;

      const candidates = citiesData.filter((city) =>
        city.geo?.lat && city.geo?.lon &&
        Math.abs(city.geo.lat - center.lat) <= halfLat &&
        Math.abs(city.geo.lon - center.lng) <= halfLng
      );

      if (candidates.includes(selectedCity)) return selectedCity;
      return nearestCity(candidates, { lat: center.lat, lon: center.lng });
    }

    function nearestCity(cities, point) {
      let nearest = null;
      let nearestDistance = Infinity;
      cities.forEach((city) => {
        const d = distanceKm(point, city.geo);
        if (d < nearestDistance) {
          nearestDistance = d;
          nearest = city;
        }
      });
      return nearest;
    }

    //beim Zoomen/Verschieben (ab Zoomstufe 10): Kacheln folgen der Karte.
    //Die bisherige Stadt bleibt, bis eine andere Stadt in die Kartenmitte rückt.
    function followMapCity(bounds) {
      const central = cityInMapCenter(bounds);
      if (central) {
        setSelectedCity(central);
        return;
      }

      //aus der Übersicht hineingezoomt, aber keine Stadt genau in der Mitte:
      //die der Mitte nächstgelegene Stadt im Kartenausschnitt nehmen
      if (!selectedCity) {
        const center = map.getCenter();
        const inView = citiesData.filter((city) => city.geo?.lat && city.geo?.lon && bounds.contains([city.geo.lat, city.geo.lon]));
        const nearest = nearestCity(inView, { lat: center.lat, lon: center.lng });
        if (nearest) setSelectedCity(nearest);
      }
    }

    citySelect.addEventListener("change", () => {
      const city = citiesData.find((c) => c.slug === citySelect.value);
      if (city) selectCity(city);
    });

    //Stadt wählen (Dropdown oder Städtemarker): "In meiner Nähe" beenden, Karte hinzoomen, Kacheln laden
    function selectCity(city) {
      stopNearby();
      selectedCity = city;
      citySelect.value = city.slug;
      if (city.geo?.lat && city.geo?.lon) {
        map.setView([city.geo.lat, city.geo.lon], 10);
      }
      refreshCards();
    }

    //Kacheln passend zu Stadt und Filtern anzeigen:
    //ohne Filter serverseitig paginiert, mit Filter die komplette Liste im Browser filtern/sortieren
    function refreshCards() {
      //Favoritenliste hängt auch an Stadt und Schnelllader-Filter
      if (Auth.isLoggedIn()) {
        renderFavoritesList();
      }

      //Diagramm: Zahlen der gewählten Stadt, Schnellladen hervorheben, wenn der Filter aktiv ist
      updateStationChart(selectedCity, filters.fastOnly);

      if (!selectedCity) {
        //Übersicht: mit "Nur Favoriten" alle Favoriten aus allen Städten zeigen, sonst Hinweis "Stadt wählen"
        if (filters.favoritesOnly) {
          showAllFavorites();
        } else {
          showCityPrompt();
        }
        return;
      }
      const city = selectedCity;
      const { fastOnly, favoritesOnly, userPosition } = filters;

      if (!fastOnly && !favoritesOnly && !userPosition) {
        showCityStations(city);
        return;
      }

      const what = favoritesOnly
        ? (fastOnly ? 'Schnelllader-Favoriten' : 'Favoriten')
        : (fastOnly ? 'Schnelllader' : 'Ladesäulen');
      const title = userPosition ? `${what} in Ihrer Nähe (${city.name_de})` : `${what} in ${city.name_de}`;

      showStationList(city, { title, label: what }, async () => {
        let list = await loadCityStations(city.slug);
        if (fastOnly) {
          list = list.filter(isFastCharger);
        }
        if (favoritesOnly) {
          list = list.filter((s) => favoritesMap.has(s.station_id));
        }
        if (userPosition) {
          //Kopien mit Entfernung anlegen (Originale werden auch von Markern und Favoriten genutzt)
          list = list
            .filter((s) => s.lat && s.lon)
            .map((s) => ({ ...s, distanceKm: distanceKm(userPosition, s) }))
            .sort((a, b) => a.distanceKm - b.distanceKm);
        }
        return list;
      });
    }

    //alle gespeicherten Favoriten als Kacheln (ohne gewählte Stadt), nach Ort sortiert
    function showAllFavorites() {
      const what = filters.fastOnly ? 'Schnelllader-Favoriten' : 'Favoriten';
      showStationList(null, { title: `Alle ${what}`, label: what }, async () =>
        [...favoritesMap.values()]
          .filter((s) => !filters.fastOnly || isFastCharger(s))
          .sort((a, b) => String(a.place ?? '').localeCompare(String(b.place ?? ''), 'de'))
      );
    }

    //Stadt einer Säule bestimmen (für Favoriten-Kacheln ohne gewählte Stadt);
    //ältere Favoriten ohne citySlug über den Ortsnamen
    function cityForStation(station) {
      return citiesData.find((c) => c.slug === station.citySlug)
          ?? citiesData.find((c) => c.name_de === station.place)
          ?? null;
    }

  //Schalter "Nur Schnelllader": Marker auf der Karte und Kacheln filtern
    const fastOnlySwitch = document.getElementById("fastOnlySwitch");

    function markerMatchesFilter(stationId) {
      const station = stationDataById.get(stationId);
      return (!filters.fastOnly || (station && isFastCharger(station))) &&
             (!filters.favoritesOnly || favoritesMap.has(stationId));
    }

    //alle geladenen Marker an die aktuellen Filter anpassen
    function applyMarkerFilter() {
      stationMarkersMap.forEach((marker, stationId) => {
        if (markerMatchesFilter(stationId)) {
          stationsLayer.addLayer(marker);
        } else {
          stationsLayer.removeLayer(marker);
        }
      });
    }

    fastOnlySwitch.addEventListener("change", () => {
      filters.fastOnly = fastOnlySwitch.checked;
      applyMarkerFilter();
      refreshCards(); //aktualisiert auch Favoritenliste und Diagramm
    });

    //Diagramm: Klick auf "Schnellladen" schaltet den Schalter um (als hätte man ihn selbst geklickt)
    initStationChart({
      loadStations: loadCityStations,
      onFastSliceClick: () => {
        fastOnlySwitch.checked = !fastOnlySwitch.checked;
        fastOnlySwitch.dispatchEvent(new Event("change"));
      }
    });

  //Schalter "Nur Favoriten": nur eingeloggt sichtbar, filtert Marker und Kacheln
    const favoritesOnlySwitch = document.getElementById("favoritesOnlySwitch");

    if (Auth.isLoggedIn()) {
      document.getElementById("favoritesOnlyWrapper").classList.remove("d-none");
    }

    favoritesOnlySwitch.addEventListener("change", () => {
      filters.favoritesOnly = favoritesOnlySwitch.checked;
      applyMarkerFilter();
      refreshCards();
    });

  //"Ladesäulen in meiner Nähe": Standort per Geolocation-API des Browsers, nächste Stadt suchen,
  //Säulen nach Entfernung sortiert als Kacheln zeigen
    const nearbyButton = document.getElementById("nearbyButton");
    const nearbyButtonText = document.getElementById("nearbyButtonText");
    const nearbyMessage = document.getElementById("nearbyMessage");
    let userMarker = null;

    function showNearbyMessage(text, isError) {
      nearbyMessage.textContent = text;
      nearbyMessage.classList.toggle("text-danger", isError);
      nearbyMessage.classList.toggle("text-muted", !isError);
      nearbyMessage.classList.remove("d-none");
    }

    function setNearbyButton(state) { //"idle" | "loading" | "active"
      nearbyButton.disabled = state === "loading";
      nearbyButton.classList.toggle("active", state === "active");
      nearbyButton.setAttribute("aria-pressed", String(state === "active"));
      nearbyButtonText.textContent = {
        idle: "Ladesäulen in meiner Nähe",
        loading: "Standort wird ermittelt …",
        active: "Nähe-Suche beenden"
      }[state];
    }

    function stopNearby() {
      filters.userPosition = null;
      if (userMarker) {
        userMarker.remove();
        userMarker = null;
      }
      setNearbyButton("idle");
      nearbyMessage.classList.add("d-none");
    }

    nearbyButton.addEventListener("click", () => {
      //zweiter Klick: Nähe-Suche beenden und wieder die normale Stadtliste zeigen
      if (filters.userPosition) {
        stopNearby();
        refreshCards();
        return;
      }

      if (!("geolocation" in navigator)) {
        showNearbyMessage("Ihr Browser unterstützt keine Standortabfrage.", true);
        return;
      }

      nearbyMessage.classList.add("d-none");
      setNearbyButton("loading");

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const position = { lat: pos.coords.latitude, lon: pos.coords.longitude };

          //nächstgelegene der 84 Städte bestimmen
          let nearestCity = null;
          let nearestDistance = Infinity;
          citiesData.forEach((city) => {
            if (!city.geo?.lat || !city.geo?.lon) return;
            const d = distanceKm(position, city.geo);
            if (d < nearestDistance) {
              nearestDistance = d;
              nearestCity = city;
            }
          });

          if (!nearestCity) {
            setNearbyButton("idle");
            showNearbyMessage("Die Städteliste konnte nicht geladen werden. Bitte laden Sie die Seite neu.", true);
            return;
          }

          filters.userPosition = position;
          selectedCity = nearestCity;
          citySelect.value = nearestCity.slug;
          setNearbyButton("active");

          //eigenen Standort als blauen Punkt markieren und dorthin zoomen
          userMarker = new CircleMarker([position.lat, position.lon], {
            radius: 8, color: "#fff", weight: 2, fillColor: "#0d6efd", fillOpacity: 1
          }).bindTooltip("Sie sind hier").addTo(map);
          map.setView([position.lat, position.lon], 13);

          if (nearestDistance > 30) {
            showNearbyMessage(`Keine der 84 Städte liegt in Ihrer Nähe. Angezeigt wird die nächstgelegene: ${nearestCity.name_de} (ca. ${Math.round(nearestDistance)} km entfernt).`, false);
          }

          refreshCards();
        },
        (error) => {
          setNearbyButton("idle");
          const messages = {
            1: "Der Standortzugriff wurde verweigert. Erlauben Sie ihn in den Browser-Einstellungen, um Ladesäulen in Ihrer Nähe zu sehen.",
            2: "Ihr Standort konnte nicht ermittelt werden.",
            3: "Die Standortabfrage hat zu lange gedauert. Bitte versuchen Sie es erneut."
          };
          showNearbyMessage(messages[error.code] || "Ihr Standort konnte nicht ermittelt werden.", true);
        },
        { timeout: 10000, maximumAge: 300000 }
      );
    });

    //Kachel angeklickt: zur Säule zoomen und ihren Marker hervorheben
    async function showStationOnMap(station, city) {
      if (!station?.lat || !station?.lon) return;

      document.getElementById("map").scrollIntoView({ behavior: "smooth", block: "center" });
      map.setView([station.lat, station.lon], 16);

      //Marker der Stadt laden (falls noch nicht geschehen) und Säulen-Ebene sofort zeigen.
      //Bei "Alle Favoriten" gibt es keine gewählte Stadt -> aus der Säule ableiten
      city ??= cityForStation(station);
      if (!city) return;
      try {
        await loadCityStations(city.slug);
      } catch {
        return; //Fehler wurde schon in fetchCityStations protokolliert
      }
      if (map.hasLayer(cityLayer)) map.removeLayer(cityLayer);
      if (!map.hasLayer(stationsLayer)) map.addLayer(stationsLayer);

      stationMarkersMap.get(station.station_id)?.openTooltip();
    }

    initStationCards(showStationOnMap, {
      enabled: Auth.isLoggedIn(), //Herz auf den Kacheln nur eingeloggt
      isFavorite: (stationId) => favoritesMap.has(stationId),
      toggle: (station, city) => toggleFavorite(station, city?.slug ?? station.citySlug) //bei "Alle Favoriten" ist city null
    });

  //Ladesäulenmarker (Zoomstufe > 9)
    //gibt ein Promise mit allen Säulen der Stadt zurück, damit man auf das Laden warten kann
    //(z.B. beim Klick auf eine Kachel oder für die gefilterten Kacheln)
    function loadCityStations(citySlug) {
      if (!cityStationLoads.has(citySlug)) {
        const load = fetchCityStations(citySlug).catch((error) => {
          cityStationLoads.delete(citySlug); //bei Fehler später erneut versuchen dürfen
          throw error;
        });
        cityStationLoads.set(citySlug, load);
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
            stationDataById.set(stationId, station);

            stationMarker.bindTooltip(`<b>${station.operator || 'Ladesäule'}, ID:${station.station_id || 'Unknown'}</b><br />${station.charging_type || ''}`); 

            stationMarker.on('pointerover', function () { this.openTooltip(); });  
            stationMarker.on('pointerout', function () { this.closeTooltip(); });
                
            stationMarker.on('click', () => {
              if(Auth.isLoggedIn()){
                toggleFavorite(station, citySlug); //war Favorit -> entfernen, sonst hinzufügen
              } else {
                stationMarker.bindPopup('Melde Dich an, um Favoriten zu speichern: <a href="login.html">Zum Login</a>');
              }              
            });
            //nur anzeigen, wenn die Säule zum Schnelllader-Filter passt
            if (markerMatchesFilter(stationId)) {
              stationsLayer.addLayer(stationMarker);
            }
          }
        });

        return chargingStations;
      } catch (err) {
        console.error(`Fehler beim Laden der Säulen für ${citySlug}:`, err);
        throw err; //an Aufrufer weitergeben (z.B. Kacheln zeigen dann "Erneut versuchen")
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
        favoritesChanged();
      });

      //Schalter "Nur Favoriten in …"
      document.getElementById("favCityOnlySwitch").addEventListener('change', renderFavoritesList);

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

      //Schalter "Nur Favoriten in …": nur nutzbar, wenn eine Stadt gewählt ist
      const citySwitch = document.getElementById("favCityOnlySwitch");
      citySwitch.disabled = !selectedCity;
      document.getElementById("favCityOnlyLabel").textContent = selectedCity
        ? `Nur Favoriten in ${selectedCity.name_de}`
        : "Nur Favoriten der gewählten Stadt";
      const cityOnly = citySwitch.checked && selectedCity;

      //Filter "Nur Schnelllader" und "Nur Favoriten in …" (gespeichert bleiben trotzdem alle)
      const visibleFavorites = [...favoritesMap].filter(([, station]) =>
        (!filters.fastOnly || isFastCharger(station)) &&
        (!cityOnly || favoriteInCity(station, selectedCity))
      );
      const hiddenCount = favoritesMap.size - visibleFavorites.length;

      document.getElementById("favoritesCount").textContent = visibleFavorites.length; //Zahl am Herz-Button

      const addNote = (text) => {
        const note = document.createElement('p');
        note.className = "text-muted small mb-0";
        note.textContent = text;
        ul.appendChild(note);
      };

      if (favoritesMap.size === 0){
        addNote("Noch keine Favoriten gespeichert. Tippen Sie auf das Herz einer Ladesäule.");
        return;
      }

      if (hiddenCount > 0) {
        addNote(visibleFavorites.length === 0
          ? "Keine Favoriten passen zu den aktiven Filtern."
          : `${hiddenCount} ${hiddenCount === 1 ? "Favorit" : "Favoriten"} durch Filter ausgeblendet.`);
      }

      visibleFavorites.forEach(([stationId, station]) => {
        //kleine Kachel im Stil der Ladesäulen-Kacheln: Titel (stretched-link -> ganze Kachel klickbar),
        //Badges, Adresse und das Löschen-Kreuz (z-2: liegt über dem stretched-link)
        const item = document.createElement('div');
        item.className = "card shadow-sm";
        item.innerHTML = `
          <div class="card-body p-2 d-flex align-items-start gap-2">
            <div class="flex-grow-1 small">
              <button type="button" class="btn btn-link stretched-link p-0 text-start text-reset text-decoration-none fw-semibold small" data-show title="Auf der Karte zeigen">
                ${escapeHtml(station.operator || 'Ladesäule')}
              </button>
              <div class="my-1">${stationBadges(station)}</div>
              <div class="text-muted">${escapeHtml(station.post_code)} ${escapeHtml(station.place)}</div>
            </div>
            <button type="button" class="btn-close fav-delete position-relative z-2 flex-shrink-0" aria-label="Favorit entfernen" title="Favorit entfernen"></button>
          </div>`;

        const showBtn = item.querySelector("[data-show]");
        const deleteBtn = item.querySelector(".fav-delete");

        showBtn.addEventListener('click', () => {
          //mobil: ausgeklappte Seitenleiste schließen, damit die Karte sichtbar ist
          bootstrap.Offcanvas.getInstance(document.getElementById("favorites"))?.hide();

          if (station.lat && station.lon) {
            map.setView([station.lat, station.lon], 14);
            const marker = stationMarkersMap.get(stationId);
            if (marker) { marker.openTooltip(); }
          }
        });

        //kleines × entfernt nur diesen einen Favoriten
        deleteBtn.addEventListener('click', () => removeFavorite(stationId));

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

        //Übersicht: keine Stadt gewählt (außer "In meiner Nähe" ist aktiv, das hängt am Standort)
        if (!filters.userPosition) setSelectedCity(null);
      } else {
        //Kacheln folgen der Karte (außer bei "In meiner Nähe")
        if (!filters.userPosition) followMapCity(bounds);

        if (map.hasLayer(cityLayer)) map.removeLayer(cityLayer); 
        if (!map.hasLayer(stationsLayer)) map.addLayer(stationsLayer);
          
        citiesData.forEach(city => { 
          if (city?.geo?.lat && city?.geo?.lon) { 
            if (bounds.contains([city.geo.lat, city.geo.lon])) {
              loadCityStations(city.slug).catch(() => {}); //Fehler ist schon protokolliert
            }
          } 
        }); 
      } 
    }, 300));

    loadCityMarkers();