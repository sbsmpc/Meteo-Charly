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
  function choose(next) {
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
    if (dlg.open) close();
    draw();
    schedule();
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
    dlg.showModal();
  }
  function close() {
    dlg.close();
  }
  // #146 : les réglages solaires ont leur propre fenêtre (carte Mon solaire de Plus, ⚙ de la carte soleil).
  const solarDlg = $('solarDialog');
  function openSolar() {
    if ($('menuDialog').open) $('menuDialog').close();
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
  // 3.5 : calques rangés sous les quatre univers des boutons du haut (un seul modèle : univers › calque).
  for (const [group, ids] of Object.entries(groups)) {
    // 4.0 : Découvrir et Services quittent les calques (l'eau a son onglet) ; restent la météo et le soleil.
    if (group === 'discover' || group === 'water') continue;
    choices.append(h('h3', 'layer-group', headings[group][0]));
    for (const id of ids) {
      const m = WeatherLayers.modes.find(x => x.id === id);
      const b = btn('layer-option', null, () => {
        choose(m.id);
      });
      b.dataset.mode = m.id;
      b.append(h('span', 'layer-icon', m.icon), h('span', 'layer-name', m.name), h('small', null, m.desc));
      choices.append(b);
    }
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
  $('menuOpen').addEventListener('click', () => {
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
