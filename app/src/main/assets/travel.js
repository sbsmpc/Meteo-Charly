'use strict';
(() => {
  const dialog = $('travelDialog'),
    defaults = { enabled: false, wind: 65, rain: 80, cold: 0, heat: 35 };
  let prefs = { ...defaults, ...store.get('charly-alerts', {}) },
    running = false,
    controller = null,
    timer = null;
  const valid = (v, min, max, d) => (Number.isFinite(v) && v >= min && v <= max ? v : d);
  function safePrefs() {
    return {
      enabled: $('alertEnabled').checked,
      wind: valid(+$('alertWind').value, 20, 150, 65),
      rain: valid(+$('alertRain').value, 10, 100, 80),
      cold: valid(+$('alertCold').value, -20, 10, 0),
      heat: valid(+$('alertHeat').value, 20, 50, 35)
    };
  }
  function init() {
    $('alertEnabled').checked = prefs.enabled;
    for (const [id, k] of [
      ['alertWind', 'wind'],
      ['alertRain', 'rain'],
      ['alertCold', 'cold'],
      ['alertHeat', 'heat']
    ])
      $(id).value = prefs[k];
  }
  function targets() {
    const watched = store.get('charly-watched-spots', []);
    const a = SPOTS.filter(x => x.favorite || watched.includes(x.id));
    if (selected && !a.some(x => key(x) === key(selected))) a.unshift(selected);
    return a;
  }
  function syncNative(request = false) {
    try {
      window.CharlyBridge?.configureAlerts(
        JSON.stringify({ ...prefs, places: targets().map(({ name, lat, lon }) => ({ name, lat, lon })) }),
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
    $('travelStatus').textContent = prefs.enabled
      ? 'Alertes activées (autorise les notifications Android).'
      : 'Alertes désactivées.';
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
        h('small', null, 'Enregistré ' + new Date(rec.at).toLocaleString('fr-FR'))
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
      failed = 0;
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
    } finally {
      running = false;
      controller = null;
      $('offlineGet').disabled = false;
      $('offlineStop').hidden = true;
      renderOffline();
      $('offlineStatus').textContent += ' · ' + done + ' téléchargés, ' + failed + ' échecs.';
    }
  };
  $('offlineStop').onclick = () => controller?.abort();
  function scan(data, p) {
    const H = data?.hourly;
    if (!H?.time) return [];
    const start = Date.now() / 1000,
      out = new Set();
    for (let i = 0; i < H.time.length; i++) {
      const t = H.time[i];
      if (!Number.isFinite(t) || t < start || t > start + 86400) continue;
      const n = k => H[k]?.[i];
      if (Number.isFinite(n('wind_gusts_10m')) && n('wind_gusts_10m') >= p.wind) out.add('Rafales');
      if (Number.isFinite(n('precipitation_probability')) && n('precipitation_probability') >= p.rain)
        out.add('Pluie probable');
      if (Number.isFinite(n('temperature_2m')) && n('temperature_2m') <= p.cold) out.add('Froid');
      if (Number.isFinite(n('temperature_2m')) && n('temperature_2m') >= p.heat) out.add('Chaleur');
      if (n('weather_code') >= 95) out.add('Orages');
    }
    return [...out];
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
    renderOffline();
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
