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
      ? 'Configuration enregistrée : ' + settings.wp + ' Wc · ' + settings.efficiency + ' %'
      : 'Exemple initial : 300 Wc, 75 %. À adapter à tes panneaux.';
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
    weather: ['MÉTÉO', 'Prévisions sur la carte'],
    discover: ['DÉCOUVRIR', 'Explorer les alentours'],
    water: ['SERVICES', 'Eau, aires et vidange'],
    energy: ['ÉNERGIE', 'Anticiper le soleil']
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
    legend.setAttribute('aria-label', m.name + ' · ' + m.desc + ' · Changer de calque');
    $('layerOpen').setAttribute('aria-pressed', String(mode !== 'weather'));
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
    if (getGroup(mode) === 'water') store.set('charly-ux-water', (defaults.water = mode));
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
    fold.setAttribute('aria-label', folded ? 'Garder les univers dépliés' : 'Replier les univers');
    fold.setAttribute('aria-pressed', String(folded && peek));
    for (const b of bar.querySelectorAll('[data-universe]'))
      if (folded && !peek) b.setAttribute('aria-label', b.textContent.trim() + ' · changer d’univers');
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
  for (const k of ['weather', 'energy']) {
    const select = $(k + 'Default');
    for (const id of groups[k]) {
      const opt = h('option', null, WeatherLayers.modes.find(x => x.id === id).name);
      opt.value = id;
      select.append(opt);
    }
    select.value = defaults[k];
    select.onchange = () => {
      defaults[k] = select.value;
      store.set('charly-ux-' + k, select.value);
    };
  }
  function open(solar = false) {
    if ($('menuDialog').open) $('menuDialog').close();
    $('solarWp').value = settings.wp;
    $('solarEfficiency').value = settings.efficiency;
    note();
    $('solarSettings').open = solar;
    dlg.showModal();
  }
  function close() {
    dlg.close();
  }
  $('layerOpen').onclick = () => open();
  $('layersFab').onclick = () => open();
  $('solarOpen').onclick = () => open(true);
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
      $('solarSettingsNote').textContent = 'Puissance : 10–10 000 Wc. Rendement : 10–100 %.';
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
  Charly.solarCard = data => {
    const box = h('section', 'solar-card');
    const header = h('div', 'solar-head');
    header.append(
      h('strong', null, '☀️ Potentiel solaire'),
      btn('solar-config', '⚙', () => open(true), 'Configurer mes panneaux')
    );
    const d = dayOf(data, day),
      v = WeatherLayers.energy(d?.radiation, settings.wp, settings.efficiency);
    const label = h(
      'small',
      null,
      dayLong(day) +
        ' · ' +
        settings.wp +
        ' Wc · ' +
        settings.efficiency +
        ' %' +
        (configured ? '' : ' · configuration exemple')
    );
    box.append(
      header,
      label,
      h('b', 'solar-value', v === null ? 'Données indisponibles' : v.toFixed(2).replace('.', ',') + ' kWh'),
      h('small', null, 'Estimation sur la journée · panneaux à plat, sans ombre')
    );
    if (v !== null && WeatherLayers.finite(d.sunshine))
      box.append(h('small', null, '☀ ' + (d.sunshine / 3600).toFixed(1).replace('.', ',') + ' h de soleil prévues'));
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
        dayLong(i) + ' ' + (n === null ? 'indisponible' : n.toFixed(2) + ' kWh')
      );
      b.append(h('small', null, dayShort(i)), h('strong', null, n === null ? '—' : n.toFixed(1).replace('.', ',')));
      week.append(b);
    }
    box.append(week, h('small', null, 'kWh/jour estimés · production réelle variable'));
    return box;
  };
  note();
  update();
  draw();
})();
