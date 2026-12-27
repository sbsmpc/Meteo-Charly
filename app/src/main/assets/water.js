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
    pending = null,
    lastRequest = 0,
    notice = '',
    attached = null,
    lastDraw = '',
    listOpen = false,
    lastZone = '';
  const ttl = 24 * 3600000;
  // 4.5 (#91) : les recherches détaillées vont dans WaterOffline (IndexedDB, 60 jours, partagé avec le panneau Eau).
  // L'ancien cache (localStorage, 12 zones, 7 jours) y est versé une fois, puis effacé.
  const W = WaterOffline,
    LEGACY = 'charly-water-cache-v25';
  W.ready.then(async () => {
    const old = store.get(LEGACY, null);
    if (!Array.isArray(old)) return;
    if (W.available())
      for (const x of old)
        if (Array.isArray(x?.box) && Array.isArray(x.points) && Date.now() - x.at < W.KEEP)
          await W.save(x.box, x.points, x.at);
    localStorage.removeItem(LEGACY);
  });
  W.onChange(() => {
    if (active) refresh(true);
  });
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
  const originLabel = () => tr(userMarker ? 'aires.fromGps' : 'aires.fromCenter');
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
    if (!available().length) content.append(h('p', null, tr('water.noneSelected')));
  }
  function render() {
    if (!active || !map) return;
    const items = available();
    const n = items.length;
    const z = map.getZoom();
    $('waterSummary').textContent =
      (n ? tr('water.points', { n }) + ' · ' + originLabel() : z < 12 ? tr('water.zoomIn') : tr('water.noneShown')) +
      (notice ? ' · ' + notice : '');
    search.textContent = pending ? tr('aires.searching') : z < 12 ? tr('water.zoomToSearch') : tr('ui.waterSearch');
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
              multiple ? tr('water.group', { n: g.points.length }) : p.name + ' · ' + c.label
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
    const hits = W.around(b);
    const detailed = W.points(b);
    const tiles = D.tiles(features).filter(p => within(p, b) && !hits.some(x => within(p, x.box)));
    points = D.merge(detailed, tiles);
    if (hits.length && hits.every(x => Date.now() - x.at >= ttl) && !notice)
      notice = tr('water.notice.saved', { when: ago(W.since(b)) });
    render();
  }
  async function load() {
    if (!active || !map || pending) return;
    if (map.getZoom() < 12) {
      map.easeTo({ zoom: 13 });
      notice = tr('water.notice.tooWideZoom');
      render();
      return;
    }
    const b = bounds();
    if (!b || b[2] - b[0] > 0.4 || b[3] - b[1] > 0.4) {
      notice = tr('aires.notice.tooWide');
      render();
      return;
    }
    if (W.covered(b, ttl)) {
      notice = tr('water.notice.recent');
      refresh(true);
      return;
    }
    if (navigator.onLine === false) {
      notice = W.around(b).length
        ? tr('water.notice.offlineSaved', { when: ago(W.since(b)) })
        : tr('water.notice.offlineNone');
      render();
      return;
    }
    if (Date.now() - lastRequest < 30000) {
      notice = tr('water.notice.wait');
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
      const result = await W.download(b, c.signal);
      if (pending !== c) return;
      notice =
        result.length >= 500
          ? tr('water.notice.limited')
          : result.length
            ? tr('water.notice.done')
            : tr('water.notice.none');
    } catch {
      if (pending === c) notice = tr('water.notice.down');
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
      h('p', null, tr('water.potability', { v: tr('water.potable.' + p.potable) })),
      h(
        'p',
        null,
        tr('water.access', {
          v: ['yes', 'public', 'customers', 'permissive'].includes(t.access)
            ? tr('water.access.' + (t.access === 'yes' ? 'public' : t.access))
            : t.access || tr('water.unknown')
        })
      ),
      h(
        'p',
        null,
        tr('water.fee', {
          v: t.fee === 'yes' ? tr('water.fee.yes') : t.fee === 'no' ? tr('water.fee.no') : t.fee || tr('water.unknown')
        })
      )
    );
    if (t.opening_hours) content.append(h('p', null, tr('water.hours', { v: t.opening_hours })));
    if (t.seasonal) content.append(h('p', null, tr('water.seasonal', { v: t.seasonal })));
    if (p.approx) content.append(h('p', 'muted', tr('water.approx')));
    content.append(h('p', 'muted', tr('water.source', { source: p.source })));
    const url =
      p.source === 'Postpass'
        ? 'https://www.openstreetmap.org/' + p.id
        : 'https://www.openstreetmap.org/?mlat=' + p.lat + '&mlon=' + p.lon + '#map=17/' + p.lat + '/' + p.lon;
    const a = h('a', null, tr('water.osmLink'));
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    content.append(a);
    const actions = h('div', 'water-actions');
    actions.append(
      btn('primary', tr('app.copyGps'), () => copyCoordsWithStatus(p.lat, p.lon)),
      btn('', tr('aires.navigate'), () => navigateTo(p)),
      btn('', tr('water.addSpot'), () => {
        dlg.close();
        Charly.addSpotAt(p.lat, p.lon, p.name, 'Point d’eau', tr('water.sourceLine', { url, label: c.label }));
      }),
      btn('', tr('app.share'), () => sharePlace({ ...p, description: c.label })), // retours 4.3 : à la place de Météo
      ...[Charly.goal?.button(p, () => detail(p))].filter(Boolean) // #229
    );
    content.append(actions);
    if (!dlg.open) dlg.showModal();
  }
  const filters = $('waterFilters');
  for (const c of [{ id: 'all', label: tr('common.all'), icon: '' }, ...D.cats]) {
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
    $('waterTitle').textContent = tr('water.listTitle');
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
  Charly.waterDetail = detail; // #208 : un point d'eau touché sur la carte météo
  registerUniverse('waterpoints', {
    refresh: () => refresh(),
    draw: () => refresh(),
    focus,
    setMode,
    search: searchPoints
  });
  setMode(Charly.layerMode);
})();
