(() => {
  const KEY = 'homeDistance.home';
  const FLY_SECONDS = 4.5;

  const $ = (id) => document.getElementById(id);
  const ui = {
    readout: $('readout'), km: $('km'), label: $('label'), sub: $('sub'),
    status: $('status'), setup: $('setup'), setupError: $('setupError'),
    address: $('address'), cancelSetup: $('cancelSetup'),
  };

  const map = L.map('map', { zoomControl: false, attributionControl: true })
    .setView([53.35, -6.26], 6);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);

  const houseIcon = L.divIcon({ className: '', html: '<div class="house-pin">🏠</div>', iconSize: [34, 34], iconAnchor: [17, 30] });
  const youIcon = L.divIcon({ className: '', html: '<div class="you-dot"></div>', iconSize: [18, 18], iconAnchor: [9, 9] });

  let home = load();
  let me = null;
  let houseMarker = null, youMarker = null, line = null;
  let animating = false, setupMode = false, watchId = null, counterRaf = 0;

  // ---------- storage ----------
  function load() {
    try { const v = JSON.parse(localStorage.getItem(KEY)); return v && isFinite(v.lat) ? v : null; }
    catch { return null; }
  }
  function save(latlng) {
    home = { lat: latlng.lat, lng: latlng.lng };
    localStorage.setItem(KEY, JSON.stringify(home));
  }

  // ---------- formatting ----------
  function fmtKm(km) {
    if (km < 10) return km.toFixed(2);
    if (km < 100) return km.toFixed(1);
    return Math.round(km).toLocaleString();
  }
  function distanceKm(a, b) { return L.latLng(a).distanceTo(L.latLng(b)) / 1000; }

  function showStatus(text) { ui.status.textContent = text; ui.status.hidden = !text; }

  // ---------- markers ----------
  function drawHouse() {
    if (houseMarker) houseMarker.setLatLng(home);
    else houseMarker = L.marker(home, { icon: houseIcon, zIndexOffset: 1000 }).addTo(map);
  }
  function drawYou() {
    if (!me) return;
    if (youMarker) youMarker.setLatLng(me);
    else youMarker = L.marker(me, { icon: youIcon }).addTo(map);
    const pts = [home, me];
    if (line) line.setLatLngs(pts);
    else line = L.polyline(pts, { color: '#d9542b', weight: 3, dashArray: '2 8', lineCap: 'round' }).addTo(map);
  }

  // ---------- the zoom-out ----------
  function startAtHouse() {
    map.stop();
    map.setView(home, 18, { animate: false });
    drawHouse();
  }

  function zoomOut() {
    if (!home || !me) return;
    const km = distanceKm(home, me);
    ui.readout.hidden = false;
    showStatus('');

    if (km < 0.05) {
      startAtHouse();
      drawYou();
      ui.label.textContent = 'You are';
      ui.km.textContent = 'Home';
      ui.km.nextElementSibling.style.display = 'none';
      ui.sub.textContent = 'Within 50 m of the front door.';
      return;
    }
    ui.km.nextElementSibling.style.display = '';
    ui.label.textContent = 'From home';
    ui.sub.textContent = '';

    startAtHouse();
    drawYou();
    animating = true;
    ui.km.textContent = fmtKm(0);

    // Pause on the house, then pull back until both points fit.
    setTimeout(() => {
      const pad = window.innerWidth < 600 ? [40, 40] : [80, 80];
      const bottomPad = ui.readout.offsetHeight + 40;
      map.flyToBounds(L.latLngBounds([home, me]), {
        paddingTopLeft: pad, paddingBottomRight: [pad[0], bottomPad],
        duration: FLY_SECONDS, maxZoom: 17,
      });
      countUp(km, FLY_SECONDS * 1000);
    }, 900);
  }

  function countUp(target, ms) {
    cancelAnimationFrame(counterRaf);
    const t0 = performance.now();
    const ease = (t) => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ms);
      ui.km.textContent = fmtKm(target * ease(t));
      if (t < 1) counterRaf = requestAnimationFrame(step);
      else { animating = false; updateSub(); }
    };
    counterRaf = requestAnimationFrame(step);
  }

  function updateSub() {
    if (!me || !home) return;
    const km = distanceKm(home, me);
    const mi = km * 0.621371;
    ui.sub.textContent = `${fmtKm(mi)} miles as the crow flies` + (me.acc ? ` · ±${Math.round(me.acc)} m` : '');
  }

  // ---------- location ----------
  function locate() {
    if (!('geolocation' in navigator)) { showStatus('This browser can’t share your location.'); return; }
    if (!setupMode) showStatus('Finding you…');
    let first = true;
    watchId = navigator.geolocation.watchPosition((pos) => {
      me = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy };
      if (setupMode) return;
      if (first) { first = false; zoomOut(); return; }
      // Later updates: move the dot and number without re-flying.
      if (!animating && home) {
        drawYou();
        const km = distanceKm(home, me);
        if (km >= 0.05) { ui.km.textContent = fmtKm(km); updateSub(); }
      }
    }, (err) => {
      if (setupMode) return;
      showStatus(err.code === 1
        ? 'Location is blocked. Allow it for this page, then reload.'
        : 'Couldn’t get your location. Try again outside or reload.');
    }, { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 });
  }

  // ---------- home setup ----------
  function openSetup() {
    setupMode = true;
    ui.readout.hidden = true;
    ui.setup.hidden = false;
    ui.setupError.textContent = '';
    ui.cancelSetup.hidden = !home;
    showStatus('');
  }
  function finishSetup(latlng) {
    save(latlng);
    setupMode = false;
    ui.setup.hidden = true;
    drawHouse();
    if (me) zoomOut();
    else if (watchId === null) locate();
    else { startAtHouse(); showStatus('Finding you…'); }
  }

  $('useHere').addEventListener('click', () => {
    if (me) return finishSetup(me);
    ui.setupError.textContent = 'Getting your location…';
    navigator.geolocation.getCurrentPosition(
      (pos) => { me = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy }; finishSetup(me); },
      () => { ui.setupError.textContent = 'Couldn’t get your location. Try the address search instead.'; },
      { enableHighAccuracy: true, timeout: 20000 });
  });

  $('searchForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = ui.address.value.trim();
    if (!q) return;
    ui.setupError.textContent = 'Searching…';
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`);
      const [hit] = await res.json();
      if (!hit) { ui.setupError.textContent = 'No match. Try adding the town, or tap the map.'; return; }
      finishSetup({ lat: +hit.lat, lng: +hit.lon });
    } catch {
      ui.setupError.textContent = 'Search failed. Tap the map instead.';
    }
  });

  map.on('click', (e) => { if (setupMode) finishSetup(e.latlng); });

  ui.cancelSetup.addEventListener('click', () => {
    setupMode = false; ui.setup.hidden = true;
    if (me) zoomOut(); else showStatus('Finding you…');
  });
  $('changeHome').addEventListener('click', openSetup);
  $('replay').addEventListener('click', () => { if (!animating) zoomOut(); });

  // ---------- go ----------
  if (home) { startAtHouse(); locate(); }
  else { openSetup(); locate(); }
})();
