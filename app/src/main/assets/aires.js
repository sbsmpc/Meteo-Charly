'use strict';
// 3.9 : calque « Aires & vidange » de l'univers Services. Les lieux d'Europe sont intégrés à l'appli
// (public-spots.json, chargé à la première ouverture) : ils s'affichent sans réseau. « Mettre à jour cette zone »
// interroge OpenStreetMap en direct ; le résultat, plus récent, remplace le fichier dans la zone et reste enregistré.
(() => {
  const D = AiresData,
    panel = $('airesPanel'),
    dlg = $('airesDialog'),
    content = $('airesContent'),
    search = $('airesSearch');
  const CACHE = 'charly-aires-cache-v1',
    ttl = 24 * 3600000,
    MIN_ZOOM = 7;
  let active = false,
    filter = 'all',
    bundled = null, // lieux du fichier intégré (null tant qu'il n'est pas lu)
    generated = '',
    loading = null,
    failed = false,
    places = [], // fichier + recherches en ligne
    shown = [],
    pending = null,
    lastRequest = 0,
    notice = '',
    attached = null,
    lastDraw = '',
    listOpen = false;
  let cache = store.get(CACHE, []);
  cache = Array.isArray(cache)
    ? cache.filter(x => Array.isArray(x.places) && Array.isArray(x.box) && Date.now() - x.at < 90 * ttl).slice(-20)
    : [];
  const pinSet = pinPool();
  const FILTERS = [
    { id: 'all', label: tr('common.all'), test: () => true },
    ...D.KINDS.map(k => ({ id: k.id, label: k.icon + ' ' + k.label, test: p => p.kind === k.id })),
    { id: 'water', label: tr('aires.filter.water'), test: p => D.has(p, 'water') },
    { id: 'free', label: tr('ui.waterFree'), test: p => D.has(p, 'free') }
  ];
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
  const osmUrl = p => {
    const m = /^([NWR])(\d+)$/.exec(p.id);
    return m
      ? 'https://www.openstreetmap.org/' + { N: 'node', W: 'way', R: 'relation' }[m[1]] + '/' + m[2]
      : 'https://www.openstreetmap.org/?mlat=' + p.lat + '&mlon=' + p.lon + '#map=17/' + p.lat + '/' + p.lon;
  };
  // Déjà adopté : un de tes spots à moins de 60 m.
  const adopted = p => SPOTS.find(d => Math.abs(d.lat - p.lat) < 0.002 && D.distance(d, p) < 0.06);

  /* ---------- Données ---------- */
  function rebuild() {
    let list = bundled || [];
    for (const x of cache) list = D.merge(list, x.places, x.box);
    places = list;
    lastDraw = '';
  }
  function load() {
    if (bundled || loading) return loading;
    loading = fetch('./public-spots.json')
      .then(r => {
        if (!r.ok) throw Error('HTTP ' + r.status);
        return r.json();
      })
      .then(doc => {
        bundled = D.unpack(doc.rows);
        generated = doc.generated || '';
        failed = false;
      })
      .catch(() => {
        bundled = [];
        failed = true;
      })
      .finally(() => {
        loading = null;
        rebuild();
        refresh();
      });
    return loading;
  }
  const dateText = iso => {
    const d = new Date(iso + 'T12:00:00');
    return Number.isNaN(+d) ? iso : fmt({ month: 'long', year: 'numeric' }, d);
  };

  /* ---------- Rendu ---------- */
  function subtitle(p) {
    const f = D.facts(p);
    return (
      D.kind(p.kind).label +
      (f.length ? ' · ' + f.join(' · ') : '') +
      (p.km == null ? '' : ' · ' + p.km.toFixed(1) + ' km')
    );
  }
  // #12 : ce qui coince pour le véhicule réglé dans Plus ([] si rien ou si on ne sait pas).
  const blocked = p => (typeof Vehicle === 'object' ? Vehicle.problems(p) : []);
  // #16 : limite voisine plus basse que le véhicule — on prévient, on n'écarte pas.
  const cautions = p => (typeof Vehicle === 'object' && Vehicle.warnings ? Vehicle.warnings(p) : []);
  function row(p) {
    const b = btn('discovery-row', null, () => detail(p)),
      no = blocked(p).length,
      warn = !no && cautions(p).length;
    if (no) b.classList.add('aires-blocked');
    b.append(
      h('strong', null, D.kind(p.kind).icon + ' ' + p.name + (adopted(p) ? ' ✓' : '') + (no || warn ? ' ⚠️' : '')),
      h('small', null, (no ? tr('aires.tooBig') + ' · ' : warn ? tr('aires.checkEntry') + ' · ' : '') + subtitle(p))
    );
    return b;
  }
  function renderList() {
    content.replaceChildren(h('small', 'muted', originLabel()));
    for (const p of shown.slice(0, 200)) content.append(row(p));
    if (!shown.length) content.append(h('p', null, tr('aires.noneSelected')));
  }
  function refresh() {
    if (!active || !map) return;
    if (attached !== map) {
      attached = map;
      map.on('moveend', refresh);
    }
    if (!bundled) {
      $('airesSummary').textContent = tr('aires.loading');
      load();
      return;
    }
    const b = bounds(),
      z = map.getZoom(),
      test = FILTERS.find(f => f.id === filter).test,
      o = origin();
    shown =
      b && z >= MIN_ZOOM
        ? places
            .filter(p => within(p, b) && test(p))
            .map(p => ({ ...p, km: o ? D.distance(o, p) : null }))
            .sort((a, c) => a.km - c.km)
        : [];
    const n = shown.length;
    $('airesSummary').textContent =
      (failed
        ? tr('aires.noBundle')
        : z < MIN_ZOOM
          ? tr('aires.zoomIn', { n: places.length })
          : n
            ? tr('aires.places', { n }) + ' · ' + originLabel()
            : tr('aires.noneHere')) + (notice ? ' · ' + notice : '');
    search.textContent = pending ? tr('aires.searching') : z < 9 ? tr('aires.zoomToUpdate') : tr('ui.airesSearch');
    search.disabled = !!pending;
    $('airesCredit').textContent =
      tr('aires.credit') +
      (generated ? ' · ' + tr('aires.dataOf', { date: dateText(generated) }) : '') +
      ' · ' +
      tr('aires.checkRules');
    $('count').textContent = '© OpenStreetMap · ODbL';
    if (dlg.open && listOpen) renderList();
    const c0 = map.getCenter(),
      signature =
        z.toFixed(2) +
        '|' +
        c0.lng.toFixed(5) +
        ',' +
        c0.lat.toFixed(5) +
        '|' +
        filter +
        '|' +
        n +
        '|' +
        places.length +
        '|' +
        SPOTS.length + // après une adoption, la coche « ✓ » doit apparaître
        '|' +
        JSON.stringify(typeof Vehicle === 'object' ? Vehicle.get() : null);
    if (signature === lastDraw) return;
    lastDraw = signature;
    const preview = $('airesPreview');
    preview.replaceChildren();
    for (const p of shown.slice(0, 2)) preview.append(row(p));
    pinSet.sync(
      screenGroups(shown, 36, 150).map(g => {
        const p = g.points[0],
          k = D.kind(p.kind),
          multiple = g.points.length > 1;
        return {
          key: multiple ? 'g:' + p.id + ':' + g.points.length : 'p:' + p.id + (blocked(p).length ? ':x' : ''),
          lon: p.lon,
          lat: p.lat,
          data: multiple ? g : p,
          onClick: multiple ? x => openMarkerGroup(x, () => $('airesListOpen').click()) : detail,
          create: () => {
            const el = btn(
              multiple ? 'water-pin group-pin' : 'water-pin aires-pin',
              multiple ? String(g.points.length) : k.icon,
              null,
              multiple ? tr('aires.group', { n: g.points.length }) : p.name + ' · ' + k.label
            );
            el.style.setProperty('--pin', multiple ? '#26286b' : k.color);
            if (!multiple && blocked(p).length) el.classList.add('aires-blocked');
            return el;
          }
        };
      })
    );
  }

  /* ---------- Mise à jour en ligne d'une zone ---------- */
  async function update() {
    if (!active || !map || pending) return;
    if (map.getZoom() < 9) {
      map.easeTo({ zoom: 10 });
      notice = tr('aires.notice.closer');
      refresh();
      return;
    }
    const b = bounds();
    if (!b || b[2] - b[0] > 1.2 || b[3] - b[1] > 1.2) {
      notice = tr('aires.notice.tooWide');
      lastDraw = '';
      refresh();
      return;
    }
    if (navigator.onLine === false) {
      notice = tr('aires.notice.offline');
      lastDraw = '';
      refresh();
      return;
    }
    if (Date.now() - lastRequest < 30000) {
      notice = tr('aires.notice.wait');
      lastDraw = '';
      refresh();
      return;
    }
    lastRequest = Date.now();
    const c = new AbortController();
    pending = c;
    notice = '';
    refresh();
    const t = setTimeout(() => c.abort(), 25000);
    try {
      const r = await fetch(
        'https://postpass.geofabrik.de/api/interpreter?' + new URLSearchParams({ data: D.sql(b) }),
        { signal: c.signal }
      );
      if (!r.ok) throw Error('HTTP ' + r.status);
      const found = D.dedupe(D.parse(await r.json()));
      if (pending !== c) return;
      const covers = (a, x) => a[0] <= x[0] && a[1] <= x[1] && a[2] >= x[2] && a[3] >= x[3];
      cache = cache.filter(x => !covers(b, x.box));
      cache.push({ box: b, places: found, at: Date.now() });
      cache = cache.slice(-20);
      try {
        store.set(CACHE, cache);
      } catch {}
      rebuild();
      notice = tr('aires.notice.updated', { n: found.length });
    } catch {
      if (pending === c) notice = tr('aires.notice.down');
    } finally {
      clearTimeout(t);
      if (pending === c) {
        pending = null;
        lastDraw = '';
        refresh();
      }
    }
  }

  // Adopter : le lieu devient un de tes spots (formulaire prérempli). Aussi depuis Bouger (#187).
  function adopt(p, visit = false) {
    const k = D.kind(p.kind),
      f = D.facts(p);
    Charly.addSpotAt(
      p.lat,
      p.lon,
      p.name,
      k.category,
      [k.label + (f.length ? ' · ' + f.join(' · ') : ''), tr('aires.sourceLine', { url: osmUrl(p) })].join('\n'),
      false,
      D.has(p, 'paid') && !D.has(p, 'free'),
      visit ? { visits: [{ d: Visits.today(), wx: Charly.wxSnapshot?.(p) }] } : {}
    );
  }
  /* ---------- Fiche d'un lieu ---------- */
  function detail(p) {
    listOpen = false;
    const k = D.kind(p.kind),
      f = D.facts(p),
      mine = adopted(p),
      o = origin(),
      km = o ? D.distance(o, p) : null;
    $('airesKicker').textContent = k.icon + ' ' + k.label.toUpperCase();
    $('airesTitle').textContent = p.name;
    content.replaceChildren(
      h('p', null, (f.length ? f.join(' · ') : tr('aires.noInfo')) + (km == null ? '' : ' · ' + km.toFixed(1) + ' km'))
    );
    if (p.kind === 'parking') content.append(h('p', 'muted', tr('aires.parkingNote')));
    const no = blocked(p);
    if (no.length)
      content.append(
        h('p', 'aires-warning', '⚠️ ' + tr('common.colon', { name: tr('aires.tooBig'), text: no.join(', ') }) + '.')
      );
    else
      for (const w of cautions(p))
        content.append(h('p', 'aires-caution', '⚠️ ' + w.charAt(0).toUpperCase() + w.slice(1) + '.'));
    if (mine) content.append(h('p', 'aires-adopted', tr('aires.adopted', { name: mine.name })));
    content.append(h('p', 'muted', tr('aires.source')));
    const a = h('a', null, tr('aires.osmLink'));
    a.href = osmUrl(p);
    a.target = '_blank';
    a.rel = 'noopener';
    content.append(a);
    const actions = h('div', 'water-actions');
    const goal = Charly.goal?.button({ name: p.name, lat: p.lat, lon: p.lon, spotId: mine?.id }, () => detail(p));
    if (goal) actions.append(goal); // #229
    // #202 : « J'y suis » sur une aire intégrée : la visite d'un spot déjà adopté, sinon l'ajout à tes spots.
    const here = mine && Visits.visitedToday(mine);
    actions.append(
      btn('visit-btn' + (here ? ' done' : ''), here ? tr('visits.done') : tr('visits.here'), () => {
        if (mine) {
          Charly.toggleVisit?.(mine.id);
          detail(p);
        } else {
          dlg.close();
          adopt(p, true);
        }
      }),
      mine
        ? btn('', tr('aires.mySpot'), () => {
            dlg.close();
            Charly.editSpot?.(mine.id);
          })
        : btn('primary', tr('aires.adopt'), () => {
            dlg.close();
            adopt(p);
          }),
      btn('', tr('aires.navigate'), () => navigateTo(p)),
      btn('', tr('app.share'), () => sharePlace({ ...p, description: k.label })), // retours 4.3 : à la place de Météo
      btn('', tr('app.copyGps'), () => copyCoordsWithStatus(p.lat, p.lon))
    );
    content.append(actions);
    if (!dlg.open) dlg.showModal();
  }

  /* ---------- Commandes ---------- */
  const filters = $('airesFilters');
  for (const f of FILTERS) {
    const b = btn('', f.label, () => {
      filter = f.id;
      for (const x of filters.children) x.setAttribute('aria-pressed', String(x.dataset.filter === filter));
      lastDraw = '';
      refresh();
    });
    b.dataset.filter = f.id;
    b.setAttribute('aria-pressed', String(f.id === 'all'));
    filters.append(b);
  }
  search.onclick = update;
  $('airesListOpen').onclick = () => {
    listOpen = true;
    $('airesKicker').textContent = tr('ui.airesKicker');
    $('airesTitle').textContent = tr('common.nearby');
    renderList();
    dlg.showModal();
  };
  $('airesClose').onclick = () => dlg.close();
  onBack(10, () => {
    if (dlg.open) {
      dlg.close();
      return true;
    }
    return false;
  });
  const searchPlaces = () =>
    shown.slice(0, 300).map(p => ({
      name: p.name,
      sub: D.kind(p.kind).label,
      icon: D.kind(p.kind).icon,
      open: () => {
        Charly.chooseLayer?.('aires');
        detail(p);
      }
    }));
  const focus = p => {
    if (selected) closePlace();
    setSheetMode('compact');
    map?.easeTo({ center: [p.lon, p.lat], zoom: Math.max(12, map.getZoom()) });
  };
  const setMode = mode => {
    const was = active;
    active = mode === 'aires';
    panel.hidden = !active;
    if (!active) {
      pending?.abort();
      pending = null;
      pinSet.clear();
      lastDraw = '';
      if (dlg.open) dlg.close();
    } else {
      if (!was) {
        if (selected) closePlace();
        setSheetMode('compact');
        notice = '';
      }
      refresh();
    }
  };
  registerUniverse('aires', {
    refresh,
    draw: refresh,
    focus,
    setMode,
    search: searchPlaces
  });
  if (typeof Vehicle === 'object') Vehicle.onChange(() => refresh());
  Charly.aires = {
    load,
    blocked,
    detail,
    adopt,
    adopted,
    get places() {
      return places;
    },
    get failed() {
      return failed; // fichier embarqué absent ou illisible
    },
    get generated() {
      return generated; // date de la récolte (AAAA-MM-JJ)
    }
  };
  setMode(Charly.layerMode);
})();
