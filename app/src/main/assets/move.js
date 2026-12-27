'use strict';
/* 3.8 : « Je bouge ou je reste ? » — remplace « Comparer ».
   Un verdict plutôt qu'un classement : la météo d'ici sert de référence, chaque spot doit « payer » sa route.
   Aucun formulaire : une envie, aujourd'hui ou demain, et le calcul part tout seul. */
(() => {
  const M = CharlyMove,
    dlg = $('compareDialog'),
    status = $('moveStatus'),
    progress = $('moveProgress'),
    verdictEl = $('moveVerdict'),
    cardsEl = $('moveCards'),
    // #193 : la proposition de réglage (« Tu choisis souvent… »), sous le verdict.
    tasteEl = $('moveTaste');
  const FRESH_MOVE = 60 * 60e3; // une prévision de moins d'une heure suffit pour décider
  // 3.9 : deux envies seulement (#8) ; un ancien choix « au sec », « calme » ou « douceur » revient à « meilleur temps ».
  let want = ['sun', 'water'].includes(store.get('charly-move-want')) ? store.get('charly-move-want') : 'sun',
    when = 0,
    origin = null,
    runId = 0,
    controller = null,
    gpsToken = 0,
    forced = false; // #28 : « Je dois partir », le temps d'une ouverture
  // #147 : en « meilleur temps », le calque affiché choisit le critère (Pluie → au sec, Vent → à l'abri…).
  const criterion = () => (want === 'sun' ? M.layerWant(Charly.layerMode) : want);
  let lastCrit = null;
  function syncCrit() {
    const c = criterion(),
      line = $('moveCrit');
    line.hidden = want !== 'sun' || forced;
    line.textContent = tr('move.crit.line', { crit: M.critName(c) });
    return c;
  }
  // Le statut dit d'où vient le critère ; le critère par défaut garde l'ancienne phrase.
  const critStatus = c =>
    c === want
      ? tr('move.want.' + want)
      : tr('move.crit.status', {
          crit: M.critName(c),
          layer: Charly.layerShort?.(Charly.layerMode) || ''
        });
  $('moveCrit').onclick = () => Charly.openLayers?.();
  // Retour de l'écran Calques : on recalcule si le critère a changé.
  $('layerDialog').addEventListener('close', () => {
    if (dlg.open && want === 'sun' && criterion() !== lastCrit) run();
  });
  // #151 : comme Dormir (#26), le cap du voyage fait passer devant les spots dans ton sens.
  // Même réglage que la puce 🧭 de Dormir (charly-heading-use).
  const heading = () => (CharlyHeading.enabled() ? CharlyHeading.current() : null);
  const biasFrom = cap => (cap && origin ? p => CharlyHeading.bias(cap, origin, p) : null);
  const capNote = cap => (cap ? ' · ' + (cap.label || tr('night.heading', { dir: cap.name, arrow: cap.arrow })) : '');
  function metaLine(text, o) {
    const el = h('small', 'move-meta', text);
    if (o.side) el.append(' ', h('span', 'night-side ' + o.side, tr('night.' + o.side)));
    return el;
  }
  // #193 : température idéale et tolérance au vent, réglées dans Réglages › Mes goûts météo.
  const ideal = () => CharlyTastes.get().temp;

  function press(group, attr, value) {
    for (const b of $(group).querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(b.dataset[attr] === value));
  }
  for (const b of $('moveWant').querySelectorAll('button'))
    b.onclick = () => {
      want = b.dataset.want;
      store.set('charly-move-want', want);
      press('moveWant', 'want', want);
      run();
    };
  for (const b of $('moveWhen').querySelectorAll('button'))
    b.onclick = () => {
      when = +b.dataset.when;
      press('moveWhen', 'when', String(when));
      run();
    };

  function setOrigin() {
    if (userMarker) {
      const p = userMarker.getLngLat();
      origin = { lat: p.lat, lon: p.lng, kind: 'gps' };
    } else if (selected && selected.kind !== 'me') {
      origin = { lat: selected.lat, lon: selected.lon, name: selected.name, kind: 'place' };
    } else if (!(origin?.kind === 'map' && ownMove)) {
      // #53 : si la carte n'a bougé que pour montrer les suggestions, le point de départ ne change pas.
      const c = map?.getCenter();
      origin = c ? { lat: c.lat, lon: c.lng, kind: 'map' } : null;
    }
    // #81 : une phrase entière par point de départ (« ta position » ne se décline pas pareil partout).
    $('moveFrom').textContent = origin ? tr('move.from.' + origin.kind, { name: origin.name }) : tr('move.noOrigin');
    $('moveGps').hidden = !origin || origin.kind === 'gps' || !navigator.geolocation;
  }
  $('moveGps').onclick = () => {
    const token = ++gpsToken;
    status.textContent = tr('move.locating');
    navigator.geolocation.getCurrentPosition(
      p => {
        if (token !== gpsToken || !dlg.open) return;
        origin = { lat: p.coords.latitude, lon: p.coords.longitude, kind: 'gps' };
        CharlyHeading.record(origin.lat, origin.lon);
        store.set('charly-geo-ok', true);
        $('moveFrom').textContent = tr('move.from.gps');
        $('moveGps').hidden = true;
        run();
      },
      () => {
        if (token === gpsToken && dlg.open)
          status.textContent = tr('move.gpsFail.' + origin.kind, { name: origin.name });
      },
      { timeout: 15000, maximumAge: 60000 }
    );
  };

  function stop() {
    runId++;
    clearWaterPins();
    controller?.abort();
    controller = null;
    progress.hidden = true;
    dlg.classList.remove('move-busy');
  }
  // 4.0 : deux onglets de la barre, « Eau » et « Bouger », ouvrent ce panneau avec l'envie fixée.
  const title = w => tr('move.title.' + w);
  function open(next, night = false, opts = {}) {
    if (next === 'sun' || next === 'water') {
      want = next;
      store.set('charly-move-want', want);
    }
    $('moveTitle').textContent = title(want);
    dlg.dataset.want = want;
    // 4.0.2 : la première fois, l'accueil illustré ; le calcul tourne déjà derrière.
    showIntro(want === 'sun' && !night && !store.get(INTRO_SEEN, false)); // la nuit, pas d'accueil : on part
    showForceIntro(false);
    showNightIntro(false);
    if (want === 'water') syncNeed();
    stop();
    gpsToken++;
    const now = new Date();
    // En fin de journée, la vraie question porte sur demain (voir aussi run). L'eau, elle, se cherche maintenant :
    // 4.0, pas de choix du jour dans l'onglet Eau.
    when = want === 'water' ? 0 : now.getHours() >= 17 ? 1 : 0;
    if (want !== 'water' && (opts.when === 0 || opts.when === 1)) when = opts.when; // #189 : notification « Bouge demain »
    press('moveWant', 'want', want);
    press('moveWhen', 'when', String(when));
    setOrigin();
    forced = night && want === 'sun'; // 4.6 : « Partir » (bouton central, la nuit) va droit au départ de nuit
    verdictEl.hidden = true;
    cardsEl.replaceChildren();
    clearWaterPins();
    revealed = false;
    setReduced(store.get(REDUCED, false), false);
    // Panneau posé au-dessus de la barre des onglets (non modal), qui reste utilisable.
    if (!dlg.open) dlg.show();
    run(true);
  }
  function close() {
    stop();
    gpsToken++;
    if (!$('moveIntro').hidden) dismissIntro();
    if (!$('forceIntro').hidden) {
      store.set(FORCE_SEEN, true);
      showForceIntro(false);
    }
    if (!$('nightIntro').hidden) dismissNightIntro();
    clearWaterPins();
    clearTrip();
    endReveal();
    dlg.close();
  }

  /* ---------- #55 : panneau réductible, comme Dormir ---------- */
  const REDUCED = 'charly-move-reduced',
    grip = $('moveGrip');
  let reduced = false;
  function setReduced(on, refit = true) {
    clearTimeout(revealTimer);
    dlg.classList.remove('move-reveal');
    reduced = !!on;
    dlg.classList.toggle('reduced', reduced);
    grip.setAttribute('aria-expanded', String(!reduced));
    grip.setAttribute('aria-label', reduced ? tr('night.expand') : tr('common.collapsePanel'));
    store.set(REDUCED, reduced);
    if (refit && dlg.open && reduced && tripMarkers.length && lastPlan?.best)
      requestAnimationFrame(() => frameTrip(lastPlan.best));
    if (!refit || !dlg.open || !waterPins.length) return;
    requestAnimationFrame(() => (focusedPin >= 0 ? flyToOption(focusedPin) : fitWater()));
  }
  let dragY = null,
    dragX = 0,
    draggedAt = 0;
  grip.onclick = () => {
    if (performance.now() - draggedAt > 400) setReduced(!reduced);
  };
  const head = dlg.querySelector('.spot-head');
  for (const el of [grip, head, dlg]) {
    el.addEventListener('pointerdown', e => {
      // #148 : réduit, tout le panneau se glisse (boutons compris, sans capture pour garder leurs touchers) ;
      // grand, seuls la poignée et l'en-tête le font, le reste défile.
      if (el === dlg) {
        if (!reduced || grip.contains(e.target) || head.contains(e.target)) return;
        dragY = e.clientY;
        dragX = e.clientX;
        return;
      }
      if (e.target.closest('button:not(#moveGrip)')) return;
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
      // Un survol sans appui (souris) ne termine pas un geste resté en suspens.
      if (e.type === 'pointermove' && !e.buttons) {
        dragY = null;
        return;
      }
      const dy = e.clientY - dragY;
      // #157 : passer d'une carte à l'autre (glissé horizontal qui dérive un peu) n'agrandit pas le panneau.
      if (el === dlg && Math.abs(e.clientX - dragX) > Math.abs(dy)) {
        if (Math.abs(e.clientX - dragX) >= 15) dragY = null;
        return false;
      }
      if (Math.abs(dy) < 30) return false;
      dragY = null;
      draggedAt = performance.now();
      if (dy > 0 !== reduced) setReduced(dy > 0);
      return true;
    };
    el.addEventListener('pointermove', e => {
      if (el === dlg && (grip.contains(e.target) || head.contains(e.target))) return;
      end(e);
    });
    el.addEventListener('pointerup', e => {
      if (dragY == null) return;
      if (el === dlg) {
        if (grip.contains(e.target) || head.contains(e.target)) return;
        end(e);
        dragY = null;
        return;
      }
      if (end(e) === false && el !== grip && reduced) setReduced(false);
      dragY = null;
    });
    el.addEventListener('pointercancel', e => {
      // #157 : sur le corps du panneau, l'annulation vient du défilement horizontal des cartes, et sa position
      // n'est pas fiable (souvent 0) : ce n'est pas un glissé vertical.
      if (el !== dlg) end(e);
      dragY = null;
    });
  }

  // #148 : le toucher qui termine un glissé n'active pas le bouton sous le doigt.
  dlg.addEventListener(
    'click',
    e => {
      if (performance.now() - draggedAt < 400 && e.target !== grip) {
        e.stopPropagation();
        e.preventDefault();
      }
    },
    true
  );

  /* ---------- #53 : les trois suggestions d'eau sur la carte (💧 ou ♻️, numérotées) ---------- */
  let waterPins = [],
    focusedPin = -1,
    ownMove = false; // carte déplacée par l'app (cadrage des suggestions), pas par l'utilisateur
  const watchMoves = () => {
    if (watchMoves.done || !map) return;
    watchMoves.done = true;
    map.on('movestart', e => {
      if (e.originalEvent) ownMove = false; // geste de l'utilisateur
    });
  };
  const motion = () => !document.body.classList.contains('reduce-motion');
  function clearWaterPins() {
    for (const p of waterPins) p.marker.remove();
    waterPins = [];
    focusedPin = -1;
  }
  // #59 : les mêmes repères servent à « Je dois partir » (icône = ciel à l'arrivée).
  const pinIcon = o =>
    dlg.classList.contains('move-night')
      ? '🌙'
      : dlg.dataset.want === 'water'
        ? need === 'dump'
          ? '♻️'
          : '💧'
        : o.stats
          ? skyOf(o.stats)
          : '🧭';
  function addWaterPins(options) {
    clearWaterPins();
    if (!map) return;
    waterPins = options.map((o, i) => {
      const wrap = h('div', 'water-pin-wrap'),
        pin = h('button', 'water-pin rank-' + (i + 1));
      pin.type = 'button';
      pin.append(h('span', 'water-pin-ico', pinIcon(o)), h('b', 'water-pin-n', String(i + 1)));
      pin.setAttribute('aria-label', 'N° ' + (i + 1) + ' · ' + o.d.name);
      wrap.append(pin);
      wrap.onclick = e => {
        e.stopPropagation();
        if (!reduced) setReduced(true, false); // toucher un repère réduit le panneau pour voir la carte
        focusOption(i);
      };
      return {
        o,
        pin,
        marker: new maplibregl.Marker({ element: wrap, anchor: 'bottom' }).setLngLat([o.d.lon, o.d.lat]).addTo(map)
      };
    });
  }
  // Partie de la carte visible au-dessus du panneau (ou d'une fiche ouverte par-dessus).
  function visibleBand(cover) {
    const r = map.getContainer().getBoundingClientRect(),
      top = document.querySelector('.top').getBoundingClientRect().bottom + 10,
      // #169 : le panneau monte en glissant (animation) ; offsetTop donne sa place finale, sans l'animation.
      edge = cover && cover !== dlg ? cover.getBoundingClientRect().top : dlg.offsetTop,
      bottom = Math.min(r.bottom, edge) - 10;
    return { r, top, bottom: Math.max(bottom, top + 80) };
  }
  function fitWater() {
    if (!map || !waterPins.length) return;
    const pts = waterPins.map(p => [p.o.d.lon, p.o.d.lat]);
    if (origin) pts.push([origin.lon, origin.lat]);
    watchMoves();
    ownMove = true;
    const lons = pts.map(p => p[0]),
      lats = pts.map(p => p[1]),
      b = visibleBand();
    map.fitBounds(
      [
        [Math.min(...lons), Math.min(...lats)],
        [Math.max(...lons), Math.max(...lats)]
      ],
      {
        // En haut, la hauteur d'une goutte (ancrée par sa pointe) en plus de la marge.
        padding: { top: b.top - b.r.top + 64, bottom: b.r.bottom - b.bottom + 24, left: 40, right: 40 },
        maxZoom: 15,
        duration: motion() ? 700 : 0
      }
    );
  }
  function flyToOption(i, cover) {
    const p = waterPins[i];
    if (!map || !p) return;
    const b = visibleBand(cover);
    watchMoves();
    ownMove = true;
    const goal = (b.top + b.bottom) / 2 + 24; // la goutte s'élève au-dessus du point
    if (map.getPitch()) map.jumpTo({ pitch: 0 }); // Dormir incline la carte : à plat, le décalage est exact
    map.flyTo({
      center: [p.o.d.lon, p.o.d.lat],
      zoom: Math.max(map.getZoom(), 15),
      offset: [0, goal - (b.r.top + b.r.height / 2)],
      duration: motion() ? 700 : 0
    });
    settlePin(p, i, cover);
  }
  // #210 : sur certains téléphones, la goutte finissait derrière la barre de recherche (taille de la carte vue par
  // MapLibre différente de l'écran, panneau qui bouge pendant le vol…). Une fois arrivée, on mesure où elle est
  // vraiment affichée et on recale la carte pour la mettre au milieu de la partie visible.
  let settleToken = 0;
  function settlePin(p, i, cover) {
    const token = ++settleToken;
    const check = (tries = 0) => {
      if (token !== settleToken || !dlg.open || focusedPin !== i || waterPins[i] !== p) return;
      // Carte encore en mouvement (vol, autre recadrage) : on regarde un peu plus tard, sans attendre un « moveend ».
      if (map.isMoving()) return tries < 20 && setTimeout(() => check(tries + 1), 150);
      const b = visibleBand(cover),
        pt = p.marker.getElement().getBoundingClientRect(),
        y = pt.bottom, // la pointe de la goutte (repère ancré par le bas), sur le lieu
        x = (pt.left + pt.right) / 2,
        goalY = (b.top + b.bottom) / 2 + 24,
        goalX = b.r.left + b.r.width / 2,
        dy = y - goalY,
        dx = x - goalX;
      if (Math.abs(dy) < 16 && Math.abs(dx) < 24) return;
      ownMove = true;
      map.panBy([dx, dy], { duration: motion() ? 250 : 0 });
    };
    requestAnimationFrame(() => check());
    setTimeout(() => check(), 400); // un second regard : le panneau a pu bouger entre-temps
  }
  function focusOption(i, cover, scroll = true) {
    focusedPin = i;
    waterPins.forEach((p, j) => p.pin.classList.toggle('focused', j === i));
    Array.from(cardsEl.children).forEach((c, j) => c.classList.toggle('focused', j === i));
    if (scroll)
      cardsEl.children[i]?.scrollIntoView?.({
        block: 'nearest',
        inline: 'center',
        behavior: motion() ? 'smooth' : 'auto'
      });
    flyToOption(i, cover);
  }
  // #169 : cadrer une fois le panneau rempli (cartes affichées), comme Dormir ; avant, la hauteur du panneau
  // était mesurée vide et les repères finissaient cachés dessous.
  let fitTimer = 0;
  function fitSoon() {
    cancelAnimationFrame(fitTimer);
    fitTimer = requestAnimationFrame(() => (fitTimer = requestAnimationFrame(fitWater)));
  }
  // Le panneau change de taille après coup (polices, ouverture, verdict plus long) : on recadre, tant que
  // l'utilisateur n'a pas déplacé la carte lui-même.
  let lastHeight = 0,
    resizeTimer = 0;
  new ResizeObserver(() => {
    const hgt = Math.round(dlg.getBoundingClientRect().height);
    if (Math.abs(hgt - lastHeight) < 8) return;
    lastHeight = hgt;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (!dlg.open || !waterPins.length || !ownMove) return;
      focusedPin >= 0 ? flyToOption(focusedPin) : fitWater();
    }, 120);
  }).observe(dlg);
  // #169 : glisser les cartes recentre la carte sur celle qui s'arrête au centre, comme Dormir.
  let scrollTimer = 0;
  cardsEl.addEventListener('scroll', () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      if (!waterPins.length || cardsEl.scrollWidth <= cardsEl.clientWidth + 4) return;
      const mid = cardsEl.scrollLeft + cardsEl.clientWidth / 2;
      let best = 0,
        gap = Infinity;
      [...cardsEl.children].forEach((el, n) => {
        const d = Math.abs(el.offsetLeft + el.offsetWidth / 2 - mid);
        if (d < gap) [best, gap] = [n, d];
      });
      // Revenir sur la 1re sans en avoir choisi une (nouvelle recherche) garde la vue d'ensemble.
      if (best === focusedPin || (best === 0 && focusedPin < 0) || !waterPins[best]) return;
      focusOption(best, null, false);
    }, 160);
  });
  /* ---------- 4.0.2 : accueil de Bouger ---------- */
  const INTRO_SEEN = 'charly-move-intro-seen',
    SPOTS_LINE = $('moveIntroSpots').innerHTML;
  function showIntro(on) {
    $('moveIntro').hidden = !on;
    dlg.classList.toggle('move-intro-on', on);
    if (!on) return;
    // Sans spot, Bouger n'a rien à comparer : on dit comment en ajouter.
    syncIntroSpots();
    dlg.scrollTop = 0;
  }
  // #187 : avec les aires intégrées, Bouger a de quoi comparer même sans aucun spot.
  function syncIntroSpots() {
    const li = $('moveIntroSpots');
    if (withAires) {
      const t = h('span');
      t.innerHTML = tr('move.introAires');
      li.replaceChildren(h('span', null, '◆'), t);
    } else if (SPOTS.some(d => !d.avoid)) li.innerHTML = SPOTS_LINE;
    else li.replaceChildren(h('span', null, '◆'), h('span', null, tr('move.introNoSpot')));
  }
  function dismissIntro() {
    store.set(INTRO_SEEN, true);
    showIntro(false);
  }
  /* ---------- #220 : accueil de « Je dois partir » ---------- */
  const FORCE_SEEN = 'charly-force-intro-seen';
  function showForceIntro(on) {
    $('forceIntro').hidden = !on;
    dlg.classList.toggle('force-intro-on', on);
    if (on) dlg.scrollTop = 0;
  }
  function dismissForceIntro() {
    store.set(FORCE_SEEN, true);
    showForceIntro(false);
    run();
  }
  $('forceIntroGo').onclick = dismissForceIntro;
  /* ---------- #225 : accueil du départ de nuit ---------- */
  const NIGHT_SEEN = 'charly-night-intro-seen';
  function showNightIntro(on) {
    $('nightIntro').hidden = !on;
    dlg.classList.toggle('night-intro-on', on);
    if (on) dlg.scrollTop = 0;
  }
  function dismissNightIntro() {
    store.set(NIGHT_SEEN, true);
    showNightIntro(false);
  }
  $('nightIntroGo').onclick = dismissNightIntro;
  $('moveIntroGo').onclick = dismissIntro;
  $('moveHelp').onclick = () =>
    forced && isNight() ? showNightIntro(true) : forced ? showForceIntro(true) : showIntro(true);
  // Échap / retour : on quitte l'accueil pour le verdict, sans fermer le panneau.
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && dlg.open && !$('nightIntro').hidden) {
      e.stopImmediatePropagation();
      dismissNightIntro();
      return;
    }
    if (e.key === 'Escape' && dlg.open && !$('forceIntro').hidden) {
      e.stopImmediatePropagation();
      dismissForceIntro();
      return;
    }
    if (e.key === 'Escape' && dlg.open && !$('moveIntro').hidden) {
      e.stopImmediatePropagation();
      dismissIntro();
    }
  });
  $('compareOpen').onclick = () => open('sun');
  Charly.move = {
    open,
    close,
    get isOpen() {
      return dlg.open;
    },
    get want() {
      return want;
    },
    get intro() {
      return !$('moveIntro').hidden;
    },
    get reduced() {
      return reduced;
    },
    setReduced,
    toggleSize: () => setReduced(!reduced),
    // #217 : Bouge demain ! compare les mêmes aires intégrées, avec le même choix « 🚐 + aires ».
    nearestAires: from => nearestAires(from).map(x => x.d),
    get withAires() {
      return withAires;
    }
  };
  $('compareClose').onclick = close;
  dlg.addEventListener('cancel', e => {
    e.preventDefault();
    close();
  });
  onBack(60, () => {
    if (!dlg.open) return false;
    if (!$('moveIntro').hidden) {
      dismissIntro();
      return true;
    }
    if (!$('forceIntro').hidden) {
      dismissForceIntro();
      return true;
    }
    if (!$('nightIntro').hidden) {
      dismissNightIntro();
      return true;
    }
    // #55 : le retour réduit d'abord le panneau, puis le ferme.
    if (!reduced) setReduced(true);
    else close();
    return true;
  });

  const fmtHours = v => {
    const r = Math.round(v * 2) / 2;
    return tr('move.goodHours', { n: Math.ceil(r), h: r }); // 1,5 → « bonnes heures », comme avant
  };
  function skyOf(s) {
    if (s.probMax >= 60 && s.rain >= 1) return '🌧️';
    const r = s.hours ? s.sunHours / s.hours : 0;
    return r > 0.6 ? '☀️' : r > 0.3 ? '⛅' : '☁️';
  }
  const brief = s =>
    skyOf(s) +
    ' ' +
    tr('move.brief', {
      t: Math.round(s.tMax),
      sun: Math.round(s.sunHours),
      rain: Math.round(s.probMax),
      gust: Math.round(s.gustMax)
    });
  const hourLabel = h => CharlyI18n.clock(Math.floor(h), h % 1 ? 30 : 0);
  const bandLabel = b => tr('move.band.' + b.id);

  function openSpot(d) {
    const i = SPOTS.findIndex(s => s.id === d.id);
    if (i < 0) return;
    const chosen = when;
    close();
    day = chosen;
    hour = chosen ? 12 : new Date().getHours();
    followNow = !chosen;
    syncControls();
    if (activeUniverse()) $('weatherMode').click();
    showSpots = true;
    store.set('charly-show-spots', true);
    applySpotsVisibility();
    selectSpot(i, { from: origin }); // #182 : le spot et le point de départ, ensemble sur la carte
  }

  let lastPlan = null;
  function render(p) {
    lastPlan = p;
    verdictEl.hidden = false;
    verdictEl.dataset.verdict = p.verdict;
    const here = h(
      'p',
      'move-here',
      tr('common.colon', {
        name: tr(when ? 'move.hereTomorrow' : 'move.hereToday', { h: hourLabel(Math.ceil(p.depart)) }),
        text: brief(p.here)
      })
    );
    if (p.ending) {
      const left = p.here.hours;
      verdictEl.dataset.verdict = 'stay';
      const tomorrow = btn('move-tomorrow', tr('move.seeTomorrow'), () =>
        $('moveWhen').querySelector('[data-when="1"]').click()
      );
      verdictEl.replaceChildren(
        h('strong', 'move-word', tr('move.stay')),
        h('p', 'move-sentence', left ? tr('move.ending', { n: left }) : tr('move.nightFallen')),
        verdictButtons(tomorrow, forceBtn())
      );
      cardsEl.replaceChildren();
      return;
    }
    if (p.verdict === 'move') {
      const b = p.best;
      verdictEl.replaceChildren(
        h('strong', 'move-word', tr('move.go')),
        h(
          'p',
          'move-sentence',
          tr('move.goSentence', {
            name: b.d.name,
            drive: M.duration(b.drive),
            facts: b.facts.join(', '),
            gain: fmtHours(b.gain)
          })
        ),
        here
      );
      renderCards(p);
      heroize(p, here);
      showTrip(p);
      return;
    } else {
      const r = p.runnerUp;
      const why = !p.compared
        ? SPOTS.some(d => !d.avoid) || withAires
          ? tr('move.noneInRange', { drive: M.duration(3.5) })
          : tr('move.noSpotYet')
        : r && Math.round(r.gain * 2) / 2 > 0 // #44 : un gain arrondi à 0 ne fait pas « 0 bonne heure »
          ? tr('move.runnerUp', { name: r.d.name, drive: M.duration(r.drive), gain: fmtHours(r.gain) })
          : tr('move.nowhereBetter', { n: p.compared }) +
            ' ' +
            (p.here.quality < 35 ? tr('move.greyEverywhere') : tr('move.enjoy'));
      verdictEl.replaceChildren(
        h('strong', 'move-word', tr('move.stay')),
        h('p', 'move-sentence', why),
        here,
        verdictButtons(p.compared ? forceBtn() : null)
      );
    }
    renderCards(p);
  }

  /* ---------- #188 : frise « Ici / Là-bas », heure par heure, selon le critère du calque ---------- */
  // Soleil : le ciel en pictogramme ; pluie : le risque en % ; vent : les rafales ; température : les degrés.
  function cellText(r, want) {
    if (want === 'dry') return String(Math.round(r.prob));
    if (want === 'calm') return String(Math.round(r.gust));
    if (want === 'mild') return Math.round(r.t) + '°';
    if (r.code >= 51 || r.rain >= 0.3) return '🌧️';
    return r.sun >= 0.6 ? '☀️' : r.sun >= 0.3 ? '⛅' : '☁️';
  }
  function friseGain(p, b) {
    const from = Math.ceil(p.depart),
      here = M.series(p.hereData, p.date, from, p.want, p.ideal, ForecastTime.hourIndex),
      there = M.series(b.data, p.date, from, p.want, p.ideal, ForecastTime.hourIndex);
    // Soleil : le même compte que la phrase du verdict (« +7 h de soleil »), pour ne pas dire deux chiffres.
    const n =
      p.want === 'sun'
        ? Math.round(b.stats.sunHours - p.here.sunHours)
        : M.goodHours(there, p.want, b.arrive) - M.goodHours(here, p.want, from);
    return {
      from,
      here,
      there,
      n,
      text:
        n >= 1 ? tr(p.want === 'sun' ? 'move.fact.sun' : 'move.frise.gain.' + p.want, { n }) : '+' + fmtHours(b.gain)
    };
  }
  function frise(p, b) {
    if (!p.hereData || !b.data) return null;
    const { from, here, there, n, text } = friseGain(p, b),
      want = p.want,
      key = M.part(want);
    if (!here.length || here.length !== there.length) return null;
    const wrap = h('div', 'move-frise');
    wrap.dataset.crit = want;
    const grid = h('div', 'move-frise-grid');
    grid.style.setProperty('--n', here.length);
    grid.setAttribute('role', 'img');
    grid.setAttribute(
      'aria-label',
      tr('move.frise.aria', {
        here: M.goodHours(here, want, from),
        there: M.goodHours(there, want, b.arrive),
        h: hourLabel(b.arrive)
      })
    );
    const row = (label, rows, road) => {
      grid.append(h('b', 'move-frise-label', label));
      let van = false;
      for (const x of rows) {
        const c = h('span', 'move-frise-cell');
        if (road && x.h < b.arrive) {
          c.classList.add('road');
          if (!van) c.textContent = '🚐';
          van = true;
          c.title = hourLabel(x.h) + ' · ' + tr('move.frise.road');
        } else if (x.night || !x.r) {
          c.classList.add('off');
          c.textContent = '·';
        } else {
          const v = x.r[key];
          c.classList.add(v >= M.GOOD ? 'good' : v >= 0.3 ? 'mid' : 'bad');
          c.textContent = cellText(x.r, want);
          c.title = hourLabel(x.h) + ' · ' + c.textContent;
        }
        grid.append(c);
      }
    };
    row(tr('move.here'), here, false);
    row(tr('move.there'), there, true);
    grid.append(h('span', 'move-frise-hour'));
    for (const x of here) grid.append(h('small', 'move-frise-hour', x.h % 2 ? '' : tr('time.hourShort', { h: x.h })));
    const end = M.goodUntil(there, want, b.arrive);
    const say = h(
      'p',
      'move-frise-say',
      '🚐 ' +
        tr('move.frise.arrive', { h: hourLabel(b.arrive) }) +
        (end ? ' · ' + tr('move.frise.until.' + want, { h: hourLabel(end) }) : '') +
        ' '
    );
    say.append(h('span', 'move-frise-gain' + (n >= 1 ? '' : ' generic'), text));
    wrap.append(h('small', 'move-frise-title', tr('move.frise.title.' + want)), grid, say);
    return wrap;
  }

  /* ---------- #188 : le trajet sur la carte (flèche qui se dessine du départ vers le spot gagnant) ---------- */
  const TRIP = 'move-trip';
  let tripMarkers = [],
    tripAnim = 0;
  function clearTrip() {
    cancelAnimationFrame(tripAnim);
    for (const m of tripMarkers) m.remove();
    tripMarkers = [];
    if (!map) return;
    try {
      for (const l of [TRIP + '-halo', TRIP + '-from', TRIP + '-casing', TRIP + '-line'])
        if (map.getLayer(l)) map.removeLayer(l);
      if (map.getSource(TRIP)) map.removeSource(TRIP);
      if (map.getSource(TRIP + '-pts')) map.removeSource(TRIP + '-pts');
    } catch {
      /* style en cours de rechargement */
    }
  }
  // Une courbe douce (Bézier) plutôt qu'une ligne droite : on lit mieux le sens, et ce n'est pas un itinéraire.
  function curve(a, z, steps = 48) {
    const dx = z.lon - a.lon,
      dy = z.lat - a.lat,
      c = { lon: (a.lon + z.lon) / 2 - dy * 0.22, lat: (a.lat + z.lat) / 2 + dx * 0.22 };
    const out = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps,
        u = 1 - t;
      out.push([u * u * a.lon + 2 * u * t * c.lon + t * t * z.lon, u * u * a.lat + 2 * u * t * c.lat + t * t * z.lat]);
    }
    return out;
  }
  const line = pts => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: pts }, properties: {} });
  function frameTrip(b) {
    if (!map || !origin || !b) return;
    const band = visibleBand();
    watchMoves();
    ownMove = true;
    map.fitBounds(
      [
        [Math.min(origin.lon, b.d.lon), Math.min(origin.lat, b.d.lat)],
        [Math.max(origin.lon, b.d.lon), Math.max(origin.lat, b.d.lat)]
      ],
      {
        padding: { top: band.top - band.r.top + 60, bottom: band.r.bottom - band.bottom + 50, left: 70, right: 70 },
        maxZoom: 13,
        pitch: 0,
        duration: motion() ? 700 : 0
      }
    );
  }
  function drawTrip(p, label) {
    clearTrip();
    const b = p.best;
    if (!map || !origin || !b || !map.isStyleLoaded?.()) return;
    const pts = curve(origin, b.d);
    try {
      map.addSource(TRIP, { type: 'geojson', data: line(pts.slice(0, 2)) });
      map.addSource(TRIP + '-pts', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: [
            { type: 'Feature', geometry: { type: 'Point', coordinates: [b.d.lon, b.d.lat] }, properties: { k: 'to' } },
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [origin.lon, origin.lat] },
              properties: { k: 'from' }
            }
          ]
        }
      });
      map.addLayer({
        id: TRIP + '-halo',
        type: 'circle',
        source: TRIP + '-pts',
        filter: ['==', ['get', 'k'], 'to'],
        paint: { 'circle-radius': 38, 'circle-color': '#ffd75e', 'circle-opacity': 0.55, 'circle-blur': 0.9 }
      });
      map.addLayer({
        id: TRIP + '-from',
        type: 'circle',
        source: TRIP + '-pts',
        filter: ['==', ['get', 'k'], 'from'],
        paint: { 'circle-radius': 26, 'circle-color': '#5b6b80', 'circle-opacity': 0.28, 'circle-blur': 0.4 }
      });
      map.addLayer({
        id: TRIP + '-casing',
        type: 'line',
        source: TRIP,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#fff', 'line-width': 7, 'line-opacity': 0.9 }
      });
      map.addLayer({
        id: TRIP + '-line',
        type: 'line',
        source: TRIP,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#e8508a', 'line-width': 4, 'line-dasharray': [2, 1.6] }
      });
    } catch {
      clearTrip();
      return;
    }
    // Le ciel au bout de la flèche, et l'étiquette « 35 min · +5 h de soleil » au milieu de la courbe.
    const sky = h('span', 'move-trip-sky', skyOf(b.stats));
    sky.setAttribute('aria-hidden', 'true');
    const chip = h('span', 'move-trip-chip', M.duration(b.drive) + ' · ' + label);
    chip.setAttribute('aria-hidden', 'true');
    const mid = pts[Math.floor(pts.length / 2)];
    // Ciel au départ, et pointe de flèche orientée selon la fin de la courbe (cap vers le nord).
    const fromSky = h('span', 'move-trip-sky from', skyOf(p.here));
    fromSky.setAttribute('aria-hidden', 'true');
    const tip = h('span', 'move-trip-tip');
    tip.setAttribute('aria-hidden', 'true');
    const [a1, a2] = pts.slice(-2).map(([lon, lat]) => ({ lon, lat })),
      rot = (Math.atan2((a2.lon - a1.lon) * Math.cos((a2.lat * Math.PI) / 180), a2.lat - a1.lat) * 180) / Math.PI;
    tripMarkers = [
      new maplibregl.Marker({ element: fromSky, anchor: 'bottom', offset: [0, -12] })
        .setLngLat([origin.lon, origin.lat])
        .addTo(map),
      new maplibregl.Marker({ element: tip, rotation: rot, rotationAlignment: 'map' })
        .setLngLat(pts[pts.length - 1])
        .addTo(map),
      new maplibregl.Marker({ element: sky, anchor: 'bottom', offset: [0, -14] })
        .setLngLat([b.d.lon, b.d.lat])
        .addTo(map),
      new maplibregl.Marker({ element: chip, anchor: 'top', offset: [0, 10] }).setLngLat(mid).addTo(map)
    ];
    const src = map.getSource(TRIP);
    if (!motion()) {
      src.setData(line(pts));
      return;
    }
    chip.classList.add('later');
    tip.classList.add('later');
    const t0 = performance.now(),
      DUR = 900;
    const step = now => {
      const k = Math.min(1, (now - t0) / DUR),
        e = 1 - (1 - k) ** 3;
      if (!map.getSource(TRIP)) return;
      src.setData(line(pts.slice(0, Math.max(2, Math.ceil(e * pts.length)))));
      if (k < 1) tripAnim = requestAnimationFrame(step);
      else {
        chip.classList.remove('later');
        tip.classList.remove('later');
      }
    };
    tripAnim = requestAnimationFrame(step);
  }
  // Le « moment carte » : à la première réponse « Bouge ! » d'une ouverture, le panneau s'abaisse le temps de voir
  // la flèche, puis remonte (sauf si l'utilisateur a choisi le panneau réduit, ou touche quelque chose entre-temps).
  let revealed = false,
    revealTimer = 0;
  function endReveal() {
    clearTimeout(revealTimer);
    if (!dlg.classList.contains('move-reveal')) return;
    dlg.classList.remove('move-reveal');
    if (!reduced) dlg.classList.remove('reduced');
  }
  dlg.addEventListener('pointerdown', endReveal, true);
  function showTrip(p) {
    const b = p.best;
    if (!map || !origin || !b) return;
    const label = friseGain(p, b).text;
    const go = () => {
      frameTrip(b);
      drawTrip(p, label);
    };
    if (revealed || reduced || !motion()) {
      if (reduced) requestAnimationFrame(go);
      else drawTrip(p, label);
      return;
    }
    revealed = true;
    dlg.classList.add('move-reveal', 'reduced');
    setTimeout(go, 320); // le panneau a fini de descendre : la bande visible est la bonne
    revealTimer = setTimeout(endReveal, 2600);
  }

  /* ---------- Refonte : la meilleure destination dans le bloc « Bouge ! » ---------- */
  // La carte du meilleur spot rejoint le verdict (même élément, mêmes boutons), avec la comparaison ici / là-bas
  // et une petite boussole dont l'aiguille cherche puis pointe vers lui. Les autres suivent, sous un titre.
  function heroize(p, here) {
    const card = cardsEl.querySelector('.move-card.best'),
      b = p.best;
    if (!card || !b?.stats) return;
    const grid = frise(p, b);
    if (grid) card.querySelector('.move-actions').before(grid);
    else {
      const H = p.here,
        T = b.stats,
        sunMax = Math.max(1, H.sunHours, T.sunHours),
        gustMax = Math.max(40, H.gustMax, T.gustMax);
      const bars = h('div', 'move-bars');
      bars.append(
        h('span'),
        h('span', 'move-bars-head', tr('move.here')),
        h('span', 'move-bars-head', tr('move.there'))
      );
      const bar = (v, max, text) => {
        const el = h('span', 'move-bar');
        const fill = h('i');
        fill.style.width = Math.round(Math.max(0, Math.min(1, v / max)) * 100) + '%';
        el.append(fill, h('small', null, text));
        return el;
      };
      for (const [label, a, z, max, fmt] of [
        ['☀️ ' + tr('app.sun'), H.sunHours, T.sunHours, sunMax, v => tr('time.h', { h: Math.round(v) })],
        ['💧 ' + tr('wx.rain'), H.probMax, T.probMax, 100, v => tr('move.pct', { n: Math.round(v) })],
        ['💨 ' + tr('alert.gusts'), H.gustMax, T.gustMax, gustMax, v => Math.round(v) + ' km/h']
      ])
        bars.append(h('span', 'move-bars-label', label), bar(a, max, fmt(a)), bar(z, max, fmt(z)));
      card.querySelector('.move-actions').before(bars);
    }
    card.classList.add('move-hero-card');
    verdictEl.insertBefore(card, here);
    if (origin && typeof CharlyHeading === 'object') {
      const deg = Math.round(CharlyHeading.bearing(origin, b.d)),
        dir = tr('heading.' + (Math.round(deg / 45) % 8)),
        label = tr('move.compass', { dir, name: b.d.name });
      const c = h('span', 'move-compass');
      c.setAttribute('role', 'img');
      c.setAttribute('aria-label', label);
      c.title = label;
      c.style.setProperty('--b', deg + 'deg');
      c.innerHTML =
        '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fff"/>' +
        '<path d="M12 2.4v1.8M12 19.8v1.8M2.4 12h1.8M19.8 12h1.8" stroke="#b9467e" stroke-width="1.3" stroke-linecap="round"/>' +
        '<g class="needle"><path d="M12 4 15.4 12H8.6z" fill="#e0342f"/><path d="M12 20 8.6 12h6.8z" fill="#26286b"/>' +
        '<circle cx="12" cy="12" r="1.3" fill="#fff"/></g></svg>';
      verdictEl.prepend(c);
    }
    if (cardsEl.querySelector('.move-card')) cardsEl.prepend(h('div', 'section-title move-others', tr('move.others')));
  }

  /* ---------- #28 : « Je dois partir » ---------- */
  const verdictButtons = (...b) => {
    const row = h('div', 'move-verdict-actions');
    row.append(...b.filter(Boolean));
    return row;
  };
  const forceBtn = () =>
    btn(
      'move-force',
      tr('move.mustLeave'),
      () => {
        forced = true;
        // #220 : la première fois, un écran explique ce mode avant les propositions (la nuit : celui de #225).
        if (!store.get(FORCE_SEEN, false) && !isNight()) showForceIntro(true);
        else run();
      },
      tr('move.mustLeave.aria')
    );
  function renderForced(f) {
    verdictEl.hidden = false;
    verdictEl.dataset.verdict = 'forced';
    const back = btn('move-force', tr('move.back'), () => {
      forced = false;
      run();
    });
    const b = f.best;
    let word, sentence;
    if (!b) {
      word = tr('move.forced.none');
      sentence =
        SPOTS.some(d => !d.avoid) || withAires
          ? tr('move.forced.noneInRange', { drive: M.duration(3.5) })
          : tr('move.forced.noSpotYet');
    } else {
      const v = { name: b.d.name, drive: M.duration(b.drive), facts: b.facts.join(', ') },
        c = !b.stats
          ? 'nearest'
          : b.nextDay
            ? 'tomorrow'
            : b.vs === 'better'
              ? 'better'
              : b.vs === 'worse'
                ? 'worse'
                : 'same';
      word = tr('move.forced.' + c);
      sentence = tr('move.forced.' + c + '.text', v);
    }
    verdictEl.replaceChildren(h('strong', 'move-word', word), h('p', 'move-sentence', sentence), verdictButtons(back));
    renderCards(f);
    // #59 : les propositions sur la carte, numérotées comme leurs cartes (comme l'onglet Eau).
    if (!f.options.length) return;
    addWaterPins(f.options);
    fitSoon();
  }

  /* ---------- 4.5 (#88) : partir de nuit ---------- */
  // Délogé à 3 h du matin : pas de pari sur le soleil de demain, le lieu de nuit le plus proche, tout de suite.
  // Rien n'attend le réseau : tes spots de nuit, les aires intégrées et les prévisions déjà enregistrées.
  // Écran sombre, gros boutons ; « 🧭 Y aller » directement dans le verdict.
  const isNight = (d = new Date()) => d.getHours() >= 21 || d.getHours() < 6;
  const nightKind = k => tr(k === 'spot' ? 'move.yourSpot' : 'move.kind.' + k);
  // Barres Android (état et navigation) en sombre avec la feuille de nuit, rendues au thème à la fermeture.
  const nightBars = on => {
    try {
      window.CharlyBridge?.appearance(on || document.documentElement.dataset.theme === 'dark');
    } catch {}
  };
  dlg.addEventListener('close', () => dlg.classList.contains('move-night') && nightBars(false));
  function syncNight() {
    const on = forced && want === 'sun' && isNight();
    dlg.classList.toggle('move-night', on);
    nightBars(on);
    // Le titre de nuit remplace celui de Bouger, puis lui rend la place (l'Eau garde le sien, « vidange » compris).
    if (on) $('moveTitle').textContent = tr('move.night.title');
    else if ($('moveTitle').textContent === tr('move.night.title')) $('moveTitle').textContent = title(want);
    $('moveNightGo').hidden = !(want === 'sun' && isNight() && !forced);
    syncCrit();
  }
  $('moveNightGo').onclick = () => {
    forced = true;
    run();
  };
  function nightOf(c) {
    const h = new Date().getHours(),
      data = cached.get(key(c))?.data;
    return data
      ? CharlyNight.nightStats(data, isoDay(h < 6 ? -1 : 0), isoDay(h < 6 ? 0 : 1), ForecastTime.hourIndex)
      : null;
  }
  function nightCandidates() {
    const N = CharlyNight,
      spots = SPOTS.filter(d => N.sleepSpot(d)).map(d => ({
        lat: d.lat,
        lon: d.lon,
        name: d.name,
        country: d.country,
        kind: 'spot',
        favorite: !!d.favorite,
        spot: d
      }));
    const aires = (Charly.aires?.places || [])
      .filter(
        p => (p.kind === 'aire' || p.kind === 'parking') && !(typeof Vehicle === 'object' && Vehicle.problems(p).length)
      )
      .filter(p => !spots.some(d => Math.abs(d.lat - p.lat) < 0.002 && M.distance(d, p) < 0.1))
      .map(p => ({ lat: p.lat, lon: p.lon, name: p.name, kind: p.kind, place: p }));
    return [...spots, ...aires].map(c => ({ ...c, night: nightOf(c) }));
  }
  const nightLine = n => {
    if (!n) return '';
    const g = Math.round(n.gust ?? n.wind ?? 0),
      wet = n.rain >= 0.2 || (n.prob ?? 0) >= 35;
    return (
      (g > 50
        ? '🌬️ ' + tr('app.gusts', { n: g })
        : g > 30
          ? '💨 ' + tr('app.gusts', { n: g })
          : '🍃 ' + tr('move.calm')) +
      ' · ' +
      (wet ? '🌧️ ' + CharlyI18n.num(n.rain) + ' mm' : '☂️ ' + tr('app.dry')) +
      ' · 🌡️ ' +
      Math.round(n.tmin) +
      '°'
    );
  };
  async function runNight() {
    // #225 : la première fois, un écran explique le départ de nuit ; le calcul continue derrière.
    if (!store.get(NIGHT_SEEN, false)) showNightIntro(true);
    const id = runId;
    status.textContent = tr('move.night.searching');
    if (Charly.aires) await Charly.aires.load();
    if (id !== runId) return;
    let f = M.nightEscape({ origin, candidates: nightCandidates(), bias: biasFrom(heading()) });
    renderNight(f);
    const say = extra =>
      (status.textContent =
        tr('move.night.title') +
        ' · ' +
        tr('move.night.count', { n: f.compared }) +
        extra +
        (extra.endsWith('…') ? '' : '.'));
    say(navigator.onLine === false ? ' · ' + tr('move.night.offline') : '');
    // Avec du réseau : la nuit des lieux proposés est mise à jour, sans rien faire attendre.
    const pending = f.options.map(o => o.d).filter(c => stale(c, FRESH_MOVE));
    if (!pending.length || navigator.onLine === false) return;
    say(' · ' + tr('move.night.updating'));
    controller = new AbortController();
    try {
      await fetchMany(pending, controller.signal);
    } catch {
      if (id === runId) say(' · ' + tr('move.night.weak'));
      return;
    }
    if (id !== runId) return;
    controller = null;
    f = M.nightEscape({ origin, candidates: nightCandidates(), bias: biasFrom(heading()) });
    renderNight(f);
    say('');
  }
  function renderNight(f) {
    verdictEl.hidden = false;
    verdictEl.dataset.verdict = 'night';
    const back = btn('move-force', tr('move.back'), () => {
      forced = false;
      run();
    });
    const b = f.best;
    if (!b) {
      verdictEl.replaceChildren(
        h('strong', 'move-word', tr('move.night.none')),
        h('p', 'move-sentence', tr('move.night.noneText', { drive: M.duration(3.5) })),
        verdictButtons(back)
      );
      cardsEl.replaceChildren();
      clearWaterPins();
      return;
    }
    const go = btn(
      'primary move-night-go',
      tr('app.goThere'),
      () => navigateTo(b.d),
      tr('move.goTo', { name: b.d.name })
    );
    verdictEl.replaceChildren(
      h('strong', 'move-word', '🌙 ' + b.d.name),
      h(
        'p',
        'move-sentence',
        tr('move.night.at', { drive: M.duration(b.drive) }) +
          ' · ' +
          nightKind(b.d.kind) +
          (b.d.favorite ? ' ★' : '') +
          (b.rough ? ' · ' + tr('move.night.rough') : '') +
          (f.far ? ' · ' + tr('move.night.far') : '') +
          '.'
      ),
      verdictButtons(go, back)
    );
    cardsEl.replaceChildren();
    f.options.forEach((o, i) => {
      const card = h('article', 'move-card move-night-card');
      if (o === b) card.classList.add('best');
      const head = h('div', 'move-card-head');
      head.append(
        h('span', 'move-band', tr('move.drive', { drive: M.duration(o.drive) })),
        h('span', 'move-sky move-rank', '🌙 ' + (i + 1))
      );
      const actions = h('div', 'move-actions');
      actions.append(
        btn('primary', tr('app.goThere'), () => navigateTo(o.d), tr('move.goTo', { name: o.d.name })),
        btn('', tr('move.seeOnMap'), () => focusOption(i), tr('move.seeOnMap.aria', { name: o.d.name }))
      );
      card.onclick = e => !e.target.closest('button') && focusOption(i);
      card.append(
        head,
        h('strong', 'move-name', o.d.name),
        metaLine(
          nightKind(o.d.kind) + (o.d.favorite ? ' ★' : '') + ' · ' + tr('move.crowFlies', { km: Math.round(o.km) }),
          o
        ),
        h('small', 'move-stats', nightLine(o.d.night) || tr('move.night.noForecast'))
      );
      card.append(actions);
      cardsEl.append(card);
    });
    addWaterPins(f.options);
    fitSoon();
  }

  function renderCards(p) {
    cardsEl.replaceChildren();
    p.options.forEach((o, i) => {
      const card = h('article', 'move-card');
      card.dataset.band = o.band.id;
      if (o === p.best) card.classList.add('best');
      const head = h('div', 'move-card-head');
      head.append(
        h('span', 'move-band', bandLabel(o.band) + ' · ' + M.duration(o.drive)),
        p.verdict === 'forced'
          ? h('span', 'move-sky move-rank', pinIcon(o) + ' ' + (i + 1)) // #59 : même numéro que sur la carte
          : h('span', 'move-sky', o.stats ? skyOf(o.stats) : '❔')
      );
      const facts = h('div', 'move-facts');
      for (const f of o.facts) facts.append(h('span', null, f));
      // #28 : en mode « je dois partir », chaque option dit franchement ce qu'elle vaut face à ici.
      if (p.verdict === 'forced' && !o.facts.length)
        facts.append(
          h('span', 'move-vs ' + (o.vs || 'none'), tr(o.nextDay ? 'move.vs.tomorrow' : 'move.vs.' + (o.vs || 'none')))
        );
      const go = btn(
        'primary',
        tr('app.goThere'),
        () => {
          CharlyLearn.recordGo(o.stats); // #193 : un choix, avec la météo prévue à l'arrivée
          navigateTo(o.d);
        },
        tr('move.goTo', { name: o.d.name })
      );
      const see = btn(
        '',
        tr('move.seeWeather'),
        () => (o.d.aire ? openAire(o.d) : openSpot(o.d)),
        tr('move.seeWeather.aria', { name: o.d.name })
      );
      if (p.verdict === 'forced') card.onclick = e => !e.target.closest('button') && focusOption(i);
      const onSite = o.stats
        ? tr('common.colon', { name: tr(o.nextDay ? 'move.onSiteTomorrow' : 'move.onSite'), text: brief(o.stats) })
        : tr('move.noForecastThere');
      const actions = h('div', 'move-actions');
      actions.append(go, see);
      if (o.d.aire) {
        card.classList.add('move-aire');
        actions.append(
          btn('move-adopt', tr('aires.adopt'), () => adoptAire(o), tr('move.adopt.aria', { name: o.d.name }))
        );
      }
      card.append(
        head,
        ...(o.d.aire ? [h('span', 'move-found', tr('move.found.' + o.d.aire.kind))] : []),
        h('strong', 'move-name', o.d.name),
        metaLine(
          (o.d.country ? o.d.country + ' · ' : '') +
            tr('move.crowFlies', { km: Math.round(o.km) }) +
            ' · ' +
            tr('move.arrival', { h: hourLabel(o.arrive) }),
          o
        ),
        facts,
        h('small', 'move-stats', onSite),
        actions
      );
      cardsEl.append(card);
    });
  }

  /* ---------- « Besoin d'eau » ---------- */
  const WATER_WORDS = /(^|[^\p{L}])(eau|water|agua|acqua|wasser|vidange|fontaine|robinet|borne)([^\p{L}]|$)/iu;
  // 4.0.2 : puces de l'onglet Eau. On cherche de l'eau OU une vidange ; « Gratuit » écarte ce qui est payant
  // ou au prix inconnu (comme dans « Où dort-on »). Tes spots restent, sauf si leur case « Payant » est cochée.
  const DUMP_WORDS =
    /(^|[^\p{L}])(vidange|dump|sanitary|vaciado|scarico|entsorgung|eaux grises|wc chimique)([^\p{L}]|$)/iu;
  let need = store.get('charly-water-need') === 'dump' ? 'dump' : 'water',
    freeOnly = store.get('charly-water-free') === true;
  const NEED = {
    water: { words: WATER_WORDS },
    dump: { words: DUMP_WORDS }
  };
  function syncNeed() {
    press('waterNeed', 'need', need);
    if (dlg.dataset.want === 'water') $('moveTitle').textContent = title(need === 'dump' ? 'dump' : 'water');
    $('waterFree').setAttribute('aria-pressed', String(freeOnly));
  }
  for (const b of $('waterNeed').querySelectorAll('button'))
    b.onclick = () => {
      need = b.dataset.need;
      store.set('charly-water-need', need);
      syncNeed();
      run();
    };
  $('waterFree').onclick = () => {
    freeOnly = !freeOnly;
    store.set('charly-water-free', freeOnly);
    syncNeed();
    run();
  };
  syncNeed();
  const placeOk = p =>
    (need === 'dump' ? AiresData.has(p, 'dump') || p.kind === 'vidange' : AiresData.has(p, 'water')) &&
    (!freeOnly || AiresData.has(p, 'free'));
  const near = (a, b, km) => Math.abs(a.lat - b.lat) < 0.01 && M.distance(a, b) < km;
  async function waterPlaces() {
    const A = Charly.aires;
    if (A) await A.load();
    // #12 : une aire trop basse ou interdite à ton poids n'est pas proposée.
    const pub = (A?.places || []).filter(
      p => placeOk(p) && !(typeof Vehicle === 'object' && Vehicle.problems(p).length)
    );
    const mine = SPOTS.filter(
      d =>
        !d.avoid &&
        !(freeOnly && d.paid) &&
        (NEED[need].words.test([d.name, d.description, d.category].join(' ')) || pub.some(p => near(p, d, 0.08)))
    );
    return [
      ...mine.map(d => ({
        lat: d.lat,
        lon: d.lon,
        name: d.name,
        country: d.country,
        spot: d,
        facts: [tr('move.yourSpot'), tr('move.fact.' + need)]
      })),
      ...pub
        .filter(p => !mine.some(d => near(p, d, 0.08)))
        .map(p => ({ lat: p.lat, lon: p.lon, name: p.name, place: p, facts: AiresData.facts(p) }))
    ];
  }
  // Secours en ligne (3.9) : peu ou pas d'eau connue à moins d'une demi-heure → robinets et bornes OSM autour,
  // via Postpass comme « Points d'eau ». Ne bloque jamais : 20 s au plus, et la cause d'un échec est dite.
  // 4.5 (#91) : la zone est gardée (WaterOffline) ; moins de 7 jours → pas de requête ; sans réseau → on la relit.
  async function waterOnline(signal) {
    if (typeof WaterData !== 'object') return { state: 'skipped', places: [] };
    const W = typeof WaterOffline === 'object' ? WaterOffline : null,
      dlat = 0.35,
      dlon = dlat / Math.cos((origin.lat * Math.PI) / 180),
      box = [origin.lon - dlon, origin.lat - dlat, origin.lon + dlon, origin.lat + dlat];
    if (W) await W.ready;
    const keep = list =>
      list
        .filter(w => (w.cat === 'potable' || w.cat === 'fill') && !(freeOnly && w.tags?.fee === 'yes'))
        .map(w => ({
          lat: w.lat,
          lon: w.lon,
          name: w.name,
          water: w,
          facts: [tr(w.cat === 'fill' ? 'move.fact.fill' : 'move.fact.potable')]
        }));
    const stored = state =>
      W && W.around(box).length ? { state, places: keep(W.points(box)), at: W.since(box) } : null;
    if (W && W.covered(box, W.FRESH)) return stored('stored');
    if (navigator.onLine === false) return stored('stored-offline') || { state: 'offline', places: [] };
    const c = new AbortController(),
      stopIt = () => c.abort();
    signal.addEventListener('abort', stopIt);
    const t = setTimeout(stopIt, 20000);
    try {
      if (W) return { state: 'ok', places: keep(await W.download(box, c.signal)) };
      const r = await fetch(
        'https://postpass.geofabrik.de/api/interpreter?' + new URLSearchParams({ data: WaterData.sql(box) }),
        { signal: c.signal }
      );
      if (!r.ok) throw Error('HTTP ' + r.status);
      return { state: 'ok', places: keep(WaterData.detailed(await r.json())) };
    } catch {
      if (signal.aborted) return { state: 'aborted', places: [] };
      return stored('stored-down') || { state: 'down', places: [] };
    } finally {
      clearTimeout(t);
      signal.removeEventListener('abort', stopIt);
    }
  }
  // #54 : « Voir la fiche » garde le panneau (réduit) et ses repères, zoome sur la goutte et la met en évidence,
  // au-dessus de la fiche ; en fermant la fiche, on retrouve les trois suggestions.
  function showPlace(o, i) {
    if (o.spot) return openSpot(o.spot);
    if (!reduced) setReduced(true, false);
    if (o.place && Charly.aires?.detail) {
      const sheet = $('airesDialog');
      sheet.classList.add('from-water'); // fond transparent : la goutte reste nette au-dessus de la fiche
      sheet.addEventListener('close', () => sheet.classList.remove('from-water'), { once: true });
      Charly.aires.detail(o.place);
      requestAnimationFrame(() => focusOption(i, sheet.open ? sheet : null));
    } else focusOption(i);
  }
  // Pourquoi on n'a rien (ou peu) : dit en clair plutôt qu'un « rien » muet.
  function waterWhy(online, noBundle) {
    const out = [];
    if (noBundle) out.push(tr('move.why.noBundle'));
    if (online === 'down') out.push(tr('move.why.down'));
    // #165 : alertes en pause, l'écran « Hors connexion » n'est pas joignable : pas de renvoi vers lui.
    if (online === 'offline') out.push(tr(Charly.alertsPaused ? 'move.why.offlineSoon' : 'move.why.offline'));
    return out;
  }
  function renderWater(p, briefs, why) {
    verdictEl.hidden = false;
    cardsEl.replaceChildren();
    const b = p.options[0];
    if (!b) {
      verdictEl.dataset.verdict = 'stay';
      verdictEl.replaceChildren(
        h('strong', 'move-word', tr('move.' + need + '.' + (freeOnly ? 'noneFree' : 'none'))),
        h(
          'p',
          'move-sentence',
          (why.length
            ? tr('move.water.partial', { why: why.join(', ') })
            : tr(freeOnly ? 'move.water.nothingFree' : 'move.water.nothing', { drive: M.duration(3.5) })) +
            ' ' +
            (freeOnly ? tr('move.water.tryPaid') + ' ' : '') +
            tr('move.' + need + '.tip')
        )
      );
      return;
    }
    verdictEl.dataset.verdict = 'water';
    addWaterPins(p.options);
    fitSoon();
    verdictEl.replaceChildren(
      h('strong', 'move-word', tr('move.' + need + '.found', { drive: M.duration(b.drive) })),
      h('p', 'move-sentence', tr('common.colon', { name: b.d.name, text: b.d.facts.join(' · ') }) + '.')
    );
    p.options.forEach((o, i) => {
      const card = h('article', 'move-card');
      card.dataset.band = o.band.id;
      if (o === b) card.classList.add('best');
      const head = h('div', 'move-card-head');
      head.append(
        h('span', 'move-band', bandLabel(o.band) + ' · ' + M.duration(o.drive)),
        h('span', 'move-sky move-rank', (need === 'dump' ? '♻️' : '💧') + ' ' + (i + 1)) // même numéro que sur la carte
      );
      const facts = h('div', 'move-facts');
      for (const f of o.d.facts) facts.append(h('span', null, f));
      const actions = h('div', 'move-actions');
      actions.append(
        btn('primary', tr('app.goThere'), () => navigateTo(o.d), tr('move.goTo', { name: o.d.name })),
        btn(
          '',
          tr(o.d.spot ? 'move.seeWeather' : o.d.place ? 'move.seeCard' : 'move.seeOnMap'),
          () => showPlace(o.d, i),
          tr('move.see.aria', { name: o.d.name })
        )
      );
      card.append(
        head,
        h('strong', 'move-name', o.d.name),
        h(
          'small',
          'move-meta',
          (o.d.country ? o.d.country + ' · ' : '') + tr('move.crowFlies', { km: Math.round(o.km) })
        ),
        facts
      );
      const s = briefs.get(o);
      if (s)
        card.append(
          h(
            'small',
            'move-stats',
            tr('common.colon', { name: tr(when ? 'move.onSiteTomorrow' : 'move.onSiteToday'), text: brief(s) })
          )
        );
      card.append(actions);
      cardsEl.append(card);
    });
  }
  async function runWater() {
    const id = runId;
    status.textContent = tr('move.' + need + '.searching.' + origin.kind, { name: origin.name });
    const offlinePlaces = await waterPlaces();
    if (id !== runId) return;
    let p = M.water({ origin, places: offlinePlaces, bias: biasFrom(heading()) }),
      online = 'skipped',
      storedAt = null;
    // Les robinets en ligne ne servent que pour l'eau : les vidanges d'Europe sont déjà toutes embarquées.
    if (need === 'water' && (p.options.length < 3 || p.options[0].drive > 0.5)) {
      status.textContent =
        navigator.onLine === false ? tr('move.water.readingStored') : tr('move.water.searchingOnline');
      controller = new AbortController();
      dlg.classList.add('move-busy');
      const r = await waterOnline(controller.signal);
      if (id !== runId) return;
      dlg.classList.remove('move-busy');
      controller = null;
      online = r.state;
      storedAt = r.at || null;
      if (r.places.length) p = M.water({ origin, places: [...offlinePlaces, ...r.places], bias: biasFrom(heading()) });
    }
    const why = waterWhy(online, !!Charly.aires?.failed);
    // Météo sur place pour les trois cartes, en bonus (et jamais bloquante).
    const briefs = new Map(),
      pending = p.options.map(o => o.d).filter(c => stale(c, FRESH_MOVE));
    let offline = false;
    if (pending.length) {
      controller = new AbortController();
      dlg.classList.add('move-busy');
      try {
        await fetchMany(pending, controller.signal);
      } catch {
        offline = true;
      }
      if (id !== runId) return;
      dlg.classList.remove('move-busy');
      controller = null;
    }
    const now = new Date(),
      from = when ? 9 : Math.max(8, now.getHours() + now.getMinutes() / 60);
    for (const o of p.options) {
      const data = cached.get(key(o.d))?.data,
        s = data && M.stats(data, isoDay(when), from, 'sun', ideal(), ForecastTime.hourIndex);
      if (s && s.hours) briefs.set(o, s);
    }
    renderWater(p, briefs, why);
    status.textContent =
      (freeOnly ? tr('ui.waterFree') + ' · ' : '') +
      tr('move.' + need + '.count', { n: p.compared }) +
      (p.options.length && why.length ? ' · ' + why.join(', ') : '') +
      (offline && !why.length ? ' · ' + tr('move.offline') : '') +
      // #91 : robinets relus sans réseau (ou serveur muet) : on dit de quand ils datent.
      (storedAt && online !== 'stored' ? ' · ' + tr('move.water.storedAt', { when: ago(storedAt) }) : '') +
      '.';
  }

  /* ---------- #192 : indice de confiance : les grands modèles météo sont-ils d'accord ? ---------- */
  // Seulement au verdict « Bouge ! », pour ici et le spot gagnant : une requête (2 lieux × 4 modèles), en cache une
  // heure, lancée après l'affichage. Chaque modèle refait le calcul de Bouger ; l'indice informe, il ne décide pas.
  const MODELS = [
    { id: 'ecmwf_ifs025', flag: '🇪🇺', key: 'eu' },
    { id: 'icon_seamless', flag: '🇩🇪', key: 'de' },
    { id: 'gfs_seamless', flag: '🇺🇸', key: 'us' },
    { id: 'meteofrance_seamless', flag: '🇫🇷', key: 'fr' }
  ];
  const MODEL_VARS = [
    'temperature_2m',
    'weather_code',
    'wind_gusts_10m',
    'precipitation_probability',
    'precipitation',
    'cloud_cover',
    'is_day'
  ];
  const confCache = new Map();
  // La réponse donne chaque variable suffixée par le modèle (temperature_2m_icon_seamless…) : une prévision par modèle,
  // au format habituel. Un modèle qui ne couvre pas le lieu (valeurs vides) est écarté. Sans probabilité de pluie
  // (certains modèles n'en ont pas), on la déduit de la pluie prévue.
  function perModel(j, id) {
    const H = j?.hourly;
    if (!H || !Array.isArray(H.time)) return null;
    const hourly = { time: H.time };
    for (const v of MODEL_VARS) {
      const a = H[v + '_' + id] ?? H[v];
      if (Array.isArray(a)) hourly[v] = a;
    }
    if (!hourly.temperature_2m?.some(v => v != null)) return null;
    if (!hourly.precipitation_probability?.some(v => v != null))
      hourly.precipitation_probability = (hourly.precipitation || []).map(r =>
        r == null ? null : r >= 1 ? 80 : r >= 0.3 ? 60 : r > 0 ? 30 : 5
      );
    return { hourly, offset: j.utc_offset_seconds ?? 0 };
  }
  async function modelForecasts(a, z, signal) {
    const k = key(a) + '|' + key(z),
      c = confCache.get(k);
    if (c && Date.now() - c.at < FRESH_MOVE) return c.list;
    const q = new URLSearchParams({
      latitude: [a, z].map(c => c.lat.toFixed(4)).join(','),
      longitude: [a, z].map(c => c.lon.toFixed(4)).join(','),
      hourly: MODEL_VARS.join(','),
      models: MODELS.map(m => m.id).join(','),
      forecast_days: '3',
      timezone: 'auto'
    });
    const r = await fetch(API + '?' + q, { signal: withTimeout(signal, 20000) });
    if (!r.ok) throw Error('HTTP ' + r.status);
    const raw = await r.json(),
      list = (Array.isArray(raw) ? raw : [raw])
        .slice(0, 2)
        .map(j => Object.fromEntries(MODELS.map(m => [m.id, perModel(j, m.id)])));
    confCache.set(k, { at: Date.now(), list });
    return list;
  }
  async function showConfidence(p, id) {
    const b = p.best;
    if (!b || !p.from || navigator.onLine === false) return;
    let list;
    try {
      list = await modelForecasts(p.from, b.d, controller?.signal);
    } catch {
      return; // hors connexion, quota (429) : pas d'indice, sans message d'erreur
    }
    if (id !== runId || lastPlan !== p || !dlg.open) return;
    const runs = MODELS.map(m => {
      const hd = list[0]?.[m.id],
        sd = list[1]?.[m.id];
      if (!hd || !sd) return { m, gain: null };
      const q = M.plan({
        here: { data: hd },
        spots: [{ ...b, data: sd }],
        date: p.date,
        today: p.today,
        now: p.now,
        want: p.want,
        ideal: p.ideal,
        hourIndex: ForecastTime.hourIndex,
        bias: p.bias
      });
      const row = q.error ? null : q.best || q.runnerUp;
      if (!row) return { m, gain: null };
      return {
        m,
        verdict: q.verdict,
        gain: row.gain,
        series: M.series(sd, p.date, Math.ceil(p.depart), p.want, p.ideal, ForecastTime.hourIndex)
      };
    });
    const c = M.confidence(runs);
    if (!c) return;
    const at =
      c.level === 'sure' || c.split
        ? null
        : M.divergeAt(
            runs.filter(r => r.series).map(r => r.series),
            p.want,
            b.arrive
          );
    const why =
      c.level === 'sure'
        ? tr('move.conf.allAgree', { n: c.n })
        : c.split
          ? tr('move.conf.gainsDiffer')
          : c.level === 'likely'
            ? tr('move.conf.most', { agree: c.agree, n: c.n })
            : at != null
              ? tr('move.conf.from', { h: hourLabel(at) })
              : tr('move.conf.disagree');
    const pill = h('button', 'move-conf');
    pill.type = 'button';
    pill.dataset.level = c.level;
    pill.setAttribute('aria-expanded', 'false');
    pill.setAttribute('aria-controls', 'moveConfDetail');
    pill.append(
      h('span', 'move-conf-ico', { sure: '✅', likely: '🟡', doubt: '❔' }[c.level]),
      h('strong', null, tr('move.conf.' + c.level)),
      h('small', null, why + ' · ' + tr('move.conf.detail'))
    );
    const detail = h('div', 'move-conf-detail');
    detail.id = 'moveConfDetail';
    detail.hidden = true;
    detail.append(h('p', null, tr('move.conf.title')));
    const max = Math.max(1, ...runs.map(r => r.gain || 0));
    for (const r of runs) {
      if (!Number.isFinite(r.gain)) continue;
      const bar = h('span', 'move-conf-bar'),
        fill = h('i'),
        g = Math.round(r.gain);
      fill.style.width = Math.round((Math.max(0, r.gain) / max) * 100) + '%';
      bar.append(fill);
      const row = h('div', 'move-conf-row');
      row.append(
        h('span', null, r.m.flag + ' ' + tr('move.model.' + r.m.key)),
        bar,
        h('b', null, g >= 1 ? '+' + tr('time.h', { h: g }) : tr('move.conf.nothing'))
      );
      detail.append(row);
    }
    detail.append(h('small', null, tr('move.conf.note.' + c.level)));
    pill.onclick = () => {
      detail.hidden = !detail.hidden;
      pill.setAttribute('aria-expanded', String(!detail.hidden));
    };
    verdictEl.querySelector('.move-conf, .move-conf-detail')?.remove();
    verdictEl.querySelector('.move-sentence')?.after(pill, detail);
  }

  /* ---------- #187 : les aires intégrées comme candidates (utile dès le premier lancement) ---------- */
  // Règle du propriétaire, pour le quota Open-Meteo : au plus les 50 aires les plus proches du départ, en plus de
  // tes spots. Aires et parkings autorisés seulement (pas les vidanges), gabarit du véhicule respecté, à plus de
  // 3 km et à moins de 3 h 30 de route ; celles déjà adoptées sont déjà dans tes spots.
  const AIRES_MAX = 50;
  let withAires = store.get('charly-move-aires', true) !== false;
  function nearestAires(from) {
    const adopted = Charly.aires?.adopted || (() => null);
    return (Charly.aires?.places || [])
      .filter(p => p.kind === 'aire' || p.kind === 'parking')
      .filter(p => !(typeof Vehicle === 'object' && Vehicle.problems(p).length))
      .map(p => ({ p, km: M.distance(from, p) }))
      .filter(x => x.km >= 3 && x.km <= M.MAX_KM && !adopted(x.p))
      .sort((a, b) => a.km - b.km)
      .slice(0, AIRES_MAX)
      .map(({ p, km }) => ({
        d: { id: 'aire:' + p.lat.toFixed(5) + ',' + p.lon.toFixed(5), name: p.name, lat: p.lat, lon: p.lon, aire: p },
        km
      }));
  }
  const airesBtn = $('moveAires');
  const syncAires = () => airesBtn.setAttribute('aria-pressed', String(withAires));
  syncAires();
  airesBtn.onclick = () => {
    withAires = !withAires;
    store.set('charly-move-aires', withAires);
    syncAires();
    syncIntroSpots();
    run();
  };
  function adoptAire(o) {
    close();
    Charly.aires.adopt(o.d.aire);
  }
  // « Voir la météo » d'une aire : la fiche météo du lieu, cadrée avec le point de départ (#182).
  function openAire(d) {
    const from = origin,
      chosen = when;
    close();
    day = chosen;
    hour = chosen ? 12 : new Date().getHours();
    followNow = !chosen;
    syncControls();
    if (activeUniverse()) $('weatherMode').click();
    selectPlace(
      { lat: d.lat, lon: d.lon, name: d.name, sub: tr('move.found.' + d.aire.kind), kind: 'search' },
      { from }
    );
  }

  async function run(auto = false) {
    stop();
    tasteEl.hidden = true;
    clearTrip();
    M.setWind(CharlyTastes.get().wind);
    if (!origin) {
      status.textContent = tr('move.noOriginHelp');
      return;
    }
    syncNight();
    if (want === 'water') return runWater();
    if (forced && isNight()) return runNight();
    const id = runId;
    controller = new AbortController();
    const signal = controller.signal;
    if (withAires && Charly.aires) await Charly.aires.load();
    if (id !== runId) return;
    const mine = SPOTS.filter(d => !d.avoid)
      .map(d => ({ d, km: M.distance(origin, d) }))
      .filter(x => x.km <= M.MAX_KM);
    const aires = withAires ? nearestAires(origin) : [];
    const spots = [...mine, ...aires];
    const here = { lat: origin.lat, lon: origin.lon };
    // Tes spots d'abord : si le quota Open-Meteo coupe en route, ils ont déjà leur prévision.
    const pending = [here, ...mine.map(x => x.d), ...aires.map(x => x.d)].filter(c => stale(c, FRESH_MOVE));
    const unique = [...new Map(pending.map(c => [key(c), c])).values()];
    dlg.classList.add('move-busy');
    status.textContent = tr('move.looking', { n: spots.length });
    if (aires.length) status.textContent += ' ' + tr('move.withAires', { n: aires.length });
    progress.hidden = !unique.length;
    progress.max = unique.length || 1;
    progress.value = 0;
    let offline = false;
    for (let i = 0; i < unique.length; i += 20) {
      try {
        await fetchMany(unique.slice(i, i + 20), signal);
      } catch {
        if (signal.aborted || id !== runId) return;
        offline = true;
        break;
      }
      if (id !== runId) return;
      progress.value = Math.min(unique.length, i + 20);
    }
    if (id !== runId) return;
    progress.hidden = true;
    dlg.classList.remove('move-busy');
    controller = null;
    const now = new Date();
    const crit = (lastCrit = syncCrit()),
      cap = heading(),
      bias = biasFrom(cap);
    const compute = w =>
      Object.assign(planFor(w), {
        hereData: cached.get(key(here))?.data,
        from: here,
        date: isoDay(w),
        today: w === 0,
        now: now.getHours() + now.getMinutes() / 60,
        want: crit,
        ideal: ideal(),
        bias
      });
    const planFor = w =>
      M.plan({
        here: { data: cached.get(key(here))?.data },
        spots: spots.map(x => ({ ...x, data: cached.get(key(x.d))?.data })).filter(x => x.data),
        date: isoDay(w),
        today: w === 0,
        now: now.getHours() + now.getMinutes() / 60,
        want: crit,
        ideal: ideal(),
        hourIndex: ForecastTime.hourIndex,
        bias
      });
    let p = compute(when),
      note = '';
    // 3.8.1 : la bascule vers demain n'a lieu qu'à l'ouverture ; un choix « Aujourd'hui » est toujours respecté
    // (en 3.8, il était aussitôt annulé après 17 h : le sélecteur semblait bloqué).
    if (forced) {
      const f = M.escape({
        here: { data: cached.get(key(here))?.data },
        spots: spots.map(x => ({ ...x, data: cached.get(key(x.d))?.data })).filter(x => x.data),
        date: isoDay(when),
        today: when === 0,
        tomorrow: when === 0 ? isoDay(1) : null,
        now: now.getHours() + now.getMinutes() / 60,
        want, // « Je dois partir » garde « meilleur temps », quel que soit le calque
        ideal: ideal(),
        hourIndex: ForecastTime.hourIndex,
        bias
      });
      renderForced(f);
      CharlyLearn.offer(tasteEl, () => run());
      status.textContent =
        tr('move.forced.status', { n: f.compared }) +
        capNote(cap) +
        (offline ? ' · ' + tr('move.offlineSaved') : '') +
        '.';
      return;
    }
    const ending = x => x.late || (!x.error && x.here.hours < 2);
    if (auto && when === 0 && ending(p)) {
      when = 1;
      press('moveWhen', 'when', '1');
      p = compute(1);
      note = tr('move.switchedTomorrow') + ' ';
    } else if (when === 0 && ending(p)) p.ending = true;
    if (p.error) {
      verdictEl.hidden = true;
      cardsEl.replaceChildren();
      status.textContent = offline ? tr('move.error.offline') : tr('move.error.incomplete');
      return;
    }
    render(p);
    CharlyLearn.offer(tasteEl, () => run());
    if (p.ending) {
      status.textContent = critStatus(crit) + ' · ' + tr('move.todayEnding');
      return;
    }
    if (p.verdict === 'move') showConfidence(p, id);
    status.textContent =
      note +
      critStatus(crit) +
      ' · ' +
      tr('move.compared', { n: p.compared }) +
      (p.comparedAires ? ' ' + tr('move.withAires', { n: p.comparedAires }) : '') +
      capNote(cap) +
      (offline ? ' · ' + tr('move.offlineSaved') : '') +
      '.';
  }
  Charly.move.run = run;
})();
