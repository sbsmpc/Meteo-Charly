'use strict';
(() => {
  const dlg = $('layerDialog'),
    legend = $('layerLegend'),
    choices = $('layerChoices');
  const saved = store.get('charly-solar-settings', {}) || {};
  const valid = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
  let settings = {
    wp: valid(saved.wp, 10, 10000) ? saved.wp : 300,
    efficiency: valid(saved.efficiency, 10, 100) ? saved.efficiency : 75
  };
  let configured = valid(saved.wp, 10, 10000) && valid(saved.efficiency, 10, 100);
  let mode = store.get('charly-layer', 'weather');
  if (!WeatherLayers.modes.some(x => x.id === mode)) mode = 'weather';
  const note = () => {
    $('solarSettingsNote').textContent = configured
      ? tr('solar.saved', { wp: settings.wp, eff: settings.efficiency })
      : tr('solar.example');
  };
  const groups = {
    weather: ['weather', 'temperature', 'rain', 'wind', 'gust', 'cloud'],
    discover: ['discovery'],
    water: ['waterpoints', 'aires'],
    energy: ['sun', 'solar']
  };
  const getGroup = m => Object.keys(groups).find(k => groups[k].includes(m)) || 'weather';
  // 4.0 : on rouvre toujours sur une carte météo (ou soleil), jamais sur un ancien univers Découvrir/Services.
  if (getGroup(mode) === 'discover' || getGroup(mode) === 'water') mode = 'weather';
  // #208 : Soleil et Solaire ne sont plus des calques du menu (doublon de Météo, peu compris) : retour à Météo.
  if (getGroup(mode) === 'energy') mode = 'weather';
  const defaults = {
    weather: store.get('charly-ux-weather', 'weather'),
    water: store.get('charly-ux-water', 'waterpoints'),
    energy: store.get('charly-ux-energy', 'solar')
  };
  for (const k of ['weather', 'water', 'energy']) if (!groups[k].includes(defaults[k])) defaults[k] = groups[k][0];
  const headings = {
    weather: [tr('universe.weather'), tr('ui.universeTitle')],
    discover: [tr('universe.discover'), tr('universe.discover.title')],
    water: [tr('universe.water'), tr('universe.water.title')],
    energy: [tr('universe.energy'), tr('universe.energy.title')]
  };
  // #174 : le bouton Météo prend l'icône du calque météo affiché ; Découvrir, Points d'eau et Aires gardent le dernier.
  const NAV_ICONS = {
    weather:
      '<circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2"/>',
    temperature: '<path d="M10 13.5V5a2 2 0 0 1 4 0v8.5a4 4 0 1 1-4 0z"/><path d="M12 9v7M17 6h2M17 9h2"/>',
    rain: '<path d="M7 15h10a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.6A3.3 3.3 0 0 0 7 15z"/><path d="M8.5 18l-1 2.5M12.5 18l-1 2.5M16.5 18l-1 2.5"/>',
    wind: '<path d="M3 9h11a3 3 0 1 0-3-3"/><path d="M3 13h15a3 3 0 1 1-3 3"/><path d="M3 17h6"/>',
    gust: '<path d="M2 8h12a3 3 0 1 0-3-3"/><path d="M2 12h17a2.5 2.5 0 1 1-2.5 2.5"/><path d="M2 16h9a2.5 2.5 0 1 1-2.5 2.5"/><path d="M20 4l1.5-1.5M21.5 8H23"/>',
    cloud: '<path d="M6.5 18h11a4.5 4.5 0 0 0 .5-9 6 6 0 0 0-11.6 1.8A3.6 3.6 0 0 0 6.5 18z"/>',
    sun: '<path d="M7 16a5 5 0 0 1 10 0z"/><path d="M2.5 16h19M12 4.5v3M5.2 7.7l2 2M18.8 7.7l-2 2M2.5 12.5h2.5M19 12.5h2.5M8 20h8"/>',
    solar:
      '<path d="M3.5 20l2-8h13l2 8z"/><path d="M4.5 16h15M9.5 12l-1 8M14.5 12l1 8"/><circle cx="17.5" cy="5" r="2"/><path d="M17.5 1.5v.6M21 5h-.6M14.6 2.6l.4.4M20.4 2.6l-.4.4"/>'
  };
  let wx = 'weather';
  function syncWeatherNav() {
    const b = $('exploreNav');
    if (b.dataset.layer === wx) return;
    b.dataset.layer = wx;
    b.querySelector('svg').innerHTML = NAV_ICONS[wx];
    if (wx === 'weather') b.removeAttribute('aria-label');
    else b.setAttribute('aria-label', tr('nav.weather') + ' · ' + Charly.layerShort(wx));
  }
  function update() {
    Charly.layerMode = window.charlyLayerMode = mode;
    if (mode in NAV_ICONS) wx = mode;
    Charly.wxLayer = wx; // #175 : le panneau des prévisions met ce critère en avant
    syncWeatherNav();
    document.body.classList.toggle('discovery-mode', mode === 'discovery');
    // 3.9 : points d'eau et aires partagent la mise en page de l'univers Services.
    document.body.classList.toggle('water-mode', mode === 'waterpoints' || mode === 'aires');
    for (const universe of Charly.universes.values()) universe.setMode(mode);
    if (typeof MapPlaces !== 'undefined') MapPlaces.update(); // #208 : pas de petits points sous un calque de services
    const m = WeatherLayers.modes.find(x => x.id === mode);
    legend.hidden = false;
    const group = getGroup(mode);
    document.body.dataset.universe = group;
    for (const b of document.querySelectorAll('[data-universe]'))
      b.setAttribute('aria-pressed', String(b.dataset.universe === group));
    // 3.5 : la pastille dit toujours ce que montre la carte (« Calques » seul ne disait rien).
    legend.textContent = m.icon + ' ' + m.name + ' ⌄';
    const heading = headings[group];
    $('universeKicker').textContent = heading[0];
    $('universeTitle').textContent = heading[1];
    const filters = $('contextFilters');
    filters.replaceChildren();
    if (groups[group].length > 1)
      for (const id of groups[group]) {
        const x = WeatherLayers.modes.find(y => y.id === id),
          b = btn('context-filter', x.name, () => choose(id));
        b.setAttribute('aria-pressed', String(mode === id));
        b.dataset.contextMode = id;
        filters.append(b);
      }
    filters.hidden = groups[group].length < 2;
    $('sheet').setAttribute('aria-label', heading[1]);
    Charly.updateOverview?.();
    legend.title = m.desc;
    legend.setAttribute('aria-label', m.name + ' · ' + m.desc + ' · ' + tr('ui.layerLegend.aria'));
    for (const el of choices.querySelectorAll('[data-mode]'))
      el.setAttribute('aria-pressed', String(el.dataset.mode === mode));
  }
  function choose(next, keep = false) {
    if (!WeatherLayers.modes.some(x => x.id === next)) return;
    if (getGroup(next) !== getGroup(mode)) {
      mode = next;
      if (selected) closePlace();
      setSheetMode('compact');
    } else mode = next;
    store.set('charly-layer', mode);
    // 3.9 : Services rouvre le dernier calque choisi (points d'eau ou aires).
    // 4.4 : Météo et Énergie aussi (remplace le réglage « Mes raccourcis » du menu, jugé inutile).
    const g = getGroup(mode);
    if (g in defaults) store.set('charly-ux-' + g, (defaults[g] = mode));
    update();
    if (dlg.open && !keep) close();
    draw();
    schedule();
    if (dlg.open) preview();
  }
  $('weatherMode').onclick = () => choose(defaults.weather);
  $('activityMode').onclick = () => choose('discovery');
  $('waterMode').onclick = () => choose(defaults.water);
  $('energyMode').onclick = () => choose(defaults.energy);
  Charly.chooseLayer = choose;
  // 3.8.1 : barre des univers repliable en un seul bouton rond (icône de l'univers actif) pour agrandir la carte.
  // Replié : un toucher déplie la barre le temps de choisir, puis elle se replie toute seule. « › » replie, 📌 garde déplié.
  const bar = document.querySelector('.map-modes'),
    fold = $('modesFold');
  let folded = store.get('charly-modes-folded', false) === true,
    peek = false;
  function syncFold() {
    document.body.classList.toggle('modes-folded', folded && !peek);
    document.body.classList.toggle('modes-peek', folded && peek);
    fold.setAttribute('aria-label', folded ? tr('layers.unfold') : tr('ui.modesFold.aria'));
    fold.setAttribute('aria-pressed', String(folded && peek));
    for (const b of bar.querySelectorAll('[data-universe]'))
      if (folded && !peek) b.setAttribute('aria-label', b.textContent.trim() + ' · ' + tr('layers.changeUniverse'));
      else b.removeAttribute('aria-label');
  }
  bar.addEventListener(
    'click',
    e => {
      if (!folded || peek || !e.target.closest('[data-universe]')) return;
      e.stopPropagation(); // le bouton rond déplie la barre au lieu de changer d'univers
      peek = true;
      syncFold();
    },
    true
  );
  bar.addEventListener('click', e => {
    if (peek && e.target.closest('[data-universe]')) {
      peek = false;
      syncFold();
    }
  });
  fold.onclick = () => {
    folded = peek ? false : !folded; // déplié → replié ; ouvert le temps de choisir → 📌 gardé déplié
    peek = false;
    store.set('charly-modes-folded', folded);
    syncFold();
  };
  onBack(35, () => {
    if (!peek) return false;
    peek = false;
    syncFold();
    return true;
  });
  syncFold();
  function open(opts = {}) {
    if ($('menuDialog').open) $('menuDialog').close();
    $('layerWelcome').hidden = !opts.welcome; // #219
    preview();
    syncSwitches();
    dlg.showModal();
  }
  function close() {
    dlg.close();
  }
  Charly.openLayers = open; // #147 : la ligne « Critère » de Bouger ouvre cet écran
  // #146 : les réglages solaires ont leur propre fenêtre (carte Mon solaire de Plus, ⚙ de la carte soleil).
  const solarDlg = $('solarDialog');
  function openSolar() {
    // #160 : depuis Plus, par-dessus (le refermer y ramène) ; depuis le ⚙ de la carte solaire, retour à la carte.
    $('solarWp').value = settings.wp;
    $('solarEfficiency').value = settings.efficiency;
    note();
    solarDlg.showModal();
  }
  $('solarClose').onclick = () => solarDlg.close();
  onBack(37, () => {
    if (!solarDlg.open) return false;
    solarDlg.close();
    return true;
  });
  $('layersFab').onclick = () => open();
  dlg.addEventListener('close', () => ($('layerWelcome').hidden = true));
  $('solarOpen').onclick = openSolar;
  legend.onclick = () => open();
  $('layerClose').onclick = close;
  dlg.addEventListener('cancel', e => {
    e.preventDefault();
    close();
  });
  onBack(50, () => {
    if (dlg.open) {
      close();
      return true;
    }
    return false;
  });
  /* #144 : huit pastilles rondes (une couleur par calque). Un toucher applique le calque sans fermer :
     l'aperçu et la carte derrière changent ; « Voir la carte » referme. */
  const SHORT = {
    weather: 'nav.weather',
    temperature: 'layer.short.temperature',
    rain: 'wx.rain',
    wind: 'app.wind',
    gust: 'alert.gusts',
    cloud: 'app.clouds',
    sun: 'app.sun',
    solar: 'layer.short.solar'
  };
  Charly.layerShort = id => (SHORT[id] ? tr(SHORT[id]) : ''); // #147 : nom court, dans le statut de Bouger
  // #208 : six critères météo, un seul à la fois. Soleil et Solaire ont quitté le menu.
  for (const id of groups.weather) {
    const m = WeatherLayers.modes.find(x => x.id === id);
    const b = btn('layer-dot', null, () => choose(id, true), m.name + ' · ' + m.desc);
    b.dataset.mode = id;
    b.append(h('b', 'layer-dot-ic', m.icon), h('span', null, tr(SHORT[id])));
    choices.append(b);
  }
  /* #208 : « Sur la carte » : des interrupteurs qui s'ajoutent au critère météo (tes spots, les aires, l'eau). */
  const SWITCHES = [
    {
      id: 'spots',
      icon: '⭐',
      name: () => tr('menu.spots'),
      sub: () => (SPOTS.length ? tr('common.spots', { n: SPOTS.length }) : tr('layers.spots.none')),
      get: () => showSpots,
      set: v => Charly.setShowSpots(v)
    },
    {
      id: 'aires',
      icon: '🚐',
      name: () => tr('layer.aires'),
      sub: () => tr('layers.aires.sub'),
      get: () => MapPlaces.get('aires'),
      set: v => MapPlaces.set('aires', v)
    },
    {
      id: 'water',
      icon: '🚰',
      name: () => tr('layer.waterpoints'),
      sub: () => tr('layers.water.sub'),
      get: () => MapPlaces.get('water'),
      set: v => MapPlaces.set('water', v)
    }
  ];
  const switches = $('layerSwitches');
  function syncSwitches() {
    for (const s of SWITCHES) {
      const row = switches.querySelector('[data-switch="' + s.id + '"]');
      row.setAttribute('aria-checked', String(!!s.get()));
      row.querySelector('small').textContent = s.sub();
    }
  }
  for (const s of SWITCHES) {
    const row = btn('layer-switch', null, () => {
      s.set(!s.get());
      syncSwitches();
    });
    row.setAttribute('role', 'switch');
    row.dataset.switch = s.id;
    const text = h('span', 'layer-switch-text');
    text.append(h('b', null, s.name()), h('small'));
    row.append(h('span', 'layer-switch-ic', s.icon), text, h('span', 'layer-switch-knob'));
    switches.append(row);
  }
  $('layerDone').onclick = close;
  // Aperçu : jusqu'à trois lieux en cache (le lieu choisi d'abord), placés comme sur la carte ; sinon un exemple.
  const SAMPLE = [
    ['Collioure', 0.3, 0.1, { t: 19, rainP: 10, wind: 18, direction: 300, gust: 34, cloud: 20, code: 1 }],
    ['Banyuls', 0.7, 0.3, { t: 17, rainP: 40, wind: 32, direction: 320, gust: 52, cloud: 60, code: 3 }],
    ['Céret', 0.36, 0.5, { t: 15, rainP: 70, wind: 9, direction: 270, gust: 21, cloud: 90, code: 61 }]
  ].map(([name, x, y, w], i) => ({ name, x, y, w, d: { sunshine: (7 - i * 2) * 3600, radiation: 19 - i * 5 } }));
  function places() {
    const out = [],
      seen = new Set();
    for (const c of [selected, store.get('charly-last-place', null), ...visible]) {
      if (!c || c.kind === 'me' || out.length >= 3) continue;
      const k = key(c),
        rec = cached.get(k);
      if (seen.has(k) || !rec || Date.now() - rec.at > KEEP) continue;
      const w = at(rec.data, day, hour);
      if (!w) continue;
      seen.add(k);
      out.push({ name: c.kind === 'spot' ? spotPillName(c) : c.name, c, w, d: dayOf(rec.data, day) });
    }
    if (!out.length || !map) return null;
    const pts = out.map(p => map.project([p.c.lon, p.c.lat])),
      xs = pts.map(q => q.x),
      ys = pts.map(q => q.y),
      span = (v, lo, hi) => (hi - lo < 1 ? 0.5 : (v - lo) / (hi - lo));
    out.forEach((p, i) => {
      p.x = 0.3 + 0.4 * span(xs[i], Math.min(...xs), Math.max(...xs));
      p.y = 0.1 + 0.4 * span(ys[i], Math.min(...ys), Math.max(...ys));
    });
    return out;
  }
  function pill(p) {
    const mk = WeatherLayers.marker(mode, p.w, p.d, settings);
    if (mode === 'temperature' && mk && WeatherLayers.finite(p.w.t)) mk.color = tempColor(p.w.t);
    const el = h('span', 'wx'),
      ico = h('span', 'wx-ico', mk?.icon ?? sky(p.w.code, p.w.night)[0]),
      val = h('span', 'wx-temp', mk?.value ?? Math.round(p.w.t) + '°');
    if (mk?.angle != null) {
      ico.classList.add('wind-arrow');
      ico.style.display = 'inline-block';
      ico.style.transform = 'rotate(' + mk.angle + 'deg)';
    }
    val.style.background = mk?.color ?? tempColor(p.w.t);
    el.append(ico, val, h('span', 'wx-name', p.name));
    el.style.left = p.x * 100 + '%';
    el.style.top = p.y * 100 + '%';
    return el;
  }
  function preview() {
    const real = places(),
      m = WeatherLayers.modes.find(x => x.id === mode);
    $('layerPreviewPills').replaceChildren(...(real || SAMPLE).map(pill));
    $('layerPreview').dataset.layer = mode;
    $('layerPreviewCaption').textContent =
      m.icon + ' ' + m.name + ' · ' + m.desc + (real ? '' : ' · ' + tr('layers.example'));
    // #147 : quand le calque change le critère de Bouger, on le dit (rien pour le critère par défaut).
    const M = typeof CharlyMove === 'undefined' ? null : CharlyMove, // chargé après ce fichier
      crit = M?.layerWant(mode) || 'sun';
    $('layerMoveCrit').hidden = crit === 'sun';
    if (M) $('layerMoveCrit').textContent = tr('layers.moveCrit', { crit: M.critName(crit) });
  }
  $('solarSave').onclick = () => {
    const wp = +$('solarWp').value,
      eff = +$('solarEfficiency').value;
    if (!valid(wp, 10, 10000) || !valid(eff, 10, 100)) {
      $('solarSettingsNote').textContent = tr('solar.invalid');
      return;
    }
    settings = { wp, efficiency: eff };
    configured = true;
    Charly.solarVersion = (Charly.solarVersion || 0) + 1;
    store.set('charly-solar-settings', settings);
    note();
    update();
    draw();
  };
  Charly.layerMarker = (w, d) => {
    const m = WeatherLayers.marker(mode, w, d, settings);
    if (mode === 'temperature' && m && WeatherLayers.finite(w.t)) m.color = tempColor(w.t);
    return m;
  };
  // #123 : la tuile Mon solaire donne l'estimation du jour, là où on regarde la météo.
  document.addEventListener('charly:menu', () => {
    const p = selected || store.get('charly-last-place', null),
      d = configured && p && cached.get(key(p)) ? dayOf(cached.get(key(p)).data, 0) : null,
      v = d ? WeatherLayers.energy(d.radiation, settings.wp, settings.efficiency) : null;
    $('solarOpen').querySelector('small').textContent =
      v === null
        ? tr('menu.solar.sub')
        : tr('menu.solar.today', { kwh: CharlyI18n.num(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
  });
  // #175 : le panneau met la production du jour en avant quand le calque Solaire est affiché.
  Charly.solarKwh = d => WeatherLayers.energy(d?.radiation, settings.wp, settings.efficiency);
  Charly.solarSetup = () => tr('solar.setup', { wp: settings.wp, eff: settings.efficiency });
  Charly.solarCard = data => {
    const box = h('section', 'solar-card');
    const header = h('div', 'solar-head');
    header.append(h('strong', null, tr('solar.title')), btn('solar-config', '⚙', openSolar, tr('menu.solar.sub')));
    const d = dayOf(data, day),
      v = WeatherLayers.energy(d?.radiation, settings.wp, settings.efficiency);
    const label = h(
      'small',
      null,
      dayLong(day) +
        ' · ' +
        tr('solar.setup', { wp: settings.wp, eff: settings.efficiency }) +
        (configured ? '' : ' · ' + tr('solar.exampleTag'))
    );
    box.append(
      header,
      label,
      h(
        'b',
        'solar-value',
        v === null
          ? tr('solar.noData')
          : CharlyI18n.num(v, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' kWh'
      ),
      h('small', null, tr('solar.note'))
    );
    if (v !== null && WeatherLayers.finite(d.sunshine))
      box.append(
        h(
          'small',
          null,
          '☀ ' +
            tr('solar.sun', {
              n: CharlyI18n.num(d.sunshine / 3600, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
            })
        )
      );
    const week = h('div', 'solar-week');
    for (let i = 0; i < 7; i++) {
      const x = dayOf(data, i),
        n = WeatherLayers.energy(x?.radiation, settings.wp, settings.efficiency);
      const b = btn(
        i === day ? 'active' : '',
        null,
        () => {
          day = i;
          followNow = false;
          syncControls();
          draw();
        },
        dayLong(i) + ' ' + (n === null ? tr('solar.unavailable') : n.toFixed(2) + ' kWh')
      );
      b.append(
        h('small', null, dayShort(i)),
        h('strong', null, n === null ? '—' : CharlyI18n.num(n, { minimumFractionDigits: 1, maximumFractionDigits: 1 }))
      );
      week.append(b);
    }
    box.append(week, h('small', null, tr('solar.weekNote')));
    return box;
  };
  note();
  update();
  draw();
})();
