'use strict';
(() => {
  const D = WaterData,
    panel = $('waterPanel'),
    dlg = $('waterDialog'),
    content = $('waterContent'),
    search = $('waterSearch');
  let active = false,
    filter = 'all',
    points = [],
    cache = store.get('charly-water-cache-v25', []),
    pending = null,
    lastRequest = 0,
    notice = '',
    attached = null,
    lastDraw = '',
    listOpen = false,
    lastZone = '';
  const ttl = 24 * 3600000;
  cache = Array.isArray(cache)
    ? cache.filter(x => Array.isArray(x.points) && Array.isArray(x.box) && Date.now() - x.at < 7 * ttl).slice(-12)
    : [];
  // 3.5 : repères réutilisés (pinPool) ; tuiles relues seulement si la vue change ou si de nouvelles tuiles arrivent.
  const pinSet = pinPool();
  let tilesDirty = true,
    lastView = '';
  const clear = () => {
    pinSet.clear();
    lastDraw = '';
  };
  const category = p => D.cats.find(c => c.id === p.cat);
  const origin = () => {
    const v = userMarker?.getLngLat() || map?.getCenter();
    return v ? { lat: v.lat, lon: v.lng } : null;
  };
  const originLabel = () => (userMarker ? 'à vol d’oiseau depuis ta position' : 'à vol d’oiseau depuis le centre');
  function bounds() {
    if (!map) return null;
    const b = map.getBounds();
    return [
      Math.max(-180, b.getWest()),
      Math.max(-85, b.getSouth()),
      Math.min(180, b.getEast()),
      Math.min(85, b.getNorth())
    ];
  }
  const within = (p, b) => p.lon >= b[0] && p.lon <= b[2] && p.lat >= b[1] && p.lat <= b[3];
  const covers = (a, b) => a[0] <= b[0] && a[1] <= b[1] && a[2] >= b[2] && a[3] >= b[3];
  function available() {
    const o = origin();
    return points
      .filter(p => filter === 'all' || p.cat === filter)
      .map(p => ({ ...p, km: o ? D.distance(o, p) : null }))
      .sort((a, b) => a.km - b.km);
  }
  function subtitle(p) {
    return category(p).label + ' · ' + (p.km == null ? '—' : p.km.toFixed(1) + ' km');
  }
  function row(p) {
    const c = category(p),
      b = btn('discovery-row', null, () => detail(p));
    b.append(h('strong', null, c.icon + ' ' + p.name), h('small', null, subtitle(p)));
    return b;
  }
  function renderList() {
    content.replaceChildren(h('small', 'muted', originLabel()));
    for (const p of available().slice(0, 200)) content.append(row(p));
    if (!available().length) content.append(h('p', null, 'Aucun résultat dans cette sélection.'));
  }
  function render() {
    if (!active || !map) return;
    const items = available();
    const n = items.length;
    const z = map.getZoom();
    $('waterSummary').textContent =
      (n
        ? n + ' point' + (n > 1 ? 's' : '') + ' · ' + originLabel()
        : z < 12
          ? 'Zoome pour chercher les points d’eau.'
          : 'Aucun point affiché · recherche détaillée possible.') + (notice ? ' · ' + notice : '');
    search.textContent = pending
      ? 'Recherche en cours…'
      : z < 12
        ? 'Zoomer pour rechercher'
        : 'Rechercher dans cette zone';
    search.disabled = !!pending;
    $('count').textContent = '© OpenStreetMap · ODbL';
    if (dlg.open && listOpen) renderList();
    const c0 = map.getCenter(),
      signature =
        map.getZoom().toFixed(2) +
        '|' +
        c0.lng.toFixed(5) +
        ',' +
        c0.lat.toFixed(5) +
        '|' +
        items.map(p => p.id + ':' + p.cat).join(',');
    if (signature === lastDraw) return;
    lastDraw = signature;
    const preview = $('waterPreview');
    preview.replaceChildren();
    for (const p of items.slice(0, 2)) preview.append(row(p));
    pinSet.sync(
      screenGroups(items, 36, 150).map(g => {
        const p = g.points[0],
          c = category(p),
          multiple = g.points.length > 1;
        return {
          key: multiple ? 'g:' + g.points.map(x => x.id).join(',') : 'p:' + p.id + ':' + p.cat,
          lon: p.lon,
          lat: p.lat,
          data: multiple ? g : p,
          onClick: multiple ? x => openMarkerGroup(x, () => $('waterListOpen').click()) : detail,
          create: () => {
            const b = btn(
              multiple ? 'water-pin group-pin' : 'water-pin',
              multiple ? String(g.points.length) : c.icon,
              null,
              multiple ? g.points.length + ' points d’eau · zoomer ou afficher la liste' : p.name + ' · ' + c.label
            );
            b.style.setProperty('--pin', multiple ? '#287c9e' : c.color);
            return b;
          }
        };
      })
    );
  }
  function refresh(force) {
    if (!active || !map || !map.getStyle()) return;
    if (attached !== map) {
      attached = map;
      map.on('idle', refresh);
      map.on('sourcedata', () => {
        tilesDirty = true;
      });
    }
    const b = bounds();
    if (!b) return;
    const zone = b.map(v => v.toFixed(2)).join(',');
    if (lastZone && lastZone !== zone && !pending) notice = '';
    lastZone = zone;
    const view = b.map(v => v.toFixed(5)).join(',');
    if (force !== true && !tilesDirty && view === lastView) {
      render();
      return;
    }
    tilesDirty = false;
    lastView = view;
    let features = [];
    for (const [id, s] of Object.entries(map.getStyle().sources || {}))
      if (s.type === 'vector')
        try {
          features.push(...map.querySourceFeatures(id, { sourceLayer: 'poi' }));
        } catch {}
    const hits = cache
      .filter(
        x => Date.now() - x.at < 7 * ttl && x.box[0] < b[2] && x.box[2] > b[0] && x.box[1] < b[3] && x.box[3] > b[1]
      )
      .reverse();
    const detailed = hits.flatMap(x => x.points).filter(p => within(p, b));
    const tiles = D.tiles(features).filter(p => within(p, b) && !hits.some(x => within(p, x.box)));
    points = D.merge(detailed, tiles);
    if (hits.length && hits.every(x => Date.now() - x.at >= ttl) && !notice)
      notice = 'Données enregistrées il y a plus de 24 h';
    render();
  }
  async function load() {
    if (!active || !map || pending) return;
    if (map.getZoom() < 12) {
      map.easeTo({ zoom: 13 });
      notice = 'Zone trop large : rapproche-toi puis relance.';
      render();
      return;
    }
    const b = bounds();
    if (!b || b[2] - b[0] > 0.4 || b[3] - b[1] > 0.4) {
      notice = 'Zone trop large : zoome davantage.';
      render();
      return;
    }
    if (cache.some(x => Date.now() - x.at < ttl && covers(x.box, b))) {
      notice = 'Résultats enregistrés récemment';
      refresh(true);
      return;
    }
    if (navigator.onLine === false) {
      notice = 'Hors connexion · données enregistrées uniquement';
      render();
      return;
    }
    if (Date.now() - lastRequest < 30000) {
      notice = 'Patiente 30 secondes entre deux recherches.';
      render();
      return;
    }
    lastRequest = Date.now();
    const c = new AbortController();
    pending = c;
    notice = '';
    render();
    const t = setTimeout(() => c.abort(), 20000);
    try {
      const url = 'https://postpass.geofabrik.de/api/interpreter?' + new URLSearchParams({ data: D.sql(b) });
      const r = await fetch(url, { signal: c.signal });
      if (!r.ok) throw Error('HTTP ' + r.status);
      const doc = await r.json();
      const result = D.detailed(doc);
      if (pending !== c) return;
      cache = cache.filter(x => !covers(b, x.box));
      cache.push({ box: b, points: result, at: Date.now() });
      cache = cache.slice(-12);
      try {
        store.set('charly-water-cache-v25', cache);
      } catch {}
      notice =
        doc.features.length >= 500
          ? 'Résultats limités · zoome davantage'
          : result.length
            ? 'Recherche détaillée terminée'
            : 'Aucun point public/non privé recensé';
    } catch {
      if (pending === c) notice = 'Service détaillé indisponible · points de carte conservés';
    } finally {
      clearTimeout(t);
      if (pending === c) {
        pending = null;
        refresh(true);
      }
    }
  }
  function detail(p) {
    listOpen = false;
    const c = category(p),
      t = p.tags;
    $('waterTitle').textContent = p.name;
    content.replaceChildren(
      h('strong', null, c.icon + ' ' + c.label),
      h('p', null, subtitle(p) + ' · ' + originLabel()),
      h(
        'p',
        null,
        'Potabilité : ' + { yes: 'indiquée potable par OSM', no: 'non potable', unknown: 'non renseignée' }[p.potable]
      ),
      h(
        'p',
        null,
        'Accès : ' +
          ({ yes: 'public', public: 'public', customers: 'clients uniquement', permissive: 'toléré' }[t.access] ||
            t.access ||
            'non renseigné')
      ),
      h('p', null, 'Tarif : ' + ({ yes: 'payant', no: 'gratuit' }[t.fee] || t.fee || 'non renseigné'))
    );
    if (t.opening_hours) content.append(h('p', null, 'Horaires : ' + t.opening_hours));
    if (t.seasonal) content.append(h('p', null, 'Saisonnier : ' + t.seasonal));
    if (p.approx) content.append(h('p', 'muted', 'Repère approximatif dans la zone cartographiée.'));
    content.append(
      h(
        'p',
        'muted',
        'Source : ' +
          p.source +
          ' · © OpenStreetMap. Disponibilité et qualité non garanties. Vérifie la signalisation ; ne bois pas si la potabilité est inconnue.'
      )
    );
    const url =
      p.source === 'Postpass'
        ? 'https://www.openstreetmap.org/' + p.id
        : 'https://www.openstreetmap.org/?mlat=' + p.lat + '&mlon=' + p.lon + '#map=17/' + p.lat + '/' + p.lon;
    const a = h('a', null, 'Voir sur OpenStreetMap');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    content.append(a);
    const actions = h('div', 'water-actions');
    actions.append(
      btn('primary', '📋 Copier GPS', () => copyCoordsWithStatus(p.lat, p.lon)),
      btn('', '↗ Naviguer', () => navigateTo(p)),
      btn('', '＋ Mes spots', () => {
        dlg.close();
        Charly.addSpotAt(
          p.lat,
          p.lon,
          p.name,
          'Point d’eau',
          'Source : ' + url + ' · ' + c.label + ' · © OpenStreetMap'
        );
      }),
      btn('', '🌤️ Météo', () => {
        dlg.close();
        $('weatherMode').click();
        selectPlace({ ...p, kind: 'city', sub: c.label });
      })
    );
    content.append(actions);
    if (!dlg.open) dlg.showModal();
  }
  const filters = $('waterFilters');
  for (const c of [{ id: 'all', label: 'Tout', icon: '' }, ...D.cats]) {
    const b = btn('', (c.icon + ' ' + c.label).trim(), () => {
      filter = c.id;
      for (const x of filters.children) x.setAttribute('aria-pressed', String(x.dataset.filter === filter));
      render();
    });
    b.dataset.filter = c.id;
    b.setAttribute('aria-pressed', String(c.id === 'all'));
    filters.append(b);
  }
  search.onclick = load;
  $('waterListOpen').onclick = () => {
    listOpen = true;
    $('waterTitle').textContent = 'Points d’eau à proximité';
    renderList();
    dlg.showModal();
  };
  $('waterClose').onclick = () => dlg.close();
  const searchPoints = () =>
    points.map(p => ({
      name: p.name,
      sub: category(p).label,
      icon: category(p).icon,
      open: () => {
        Charly.chooseLayer?.('waterpoints');
        detail(p);
      }
    }));
  onBack(10, () => {
    if (dlg.open) {
      dlg.close();
      return true;
    }
    return false;
  });
  const focus = p => {
    if (selected) closePlace();
    setSheetMode('compact');
    map?.easeTo({ center: [p.lon, p.lat], zoom: Math.max(13, map.getZoom()) });
  };
  const setMode = mode => {
    const was = active;
    active = mode === 'waterpoints';
    panel.hidden = !active;
    if (!active) {
      pending?.abort();
      pending = null;
      clear();
      if (dlg.open) dlg.close();
    } else {
      if (!was) {
        if (selected) closePlace();
        setSheetMode('compact');
        notice = '';
      }
      refresh(true);
    }
  };
  registerUniverse('waterpoints', {
    refresh: () => refresh(),
    draw: () => refresh(),
    focus,
    setMode,
    search: searchPoints
  });
  setMode(Charly.layerMode);
})();
