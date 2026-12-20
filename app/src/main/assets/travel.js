'use strict';
(() => {
  const dialog = $('travelDialog'),
    defaults = { enabled: false, here: true, wind: 65, rain: 80, cold: 0, heat: 35 };
  let prefs = { ...defaults, ...store.get('charly-alerts', {}) },
    running = false,
    controller = null,
    timer = null;
  const valid = (v, min, max, d) => (Number.isFinite(v) && v >= min && v <= max ? v : d);
  function safePrefs() {
    return {
      enabled: $('alertEnabled').checked,
      here: $('alertHere').checked,
      wind: valid(+$('alertWind').value, 20, 150, 65),
      rain: valid(+$('alertRain').value, 10, 100, 80),
      cold: valid(+$('alertCold').value, -20, 10, 0),
      heat: valid(+$('alertHeat').value, 20, 50, 35)
    };
  }
  function init() {
    $('alertEnabled').checked = prefs.enabled;
    $('alertHere').checked = prefs.here !== false;
    for (const [id, k] of [
      ['alertWind', 'wind'],
      ['alertRain', 'rain'],
      ['alertCold', 'cold'],
      ['alertHeat', 'heat']
    ])
      $(id).value = prefs[k];
  }
  /* 4.7 (#88, lot B) : là où je dors. Le dernier point déjà gardé sur le téléphone pour le cap (position obtenue
     par Me localiser, Dormir, Bouger… ou destination « Y aller »), s'il a moins de 36 h. Arrondi à ~1 km : la météo
     n'a pas besoin de plus. Aucun GPS en arrière-plan : la vérification d'Android ne lit que ce point enregistré. */
  const HERE_KEEP = 36 * 36e5;
  function herePlace(now = Date.now()) {
    if (prefs.here === false || typeof CharlyHeading !== 'object') return null;
    const trail = CharlyHeading.trail(),
      p = trail[trail.length - 1];
    if (!p || now - p.t > HERE_KEEP || p.t > now + 6e4) return null;
    const spot = SPOTS.find(x => CharlyHeading.distance(x, p) < 0.3);
    return {
      id: spot?.id,
      name: spot ? spot.name : p.kind === 'goal' ? '🧭 Ma destination' : '📍 Ma dernière position',
      lat: Math.round(p.lat * 100) / 100,
      lon: Math.round(p.lon * 100) / 100,
      at: p.t,
      until: Math.round((p.t + HERE_KEEP) / 1000),
      here: true
    };
  }
  function targets() {
    const watched = store.get('charly-watched-spots', []);
    const a = SPOTS.filter(x => x.favorite || watched.includes(x.id));
    if (selected && !a.some(x => key(x) === key(selected))) a.unshift(selected);
    const here = herePlace();
    if (
      here &&
      !a.some(x => (here.id != null && (x.id ?? x.spotId) === here.id) || CharlyHeading.distance(x, here) < 1)
    )
      a.unshift(here);
    return a;
  }
  // Ce qui est surveillé, dit en clair (dont « là où je dors » et son âge).
  function renderWatch() {
    const a = targets(),
      here = a.find(x => x.here);
    $('alertWatch').textContent = !a.length
      ? 'Aucun lieu surveillé : ajoute des favoris ou va quelque part avec l’app.'
      : 'Surveillés : ' +
        (a.length - (here ? 1 : 0)) +
        (a.length - (here ? 1 : 0) > 1 ? ' lieux' : ' lieu') +
        (here ? ' + ' + here.name + ' (' + ago(here.at) + ')' : '') +
        '.';
  }
  // 4.7 (#99) : état réel des alertes côté Android, au lieu d'un « Alertes activées » qui ignore un refus.
  function bridgeState() {
    try {
      return JSON.parse(window.CharlyBridge?.alertState?.() || 'null');
    } catch {
      return null;
    }
  }
  function renderAlertState() {
    const s = bridgeState(),
      box = $('alertState');
    $('alertSettings').hidden = !(s && !s.notifications);
    // Hors de l'app Android (navigateur, page d'aide), pas de notification : rien à dire ni à tester.
    $('alertTest').hidden = box.hidden = !s;
    if (!s) return;
    if (!s.notifications) {
      box.textContent = '⚠️ Android bloque les notifications de Météo Charly : aucune alerte ne peut s’afficher.';
      return;
    }
    if (!prefs.enabled) {
      box.textContent = 'Notifications permises. Active les alertes puis enregistre les seuils.';
      return;
    }
    box.textContent =
      (s.lastCheck
        ? 'Dernière vérification ' + ago(s.lastCheck * 1000)
        : 'Pas encore de vérification : Android la lance quand il peut, avec du réseau') +
      ' · ' +
      (s.lastSent
        ? 'dernière alerte ' + ago(s.lastSent * 1000) + (s.lastText ? ' (' + s.lastText + ')' : '')
        : 'aucune alerte envoyée') +
      '.';
  }
  $('alertTest').onclick = () => {
    const ok = window.CharlyBridge?.testAlert?.();
    $('travelStatus').textContent = ok
      ? 'Notification de test envoyée : regarde en haut de l’écran.'
      : 'Autorise les notifications pour recevoir les alertes.';
    renderAlertState();
  };
  $('alertSettings').onclick = () => window.CharlyBridge?.openNotificationSettings?.();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && dialog.open) renderAlertState();
  });
  // 4.7 (#99) : la notification touchée ouvre le spot concerné (par id, sinon le lieu à moins de 100 m, sinon un repère).
  function openAlertPlace() {
    let p = null;
    try {
      p = JSON.parse(window.CharlyBridge?.takeAlertSpot?.() || 'null');
    } catch {}
    if (!p || !Number.isFinite(+p.lat) || !Number.isFinite(+p.lon)) return false;
    const lat = +p.lat,
      lon = +p.lon,
      near = s => Math.abs(s.lat - lat) < 0.001 && Math.abs(s.lon - lon) < 0.0014;
    let i = p.id != null ? SPOTS.findIndex(s => s.id === p.id) : -1;
    if (i < 0) i = SPOTS.findIndex(near);
    for (const d of document.querySelectorAll('dialog[open]')) d.close();
    if (Charly.move?.isOpen) Charly.move.close();
    if (i >= 0) selectSpot(i);
    else
      selectPlace({
        name: String(p.name || 'Lieu surveillé').slice(0, 80),
        lat,
        lon,
        kind: 'search',
        sub: 'Alerte météo'
      });
    return true;
  }
  Charly.openAlertPlace = openAlertPlace;
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) openAlertPlace();
  });
  openAlertPlace();
  function syncNative(request = false) {
    try {
      window.CharlyBridge?.configureAlerts(
        JSON.stringify({
          ...prefs,
          places: targets().map(x => ({ id: x.id ?? x.spotId, name: x.name, lat: x.lat, lon: x.lon, until: x.until }))
        }),
        request
      );
    } catch {}
  }
  Charly.syncAlerts = () => syncNative(false);
  Charly.watchSpot = id => {
    const a = store.get('charly-watched-spots', []);
    const next = a.includes(id) ? a.filter(x => x !== id) : [...a, id];
    store.set('charly-watched-spots', next);
    syncNative(false);
    return next.includes(id);
  };
  syncNative(false);
  $('alertSave').onclick = () => {
    prefs = safePrefs();
    store.set('charly-alerts', prefs);
    init();
    syncNative(prefs.enabled);
    $('travelStatus').textContent = prefs.enabled ? 'Alertes activées.' : 'Alertes désactivées.';
    renderAlertState();
    renderWatch();
    summary();
  };
  function dbOpen() {
    return new Promise((ok, no) => {
      const r = indexedDB.open('charly-offline-v1', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('weather');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
  }
  let db = null;
  async function loadDB() {
    try {
      db = await dbOpen();
      const tx = db.transaction('weather', 'readwrite'),
        r = tx.objectStore('weather').openCursor();
      r.onsuccess = () => {
        const c = r.result;
        if (!c) {
          draw();
          schedule();
          if (dialog.open) renderOffline();
          return;
        }
        const v = c.value;
        if (!v?.data?.hourly || Date.now() - v.at >= KEEP) {
          c.delete();
          c.continue();
          return;
        }
        written.set(c.key, v.at);
        if (v?.data?.hourly && Date.now() - v.at < KEEP && (!cached.has(c.key) || cached.get(c.key).at < v.at))
          cached.set(c.key, v);
        c.continue();
      };
    } catch {}
  }
  function saveDB(entries) {
    return new Promise((ok, no) => {
      if (!db) return no(Error('Stockage hors connexion indisponible'));
      const tx = db.transaction('weather', 'readwrite'),
        os = tx.objectStore('weather');
      for (const [k, v] of entries) os.put(v, k);
      tx.oncomplete = ok;
      tx.onerror = () => no(tx.error);
      tx.onabort = () => no(tx.error);
    });
  }
  // N'écrit que les prévisions de spots réellement nouvelles (la 2.3 réécrivait jusqu'à ~2 Mo à chaque actualisation).
  const written = new Map();
  Charly.cacheSaved = () => {
    if (db) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const spotKeys = new Set(SPOTS.map(key));
        const entries = Array.from(cached.entries()).filter(
          ([k, v]) => spotKeys.has(k) && Date.now() - v.at < KEEP && written.get(k) !== v.at
        );
        if (!entries.length) return;
        saveDB(entries)
          .then(() => {
            for (const [k, v] of entries) written.set(k, v.at);
          })
          .catch(() => {});
      }, 500);
    }
  };
  // 3.5 : l'entrée du menu dit l'état réel (alertes, prévisions enregistrées) au lieu d'un texte fixe.
  function summary() {
    const offline = SPOTS.filter(x => {
      const r = cached.get(key(x));
      return r && Date.now() - r.at < KEEP;
    }).length;
    $('travelOpen').querySelector('small').textContent =
      (prefs.enabled ? 'Alertes activées' : 'Alertes désactivées') +
      ' · ' +
      offline +
      (offline > 1 ? ' spots enregistrés' : ' spot enregistré');
  }
  $('menuOpen').addEventListener('click', summary);
  function renderOffline() {
    summary();
    const list = $('offlineList');
    list.replaceChildren();
    const a = SPOTS.filter(x => {
      const r = cached.get(key(x));
      return r && Date.now() - r.at < KEEP;
    });
    $('offlineStatus').textContent = a.length + ' / ' + SPOTS.length + ' spots avec prévisions enregistrées';
    for (const d of a.sort((a, b) => a.name.localeCompare(b.name, 'fr'))) {
      const rec = cached.get(key(d));
      const b = btn('spot-main', null, () => {
        dialog.close();
        selectSpot(SPOTS.findIndex(x => x.id === d.id));
      });
      b.append(
        h('strong', null, (d.favorite ? '★ ' : '') + d.name),
        h('small', null, 'Enregistré ' + new Date(rec.at).toLocaleString(CharlyI18n.locale))
      );
      const row = h('div', 'spot-row');
      row.append(b);
      list.append(row);
    }
  }
  $('offlineGet').onclick = async () => {
    if (running) return;
    const list = $('offlineScope').value === 'all' ? SPOTS.slice() : SPOTS.filter(x => x.favorite);
    if (!list.length) {
      $('offlineStatus').textContent = 'Aucun spot dans cette sélection.';
      return;
    }
    if (!db) {
      $('offlineStatus').textContent = 'Stockage local indisponible.';
      return;
    }
    running = true;
    controller = new AbortController();
    $('offlineGet').disabled = true;
    $('offlineStop').hidden = false;
    let done = 0,
      failed = 0,
      water = '';
    try {
      for (let i = 0; i < list.length && !controller.signal.aborted; i += 20) {
        const batch = list.slice(i, i + 20);
        try {
          await fetchMany(batch, controller.signal);
          const entries = batch
            .filter(x => cached.get(key(x)) && Date.now() - cached.get(key(x)).at < FRESH)
            .map(x => [key(x), cached.get(key(x))]);
          await saveDB(entries);
          for (const [k, v] of entries) written.set(k, v.at);
          done += entries.length;
          failed += batch.length - entries.length;
        } catch (e) {
          if (controller.signal.aborted) break;
          failed += batch.length;
        }
        $('offlineStatus').textContent = done + ' enregistrés · ' + failed + ' échecs / ' + list.length;
      }
      // #91 : puis l'eau autour de ces spots (cases de la grille, celles de moins de 7 jours sont sautées).
      if (!controller.signal.aborted && W.available() && navigator.onLine !== false) {
        const w = await getWater(W.cells(list), controller.signal, (i, n) =>
          waterSummary('💧 Eau autour des spots : zone ' + i + ' / ' + n + '…')
        );
        water =
          (w.ok ? w.ok + ' zone' + (w.ok > 1 ? 's' : '') + ' d’eau enregistrée' + (w.ok > 1 ? 's' : '') : '') +
          (w.ko ? (w.ok ? ', ' : '') + w.ko + ' injoignable' + (w.ko > 1 ? 's' : '') : '') +
          (w.capped ? ' (' + MAX_CELLS + ' zones au plus par téléchargement)' : '');
      }
    } finally {
      running = false;
      controller = null;
      $('offlineGet').disabled = false;
      $('offlineStop').hidden = true;
      renderOffline();
      $('offlineStatus').textContent += ' · ' + done + ' téléchargés, ' + failed + ' échecs.';
      waterSummary(water ? '💧 ' + water + '.' : '');
    }
  };
  $('offlineStop').onclick = () => controller?.abort();

  /* ---------- 4.5 (#91) : l'eau hors connexion ---------- */
  const W = WaterOffline,
    MAX_CELLS = 25,
    PAUSE = 800; // une requête à la fois, avec une pause : Postpass est un service gratuit de Geofabrik
  const wait = (ms, signal) =>
    new Promise(ok => {
      const t = setTimeout(ok, ms);
      signal?.addEventListener('abort', () => (clearTimeout(t), ok()), { once: true });
    });
  function waterSummary(extra = '') {
    const s = W.summary(),
      A = Charly.aires,
      aires =
        'Aires et vidanges d’Europe intégrées' +
        (A?.generated ? ' (données du ' + new Date(A.generated).toLocaleDateString(CharlyI18n.locale) + ')' : '') +
        '. ';
    $('waterOfflineStatus').textContent =
      (extra ? extra + ' ' : '') +
      aires +
      (!W.available()
        ? 'Stockage local indisponible : l’eau n’est pas gardée.'
        : s.zones
          ? s.points +
            ' point' +
            (s.points > 1 ? 's' : '') +
            ' d’eau dans ' +
            s.zones +
            ' zone' +
            (s.zones > 1 ? 's' : '') +
            ' · la plus ancienne ' +
            ago(s.oldest) +
            '.'
          : 'Aucune eau enregistrée pour l’instant.');
    $('waterOfflineClear').disabled = !s.zones;
  }
  W.onChange(() => {
    if (dialog.open && !running) waterSummary();
  });
  // Zones manquantes ou vieilles de plus de 7 jours, au plus MAX_CELLS, une à la fois.
  async function getWater(boxes, signal, say) {
    const missing = boxes.filter(b => !W.covered(b, W.FRESH)).slice(0, MAX_CELLS);
    let ok = 0,
      ko = 0;
    for (const [i, b] of missing.entries()) {
      if (signal.aborted) break;
      if (i) await wait(PAUSE, signal);
      if (signal.aborted) break;
      say?.(i + 1, missing.length);
      try {
        await W.download(b, signal);
        ok++;
      } catch {
        if (signal.aborted) break;
        ko++;
      }
    }
    return { ok, ko, skipped: boxes.length - missing.length, capped: boxes.length > MAX_CELLS };
  }
  $('waterOfflineGet').onclick = async () => {
    if (running) return;
    await W.ready;
    if (!W.available()) return waterSummary();
    if (navigator.onLine === false) return waterSummary('Pas de réseau pour l’instant.');
    const v = userMarker?.getLngLat() || map?.getCenter();
    if (!v) return waterSummary('Position inconnue : ouvre la carte ou active le GPS.');
    // ≈ 100 km × 100 km en 4 cadres, pour rester sous la limite de 500 points par requête.
    const big = W.boxAround({ lat: v.lat, lon: v.lng }, 100),
      mx = (big[0] + big[2]) / 2,
      my = (big[1] + big[3]) / 2,
      boxes = [
        [big[0], big[1], mx, my],
        [mx, big[1], big[2], my],
        [big[0], my, mx, big[3]],
        [mx, my, big[2], big[3]]
      ];
    running = true;
    controller = new AbortController();
    $('waterOfflineGet').disabled = $('offlineGet').disabled = true;
    $('offlineStop').hidden = false;
    try {
      const r = await getWater(boxes, controller.signal, (i, n) => waterSummary('💧 Zone ' + i + ' / ' + n + '…'));
      running = false;
      waterSummary(
        controller.signal.aborted
          ? 'Arrêté.'
          : r.ko
            ? 'Eau enregistrée en partie (' +
              r.ko +
              ' zone' +
              (r.ko > 1 ? 's' : '') +
              ' injoignable' +
              (r.ko > 1 ? 's' : '') +
              ').'
            : r.ok
              ? '💧 Eau enregistrée autour de toi.'
              : '💧 Déjà à jour autour de toi.'
      );
    } finally {
      running = false;
      controller = null;
      $('waterOfflineGet').disabled = $('offlineGet').disabled = false;
      $('offlineStop').hidden = true;
    }
  };
  $('waterOfflineClear').onclick = async () => {
    await W.clear();
    waterSummary('Eau enregistrée effacée.');
  };
  Charly.offlineWater = { getWater, MAX_CELLS };
  // 4.7 (#99) : même détail que la notification Android : quoi, combien (pic sur 24 h), à partir de quand.
  function when(t, now) {
    if (t <= now + 1800) return 'maintenant';
    const d = new Date(t * 1000),
      today = d.toDateString() === new Date(now * 1000).toDateString();
    return 'dès ' + (today ? '' : 'demain ') + d.getHours() + ' h';
  }
  function scan(data, p) {
    const H = data?.hourly;
    if (!H?.time) return [];
    const now = Date.now() / 1000,
      hits = new Map(),
      hit = (type, t, v, low) => {
        const x = hits.get(type);
        if (!x) hits.set(type, { t, v });
        else if (low ? v < x.v : v > x.v) x.v = v;
      };
    for (let i = 0; i < H.time.length; i++) {
      const t = H.time[i];
      if (!Number.isFinite(t) || t + 3600 <= now || t > now + 86400) continue;
      const n = k => H[k]?.[i],
        temp = n('temperature_2m');
      if (Number.isFinite(n('wind_gusts_10m')) && n('wind_gusts_10m') >= p.wind) hit('wind', t, n('wind_gusts_10m'));
      if (Number.isFinite(n('precipitation_probability')) && n('precipitation_probability') >= p.rain)
        hit('rain', t, n('precipitation_probability'));
      if (Number.isFinite(temp) && temp <= p.cold) hit('cold', t, temp, true);
      if (Number.isFinite(temp) && temp >= p.heat) hit('heat', t, temp);
      if (n('weather_code') >= 95) hit('storm', t, 0);
    }
    const label = { wind: 'Rafales', rain: 'Pluie', cold: 'Froid', heat: 'Chaleur', storm: 'Orages' },
      unit = { wind: ' km/h', rain: ' %', cold: ' °C', heat: ' °C' };
    return [...hits].map(
      ([k, x]) => label[k] + (k in unit ? ' ' + Math.round(x.v) + unit[k] : '') + ' ' + when(x.t, now)
    );
  }
  $('alertCheck').onclick = async () => {
    const places = targets(),
      box = $('alertResults');
    box.replaceChildren();
    if (!places.length) {
      $('travelStatus').textContent = 'Ajoute des favoris ou sélectionne un lieu.';
      return;
    }
    $('alertCheck').disabled = true;
    let errors = 0,
      found = 0;
    try {
      for (let i = 0; i < places.length; i += 20) {
        const a = places.slice(i, i + 20),
          q = new URLSearchParams({
            latitude: a.map(x => x.lat).join(','),
            longitude: a.map(x => x.lon).join(','),
            hourly: 'temperature_2m,wind_gusts_10m,precipitation_probability,weather_code',
            forecast_days: '2',
            timezone: 'GMT',
            timeformat: 'unixtime'
          });
        try {
          const r = await fetch(API + '?' + q, { signal: withTimeout(undefined, 20000) });
          if (!r.ok) throw Error();
          const j = await r.json(),
            arr = Array.isArray(j) ? j : [j];
          a.forEach((x, k) => {
            if (!arr[k]?.hourly) {
              errors++;
              return;
            }
            const alerts = scan(arr[k], prefs);
            if (alerts.length) {
              found++;
              box.append(h('p', 'alert-row', x.name + ' · ' + alerts.join(', ')));
            }
          });
        } catch {
          errors += a.length;
        }
      }
      $('travelStatus').textContent = found + ' lieu(x) avec seuil dépassé · ' + errors + ' indisponible(s).';
    } finally {
      $('alertCheck').disabled = false;
    }
  };
  $('travelOpen').onclick = () => {
    if ($('menuDialog').open) $('menuDialog').close();
    init();
    renderAlertState();
    renderWatch();
    renderOffline();
    waterSummary();
    dialog.showModal();
  };
  $('travelClose').onclick = () => dialog.close();
  onBack(40, () => {
    if (dialog.open) {
      dialog.close();
      return true;
    }
    return false;
  });
  loadDB();
})();
