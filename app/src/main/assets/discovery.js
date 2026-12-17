'use strict';
(() => {
  const dlg = $('discoveryDialog'),
    detail = $('activityDialog'),
    panel = $('discoveryPanel'),
    D = DiscoveryData;
  let active = false,
    points = [],
    area = null,
    request = null,
    timer = null,
    lastWeather = 0,
    weatherPending = false,
    loading = false,
    error = '',
    wikiPoints = [],
    tilePoints = [],
    lastArea = null,
    loadedAt = 0,
    lastTileKey = '',
    attachedMap = null;
  let chosen = new Set(D.cats.map(c => c.id)),
    weatherFirst = store.get('charly-discovery-weather-first', true),
    opened = null,
    detailTicket = 0;
  const ttl = 24 * 3600000,
    maxCache = 12;
  let cache = store.get('charly-discovery-v23', []) || [];
  cache = Array.isArray(cache)
    ? cache.filter(x => x && Array.isArray(x.points) && Date.now() - x.at < 7 * ttl).slice(-maxCache)
    : [];
  function saveCache() {
    try {
      store.set('charly-discovery-v23', cache.slice(-maxCache));
    } catch {}
  }
  // 3.5 : repères réutilisés (pinPool) et redessinés seulement si la vue, la sélection ou le conseil météo changent.
  const pinSet = pinPool();
  let pinSig = '',
    tilesDirty = true,
    tileView = '';
  function clearPins() {
    pinSet.clear();
    pinSig = '';
  }
  function weather(c) {
    const rec = c && cached.get(key(c));
    return rec && Date.now() - rec.at < KEEP ? at(rec.data, day, hour) : null;
  }
  function filtered() {
    return points
      .filter(p => chosen.has(p.cat) && area && D.distance(area, p) <= area.radius / 1000)
      .map(p => ({ ...p, km: D.distance(area, p), advice: D.advice(p, weather(area)) }))
      .sort(
        (a, b) => (weatherFirst ? b.advice.rank - a.advice.rank : 0) || a.km - b.km || a.name.localeCompare(b.name)
      );
  }
  function summary(items = filtered()) {
    const n = items.length;
    const s = n
      ? n + ' activité' + (n === 1 ? '' : 's') + ' à proximité' + (loading ? ' · recherche…' : '')
      : loading
        ? 'Recherche des activités…'
        : error || 'Aucun lieu identifié à proximité';
    $('discoverySummary').textContent = s;
    $('discoveryZoom').hidden = !map || map.getZoom() >= 12;
    $('discoveryRetry').hidden = loading;
    $('discoveryTime').textContent = '🕒 ' + dayLong(day) + ' · ' + pad(hour) + ':00 ⌄';
    $('discoveryListStatus').textContent =
      s +
      (area ? ' · rayon ' + area.radius / 1000 + ' km' : '') +
      (error ? ' · ' + error : '') +
      (weather(area) ? ' · météo indicative au centre de la carte' : '');
    $('count').textContent = '© OpenStreetMap · Wikipédia';
  }
  function renderList(items = filtered()) {
    const list = $('discoveryList');
    list.replaceChildren();
    for (const p of items.slice(0, 200)) {
      const c = D.cats.find(x => x.id === p.cat),
        b = btn('discovery-row', null, () => openDetail(p));
      const title = h('strong', null, c.icon + ' ' + p.name),
        sub = h('small', null, c.name + ' · ' + p.km.toFixed(1) + ' km · ' + p.advice.label);
      b.append(title, sub);
      list.append(b);
    }
    summary(items);
  }
  function preview(items = filtered()) {
    const el = $('discoveryPreview');
    el.replaceChildren();
    if (!items.length) {
      el.append(
        h(
          'small',
          'muted',
          loading
            ? 'Recherche dans cette zone…'
            : error || 'Aucun lieu dans cette sélection. Déplace la carte ou change de catégorie.'
        )
      );
      return;
    }
    for (const p of items.slice(0, 3)) {
      const c = D.cats.find(x => x.id === p.cat),
        b = btn('activity-preview', null, () => openDetail(p));
      b.append(
        h('span', 'preview-icon', c.icon),
        h('strong', null, p.name),
        h('small', null, p.km.toFixed(1) + ' km · ' + p.advice.label)
      );
      el.append(b);
    }
  }
  function drawPins() {
    if (!active || !map) {
      clearPins();
      return;
    }
    const items = filtered(),
      c0 = map.getCenter();
    if (dlg.open) renderList(items);
    else summary(items);
    const sig =
      map.getZoom().toFixed(2) +
      '|' +
      c0.lng.toFixed(5) +
      ',' +
      c0.lat.toFixed(5) +
      '|' +
      loading +
      '|' +
      error +
      '|' +
      items.map(p => p.id + ':' + p.advice.label).join(',');
    if (sig === pinSig) return;
    pinSig = sig;
    // Groupes formés dans un ordre stable (distance) : le classement météo change avec l'heure et ne doit pas recréer les repères.
    const stable = [...items].sort((a, b) => a.km - b.km || String(a.id).localeCompare(String(b.id)));
    pinSet.sync(
      screenGroups(stable, 40, 90).map(g => {
        const p = g.points[0],
          c = D.cats.find(x => x.id === p.cat),
          multiple = g.points.length > 1;
        return {
          key: multiple ? 'g:' + g.points.map(x => x.id).join(',') : 'p:' + p.id + ':' + p.cat,
          lon: p.lon,
          lat: p.lat,
          data: multiple ? g : p,
          onClick: multiple ? x => openMarkerGroup(x, showList) : openDetail,
          create: () => {
            const b = btn(
              multiple ? 'discovery-pin group-pin' : 'discovery-pin',
              multiple ? String(g.points.length) : c.icon,
              null,
              multiple ? g.points.length + ' activités · zoomer ou afficher la liste' : p.name + ' · ' + c.name
            );
            b.style.setProperty('--pin', multiple ? '#105282' : c.color);
            b.title = multiple ? g.points.length + ' activités' : p.name;
            return b;
          }
        };
      })
    );
    preview(items);
  }
  function areaFor() {
    if (!map) return null;
    const c = map.getCenter(),
      b = map.getBounds(),
      lat = +c.lat.toFixed(3),
      lon = +(((((c.lng + 180) % 360) + 360) % 360) - 180).toFixed(3),
      radius =
        Math.round(
          Math.min(10000, Math.max(3000, D.distance({ lat, lon }, { lat: b.getNorth(), lon: b.getEast() }) * 1000)) /
            1000
        ) * 1000;
    return { lat, lon, radius };
  }
  function near(a, b) {
    return a && b && D.distance(a, b) < Math.min(a.radius, b.radius) / 3000 && a.radius >= b.radius;
  }
  async function localWeather() {
    if (!area || weatherPending || navigator.onLine === false || Date.now() - lastWeather < 30000 || !stale(area))
      return;
    weatherPending = true;
    lastWeather = Date.now();
    const loc = area;
    try {
      await fetchMany([loc]);
      if (active) drawPins();
    } catch {
    } finally {
      weatherPending = false;
    }
  }
  function tileFallback() {
    if (!map || !map.getStyle()) return [];
    const sources = Object.entries(map.getStyle().sources || {}).filter(([id, s]) => s.type === 'vector');
    const features = [];
    for (const [id] of sources)
      for (const layer of ['poi', 'mountain_peak'])
        try {
          features.push(
            ...map
              .querySourceFeatures(id, { sourceLayer: layer })
              .map(f =>
                layer === 'mountain_peak'
                  ? { geometry: f.geometry, properties: { ...f.properties, subclass: 'peak' } }
                  : f
              )
          );
        } catch {}
    return D.tileParse(features);
  }
  function combine() {
    points = D.merge(wikiPoints, tilePoints);
    drawPins();
  }
  // 3.5 : les tuiles ne sont relues que si la zone a changé ou si de nouvelles tuiles sont arrivées (et non à chaque « idle »).
  function readTiles() {
    if (!active || !map || !area) return;
    const view = area.lat + ',' + area.lon + ',' + area.radius;
    if (!tilesDirty && view === tileView) return;
    tilesDirty = false;
    tileView = view;
    const next = tileFallback(),
      key = next
        .map(p => p.id)
        .sort()
        .join('|');
    if (key !== lastTileKey) {
      lastTileKey = key;
      tilePoints = next;
      combine();
    }
  }
  function attach() {
    if (attachedMap === map || !map) return;
    attachedMap = map;
    map.on('idle', readTiles);
    map.on('sourcedata', () => {
      tilesDirty = true;
    });
  }
  function refresh(force = false) {
    if (!active || !map) return;
    attach();
    const a = areaFor();
    if (!a) return;
    area = a;
    localWeather();
    readTiles();
    if (!force && near(lastArea, a) && Date.now() - loadedAt < ttl) {
      combine();
      return;
    }
    if (request && near(request.area, a)) {
      combine();
      return;
    }
    if (request) {
      request.abort();
      request = null;
    }
    clearTimeout(timer);
    const hit = cache.find(x => near(x.area, a));
    wikiPoints = hit ? hit.points : [];
    error = '';
    loading = navigator.onLine !== false;
    if (hit && !force && Date.now() - hit.at < ttl) {
      lastArea = hit.area;
      loadedAt = hit.at;
      loading = false;
      combine();
      return;
    }
    if (navigator.onLine === false) {
      loading = false;
      error = 'Hors connexion · résultats enregistrés uniquement';
      combine();
      return;
    }
    combine();
    timer = setTimeout(() => load(a), 400);
  }
  async function fetchWiki(a, lang, signal) {
    const q = new URLSearchParams({
      action: 'query',
      list: 'geosearch',
      gscoord: a.lat + '|' + a.lon,
      gsradius: String(a.radius),
      gslimit: '100',
      format: 'json',
      origin: '*'
    });
    const response = await fetch('https://' + lang + '.wikipedia.org/w/api.php?' + q, { signal });
    if (!response.ok) throw Error('HTTP ' + response.status);
    return D.wikiParse(await response.json(), lang);
  }
  async function load(a) {
    if (!active || !near(a, area)) return;
    const controller = new AbortController();
    controller.area = a;
    request = controller;
    loading = true;
    summary();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      let results = await fetchWiki(a, 'fr', controller.signal);
      if (results.length < 3) {
        try {
          results = D.merge(results, await fetchWiki(a, 'en', controller.signal));
        } catch {}
      }
      if (request !== controller || !active) return;
      wikiPoints = results;
      lastArea = a;
      loadedAt = Date.now();
      cache = cache.filter(x => !near(x.area, a));
      cache.push({ area: a, points: results, at: loadedAt });
      cache = cache.slice(-maxCache);
      saveCache();
      error = results.length ? '' : 'Pas de lieu touristique identifié dans Wikipédia';
    } catch (e) {
      if (request === controller && active) {
        error = 'Wikipédia indisponible · carte uniquement';
        lastArea = a;
        loadedAt = Date.now() - ttl + 60000;
      }
    } finally {
      clearTimeout(timeout);
      if (request === controller) {
        request = null;
        loading = false;
        readTiles();
        combine();
      }
    }
  }
  function showList() {
    if (!dlg.open) dlg.showModal();
    renderList();
  }
  $('discoveryRetry').onclick = () => refresh(true);
  $('discoveryZoom').onclick = () => map?.easeTo({ zoom: Math.max(12, map.getZoom() + 2) });
  $('discoveryTime').onclick = () => {
    const open = document.body.classList.toggle('activity-time-open');
    $('discoveryTime').setAttribute('aria-expanded', String(open));
    if (open) setSheetMode('detail');
  };
  $('discoveryListOpen').onclick = showList;
  $('discoveryClose').onclick = () => dlg.close();
  const all = btn('discovery-category', 'Tout', () => pick(null));
  $('discoveryCategories').append(all);
  const chips = new Map();
  let category = null;
  function pick(id) {
    category = id;
    chosen = new Set(id ? [id] : D.cats.map(c => c.id));
    all.setAttribute('aria-pressed', String(!id));
    for (const [k, b] of chips) b.setAttribute('aria-pressed', String(k === id));
    drawPins();
  }
  for (const c of D.cats) {
    const b = btn('discovery-category', c.icon + ' ' + c.name, () => pick(category === c.id ? null : c.id));
    chips.set(c.id, b);
    $('discoveryCategories').append(b);
  }
  pick(null);
  $('discoveryWeatherFirst').checked = weatherFirst;
  $('discoveryWeatherFirst').onchange = () => {
    weatherFirst = $('discoveryWeatherFirst').checked;
    store.set('charly-discovery-weather-first', weatherFirst);
    drawPins();
  };
  const closeDetail = () => {
    detail.close();
    opened = null;
    detailTicket++;
  };
  $('activityClose').onclick = closeDetail;
  detail.addEventListener('cancel', e => {
    e.preventDefault();
    closeDetail();
  });
  function weatherDetail(p) {
    const box = $('activityWeather');
    if (!box) return;
    const w = weather(p),
      a = D.advice(p, w);
    box.textContent = w
      ? dayLong(day) +
        ' · ' +
        pad(hour) +
        ':00 · ' +
        Math.round(w.t) +
        '° · ' +
        (Number.isFinite(w.rainP) ? Math.round(w.rainP) + ' % pluie' : 'pluie non renseignée') +
        ' · ' +
        a.label
      : 'Prévision du lieu indisponible';
  }
  function openDetail(p) {
    if (dlg.open) dlg.close();
    if (map && !map.getBounds().contains([p.lon, p.lat]))
      map.easeTo({ center: [p.lon, p.lat], zoom: Math.max(12, map.getZoom()) });
    opened = p;
    const ticket = ++detailTicket,
      c = D.cats.find(x => x.id === p.cat);
    $('activityName').textContent = p.name;
    $('activityType').textContent = c.icon + ' ' + c.name;
    const box = $('activityDetails'),
      actions = $('activityActions');
    box.replaceChildren();
    actions.replaceChildren();
    const wx = h('p', 'activity-weather', 'Recherche météo…');
    wx.id = 'activityWeather';
    box.append(wx, h('p', 'muted', 'Prévisions indicatives, pas une garantie de sécurité ni d’ouverture.'));
    if (p.area)
      box.append(
        h(
          'p',
          'muted',
          p.route
            ? 'Repère approximatif au centre de l’itinéraire, pas le départ du parcours. Consulte la carte OSM avant de partir.'
            : 'Repère approximatif au centre de la zone cartographiée.'
        )
      );
    for (const [k, label] of [
      ['opening_hours', 'Horaires OSM'],
      ['fee', 'Tarif indiqué'],
      ['access', 'Accès'],
      ['wheelchair', 'Fauteuil roulant'],
      ['distance', 'Longueur indiquée'],
      ['surface', 'Surface'],
      ['description', 'Description']
    ])
      if (p.tags[k])
        box.append(
          h(
            'p',
            null,
            label + ' : ' + (k === 'fee' ? { yes: 'Payant', no: 'Gratuit' }[p.tags[k]] || p.tags[k] : p.tags[k])
          )
        );
    if (!p.tags.fee) box.append(h('p', 'muted', 'Tarif non renseigné'));
    const link = h(
      'a',
      null,
      p.wiki ? 'Lire la fiche Wikipédia' : p.tile ? 'Voir sur OpenStreetMap' : 'Voir la fiche OpenStreetMap'
    );
    link.href =
      p.wiki ||
      (p.tile
        ? 'https://www.openstreetmap.org/?mlat=' + p.lat + '&mlon=' + p.lon + '#map=17/' + p.lat + '/' + p.lon
        : 'https://www.openstreetmap.org/' + p.id);
    link.target = '_blank';
    link.rel = 'noopener';
    box.append(link);
    const website = p.tags.website || p.tags['contact:website'];
    if (website) {
      try {
        const u = new URL(website);
        if (['https:', 'http:'].includes(u.protocol)) {
          const a = h('a', 'activity-site', 'Site du lieu');
          a.href = u.href;
          a.target = '_blank';
          a.rel = 'noopener';
          box.append(a);
        }
      } catch {}
    }
    actions.append(
      btn('primary', '＋ Ajouter à mes spots', () => {
        closeDetail();
        Charly.addSpotAt(
          p.lat,
          p.lon,
          p.name,
          c.name,
          'Source : ' +
            link.href +
            (p.area ? ' · repère approximatif' : '') +
            (p.wiki ? ' · Wikipédia' : ' · © contributeurs OpenStreetMap (ODbL)')
        );
      }),
      btn('', '📋 Copier GPS', () => copyCoordsWithStatus(p.lat, p.lon)),
      btn('', '↗ Naviguer', () => navigateTo(p)),
      btn('', '🌤️ Fiche météo', () => {
        closeDetail();
        $('weatherMode').click();
        selectPlace({ ...p, kind: 'city', sub: c.name });
      })
    );
    if (!detail.open) detail.showModal();
    weatherDetail(p);
    if (stale(p) && navigator.onLine !== false)
      fetchMany([p])
        .then(() => {
          if (ticket === detailTicket) weatherDetail(p);
        })
        .catch(() => {
          if (ticket === detailTicket) weatherDetail(p);
        });
  }
  const search = () =>
    points.map(p => ({
      name: p.name,
      sub: D.cats.find(c => c.id === p.cat)?.name || 'Activité',
      icon: '🧭',
      open: () => {
        Charly.chooseLayer?.('discovery');
        openDetail(p);
      }
    }));
  onBack(20, () => {
    if (detail.open) {
      closeDetail();
      return true;
    }
    if (dlg.open) {
      dlg.close();
      return true;
    }
    return false;
  });
  const drawUniverse = () => {
    if (active) {
      drawPins();
      if (opened && detail.open) weatherDetail(opened);
    }
  };
  const focus = p => {
    if (selected) closePlace();
    setSheetMode('compact');
    if (map) map.easeTo({ center: [p.lon, p.lat], zoom: Math.max(12, map.getZoom()) });
  };
  const setMode = mode => {
    const was = active;
    active = mode === 'discovery';
    panel.hidden = !active;
    $('activityToolbar').hidden = !active;
    if (!active) {
      request?.abort();
      request = null;
      clearTimeout(timer);
      loading = false;
      clearPins();
    } else {
      if (!was) {
        if (selected) closePlace();
        setSheetMode('compact');
        lastArea = null;
        error = '';
      }
      refresh();
    }
  };
  registerUniverse('discovery', { refresh: () => refresh(), draw: drawUniverse, focus, setMode, search });
  setMode(Charly.layerMode);
  window.addEventListener('online', () => {
    if (active) {
      error = '';
      lastArea = null;
      refresh(true);
    }
  });
})();
