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
  function update() {
    Charly.layerMode = window.charlyLayerMode = mode;
    document.body.classList.toggle('discovery-mode', mode === 'discovery');
    // 3.9 : points d'eau et aires partagent la mise en page de l'univers Services.
    document.body.classList.toggle('water-mode', mode === 'waterpoints' || mode === 'aires');
    for (const universe of Charly.universes.values()) universe.setMode(mode);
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
  function open() {
    if ($('menuDialog').open) $('menuDialog').close();
    preview();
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
  for (const id of [...groups.weather, ...groups.energy]) {
    const m = WeatherLayers.modes.find(x => x.id === id);
    const b = btn('layer-dot', null, () => choose(id, true), m.name + ' · ' + m.desc);
    b.dataset.mode = id;
    b.append(h('b', 'layer-dot-ic', m.icon), h('span', null, tr(SHORT[id])));
    choices.append(b);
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
