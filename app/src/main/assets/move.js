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
    cardsEl = $('moveCards');
  const FRESH_MOVE = 60 * 60e3; // une prévision de moins d'une heure suffit pour décider
  // 3.9 : deux envies seulement (#8) ; un ancien choix « au sec », « calme » ou « douceur » revient à « meilleur temps ».
  const WANT_LABEL = { sun: 'meilleur temps', water: 'besoin d’eau' };
  let want = ['sun', 'water'].includes(store.get('charly-move-want')) ? store.get('charly-move-want') : 'sun',
    when = 0,
    origin = null,
    runId = 0,
    controller = null,
    gpsToken = 0,
    forced = false; // #28 : « Je dois partir », le temps d'une ouverture
  const ideal = () => {
    const t = +store.get('charly-compare-prefs', {})?.temp; // température idéale réglée en 3.4, gardée
    return Number.isFinite(t) && t >= 5 && t <= 35 ? t : 22;
  };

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
      origin = { lat: p.lat, lon: p.lng, name: 'ta position', kind: 'gps' };
    } else if (selected && selected.kind !== 'me') {
      origin = { lat: selected.lat, lon: selected.lon, name: selected.name, kind: 'place' };
    } else if (!(origin?.kind === 'map' && ownMove)) {
      // #53 : si la carte n'a bougé que pour montrer les suggestions, le point de départ ne change pas.
      const c = map?.getCenter();
      origin = c ? { lat: c.lat, lon: c.lng, name: 'le centre de la carte', kind: 'map' } : null;
    }
    $('moveFrom').textContent = origin ? 'Depuis ' + origin.name : 'Position inconnue';
    $('moveGps').hidden = !origin || origin.kind === 'gps' || !navigator.geolocation;
  }
  $('moveGps').onclick = () => {
    const token = ++gpsToken;
    status.textContent = 'Recherche de ta position…';
    navigator.geolocation.getCurrentPosition(
      p => {
        if (token !== gpsToken || !dlg.open) return;
        origin = { lat: p.coords.latitude, lon: p.coords.longitude, name: 'ta position', kind: 'gps' };
        CharlyHeading.record(origin.lat, origin.lon);
        store.set('charly-geo-ok', true);
        $('moveFrom').textContent = 'Depuis ta position';
        $('moveGps').hidden = true;
        run();
      },
      () => {
        if (token === gpsToken && dlg.open) status.textContent = 'GPS indisponible : je reste sur ' + origin.name + '.';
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
  const TITLE = { sun: 'Je bouge ou je reste\u00a0?', water: 'Où trouver de l’eau\u00a0?' };
  function open(next, night = false) {
    if (next === 'sun' || next === 'water') {
      want = next;
      store.set('charly-move-want', want);
    }
    $('moveTitle').textContent = TITLE[want];
    dlg.dataset.want = want;
    // 4.0.2 : la première fois, l'accueil illustré ; le calcul tourne déjà derrière.
    showIntro(want === 'sun' && !night && !store.get(INTRO_SEEN, false)); // la nuit, pas d'accueil : on part
    if (want === 'water') syncNeed();
    stop();
    gpsToken++;
    const now = new Date();
    // En fin de journée, la vraie question porte sur demain (voir aussi run). L'eau, elle, se cherche maintenant :
    // 4.0, pas de choix du jour dans l'onglet Eau.
    when = want === 'water' ? 0 : now.getHours() >= 17 ? 1 : 0;
    press('moveWant', 'want', want);
    press('moveWhen', 'when', String(when));
    setOrigin();
    forced = night && want === 'sun'; // 4.6 : « Partir » (bouton central, la nuit) va droit au départ de nuit
    verdictEl.hidden = true;
    cardsEl.replaceChildren();
    clearWaterPins();
    setReduced(store.get(REDUCED, false), false);
    // Panneau posé au-dessus de la barre des onglets (non modal), qui reste utilisable.
    if (!dlg.open) dlg.show();
    run(true);
  }
  function close() {
    stop();
    gpsToken++;
    if (!$('moveIntro').hidden) dismissIntro();
    clearWaterPins();
    dlg.close();
  }

  /* ---------- #55 : panneau réductible, comme Dormir ---------- */
  const REDUCED = 'charly-move-reduced',
    grip = $('moveGrip');
  let reduced = false;
  function setReduced(on, refit = true) {
    reduced = !!on;
    dlg.classList.toggle('reduced', reduced);
    grip.setAttribute('aria-expanded', String(!reduced));
    grip.setAttribute('aria-label', reduced ? 'Agrandir le panneau' : 'Réduire le panneau');
    store.set(REDUCED, reduced);
    if (!refit || !dlg.open || !waterPins.length) return;
    requestAnimationFrame(() => (focusedPin >= 0 ? flyToOption(focusedPin) : fitWater()));
  }
  let dragY = null,
    draggedAt = 0;
  grip.onclick = () => {
    if (Date.now() - draggedAt > 400) setReduced(!reduced);
  };
  for (const el of [grip, dlg.querySelector('.spot-head')]) {
    el.addEventListener('pointerdown', e => {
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
      bottom = Math.min(r.bottom, (cover || dlg).getBoundingClientRect().top) - 10;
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
    map.flyTo({
      center: [p.o.d.lon, p.o.d.lat],
      zoom: Math.max(map.getZoom(), 15),
      offset: [0, (b.top + b.bottom) / 2 + 24 - (b.r.top + b.r.height / 2)], // la goutte s'élève au-dessus du point
      duration: motion() ? 700 : 0
    });
  }
  function focusOption(i, cover) {
    focusedPin = i;
    waterPins.forEach((p, j) => p.pin.classList.toggle('focused', j === i));
    Array.from(cardsEl.children).forEach((c, j) => c.classList.toggle('focused', j === i));
    cardsEl.children[i]?.scrollIntoView?.({
      block: 'nearest',
      inline: 'center',
      behavior: motion() ? 'smooth' : 'auto'
    });
    flyToOption(i, cover);
  }
  /* ---------- 4.0.2 : accueil de Bouger ---------- */
  const INTRO_SEEN = 'charly-move-intro-seen',
    SPOTS_LINE = $('moveIntroSpots').innerHTML;
  function showIntro(on) {
    $('moveIntro').hidden = !on;
    dlg.classList.toggle('move-intro-on', on);
    if (!on) return;
    // Sans spot, Bouger n'a rien à comparer : on dit comment en ajouter.
    if (SPOTS.some(d => !d.avoid)) $('moveIntroSpots').innerHTML = SPOTS_LINE;
    else
      $('moveIntroSpots').replaceChildren(
        h('span', null, '◆'),
        h('span', null, 'Ajoute d’abord tes spots : appui long sur la carte, ou Plus › Mes spots.')
      );
    dlg.scrollTop = 0;
  }
  function dismissIntro() {
    store.set(INTRO_SEEN, true);
    showIntro(false);
  }
  $('moveIntroGo').onclick = dismissIntro;
  $('moveHelp').onclick = () => showIntro(true);
  // Échap / retour : on quitte l'accueil pour le verdict, sans fermer le panneau.
  addEventListener('keydown', e => {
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
    toggleSize: () => setReduced(!reduced)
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
    // #55 : le retour réduit d'abord le panneau, puis le ferme.
    if (!reduced) setReduced(true);
    else close();
    return true;
  });

  const fmtHours = v => {
    const r = Math.round(v * 2) / 2;
    return r.toLocaleString(CharlyI18n.locale) + ' bonne' + (r > 1 ? 's' : '') + ' heure' + (r > 1 ? 's' : '');
  };
  function skyOf(s) {
    if (s.probMax >= 60 && s.rain >= 1) return '🌧️';
    const r = s.hours ? s.sunHours / s.hours : 0;
    return r > 0.6 ? '☀️' : r > 0.3 ? '⛅' : '☁️';
  }
  const brief = s =>
    skyOf(s) +
    ' ' +
    Math.round(s.tMax) +
    '° · ' +
    Math.round(s.sunHours) +
    ' h de soleil · pluie ' +
    Math.round(s.probMax) +
    ' % · rafales ' +
    Math.round(s.gustMax) +
    ' km/h';
  const hourLabel = h => Math.floor(h) + ' h' + (h % 1 ? ' 30' : '');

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
    selectSpot(i);
  }

  function render(p) {
    const label = when ? 'demain' : 'aujourd’hui';
    verdictEl.hidden = false;
    verdictEl.dataset.verdict = p.verdict;
    const here = h(
      'p',
      'move-here',
      'Ici ' + label + ' (dès ' + hourLabel(Math.ceil(p.depart)) + ') : ' + brief(p.here)
    );
    if (p.ending) {
      const left = p.here.hours;
      verdictEl.dataset.verdict = 'stay';
      const tomorrow = btn('move-tomorrow', 'Voir demain →', () =>
        $('moveWhen').querySelector('[data-when="1"]').click()
      );
      verdictEl.replaceChildren(
        h('strong', 'move-word', 'Reste.'),
        h(
          'p',
          'move-sentence',
          (left
            ? 'Il ne reste qu’' + (left > 1 ? left + ' heures' : 'une heure') + ' de jour'
            : 'Le jour est déjà tombé') + ' : la route mangerait tout. Pose-toi, et regarde plutôt demain.'
        ),
        verdictButtons(tomorrow, forceBtn())
      );
      cardsEl.replaceChildren();
      return;
    }
    if (p.verdict === 'move') {
      const b = p.best;
      verdictEl.replaceChildren(
        h('strong', 'move-word', 'Bouge !'),
        h(
          'p',
          'move-sentence',
          b.d.name +
            ', à ' +
            M.duration(b.drive) +
            ' : ' +
            b.facts.join(', ') +
            '. Tu y gagnes ' +
            fmtHours(b.gain) +
            '.'
        ),
        here
      );
    } else {
      const r = p.runnerUp;
      const why = !p.compared
        ? SPOTS.some(d => !d.avoid)
          ? 'Aucun de tes spots à moins de ' + M.duration(3.5) + ' de route.'
          : 'Tu n’as pas encore de spot : ajoute tes lieux favoris pour que Charly compare la météo.'
        : r && Math.round(r.gain * 2) / 2 > 0 // #44 : un gain arrondi à 0 ne fait pas « 0 bonne heure »
          ? 'Le mieux ailleurs, ' +
            r.d.name +
            ' (' +
            M.duration(r.drive) +
            '), ne rapporte que ' +
            fmtHours(r.gain) +
            ' : pas la peine de démonter le camp.'
          : 'Nulle part mieux à portée de volant (' +
            p.compared +
            ' spots regardés). ' +
            (p.here.quality < 35
              ? 'Le ciel boude partout : rouler n’y changera rien, journée crêpes et cartes routières.'
              : 'Profite, la route ne t’apporterait rien.');
      verdictEl.replaceChildren(
        h('strong', 'move-word', 'Reste.'),
        h('p', 'move-sentence', why),
        here,
        verdictButtons(p.compared ? forceBtn() : null)
      );
    }
    renderCards(p);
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
      '🚐 Je dois partir',
      () => {
        forced = true;
        run();
      },
      'Je dois partir : proposer le meilleur ailleurs, même si c’est moins bien qu’ici'
    );
  const VS = { better: 'Mieux qu’ici', same: 'Comme ici', worse: 'Moins beau qu’ici' };
  function renderForced(f) {
    verdictEl.hidden = false;
    verdictEl.dataset.verdict = 'forced';
    const back = btn('move-force', '← Revenir au verdict', () => {
      forced = false;
      run();
    });
    const b = f.best;
    let word, sentence;
    if (!b) {
      word = 'Nulle part où aller.';
      sentence = SPOTS.some(d => !d.avoid)
        ? 'Aucun de tes spots entre 3 km et ' + M.duration(3.5) + ' de route.'
        : 'Tu n’as pas encore de spot : ajoute tes lieux favoris (appui long sur la carte).';
    } else {
      const where = b.d.name + ', à ' + M.duration(b.drive);
      if (!b.stats) {
        word = 'Le plus près :';
        sentence = where + '. Pas de prévision exploitable à l’arrivée : au moins, la route sera courte.';
      } else if (b.nextDay) {
        word = 'Pour demain matin :';
        sentence = where + ' : c’est là que tu te réveilleras sous le meilleur ciel.';
      } else if (b.vs === 'better') {
        word = 'Bonne nouvelle.';
        sentence = where + ', est même mieux qu’ici : ' + b.facts.join(', ') + '.';
      } else if (b.vs === 'worse') {
        word = 'Le moins pire :';
        sentence = where + '. Moins beau qu’ici, mais il faut bien dormir quelque part.';
      } else {
        word = 'Pars sans regret.';
        sentence = where + ' : le temps y sera comparable à ici.';
      }
    }
    verdictEl.replaceChildren(h('strong', 'move-word', word), h('p', 'move-sentence', sentence), verdictButtons(back));
    renderCards(f);
    // #59 : les propositions sur la carte, numérotées comme leurs cartes (comme l'onglet Eau).
    if (!f.options.length) return;
    addWaterPins(f.options);
    requestAnimationFrame(fitWater);
  }

  /* ---------- 4.5 (#88) : partir de nuit ---------- */
  // Délogé à 3 h du matin : pas de pari sur le soleil de demain, le lieu de nuit le plus proche, tout de suite.
  // Rien n'attend le réseau : tes spots de nuit, les aires intégrées et les prévisions déjà enregistrées.
  // Écran sombre, gros boutons ; « 🧭 Y aller » directement dans le verdict.
  const isNight = (d = new Date()) => d.getHours() >= 21 || d.getHours() < 6;
  const NIGHT_KIND = { spot: 'ton spot', aire: 'aire camping-car', parking: 'parking autorisé' };
  function syncNight() {
    const on = forced && want === 'sun' && isNight();
    dlg.classList.toggle('move-night', on);
    // Le titre de nuit remplace celui de Bouger, puis lui rend la place (l'Eau garde le sien, « vidange » compris).
    if (on) $('moveTitle').textContent = '🌙 Partir de nuit';
    else if ($('moveTitle').textContent === '🌙 Partir de nuit') $('moveTitle').textContent = TITLE[want];
    $('moveNightGo').hidden = !(want === 'sun' && isNight() && !forced);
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
      (g > 50 ? '🌬️ rafales ' + g + ' km/h' : g > 30 ? '💨 rafales ' + g + ' km/h' : '🍃 calme') +
      ' · ' +
      (wet ? '🌧️ ' + String(n.rain).replace('.', ',') + ' mm' : '☂️ au sec') +
      ' · 🌡️ ' +
      Math.round(n.tmin) +
      '°'
    );
  };
  async function runNight() {
    const id = runId;
    status.textContent = 'Charly cherche un lieu de nuit tout près…';
    if (Charly.aires) await Charly.aires.load();
    if (id !== runId) return;
    let f = M.nightEscape({ origin, candidates: nightCandidates() });
    renderNight(f);
    const say = extra =>
      (status.textContent =
        '🌙 Partir de nuit · ' +
        f.compared +
        ' lieu' +
        (f.compared > 1 ? 'x' : '') +
        ' de nuit à portée' +
        extra +
        (extra.endsWith('…') ? '' : '.'));
    say(navigator.onLine === false ? ' · sans réseau, prévisions enregistrées' : '');
    // Avec du réseau : la nuit des lieux proposés est mise à jour, sans rien faire attendre.
    const pending = f.options.map(o => o.d).filter(c => stale(c, FRESH_MOVE));
    if (!pending.length || navigator.onLine === false) return;
    say(' · mise à jour de la météo de la nuit…');
    controller = new AbortController();
    try {
      await fetchMany(pending, controller.signal);
    } catch {
      if (id === runId) say(' · réseau faible, prévisions enregistrées');
      return;
    }
    if (id !== runId) return;
    controller = null;
    f = M.nightEscape({ origin, candidates: nightCandidates() });
    renderNight(f);
    say('');
  }
  function renderNight(f) {
    verdictEl.hidden = false;
    verdictEl.dataset.verdict = 'night';
    const back = btn('move-force', '← Revenir au verdict', () => {
      forced = false;
      run();
    });
    const b = f.best;
    if (!b) {
      verdictEl.replaceChildren(
        h('strong', 'move-word', 'Pas de lieu de nuit connu à portée.'),
        h(
          'p',
          'move-sentence',
          'Aucun de tes spots de nuit ni aire intégrée entre 3 km et ' +
            M.duration(3.5) +
            ' de route. Vise un grand parking éclairé, et repose-toi dès que possible.'
        ),
        verdictButtons(back)
      );
      cardsEl.replaceChildren();
      clearWaterPins();
      return;
    }
    const go = btn('primary move-night-go', '🧭 Y aller', () => navigateTo(b.d), 'Y aller : ' + b.d.name);
    verdictEl.replaceChildren(
      h('strong', 'move-word', '🌙 ' + b.d.name),
      h(
        'p',
        'move-sentence',
        'À ' +
          M.duration(b.drive) +
          ' · ' +
          NIGHT_KIND[b.d.kind] +
          (b.d.favorite ? ' ★' : '') +
          (b.rough ? ' · nuit agitée prévue là-bas' : '') +
          (f.far ? ' · rien à moins d’une heure' : '') +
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
        h('span', 'move-band', M.duration(o.drive) + ' de route'),
        h('span', 'move-sky move-rank', '🌙 ' + (i + 1))
      );
      const actions = h('div', 'move-actions');
      actions.append(
        btn('primary', '🧭 Y aller', () => navigateTo(o.d), 'Y aller : ' + o.d.name),
        btn('', 'Voir sur la carte', () => focusOption(i), 'Voir ' + o.d.name + ' sur la carte')
      );
      card.onclick = e => !e.target.closest('button') && focusOption(i);
      card.append(
        head,
        h('strong', 'move-name', o.d.name),
        h(
          'small',
          'move-meta',
          NIGHT_KIND[o.d.kind] + (o.d.favorite ? ' ★' : '') + ' · ' + Math.round(o.km) + ' km à vol d’oiseau'
        ),
        h('small', 'move-stats', nightLine(o.d.night) || 'Pas de prévision enregistrée pour cette nuit')
      );
      card.append(actions);
      cardsEl.append(card);
    });
    addWaterPins(f.options);
    requestAnimationFrame(fitWater);
  }

  function renderCards(p) {
    cardsEl.replaceChildren();
    p.options.forEach((o, i) => {
      const card = h('article', 'move-card');
      card.dataset.band = o.band.id;
      if (o === p.best) card.classList.add('best');
      const head = h('div', 'move-card-head');
      head.append(
        h('span', 'move-band', o.band.label + ' · ' + M.duration(o.drive)),
        p.verdict === 'forced'
          ? h('span', 'move-sky move-rank', pinIcon(o) + ' ' + (i + 1)) // #59 : même numéro que sur la carte
          : h('span', 'move-sky', o.stats ? skyOf(o.stats) : '❔')
      );
      const facts = h('div', 'move-facts');
      for (const f of o.facts) facts.append(h('span', null, f));
      // #28 : en mode « je dois partir », chaque option dit franchement ce qu'elle vaut face à ici.
      if (p.verdict === 'forced' && !o.facts.length)
        facts.append(
          h('span', 'move-vs ' + (o.vs || 'none'), o.nextDay ? 'Classé sur demain' : VS[o.vs] || 'Prévision inconnue')
        );
      const go = btn('primary', '🧭 Y aller', () => navigateTo(o.d), 'Y aller : ' + o.d.name);
      const see = btn('', 'Voir la météo', () => openSpot(o.d), 'Voir la météo de ' + o.d.name);
      if (p.verdict === 'forced') card.onclick = e => !e.target.closest('button') && focusOption(i);
      const onSite = o.stats
        ? 'Sur place' + (o.nextDay ? ' demain' : '') + ' : ' + brief(o.stats)
        : 'Pas de prévision à l’arrivée';
      const actions = h('div', 'move-actions');
      actions.append(go, see);
      card.append(
        head,
        h('strong', 'move-name', o.d.name),
        h(
          'small',
          'move-meta',
          (o.d.country ? o.d.country + ' · ' : '') +
            Math.round(o.km) +
            ' km à vol d’oiseau · arrivée vers ' +
            hourLabel(o.arrive)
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
    water: {
      label: 'de l’eau',
      word: '💧 De l’eau',
      none: 'Pas d’eau connue.',
      noneFree: 'Pas d’eau gratuite connue.',
      what: 'eau',
      words: WATER_WORDS
    },
    dump: {
      label: 'une vidange',
      word: '♻️ Vidange',
      none: 'Pas de vidange connue.',
      noneFree: 'Pas de vidange gratuite connue.',
      what: 'vidange',
      words: DUMP_WORDS
    }
  };
  function syncNeed() {
    press('waterNeed', 'need', need);
    if (dlg.dataset.want === 'water')
      $('moveTitle').textContent = need === 'dump' ? 'Où faire la vidange\u00a0?' : TITLE.water;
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
        facts: ['ton spot', NEED[need].what]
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
          facts: [w.cat === 'fill' ? 'remplissage réservoir' : 'eau potable']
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
    if (noBundle) out.push('les aires embarquées sont absentes de cette version');
    if (online === 'down') out.push('le serveur OpenStreetMap ne répond pas');
    if (online === 'offline')
      out.push('pas de réseau, et pas de robinets enregistrés ici (Plus › Alertes & hors connexion › 💧 Eau)');
    return out;
  }
  function renderWater(p, briefs, why) {
    verdictEl.hidden = false;
    cardsEl.replaceChildren();
    const b = p.options[0];
    if (!b) {
      verdictEl.dataset.verdict = 'stay';
      verdictEl.replaceChildren(
        h('strong', 'move-word', freeOnly ? NEED[need].noneFree : NEED[need].none),
        h(
          'p',
          'move-sentence',
          (why.length
            ? 'Je n’ai pas pu tout regarder : ' + why.join(', ') + '. '
            : 'Rien de recensé à moins de ' +
              M.duration(3.5) +
              ' de route' +
              (freeOnly ? ' parmi les lieux gratuits' : '') +
              '. ') +
            (freeOnly ? 'Essaie sans « Gratuit » : beaucoup de lieux n’indiquent pas leur prix. ' : '') +
            'Note « ' +
            NEED[need].what +
            ' » dans la description de tes spots qui en ont : Charly les retrouvera toujours, même sans réseau.'
        )
      );
      return;
    }
    verdictEl.dataset.verdict = 'water';
    addWaterPins(p.options);
    requestAnimationFrame(fitWater);
    verdictEl.replaceChildren(
      h('strong', 'move-word', NEED[need].word + ' à ' + M.duration(b.drive) + '.'),
      h('p', 'move-sentence', b.d.name + ' : ' + b.d.facts.join(' · ') + '.')
    );
    p.options.forEach((o, i) => {
      const card = h('article', 'move-card');
      card.dataset.band = o.band.id;
      if (o === b) card.classList.add('best');
      const head = h('div', 'move-card-head');
      head.append(
        h('span', 'move-band', o.band.label + ' · ' + M.duration(o.drive)),
        h('span', 'move-sky move-rank', (need === 'dump' ? '♻️' : '💧') + ' ' + (i + 1)) // même numéro que sur la carte
      );
      const facts = h('div', 'move-facts');
      for (const f of o.d.facts) facts.append(h('span', null, f));
      const actions = h('div', 'move-actions');
      actions.append(
        btn('primary', '🧭 Y aller', () => navigateTo(o.d), 'Y aller : ' + o.d.name),
        btn(
          '',
          o.d.spot ? 'Voir la météo' : o.d.place ? 'Voir la fiche' : 'Voir sur la carte',
          () => showPlace(o.d, i),
          'Voir ' + o.d.name
        )
      );
      card.append(
        head,
        h('strong', 'move-name', o.d.name),
        h('small', 'move-meta', (o.d.country ? o.d.country + ' · ' : '') + Math.round(o.km) + ' km à vol d’oiseau'),
        facts
      );
      const s = briefs.get(o);
      if (s) card.append(h('small', 'move-stats', 'Sur place ' + (when ? 'demain' : 'aujourd’hui') + ' : ' + brief(s)));
      card.append(actions);
      cardsEl.append(card);
    });
  }
  async function runWater() {
    const id = runId;
    status.textContent = 'Charly cherche ' + NEED[need].label + ' autour de ' + origin.name + '…';
    const offlinePlaces = await waterPlaces();
    if (id !== runId) return;
    let p = M.water({ origin, places: offlinePlaces }),
      online = 'skipped',
      storedAt = null;
    // Les robinets en ligne ne servent que pour l'eau : les vidanges d'Europe sont déjà toutes embarquées.
    if (need === 'water' && (p.options.length < 3 || p.options[0].drive > 0.5)) {
      status.textContent =
        navigator.onLine === false
          ? 'Pas de réseau : Charly relit les robinets enregistrés…'
          : 'Charly cherche aussi les robinets et bornes autour, en ligne…';
      controller = new AbortController();
      dlg.classList.add('move-busy');
      const r = await waterOnline(controller.signal);
      if (id !== runId) return;
      dlg.classList.remove('move-busy');
      controller = null;
      online = r.state;
      storedAt = r.at || null;
      if (r.places.length) p = M.water({ origin, places: [...offlinePlaces, ...r.places] });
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
      (freeOnly ? 'Gratuit · ' : '') +
      p.compared +
      ' lieu' +
      (p.compared > 1 ? 'x' : '') +
      ' avec ' +
      NEED[need].what +
      ' à portée' +
      (p.options.length && why.length ? ' · ' + why.join(', ') : '') +
      (offline && !why.length ? ' · réseau coupé' : '') +
      // #91 : robinets relus sans réseau (ou serveur muet) : on dit de quand ils datent.
      (storedAt && online !== 'stored' ? ' · robinets enregistrés ' + ago(storedAt) : '') +
      '.';
  }

  async function run(auto = false) {
    stop();
    if (!origin) {
      status.textContent = 'Position inconnue : ouvre la carte ou active le GPS.';
      return;
    }
    syncNight();
    if (want === 'water') return runWater();
    if (forced && isNight()) return runNight();
    const id = runId;
    controller = new AbortController();
    const signal = controller.signal;
    const spots = SPOTS.filter(d => !d.avoid)
      .map(d => ({ d, km: M.distance(origin, d) }))
      .filter(x => x.km <= M.MAX_KM);
    const here = { lat: origin.lat, lon: origin.lon };
    const pending = [here, ...spots.map(x => x.d)].filter(c => stale(c, FRESH_MOVE));
    const unique = [...new Map(pending.map(c => [key(c), c])).values()];
    dlg.classList.add('move-busy');
    status.textContent =
      'Charly regarde le ciel sur ' + spots.length + ' spot' + (spots.length > 1 ? 's' : '') + ' à portée…';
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
    const compute = w =>
      M.plan({
        here: { data: cached.get(key(here))?.data },
        spots: spots.map(x => ({ ...x, data: cached.get(key(x.d))?.data })).filter(x => x.data),
        date: isoDay(w),
        today: w === 0,
        now: now.getHours() + now.getMinutes() / 60,
        want,
        ideal: ideal(),
        hourIndex: ForecastTime.hourIndex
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
        want,
        ideal: ideal(),
        hourIndex: ForecastTime.hourIndex
      });
      renderForced(f);
      status.textContent =
        'Je dois partir · ' +
        f.compared +
        ' spot' +
        (f.compared > 1 ? 's' : '') +
        ' ailleurs' +
        (offline ? ' · réseau coupé, prévisions enregistrées' : '') +
        '.';
      return;
    }
    const ending = x => x.late || (!x.error && x.here.hours < 2);
    if (auto && when === 0 && ending(p)) {
      when = 1;
      press('moveWhen', 'when', '1');
      p = compute(1);
      note = 'La journée touche à sa fin : voici pour demain. ';
    } else if (when === 0 && ending(p)) p.ending = true;
    if (p.error) {
      verdictEl.hidden = true;
      cardsEl.replaceChildren();
      status.textContent = offline
        ? 'Pas de réseau et pas de prévision enregistrée ici : impossible de trancher.'
        : 'Prévision incomplète ici : réessaie dans un instant.';
      return;
    }
    render(p);
    if (p.ending) {
      status.textContent = 'Envie : ' + WANT_LABEL[want] + ' · aujourd’hui touche à sa fin.';
      return;
    }
    status.textContent =
      note +
      'Envie : ' +
      WANT_LABEL[want] +
      ' · ' +
      p.compared +
      ' spot' +
      (p.compared > 1 ? 's' : '') +
      ' comparé' +
      (p.compared > 1 ? 's' : '') +
      (offline ? ' · réseau coupé, prévisions enregistrées' : '') +
      '.';
  }
  Charly.move.run = run;
})();
