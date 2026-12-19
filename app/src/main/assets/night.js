'use strict';
/* 3.7 — « Où dort-on ce soir ? » : un bouton, et Charly fait le travail de tête.
   1. Lieux de nuit autour de toi : aires de camping-car, campings et parkings autorisés (OpenStreetMap),
      plus tes spots qui ressemblent à des lieux de nuit et tes favoris ; lieux à éviter exclus.
   2. Météo de la nuit (20 h → 8 h) : rafales, pluie, fraîcheur, soleil au réveil ; une prévision par case de 10 km.
   3. Classement sur 100, puis vol vers le podium et trois cartes qui disent tout en une phrase. */
(() => {
  const N = CharlyNight,
    panel = $('nightPanel'),
    cardsEl = $('nightCards'),
    statusEl = $('nightStatus');
  const OSM_STORE = 'charly-night-osm-v1',
    OSM_KEEP = 3 * 864e5,
    MAX_CELLS = 45,
    BATCH = 15;
  let isOpen = false,
    run = 0,
    when = 0,
    radius = store.get('charly-night-radius', 60),
    freeOnly = store.get('charly-night-free', false) === true,
    origin = null,
    results = [],
    pendingDots = null,
    pins = [],
    focused = -1,
    previousSheet = null,
    previousLayer = null;
  const motion = () => !document.body.classList.contains('reduce-motion');
  const wait = ms => new Promise(r => setTimeout(r, motion() ? ms : 0));
  const say = text => (statusEl.textContent = text);

  /* ---------- Ouverture / fermeture ---------- */
  function open() {
    if (!map) return status('Carte indisponible', 3000);
    previousSheet = sheetMode;
    previousLayer = null;
    // Ouvert depuis Découvrir, Services ou Énergie : leurs repères s'effacent le temps de la recherche,
    // et la fermeture ramène le calque d'origine.
    if (activeUniverse() && Charly.chooseLayer) {
      previousLayer = Charly.layerMode;
      Charly.chooseLayer('weather');
    }
    if (selected) closePlace();
    isOpen = true;
    document.body.dataset.night = 'on';
    setReduced(store.get(REDUCED, false), false);
    panel.hidden = false;
    // #26 : si la position a déjà été autorisée, on la relit discrètement pour le cap du voyage (le soir,
    // c'est souvent là qu'on dort). Jamais de question au premier lancement.
    if (store.get('charly-geo-ok', false) && navigator.geolocation)
      navigator.geolocation.getCurrentPosition(
        p => CharlyHeading.record(p.coords.latitude, p.coords.longitude),
        () => {},
        { enableHighAccuracy: false, timeout: 10000, maximumAge: 30 * 60e3 }
      );
    search();
  }
  function close() {
    if (!isOpen) return;
    isOpen = false;
    run++;
    panel.hidden = true;
    delete document.body.dataset.night;
    clearMap();
    cardsEl.replaceChildren();
    results = [];
    if (map) map.easeTo({ pitch: 0, duration: motion() ? 600 : 0 });
    if (previousLayer && Charly.chooseLayer) Charly.chooseLayer(previousLayer);
    previousLayer = null;
    if (previousSheet) setSheetMode(previousSheet);
  }
  onBack(45, () => {
    if (!isOpen) return false;
    // #27 : le retour réduit d'abord le panneau, puis le ferme.
    if (!reduced) setReduced(true);
    else close();
    return true;
  });

  /* ---------- #27 : panneau réductible ---------- */
  // Réduit : le titre, la phrase de Charly et une bande de cartes compactes ; la carte reste visible.
  const REDUCED = 'charly-night-reduced',
    grip = $('nightGrip');
  let reduced = false;
  function setReduced(on, refit = true) {
    reduced = !!on;
    panel.classList.toggle('reduced', reduced);
    grip.setAttribute('aria-expanded', String(!reduced));
    grip.setAttribute('aria-label', reduced ? 'Agrandir le panneau' : 'Réduire le panneau');
    store.set(REDUCED, reduced);
    if (!refit || !isOpen || !results.length) return;
    // La carte se recadre sur la place libérée (ou reprise) par le panneau.
    requestAnimationFrame(() => (focused >= 0 ? showCard(focused, false) : fitTop()));
  }
  // Un glissement se termine parfois par un « click » : on l'ignore juste après un glissement.
  let dragY = null,
    draggedAt = 0;
  grip.onclick = () => {
    if (Date.now() - draggedAt > 400) setReduced(!reduced);
  };
  // Glisser vers le bas réduit, vers le haut agrandit (sur la poignée ou l'en-tête).
  for (const el of [grip, panel.querySelector('.night-head')]) {
    el.addEventListener('pointerdown', e => {
      if (e.target.closest('button:not(#nightGrip)')) return;
      dragY = e.clientY;
      try {
        el.setPointerCapture?.(e.pointerId);
      } catch {
        /* pointeur déjà relâché */
      }
    });
    // Retours 4.3 : le geste compte dès 30 px parcourus, sans attendre le lâcher (que le téléphone
    // annule parfois) ; un toucher sur l'en-tête d'un panneau réduit l'agrandit.
    const end = e => {
      if (dragY == null) return;
      const dy = e.clientY - dragY;
      if (Math.abs(dy) < 30) return false;
      dragY = null;
      draggedAt = Date.now();
      if (dy > 0 !== reduced) setReduced(dy > 0);
      return true;
    };
    el.addEventListener('pointermove', end);
    el.addEventListener('pointerup', e => {
      if (dragY == null) return;
      if (end(e) === false && el !== grip && reduced) setReduced(false);
      dragY = null;
    });
    el.addEventListener('pointercancel', e => {
      end(e);
      dragY = null;
    });
  }

  /* ---------- Carte : points candidats et podium ---------- */
  const SRC = 'night-candidates';
  function setDots(list) {
    const data = {
      type: 'FeatureCollection',
      features: list.map(c => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [c.lon, c.lat] },
        properties: { score: c.rank ? c.rank.score : -1 }
      }))
    };
    // Un calque n'a besoin que du style, pas des tuiles : isStyleLoaded() reste faux tant que des tuiles
    // arrivent (carte qui bouge, réseau lent) et les points n'apparaissaient alors pas.
    try {
      if (map.getSource(SRC)) {
        pendingDots = null;
        return map.getSource(SRC).setData(data);
      }
      map.addSource(SRC, { type: 'geojson', data });
      pendingDots = null;
    } catch {
      // Style pas encore prêt (démarrage, changement de fond) : on réessaie dès qu'il l'est.
      if (!pendingDots)
        map.once('style.load', () => {
          const later = pendingDots;
          pendingDots = null;
          if (later) setDots(later);
        });
      pendingDots = list;
      return;
    }
    map.addLayer({
      id: SRC,
      type: 'circle',
      source: SRC,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 3.5, 12, 6],
        'circle-color': [
          'case',
          ['<', ['get', 'score'], 0],
          '#ffffff',
          ['interpolate', ['linear'], ['get', 'score'], 40, '#c9553f', 62, '#f2b544', 82, '#2f9e6f']
        ],
        'circle-stroke-color': '#1b2a4a',
        'circle-stroke-width': 1.2,
        'circle-opacity': 0.92,
        'circle-stroke-opacity': 0.7
      }
    });
  }
  function clearMap() {
    pendingDots = null;
    for (const m of pins) m.remove();
    pins = [];
    if (map?.getLayer(SRC)) map.removeLayer(SRC);
    if (map?.getSource(SRC)) map.removeSource(SRC);
  }
  function addPins(top) {
    for (const m of pins) m.remove();
    pins = top.map((c, i) => {
      // MapLibre écrit la position dans transform : la goutte pivotée est un enfant du repère.
      const el = h('div', 'night-pin-wrap'),
        pin = h('button', 'night-pin rank-' + (i + 1));
      pin.type = 'button';
      pin.append(h('span', null, String(i + 1)));
      if (c.free === false) pin.append(h('i', 'night-pin-euro', '€'));
      pin.style.animationDelay = i * 160 + 'ms';
      pin.setAttribute('aria-label', 'N° ' + (i + 1) + ' · ' + c.name + (c.free === false ? ' · payant' : ''));
      el.append(pin);
      el.onclick = e => {
        e.stopPropagation();
        // #27 : toucher un repère réduit le panneau pour laisser voir la carte.
        if (!reduced) setReduced(true, false);
        showCard(i, true);
      };
      return new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([c.lon, c.lat]).addTo(map);
    });
  }
  const padding = () => ({
    top: 96,
    left: 36,
    right: 36,
    bottom: Math.min(innerHeight * 0.6, panel.getBoundingClientRect().height) + 28
  });
  function circleBounds(o, km) {
    const dlat = km / 111,
      dlon = km / (111 * Math.cos((o.lat * Math.PI) / 180));
    return [
      [o.lon - dlon, o.lat - dlat],
      [o.lon + dlon, o.lat + dlat]
    ];
  }

  /* ---------- Données ---------- */
  function osmCache() {
    return (store.get(OSM_STORE, []) || []).filter(x => x && Date.now() - x.at < OSM_KEEP);
  }
  async function loadOSM(box) {
    const hit = osmCache().find(
      x => x.box[0] <= box[0] && x.box[1] <= box[1] && x.box[2] >= box[2] && x.box[3] >= box[3]
    );
    if (hit) return { ...hit, cached: true };
    if (navigator.onLine === false) return null;
    const c = new AbortController(),
      t = setTimeout(() => c.abort(), 25000);
    try {
      const r = await fetch(
        'https://postpass.geofabrik.de/api/interpreter?' + new URLSearchParams({ data: N.sql(box) }),
        { signal: c.signal }
      );
      if (!r.ok) throw Error('HTTP ' + r.status);
      const parsed = N.parse(await r.json()),
        entry = { box, at: Date.now(), ...parsed };
      store.set(OSM_STORE, [...osmCache().filter(x => x.box.join() !== box.join()), entry].slice(-4));
      return entry;
    } catch {
      return null;
    } finally {
      clearTimeout(t);
    }
  }
  function candidates(osm) {
    const avoid = SPOTS.filter(d => d.avoid),
      list = [];
    SPOTS.forEach((d, index) => {
      if (!N.sleepSpot(d)) return;
      const dist = N.distance(origin, d);
      if (dist <= radius)
        list.push({
          ...d,
          kind: 'spot',
          index,
          spotKind: d.category,
          named: true,
          favorite: !!d.favorite,
          free: !d.paid, // #9 : ta case « Payant » fait foi
          dist
        });
    });
    for (const s of osm?.sites || []) {
      const dist = N.distance(origin, s);
      if (dist > radius) continue;
      // Un spot perso au même endroit qu'une aire : on garde ton nom et tes favoris, avec les infos OSM.
      const mine = list.find(x => x.kind === 'spot' && N.distance(x, s) < 0.08);
      if (mine) {
        Object.assign(mine, { water: s.water, price: mine.paid ? s.price : null, dump: s.dump, osmKind: s.kind });
        continue;
      }
      list.push({ ...s, dist });
    }
    return list
      .filter(c => !avoid.some(a => N.distance(a, c) < 0.3))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 250);
  }
  async function weather(list, token) {
    const cells = new Map();
    for (const c of list) {
      const k = key(N.cell(c));
      if (!cells.has(k)) cells.set(k, N.cell(c));
      c.cellKey = k;
    }
    const keep = [...cells.entries()].slice(0, MAX_CELLS); // liste déjà triée par distance
    const kept = new Set(keep.map(([k]) => k));
    const missing = keep.map(([, p]) => p).filter(p => stale(p));
    if (missing.length && navigator.onLine !== false)
      for (let i = 0; i < missing.length; i += BATCH) {
        if (token !== run) return null;
        say('🌙 Je lis la météo de la nuit… ' + Math.min(100, Math.round((i / missing.length) * 100)) + ' %');
        try {
          await fetchMany(missing.slice(i, i + BATCH));
        } catch {
          /* on classe avec ce qu'on a */
        }
      }
    return list.filter(c => kept.has(c.cellKey));
  }
  function sunTime(c, d) {
    if (typeof Sky !== 'object') return null;
    const x = dateFor(d);
    x.setHours(4, 0, 0, 0);
    for (let m = 0; m < 9 * 60; m += 2) {
      const t = x.getTime() + m * 60e3;
      if (Sky.altitude(Sky.sunAt(t), c.lat, c.lon) > 6) return new Date(t); // soleil au-dessus des arbres
    }
    return null;
  }

  /* ---------- Recherche ---------- */
  async function search() {
    const token = ++run;
    const evening = new Date().getHours() < 5 ? when - 1 : when; // à 2 h du matin, « ce soir » = la nuit en cours
    results = [];
    cardsEl.replaceChildren();
    clearMap();
    syncChips();
    const gps = userMarker?.getLngLat(),
      c = map.getCenter();
    origin = gps ? { lat: gps.lat, lon: gps.lng } : { lat: c.lat, lon: c.lng };
    $('nightTitle').textContent = when === 0 ? 'Où dort-on ce soir ?' : 'Où dort-on demain soir ?';
    say(
      '🔭 Je cherche les aires, campings et parkings à ' +
        radius +
        ' km ' +
        (gps ? 'de toi' : 'du centre de la carte') +
        '…'
    );
    panel.classList.add('searching');
    map.fitBounds(circleBounds(origin, radius), { padding: padding(), duration: motion() ? 1400 : 0 });
    const b = circleBounds(origin, radius),
      [osm] = await Promise.all([loadOSM([b[0][0], b[0][1], b[1][0], b[1][1]]), wait(900)]);
    if (token !== run) return;
    let list = candidates(osm);
    if (freeOnly) list = list.filter(N.freeOk);
    // 3.9 (#12) : gabarit — un lieu trop bas ou interdit au poids du véhicule n'est pas proposé.
    const before = list.length;
    if (typeof Vehicle === 'object') list = list.filter(c => !Vehicle.problems(c).length);
    const tooBig = before - list.length;
    if (!list.length) {
      panel.classList.remove('searching');
      return say(
        osm
          ? (freeOnly ? 'Aucun lieu gratuit confirmé' : 'Aucun lieu de nuit recensé') +
              ' à ' +
              radius +
              ' km' +
              (tooBig ? ' pour ton gabarit (' + tooBig + ' trop bas ou trop légers)' : '') +
              '. Élargis le rayon' +
              (freeOnly ? ' ou accepte les lieux payants ?' : ' ?')
          : 'Recherche des aires indisponible' +
              (navigator.onLine === false ? ' hors connexion' : '') +
              ', et aucun de tes spots ne ressemble à un lieu de nuit par ici.'
      );
    }
    setDots(list);
    say(
      '✨ ' +
        list.length +
        ' lieu' +
        (list.length > 1 ? 'x' : '') +
        ' de nuit trouvé' +
        (list.length > 1 ? 's' : '') +
        (osm ? '' : ' (tes spots seulement : recherche des aires indisponible)') +
        ' · météo de la nuit…'
    );
    await wait(700);
    list = await weather(list, token);
    if (!list || token !== run) return;
    // #26 : cap du voyage — les lieux devant passent avant, sans toucher à la note de la nuit.
    const heading = CharlyHeading.enabled() ? CharlyHeading.current() : null;
    const water = osm?.water || [],
      tonight = isoDay(evening),
      morning = isoDay(evening + 1);
    for (const x of list) {
      const rec = cached.get(x.cellKey);
      x.stats = rec ? N.nightStats(rec.data, tonight, morning, ForecastTime.hourIndex) : null;
      if (!x.water && water.length) x.waterM = Math.min(...water.map(w => N.distance(x, w))) * 1000;
      x.radius = radius;
      x.rank = N.score(x);
      if (x.rank) x.sunrise = sunTime(x, evening + 1);
      const b = CharlyHeading.bias(heading, origin, x);
      x.side = b.side;
      x.order = x.rank ? x.rank.score + b.points : null;
    }
    const ranked = list.filter(x => x.rank).sort((a, b) => b.order - a.order || a.dist - b.dist);
    setDots(list);
    panel.classList.remove('searching');
    if (!ranked.length)
      return say(
        navigator.onLine === false
          ? 'Hors connexion : pas de météo enregistrée pour ces lieux.'
          : 'Météo indisponible pour l’instant.'
      );
    // Podium varié : trois lieux à plus de 1,5 km les uns des autres.
    const top = [];
    for (const x of ranked) if (top.length < 3 && !top.some(t => N.distance(t, x) < 1.5)) top.push(x);
    results = top;
    const many = ranked.length > 1;
    say(
      N.headline(top[0]) +
        ' ' +
        ranked.length +
        (many ? ' lieux' : ' lieu') +
        (freeOnly ? (many ? ' gratuits' : ' gratuit') : '') +
        (many ? ' comparés' : ' comparé') +
        (tooBig ? ' · ' + tooBig + ' écarté' + (tooBig > 1 ? 's' : '') + ' pour ton gabarit' : '') +
        '.'
    );
    renderCards(top);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    if (token !== run) return;
    fitTop(2200);
    await wait(1600);
    if (token !== run) return;
    addPins(top);
  }

  function fitTop(duration = 900) {
    if (!results.length || !origin) return;
    const pts = [...results, origin];
    map.fitBounds(
      [
        [Math.min(...pts.map(p => p.lon)), Math.min(...pts.map(p => p.lat))],
        [Math.max(...pts.map(p => p.lon)), Math.max(...pts.map(p => p.lat))]
      ],
      { padding: padding(), maxZoom: 12, duration: motion() ? duration : 0 }
    );
  }

  /* ---------- Cartes ---------- */
  // #16 : la requête de nuit reste légère ; les barrières voisines viennent des aires intégrées
  // (même lieu OSM à moins de 50 m). Parkings seulement : sur une aire dédiée, le portique ferme les voitures.
  function cautions(c) {
    if (c.kind !== 'parking' || typeof Vehicle !== 'object' || !Vehicle.warnings || !Charly.aires) return [];
    const near = Charly.aires.places.find(
      p =>
        p.kind !== 'aire' &&
        (p.nearHeight != null || p.nearWeight != null) &&
        Math.abs(p.lat - c.lat) < 0.0005 &&
        Math.abs(p.lon - c.lon) < 0.0007 &&
        AiresData.distance(p, c) < 0.05
    );
    return near ? Vehicle.warnings(near) : [];
  }
  function renderCards(top) {
    cardsEl.replaceChildren(
      ...top.map((c, i) => {
        const card = h('article', 'night-card rank-' + (i + 1)),
          kind = N.KIND[c.kind] || N.KIND.aire;
        card.style.animationDelay = i * 120 + 'ms';
        const head = h('div', 'night-card-head'),
          title = h('div', 'night-title');
        title.append(h('span', 'night-medal', String(i + 1)), h('strong', null, c.name));
        const meta = [
          kind.icon + ' ' + (c.kind === 'spot' && c.favorite ? 'Ton spot favori' : kind.label),
          c.dump ? 'vidange' : null,
          c.dist < 1 ? 'à côté' : Math.round(c.dist) + ' km'
        ].filter(Boolean);
        const sc = h('div', 'night-score');
        sc.append(h('b', null, String(c.rank.score)), h('span', null, c.rank.verdict));
        head.append(title, sc);
        // Une seule phrase, colorée : vert ce qui est bien, rouge ce qui fâche.
        const sentence = h('p', 'night-sentence');
        N.facts(c).forEach((f, n, all) => {
          const text =
            (n === 0 ? f.text.charAt(0).toUpperCase() + f.text.slice(1) : f.text) + (n < all.length - 1 ? ', ' : '.');
          sentence.append(f.good || f.bad ? h('span', f.good ? 'good' : 'bad', text) : document.createTextNode(text));
        });
        const actions = h('div', 'night-actions');
        actions.append(
          btn('primary', '🧭 Y aller', () => navigateTo(c)),
          btn('', '🌤️ Météo', () => {
            close();
            if (c.kind === 'spot') selectSpot(c.index);
            else selectPlace({ name: c.name, sub: kind.label, lat: c.lat, lon: c.lon, kind: 'city' });
          })
        );
        if (c.kind !== 'spot' && Charly.addSpotAt)
          actions.append(btn('', '＋ Spot', () => Charly.addSpotAt(c.lat, c.lon, c.named ? c.name : '', 'Nuit')));
        // Payant : pastille « € » (avec le tarif si OSM le connaît) ; gratuit : pastille verte ; inconnu : rien.
        const metaEl = h('small', 'night-meta');
        if (c.free === false)
          metaEl.append(h('span', 'night-price paid', '€' + (c.price ? ' ' + c.price : ' payant')), ' ');
        else if (c.free === true) metaEl.append(h('span', 'night-price free', 'Gratuit'), ' ');
        metaEl.append(meta.join(' · '));
        if (c.side)
          metaEl.append(' ', h('span', 'night-side ' + c.side, c.side === 'ahead' ? 'dans ton sens' : 'en arrière'));
        for (const w of cautions(c))
          metaEl.append(h('span', 'night-caution', '⚠️ ' + w.charAt(0).toUpperCase() + w.slice(1)));
        card.append(head, metaEl, sentence, actions);
        card.onclick = e => {
          if (!e.target.closest('button')) showCard(i, false);
        };
        return card;
      })
    );
    focused = -1;
  }
  function showCard(i, scroll) {
    const c = results[i],
      card = cardsEl.children[i];
    if (!c || !card) return;
    focused = i;
    for (const [n, el] of [...cardsEl.children].entries()) el.classList.toggle('focused', n === i);
    pins.forEach((m, n) => m.getElement().firstChild.classList.toggle('focused', n === i));
    // Défilement horizontal seulement (scrollIntoView faisait aussi défiler tout le panneau).
    if (scroll)
      cardsEl.scrollTo({
        left: card.offsetLeft - (cardsEl.clientWidth - card.offsetWidth) / 2,
        behavior: motion() ? 'smooth' : 'auto'
      });
    map.flyTo({
      center: [c.lon, c.lat],
      zoom: Math.max(map.getZoom(), 13),
      pitch: 40,
      padding: padding(),
      duration: motion() ? 1800 : 0,
      essential: true
    });
  }
  // Glisser les cartes : la carte suit celle qui s'arrête au centre.
  let scrollTimer = 0;
  cardsEl.addEventListener('scroll', () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      const mid = cardsEl.scrollLeft + cardsEl.clientWidth / 2;
      let best = 0,
        gap = Infinity;
      [...cardsEl.children].forEach((el, n) => {
        const d = Math.abs(el.offsetLeft + el.offsetWidth / 2 - mid);
        if (d < gap) [best, gap] = [n, d];
      });
      if (best !== focused && cardsEl.scrollWidth > cardsEl.clientWidth + 4) showCard(best, false);
    }, 160);
  });

  /* ---------- Options ---------- */
  function syncChips() {
    for (const b of $('nightWhen').querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(+b.dataset.when === when));
    for (const b of $('nightRadius').querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(+b.dataset.radius === radius));
    $('nightFree').setAttribute('aria-pressed', String(freeOnly));
    // #26 : la puce du cap n'existe que si un cap se lit dans le trajet récent ; la toucher le coupe.
    const cap = CharlyHeading.current(),
      chip = $('nightHeading');
    chip.hidden = !cap;
    if (cap) {
      chip.textContent = '🧭 Cap ' + cap.name + ' ' + cap.arrow;
      chip.setAttribute('aria-pressed', String(CharlyHeading.enabled()));
      chip.title = cap.km + ' km parcourus vers le ' + cap.name + ' cette semaine';
    }
  }
  $('nightHeading').onclick = () => {
    store.set('charly-heading-use', !CharlyHeading.enabled());
    search();
  };
  $('nightFree').onclick = () => {
    freeOnly = !freeOnly;
    store.set('charly-night-free', freeOnly);
    search();
  };
  for (const b of $('nightWhen').querySelectorAll('button'))
    b.onclick = () => {
      when = +b.dataset.when;
      search();
    };
  for (const b of $('nightRadius').querySelectorAll('button'))
    b.onclick = () => {
      radius = +b.dataset.radius;
      store.set('charly-night-radius', radius);
      search();
    };
  $('nightOpen').onclick = open;
  $('nightClose').onclick = close;
  map?.on('style.load', () => {
    if (isOpen && results.length) setDots(results);
  });
  Charly.night = {
    open,
    close,
    get isOpen() {
      return isOpen;
    },
    get results() {
      return results;
    },
    get reduced() {
      return reduced;
    },
    setReduced,
    toggleSize: () => setReduced(!reduced)
  };
})();
