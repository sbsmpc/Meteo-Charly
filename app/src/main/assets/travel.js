'use strict';
(() => {
  /* #165 : alertes en pause, le temps de régler la question des appels à Open-Meteo (usage gratuit ou abonnement).
     La tuile de Plus reste visible, grisée (texte alerts.soon) ; aucune vérification ne tourne en arrière-plan.
     Pour rouvrir : PAUSED = false. Les tests (et le développement) ouvrent l'écran avec « charly-alerts-preview ». */
  const PAUSED = store.get('charly-alerts-preview', false) !== true;
  Charly.alertsPaused = PAUSED;
  $('spotTravel').hidden = PAUSED; // raccourci du menu ⋯ de Mes spots
  const dialog = $('travelDialog'),
    defaults = { enabled: false, here: true, fav: true, watched: true, wind: 65, rain: 80, cold: 0, heat: 35 };
  let prefs = { ...defaults, ...store.get('charly-alerts', {}) },
    running = false,
    controller = null,
    timer = null;
  // #159 : seuils réglés au curseur (bornes d'avant), enregistrés à chaque changement, sans bouton « Enregistrer ».
  const LIMITS = {
    wind: { min: 20, max: 150, step: 5, unit: 'km/h', ic: '💨' },
    rain: { min: 10, max: 100, step: 5, unit: '%', ic: '🌧️' },
    cold: { min: -20, max: 10, step: 1, unit: '°C', ic: '🥶' },
    heat: { min: 20, max: 50, step: 1, unit: '°C', ic: '🥵' }
  };
  const valid = (v, min, max, d) => (Number.isFinite(v) && v >= min && v <= max ? v : d);
  for (const [k, L] of Object.entries(LIMITS)) prefs[k] = valid(+prefs[k], L.min, L.max, defaults[k]);
  function save(request = false) {
    store.set('charly-alerts', prefs);
    syncNative(request);
    memo = null; // seuils ou lieux changés : la vérification des 24 h est à refaire
    renderAlerts();
    summary();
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
      name: spot ? spot.name : p.kind === 'goal' ? tr('alert.goal') : tr('alert.lastPosition'),
      lat: Math.round(p.lat * 100) / 100,
      lon: Math.round(p.lon * 100) / 100,
      at: p.t,
      until: Math.round((p.t + HERE_KEEP) / 1000),
      here: true
    };
  }
  function targets() {
    const watched = store.get('charly-watched-spots', []);
    const a = SPOTS.filter(
      x => (prefs.fav !== false && x.favorite) || (prefs.watched !== false && watched.includes(x.id))
    );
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
      ? tr('alert.watchNone')
      : tr('alert.watch', { n: a.length - (here ? 1 : 0) }) +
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
      box.textContent = tr('alert.blocked');
      return;
    }
    if (!prefs.enabled) {
      box.textContent = tr('alert.allowed');
      return;
    }
    box.textContent =
      (s.lastCheck ? tr('alert.lastCheck', { when: ago(s.lastCheck * 1000) }) : tr('alert.noCheck')) +
      ' · ' +
      (s.lastSent
        ? tr('alert.lastSent', { when: ago(s.lastSent * 1000) }) + (s.lastText ? ' (' + s.lastText + ')' : '')
        : tr('alert.noneSent')) +
      '.';
  }
  $('alertTest').onclick = () => {
    const ok = window.CharlyBridge?.testAlert?.();
    $('travelStatus').textContent = ok ? tr('alert.testSent') : tr('alert.allowPlease');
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
        name: String(p.name || tr('alert.watchedPlace')).slice(0, 80),
        lat,
        lon,
        kind: 'search',
        sub: tr('alert.weatherAlert')
      });
    return true;
  }
  Charly.openAlertPlace = openAlertPlace;
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) openAlertPlace();
  });
  openAlertPlace();
  function syncNative(request = false) {
    if (PAUSED) {
      // Coupe aussi la tâche Android de ceux qui avaient activé les alertes avant la pause.
      try {
        window.CharlyBridge?.configureAlerts(JSON.stringify({ ...prefs, enabled: false, places: [] }), false);
      } catch {}
      return;
    }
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
    memo = null;
    return next.includes(id);
  };
  syncNative(false);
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
    if (PAUSED) {
      $('travelOpen').querySelector('small').textContent = tr('alerts.soon');
      $('travelOpen').classList.add('tile-soon');
      $('travelOpen').setAttribute('aria-disabled', 'true');
      return;
    }
    $('travelOpen').querySelector('small').textContent =
      (prefs.enabled ? tr('alert.on') : tr('alert.off')) + ' · ' + tr('offline.spots', { n: offline });
  }
  document.addEventListener('charly:menu', summary);
  // #159 : favoris ou tous, en deux boutons ; le choix est retenu.
  let scope = store.get('charly-offline-scope', 'favorite') === 'all' ? 'all' : 'favorite';
  function renderScope() {
    $('offlineScopeFav').textContent = tr('alerts.fav', { n: SPOTS.filter(x => x.favorite).length });
    $('offlineScopeAll').textContent = tr('alerts.offline.all', { n: SPOTS.length });
    $('offlineScopeFav').setAttribute('aria-pressed', String(scope === 'favorite'));
    $('offlineScopeAll').setAttribute('aria-pressed', String(scope === 'all'));
  }
  for (const id of ['offlineScopeFav', 'offlineScopeAll'])
    $(id).onclick = () => {
      scope = $(id).dataset.scope;
      store.set('charly-offline-scope', scope);
      renderScope();
    };
  function renderOffline() {
    summary();
    renderScope();
    const list = $('offlineList');
    list.replaceChildren();
    const a = SPOTS.filter(x => {
      const r = cached.get(key(x));
      return r && Date.now() - r.at < KEEP;
    });
    const last = Math.max(0, ...a.map(x => cached.get(key(x)).at));
    $('offlineStatus').textContent =
      tr('offline.count', { n: a.length, total: SPOTS.length }) +
      (last ? ' · ' + tr('alerts.offline.last', { when: ago(last) }) : '');
    $('offlineBox').hidden = !a.length;
    for (const d of a.sort((a, b) => a.name.localeCompare(b.name, 'fr'))) {
      const rec = cached.get(key(d));
      const b = btn('spot-main', null, () => {
        dialog.close();
        $('menuDialog').close(); // #160 : on part sur la carte, Plus (resté dessous) se ferme aussi
        selectSpot(SPOTS.findIndex(x => x.id === d.id));
      });
      b.append(
        h('strong', null, (d.favorite ? '★ ' : '') + d.name),
        h('small', null, tr('offline.savedOn', { date: new Date(rec.at).toLocaleString(CharlyI18n.locale) }))
      );
      const row = h('div', 'spot-row');
      row.append(b);
      list.append(row);
    }
  }
  $('offlineGet').onclick = async () => {
    if (running) return;
    const list = scope === 'all' ? SPOTS.slice() : SPOTS.filter(x => x.favorite);
    if (!list.length) {
      $('offlineStatus').textContent = tr('offline.emptySelection');
      return;
    }
    if (!db) {
      $('offlineStatus').textContent = tr('offline.noStorage');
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
        $('offlineStatus').textContent = tr('offline.progress', { done, failed, total: list.length });
      }
      // #91 : puis l'eau autour de ces spots (cases de la grille, celles de moins de 7 jours sont sautées).
      if (!controller.signal.aborted && W.available() && navigator.onLine !== false) {
        const w = await getWater(W.cells(list), controller.signal, (i, n) =>
          waterSummary(tr('offline.water.spotsZone', { i, n }))
        );
        water =
          (w.ok ? tr('offline.water.zones', { n: w.ok }) : '') +
          (w.ko ? (w.ok ? ', ' : '') + tr('offline.water.unreachable', { n: w.ko }) : '') +
          (w.capped ? ' ' + tr('offline.water.capped', { n: MAX_CELLS }) : '');
      }
    } finally {
      running = false;
      controller = null;
      $('offlineGet').disabled = false;
      $('offlineStop').hidden = true;
      renderOffline();
      $('offlineStatus').textContent += ' · ' + tr('offline.done', { done, failed });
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
        tr('offline.aires') +
        (A?.generated
          ? ' ' + tr('offline.airesDate', { date: new Date(A.generated).toLocaleDateString(CharlyI18n.locale) })
          : '') +
        '. ';
    $('waterOfflineStatus').textContent =
      (extra ? extra + ' ' : '') +
      aires +
      (!W.available()
        ? tr('offline.water.noStorage')
        : s.zones
          ? tr('offline.water.points', { n: s.points }) +
            ' ' +
            tr('offline.water.inZones', { n: s.zones }) +
            ' · ' +
            tr('offline.water.oldest', { when: ago(s.oldest) }) +
            '.'
          : tr('offline.water.none'));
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
    if (navigator.onLine === false) return waterSummary(tr('offline.noNetwork'));
    const v = userMarker?.getLngLat() || map?.getCenter();
    if (!v) return waterSummary(tr('move.noOriginHelp'));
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
      const r = await getWater(boxes, controller.signal, (i, n) => waterSummary(tr('offline.water.zone', { i, n })));
      running = false;
      waterSummary(
        controller.signal.aborted
          ? tr('offline.stopped')
          : r.ko
            ? tr('offline.water.partial', { n: r.ko })
            : r.ok
              ? tr('offline.water.saved')
              : tr('offline.water.upToDate')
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
    waterSummary(tr('offline.water.cleared'));
  };
  Charly.offlineWater = { getWater, MAX_CELLS };
  // 4.7 (#99) : même détail que la notification Android : quoi, combien (pic sur 24 h), à partir de quand.
  function when(t, now) {
    if (t <= now + 1800) return tr('alert.now');
    const d = new Date(t * 1000),
      today = d.toDateString() === new Date(now * 1000).toDateString();
    return tr(today ? 'alert.from' : 'alert.fromTomorrow', { h: CharlyI18n.clock(d.getHours()) });
  }
  // #159 : chaque dépassement garde son type, sa valeur (pic sur 24 h) et son heure, pour l'écran comme pour le texte.
  function scan(data, p) {
    const H = data?.hourly;
    if (!H?.time) return [];
    const now = Date.now() / 1000,
      hits = new Map(),
      hit = (type, t, v, low) => {
        const x = hits.get(type);
        if (!x) hits.set(type, { type, t, v });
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
    return [...hits.values()].sort((a, b) => a.t - b.t);
  }
  const LABEL = () => ({
      wind: tr('alert.gusts'),
      rain: tr('wx.rain'),
      cold: tr('alert.cold'),
      heat: tr('alert.heat'),
      storm: tr('wx.storms')
    }),
    ICON = { wind: '💨', rain: '🌧️', cold: '🥶', heat: '🥵', storm: '⚡' },
    UNIT = { wind: ' km/h', rain: ' %', cold: ' °C', heat: ' °C' };
  function alertText(x, now = Date.now() / 1000) {
    return LABEL()[x.type] + (x.type in UNIT ? ' ' + Math.round(x.v) + UNIT[x.type] : '') + ' ' + when(x.t, now);
  }
  /* ---------- #159 : les 24 h d'abord ---------- */
  let memo = null, // { at, rows: [{ place, alerts }], quiet, errors, places }
    checking = false;
  const MEMO_KEEP = 30 * 6e4;
  async function checkNow() {
    const places = targets();
    if (!places.length) {
      memo = { at: Date.now(), rows: [], quiet: 0, errors: 0, places: 0 };
      return renderNext();
    }
    checking = true;
    $('alertCheck').disabled = true;
    renderNext();
    const rows = [];
    let errors = 0,
      quiet = 0;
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
            if (!arr[k]?.hourly) return errors++;
            const alerts = scan(arr[k], prefs);
            if (alerts.length) rows.push({ place: x, alerts });
            else quiet++;
          });
        } catch {
          errors += a.length;
        }
      }
      rows.sort((a, b) => a.alerts[0].t - b.alerts[0].t);
      memo = { at: Date.now(), rows, quiet, errors, places: places.length };
    } finally {
      checking = false;
      $('alertCheck').disabled = false;
      renderNext();
    }
  }
  function renderNext() {
    const places = targets(),
      box = $('alertResults');
    $('alertNextTitle').textContent = tr('alerts.next', { n: places.length });
    box.replaceChildren();
    if (checking && !memo) {
      box.append(h('p', 'alerts-note', tr('alerts.checking')));
    } else if (!places.length) {
      box.append(h('p', 'alerts-note', tr('alert.noPlace')));
    } else if (memo) {
      const now = Date.now() / 1000;
      for (const { place, alerts } of memo.rows) {
        const severe = alerts.some(x => x.type === 'wind' || x.type === 'storm'),
          row = btn('alerts-row' + (severe ? ' severe' : ''), null, () => openPlace(place)),
          text = h('span', 'alerts-row-text');
        text.append(h('strong', null, place.name), h('small', null, alerts.map(x => alertText(x, now)).join(' · ')));
        row.append(h('span', 'alerts-ic', ICON[alerts[0].type]), text);
        box.append(row);
      }
      if (memo.quiet)
        box.append(
          h(
            'p',
            'alerts-ok',
            memo.rows.length ? tr('alerts.quietOthers', { n: memo.quiet }) : tr('alerts.allClear', { n: memo.quiet })
          )
        );
      if (memo.errors)
        box.append(
          memo.errors === memo.places
            ? h('p', 'alerts-warn', tr('alerts.unreachable'))
            : h('p', 'alerts-note', tr('alert.unavailable', { n: memo.errors }) + '.')
        );
    }
    $('alertChecked').textContent = checking
      ? tr('alerts.checking')
      : memo
        ? tr('alerts.checked', { when: ago(memo.at) })
        : '';
  }
  function openPlace(p) {
    const i = p.id != null ? SPOTS.findIndex(x => x.id === p.id) : -1;
    dialog.close();
    $('menuDialog').close();
    if (i >= 0) selectSpot(i);
    else selectPlace({ name: p.name, lat: p.lat, lon: p.lon, kind: 'search', sub: tr('alert.watchedPlace') });
  }
  $('alertCheck').onclick = () => {
    if (!checking) checkNow();
  };
  // Pastilles des seuils ; un toucher ouvre le curseur (les orages, eux, sont toujours signalés).
  function pillText(k) {
    if (k === 'storm') return '⚡';
    const L = LIMITS[k];
    return L.ic + ' ' + prefs[k] + (L.unit === '°C' ? '°' : L.unit === '%' ? '\u202f%' : '');
  }
  function renderPills() {
    for (const b of document.querySelectorAll('.alerts-pill')) {
      b.replaceChildren(h('b', null, pillText(b.dataset.k)), h('small', null, tr('alerts.pill.' + b.dataset.k)));
      b.setAttribute(
        'aria-label',
        b.dataset.k === 'storm'
          ? tr('alerts.storm')
          : LABEL()[b.dataset.k] + ' ' + prefs[b.dataset.k] + ' ' + LIMITS[b.dataset.k].unit
      );
    }
  }
  let sheetKey = null;
  function openSheet(k) {
    if (k === 'storm') {
      $('travelStatus').textContent = tr('alerts.storm');
      return;
    }
    const L = LIMITS[k],
      r = $('alertSheetRange');
    sheetKey = k;
    r.min = L.min;
    r.max = L.max;
    r.step = L.step;
    r.value = prefs[k];
    $('alertSheetIcon').textContent = L.ic;
    $('alertSheetTitle').textContent = LABEL()[k];
    $('alertSheetHint').textContent = tr('alerts.hint.' + k);
    sheetValue();
    $('alertSheet').hidden = false;
    r.focus();
  }
  function sheetValue() {
    $('alertSheetValue').textContent = $('alertSheetRange').value + ' ' + LIMITS[sheetKey].unit;
  }
  function closeSheet() {
    if ($('alertSheet').hidden) return false;
    $('alertSheet').hidden = true;
    const k = sheetKey,
      v = +$('alertSheetRange').value;
    sheetKey = null;
    if (prefs[k] !== v) {
      prefs[k] = valid(v, LIMITS[k].min, LIMITS[k].max, prefs[k]);
      save();
    }
    dialog.querySelector(`.alerts-pill[data-k="${k}"]`)?.focus();
    return true;
  }
  $('alertSheetRange').oninput = sheetValue;
  $('alertSheetOk').onclick = closeSheet;
  $('alertSheet').onclick = e => {
    if (e.target === $('alertSheet')) closeSheet();
  };
  for (const b of document.querySelectorAll('.alerts-pill')) b.onclick = () => openSheet(b.dataset.k);
  // Puces des lieux surveillés.
  function renderChips() {
    const watched = store.get('charly-watched-spots', []);
    $('alertFav').textContent = tr('alerts.fav', { n: SPOTS.filter(x => x.favorite).length });
    $('alertWatched').textContent = tr('alerts.watched', { n: SPOTS.filter(x => watched.includes(x.id)).length });
    for (const [id, k] of [
      ['alertFav', 'fav'],
      ['alertHere', 'here'],
      ['alertWatched', 'watched']
    ])
      $(id).setAttribute('aria-pressed', String(prefs[k] !== false));
  }
  for (const [id, k] of [
    ['alertFav', 'fav'],
    ['alertHere', 'here'],
    ['alertWatched', 'watched']
  ])
    $(id).onclick = () => {
      prefs[k] = prefs[k] === false;
      save();
    };
  $('alertEnabled').onchange = () => {
    prefs.enabled = $('alertEnabled').checked;
    save(prefs.enabled);
    $('travelStatus').textContent = (prefs.enabled ? tr('alert.on') : tr('alert.off')) + '.';
  };
  function renderAlerts() {
    $('alertEnabled').checked = !!prefs.enabled;
    renderPills();
    renderChips();
    renderWatch();
    renderAlertState();
    renderNext();
  }
  // Onglets : Alertes · Hors connexion.
  function setTab(t) {
    const off = t === 'offline';
    $('alertsTabAlerts').setAttribute('aria-selected', String(!off));
    $('alertsTabOffline').setAttribute('aria-selected', String(off));
    $('alertsPaneAlerts').hidden = off;
    $('alertsPaneOffline').hidden = $('alertsOfflineFoot').hidden = !off;
  }
  $('alertsTabAlerts').onclick = () => setTab('alerts');
  $('alertsTabOffline').onclick = () => setTab('offline');
  Charly.alertsTab = setTab;
  $('travelOpen').onclick = () => {
    if (PAUSED) return; // #165 : en pause
    // #160 : par-dessus Plus, le refermer y ramène.
    setTab('alerts');
    $('alertSheet').hidden = true;
    $('travelStatus').textContent = '';
    renderAlerts();
    renderOffline();
    waterSummary();
    dialog.showModal();
    // Les 24 h d'abord : vérifiées à l'ouverture, au plus toutes les 30 min, si le réseau est là.
    if (!checking && (!memo || Date.now() - memo.at > MEMO_KEEP) && navigator.onLine !== false && targets().length)
      checkNow();
  };
  $('travelClose').onclick = () => dialog.close();
  onBack(39, () => dialog.open && closeSheet());
  onBack(40, () => {
    if (dialog.open) {
      dialog.close();
      return true;
    }
    return false;
  });
  summary();
  loadDB();
})();
