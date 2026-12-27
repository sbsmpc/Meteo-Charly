'use strict';
(() => {
  const manager = $('spotManager'),
    editor = $('spotEditor');
  let editing = null,
    picking = false,
    returnToManager = false,
    suppressClickUntil = 0,
    kindFilter = 'all';
  const notice = t => {
    $('spotNotice').textContent = t;
  };
  // 3.3 : suppression immédiate avec « Annuler » pendant 6 s, au lieu d'une boîte de confirmation système.
  let undoTimer = null;
  function undoToast(text, undo) {
    clearTimeout(undoTimer);
    manager.querySelector('.undo-toast')?.remove();
    const box = h('div', 'undo-toast'),
      label = h('span', null, text);
    box.setAttribute('role', 'status');
    box.append(
      label,
      btn('undo-button', tr('spots.undo'), () => {
        clearTimeout(undoTimer);
        box.remove();
        undo();
      })
    );
    manager.append(box);
    undoTimer = setTimeout(() => box.remove(), 6000);
  }
  function persist(next) {
    try {
      SpotData.save(next);
      if (!store.get('charly-unsaved-since', 0)) store.set('charly-unsaved-since', Date.now());
    } catch (e) {
      notice(tr('spots.storageFailed'));
      return false;
    }
    const old = selected && selected.kind === 'spot' ? selected.spotId : null;
    SPOTS.splice(0, SPOTS.length, ...next);
    if (old) {
      const i = SPOTS.findIndex(x => x.id === old);
      if (i < 0) closePlace();
      else {
        selected = { ...selected, ...spotPlace(i) };
        store.set('charly-last-place', selected);
        if (stale(selected))
          fetchMany([selected])
            .then(draw)
            .catch(() => {});
      }
    }
    render();
    updateSpots();
    hideResults();
    draw();
    schedule();
    if (Charly.syncAlerts) Charly.syncAlerts();
    return true;
  }
  let rendered = false,
    shown = [];
  // #36 : partager la sélection affichée (liste, catégorie, favoris, pays, recherche).
  function shareTitle() {
    const f = filterState();
    if (f.list) return '« ' + f.list + ' »';
    const bits = [
      f.category || null,
      f.favorite ? tr('spots.favorites') : null,
      f.kind === 'avoid' ? tr('spots.toAvoid') : null,
      f.country || null
    ].filter(Boolean);
    return bits.length ? tr('menu.spots') + ' · ' + bits.join(' · ') : tr('menu.spots');
  }
  $('spotShare').onclick = async () => {
    if (!shown.length) return;
    if (shown.length > 20 && !(await ask(tr('spots.shareMany', { n: shown.length }), tr('spots.shareOk')))) return;
    const r = await Charly.shareSpots(shown, shareTitle());
    if (r === 'copied') notice(tr('spots.listCopied'));
    else if (r === 'failed') notice(tr('spots.shareFailed'));
  };
  /* #142 : catégories en pastilles (SpotTypes.CATS) ; « Autre catégorie… » en dessous garde la saisie libre. */
  const { CATS, catLabel, catValue } = SpotTypes;
  const sameCat = (a, b) => SpotTypes.norm(a).trim() === SpotTypes.norm(b).trim();
  function render() {
    const countries = [...new Set(SPOTS.map(d => d.country))].sort((a, b) => a.localeCompare(b, 'fr'));
    const select = $('spotCountryFilter'),
      previous = select.value || (!rendered ? savedFilters.country : '');
    const options = [
      new Option(tr('ui.spotCountryFilter.1'), ''),
      ...countries.map(c => new Option(c + ' (' + SPOTS.filter(d => d.country === c).length + ')', c))
    ];
    select.replaceChildren(...options);
    select.value = countries.includes(previous) ? previous : '';
    for (const [id, values, title] of [
      ['spotCategoryFilter', SPOTS.map(d => d.category), tr('spots.allCategories')],
      ['spotListFilter', SPOTS.flatMap(d => d.lists || []), tr('spots.allLists')]
    ]) {
      const el = $(id),
        old = el.value || (!rendered ? savedFilters[id === 'spotCategoryFilter' ? 'category' : 'list'] : ''),
        opts = [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
      el.replaceChildren(
        new Option(title, ''),
        ...opts.map(
          v => new Option(id === 'spotCategoryFilter' ? SpotTypes.ofCategory(v).emoji + ' ' + catLabel(v) : v, v)
        )
      );
      el.value = opts.includes(old) ? old : '';
    }
    rendered = true;
    filterMemo = null;
    const f = filterState(),
      q = norm($('spotSearch').value.trim()),
      filtered = SPOTS.filter(
        d =>
          matches(d, f) &&
          (!f.country || d.country === f.country) &&
          (!q || norm(d.name + ' ' + d.country + ' ' + d.description).includes(q))
      );
    // #161 : « Près de moi » (par défaut) trie par distance depuis ta position, le lieu choisi ou le centre de la
    // carte ; « A → Z » garde le classement par pays puis par nom.
    const from = sortMode === 'near' ? origin() : null;
    if (from) {
      for (const d of filtered) d._km = CharlyHeading.distance(from, d);
      filtered.sort((a, b) => a._km - b._km);
    } else if (sortMode === 'visits')
      // #202 : la visite la plus récente d'abord ; les spots jamais visités ensuite, par nom.
      filtered.sort((a, b) => lastDay(b).localeCompare(lastDay(a)) || a.name.localeCompare(b.name, 'fr'));
    else filtered.sort((a, b) => a.country.localeCompare(b.country, 'fr') || a.name.localeCompare(b.name, 'fr'));
    syncListChips();
    $('spotCount').textContent =
      tr('spots.count', { n: filtered.length, total: SPOTS.length }) +
      (SPOTS.some(x => x.avoid) ? ' · ' + tr('spots.avoidCount', { n: SPOTS.filter(x => x.avoid).length }) : '');
    shown = filtered;
    $('spotShare').disabled = !filtered.length;
    const list = $('spotList');
    list.replaceChildren();
    miniMap(from ? filtered.slice(0, PINS) : [], from);
    if (!filtered.length) {
      list.append(h('p', 'muted', SPOTS.length ? tr('spots.noneFound') : tr('spots.empty')));
      return;
    }
    let country = null;
    filtered.forEach((d, n) => {
      if (!from && sortMode !== 'visits' && country !== d.country) {
        country = d.country;
        list.append(h('h3', 'spot-group', country));
      }
      const row = h('div', 'spot-row' + (d.avoid ? ' avoid-row' : '')),
        main = btn(
          'spot-main',
          null,
          () => {
            manager.close();
            showSpots = true;
            store.set('charly-show-spots', true);
            applySpotsVisibility();
            selectSpot(SPOTS.findIndex(x => x.id === d.id));
          },
          tr('move.seeWeather.aria', { name: d.name })
        );
      const type = SpotTypes.of(d),
        ic = h('span', 'spot-ic', d.avoid ? '⛔' : type.emoji),
        text = h('span', 'spot-text'),
        name = h('strong', null, (from && n < PINS ? n + 1 + ' · ' : '') + (d.favorite ? '★ ' : '') + d.name);
      if (d.paid && !d.avoid) ic.append(h('span', 'paid-tag', '€'));
      if (!d.avoid) row.style.setProperty('--type', type.color); // #36 : couleur du type
      row.dataset.id = d.id;
      const meta = h('small', 'spot-meta');
      if (from) meta.append(h('b', 'spot-km', km(d._km)), ' · ');
      meta.append([catLabel(d.category), ...(d.lists || [])].filter(Boolean).join(' · ') || d.country);
      text.append(name, meta);
      const seen = Visits.badge(d, sortMode === 'visits');
      if (seen) text.append(seen);
      if (d.avoid) text.append(h('small', 'avoid-tag', tr('spots.avoidTag')));
      if (d.description) text.append(h('small', 'spot-desc', d.description));
      main.append(ic, text);
      const wx = weatherNow(d);
      if (wx) main.append(nowChip(wx));
      // Les actions (favori, GPS, modifier, supprimer) se déplient par ⋮ : la liste reste lisible.
      const more = btn(
        'spot-dots',
        '⋮',
        () => {
          const open = !row.classList.contains('open');
          for (const r of list.querySelectorAll('.spot-row.open')) r.classList.remove('open');
          row.classList.toggle('open', open);
          more.setAttribute('aria-expanded', String(open));
        },
        tr('spots.actions.aria', { name: d.name })
      );
      more.setAttribute('aria-expanded', 'false');
      const actions = h('div', 'spot-row-actions');
      actions.append(
        btn(
          'spot-mini',
          d.favorite ? '★' : '☆',
          () => persist(SPOTS.map(x => (x.id === d.id ? { ...x, favorite: !x.favorite } : x))),
          tr('spots.favorite.aria', { name: d.name })
        ),
        btn(
          'spot-mini',
          'GPS',
          async () => notice((await copyCoords(d.lat, d.lon)) ? tr('app.copied') + '.' : tr('app.copyFailed') + '.'),
          tr('spots.copy.aria', { name: d.name })
        ),
        btn('spot-mini', '✎', () => openEditor(d, true), tr('spots.edit.aria', { name: d.name })),
        btn(
          'spot-mini danger',
          '✕',
          () => {
            const at = SPOTS.findIndex(x => x.id === d.id);
            if (at < 0 || !persist(SPOTS.filter(x => x.id !== d.id))) return;
            notice('');
            undoToast(tr('spots.deleted', { name: d.name }), () => {
              if (SPOTS.some(x => x.id === d.id)) return;
              const next = SPOTS.slice();
              next.splice(Math.min(at, next.length), 0, d);
              if (persist(next)) notice(tr('spots.deleteUndone'));
            });
          },
          tr('spots.delete.aria', { name: d.name })
        )
      );
      row.append(main, more, actions);
      list.append(row);
    });
    coverage(filtered);
    if (manager.open) loadAhead(filtered);
  }
  /* ---------- #161 : autour de moi ---------- */
  const PINS = 6; // numérotés sur la mini-carte et dans la liste
  // Lu dès ici : le premier rendu peut précéder la lecture des autres filtres plus bas.
  let sortMode = ['name', 'visits'].includes((store.get('charly-spot-filters', {}) || {}).sort)
    ? store.get('charly-spot-filters', {}).sort
    : 'near';
  function origin() {
    if (typeof userMarker !== 'undefined' && userMarker) {
      const p = userMarker.getLngLat();
      return { lat: p.lat, lon: p.lng, kind: 'gps' };
    }
    if (selected && selected.kind !== 'me') return { lat: selected.lat, lon: selected.lon, kind: 'place' };
    const c = typeof map !== 'undefined' ? map?.getCenter?.() : null;
    return c ? { lat: c.lat, lon: c.lng, kind: 'map' } : null;
  }
  const km = v =>
    v < 10 ? CharlyI18n.num(v, { maximumFractionDigits: 1 }) + ' km' : CharlyI18n.num(Math.round(v)) + ' km';
  // #231 : la pastille dit ce qu'elle est (la météo de maintenant, pas celle d'une visite).
  function nowChip(wx) {
    const c = h('span', 'spot-wx', wx);
    c.title = tr('spots.wxNow');
    c.setAttribute('aria-label', tr('spots.wxNow') + ' : ' + wx);
    return c;
  }
  // #231 : les spots sans prévision en mémoire la reçoivent en arrière-plan : ceux du haut de la liste à l'ouverture,
  // puis ceux qui défilent à l'écran, par envois groupés (20 au plus). Leur pastille apparaît. Hors ligne : rien.
  const AHEAD = 20,
    pending = new Map();
  let aheadToken = 0,
    flushTimer = 0,
    busy = false;
  const missing = d => !d.avoid && !cached.get(key(d))?.data;
  async function fetchSome(list) {
    const token = aheadToken,
      wanted = list.filter(missing).slice(0, AHEAD);
    if (!wanted.length || navigator.onLine === false || Charly.net?.offline) return;
    if (busy) {
      for (const d of wanted) pending.set(d.id, d); // repris après l'envoi en cours
      return;
    }
    busy = true;
    try {
      await fetchMany(wanted);
    } catch {
      return;
    } finally {
      busy = false;
    }
    if (token !== aheadToken || !manager.open) return;
    for (const d of wanted) {
      const row = $('spotList').querySelector(`.spot-row[data-id="${CSS.escape(d.id)}"] .spot-main`),
        wx = weatherNow(d);
      if (row && wx && !row.querySelector('.spot-wx')) row.append(nowChip(wx));
    }
    coverage(shown);
    inView();
    if (pending.size) flush();
  }
  function flush() {
    clearTimeout(flushTimer);
    flushTimer = setTimeout(() => {
      const list = [...pending.values()];
      pending.clear();
      fetchSome(list);
    }, 400);
  }
  // Les lignes à l'écran (± une demi-hauteur) dont le spot n'a pas encore de prévision.
  function inView() {
    const H = innerHeight;
    for (const row of $('spotList').querySelectorAll('.spot-row')) {
      if (row.querySelector('.spot-wx')) continue;
      const r = row.getBoundingClientRect();
      if (r.bottom < -H / 2 || r.top > H * 1.5) continue;
      const d = byIdNow.get(row.dataset.id);
      if (d && missing(d)) pending.set(d.id, d);
    }
  }
  let byIdNow = new Map();
  function loadAhead(list) {
    aheadToken++;
    pending.clear();
    byIdNow = new Map(list.map(d => [d.id, d]));
    fetchSome(list);
  }
  // En faisant défiler (même d'un coup jusqu'en bas) : les lignes arrivées à l'écran.
  manager.addEventListener(
    'scroll',
    () => {
      if (!manager.open) return;
      inView();
      if (pending.size) flush();
    },
    { capture: true, passive: true }
  );
  // #231 : combien de spots ont leur pastille, et comment l'avoir pour tous (Hors connexion › Tous).
  function coverage(list) {
    const note = $('spotWxNote');
    if (!note) return;
    const n = list.filter(d => !d.avoid).length,
      withWx = list.filter(d => !d.avoid && weatherNow(d)).length;
    note.hidden = !n || withWx >= n;
    if (note.hidden) return;
    note.replaceChildren(h('span', null, tr('spots.wxCoverage', { n: withWx, total: n })));
    // Enregistrer tout pour le hors ligne : seulement quand l'écran Alertes est ouvert (#165 : en pause sinon).
    if (!Charly.alertsPaused)
      note.append(
        btn('spot-wx-all', tr('spots.wxAll'), () => {
          manager.close();
          $('travelOpen')?.click();
          setTimeout(() => Charly.alertsTab?.('offline'), 0);
        })
      );
    else if (navigator.onLine !== false) note.append(h('span', null, tr('spots.wxScroll')));
  }
  // Météo de l'heure, si la prévision du spot est déjà là (hors ligne compris) : pas de requête ici.
  function weatherNow(d) {
    const rec = cached.get(key(d));
    if (!rec?.data) return '';
    try {
      const w = at(rec.data, 0, new Date().getHours());
      return w ? sky(w.code, w.night)[0] + ' ' + Math.round(w.t) + '°' : '';
    } catch {
      return '';
    }
  }
  // Mini-carte schématique (sans tuiles, donc aussi hors ligne) : toi au centre, les spots les plus proches numérotés.
  function miniMap(spots, from) {
    const box = $('spotMiniMap');
    box.hidden = !spots.length;
    box.replaceChildren();
    if (!spots.length) return;
    const RATIO = 2.2,
      k = Math.cos((from.lat * Math.PI) / 180),
      pts = [from, ...spots].map(p => ({ x: p.lon * k, y: -p.lat }));
    const xs = pts.map(p => p.x),
      ys = pts.map(p => p.y),
      cx = (Math.min(...xs) + Math.max(...xs)) / 2,
      cy = (Math.min(...ys) + Math.max(...ys)) / 2,
      sx = Math.max(...xs) - Math.min(...xs) || 1e-3,
      sy = Math.max(...ys) - Math.min(...ys) || 1e-3,
      sc = Math.min((RATIO * 0.84) / sx, 0.72 / sy);
    const place = (el, p) => {
      el.style.left = 50 + ((p.x - cx) * sc * 100) / RATIO + '%';
      el.style.top = 50 + (p.y - cy) * sc * 100 + '%';
    };
    const me = h('span', 'spots-me');
    me.title = tr('move.from.' + from.kind);
    place(me, pts[0]);
    box.append(me);
    spots.forEach((d, i) => {
      const pin = btn('spots-pin', String(i + 1), () => flash(d.id), d.name);
      pin.style.setProperty('--type', d.avoid ? '#b3263a' : SpotTypes.of(d).color);
      place(pin, pts[i + 1]);
      box.append(pin);
    });
  }
  function flash(id) {
    const row = $('spotList').querySelector(`.spot-row[data-id="${CSS.escape(id)}"]`);
    if (!row) return;
    row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    row.classList.remove('flash');
    void row.offsetWidth;
    row.classList.add('flash');
  }
  function syncListChips() {
    $('spotSortNear').setAttribute('aria-pressed', String(sortMode === 'near'));
    $('spotSortName').setAttribute('aria-pressed', String(sortMode === 'name'));
    $('spotSortVisits').setAttribute('aria-pressed', String(sortMode === 'visits'));
    $('spotFavChip').setAttribute('aria-pressed', String($('spotFavoriteFilter').checked));
    $('spotAvoidChip').setAttribute('aria-pressed', String(kindFilter === 'avoid'));
    const n = [
      $('spotSearch').value.trim(),
      $('spotCountryFilter').value,
      $('spotCategoryFilter').value,
      $('spotListFilter').value,
      kindFilter !== 'all',
      $('spotFavoriteFilter').checked
    ].filter(Boolean).length;
    $('spotFilterCount').textContent = n ? String(n) : '';
  }
  // 3.3 : l'état des filtres est lu une fois par lot (microtâche) et non plus 4 fois par spot dans le DOM.
  let filterMemo = null;
  function filterState() {
    if (!filterMemo) {
      filterMemo = {
        kind: kindFilter,
        category: $('spotCategoryFilter').value,
        list: $('spotListFilter').value,
        favorite: $('spotFavoriteFilter').checked,
        country: $('spotCountryFilter').value,
        map: $('spotMapFilter').checked
      };
      queueMicrotask(() => {
        filterMemo = null;
      });
    }
    return filterMemo;
  }
  function matches(d, f = filterState()) {
    return (
      (f.kind === 'all' || (f.kind === 'avoid' ? d.avoid : !d.avoid)) &&
      (!f.category || d.category === f.category) &&
      (!f.list || d.lists?.includes(f.list)) &&
      (!f.favorite || d.favorite)
    );
  }
  const savedFilters = store.get('charly-spot-filters', {}) || {};
  kindFilter = ['all', 'good', 'avoid'].includes(savedFilters.kind) ? savedFilters.kind : 'all';
  function syncKinds() {
    for (const [id, k] of [
      ['spotKindAll', 'all'],
      ['spotKindGood', 'good'],
      ['spotKindAvoid', 'avoid']
    ])
      $(id).setAttribute('aria-pressed', String(kindFilter === k));
  }
  function chooseKind(k) {
    kindFilter = k;
    filterMemo = null;
    syncKinds();
    render();
    saveFilters();
    updateSpots();
  }
  for (const [id, k] of [
    ['spotKindAll', 'all'],
    ['spotKindGood', 'good'],
    ['spotKindAvoid', 'avoid']
  ])
    $(id).onclick = () => chooseKind(k);
  syncKinds();
  for (const [id, k] of [
    ['spotFavoriteFilter', 'favorite'],
    ['spotMapFilter', 'map']
  ])
    $(id).checked = !!savedFilters[k];
  function saveFilters() {
    store.set('charly-spot-filters', {
      kind: kindFilter,
      favorite: $('spotFavoriteFilter').checked,
      map: $('spotMapFilter').checked,
      category: $('spotCategoryFilter').value,
      list: $('spotListFilter').value,
      country: $('spotCountryFilter').value,
      sort: sortMode
    });
  }
  // #161 : pastilles de tri et de filtre rapide ; les autres filtres sont repliés sous « Rechercher et filtrer ».
  const setSort = m => {
    sortMode = m;
    render();
    saveFilters();
  };
  $('spotSortNear').onclick = () => setSort('near');
  $('spotSortName').onclick = () => setSort('name');
  $('spotSortVisits').onclick = () => setSort('visits');
  $('spotFavChip').onclick = () => {
    $('spotFavoriteFilter').checked = !$('spotFavoriteFilter').checked;
    $('spotFavoriteFilter').dispatchEvent(new Event('change'));
  };
  $('spotAvoidChip').onclick = () => chooseKind(kindFilter === 'avoid' ? 'all' : 'avoid');
  // Menu ⋯ : GPX, partage, alertes, lieu à éviter, filtres sur la carte. Un choix le referme (sauf la case).
  const menuEl = $('spotMenu');
  function setMenu(open) {
    menuEl.hidden = !open;
    $('spotMore').setAttribute('aria-expanded', String(open));
  }
  $('spotMore').onclick = () => setMenu(menuEl.hidden);
  menuEl.addEventListener('click', e => e.target.closest('button') && setMenu(false));
  manager.addEventListener('click', e => {
    if (!menuEl.hidden && !menuEl.contains(e.target) && !e.target.closest('#spotMore')) setMenu(false);
  });
  manager.addEventListener('close', () => setMenu(false));
  Charly.spotMapMatch = d => {
    const f = filterState();
    return !f.map || (matches(d, f) && (!f.country || d.country === f.country));
  };
  for (const id of ['spotCategoryFilter', 'spotListFilter', 'spotFavoriteFilter', 'spotMapFilter', 'spotCountryFilter'])
    $(id).addEventListener('change', () => {
      filterMemo = null;
      render();
      saveFilters();
      updateSpots();
    });
  function openManager() {
    render();
    notice(SpotData.issue ? '⚠ ' + SpotData.issue + '.' : '');
    backupReminder();
    if (!manager.open) manager.showModal();
    loadAhead(shown); // #231
  }
  function syncChips() {
    const v = $('spotCategory').value;
    $('spotCatChips').replaceChildren(
      ...CATS.map(([value, emoji, key]) => {
        const b = btn('add-chip', emoji + ' ' + tr(key), () => {
          $('spotCategory').value = sameCat(catValue(v), value) ? '' : catLabel(value);
          syncChips();
        });
        b.setAttribute('aria-pressed', String(sameCat(catValue(v), value)));
        return b;
      })
    );
  }
  $('spotCategory').addEventListener('input', syncChips);
  /* « Où ? » : la position choisie se voit (d'où elle vient), ou ce qu'il reste à faire. */
  let whereFrom = null;
  function showWhere(from = whereFrom) {
    const v = id => Number($(id).value.trim().replace(',', '.')),
      lat = v('spotLat'),
      lon = v('spotLon'),
      ok = $('spotLat').value.trim() && $('spotLon').value.trim() && Number.isFinite(lat) && Number.isFinite(lon);
    whereFrom = from;
    const box = $('spotWhere');
    box.classList.toggle('ok', !!ok);
    box.classList.remove('bad');
    $('spotWhereMain').textContent = ok
      ? CharlyI18n.num(lat, { maximumFractionDigits: 5 }) + ' · ' + CharlyI18n.num(lon, { maximumFractionDigits: 5 })
      : tr('spots.where.none');
    $('spotWhereSub').textContent = ok ? tr('spots.where.' + (from || 'typed')) : tr('spots.where.hint');
  }
  for (const id of ['spotLat', 'spotLon']) $(id).addEventListener('input', () => showWhere('typed'));
  // Une erreur corrigée s'efface aussitôt (champ rouge et message).
  for (const id of ['spotName', 'spotLat', 'spotLon'])
    $(id).addEventListener('input', () => {
      if (!$(id).hasAttribute('aria-invalid')) return;
      $(id).removeAttribute('aria-invalid');
      $('spotError').textContent = '';
    });
  /* ---------- #202 : mes visites ---------- */
  let editVisits = [];
  const lastDay = d => d.visits?.[0]?.d || '';
  function renderVisits() {
    const box = $('spotVisits');
    box.replaceChildren(
      ...editVisits.map((v, i) => {
        const chip = h('span', 'visit-date', Visits.long(v.d) + ' ');
        chip.append(
          btn(
            'visit-x',
            '✕',
            () => {
              editVisits.splice(i, 1);
              renderVisits();
            },
            tr('visits.remove.aria', { date: Visits.long(v.d) })
          )
        );
        return chip;
      })
    );
    $('spotVisitsNote').textContent = editVisits.length
      ? tr('visits.count', { n: editVisits.length }) +
        (editVisits.length > 1 ? ' · ' + tr('visits.first', { date: Visits.long(editVisits.at(-1).d) }) : '')
      : tr('visits.empty');
    $('spotVisitDate').max = Visits.today();
  }
  $('spotVisitAdd').onclick = () => {
    const i = $('spotVisitDate');
    i.value = '';
    try {
      i.showPicker();
    } catch {
      i.hidden = false;
      i.focus();
    }
  };
  $('spotVisitDate').onchange = e => {
    const v = e.target.value;
    if (!v || v > Visits.today()) return;
    editVisits = SpotData.visits([...editVisits, { d: v }]);
    e.target.hidden = true;
    renderVisits();
  };
  // Fiche du spot et proposition GPS : « J'y suis » note aujourd'hui ; un second toucher le même jour l'annule.
  Charly.toggleVisit = (id, wx) => {
    const d = SPOTS.find(x => x.id === id);
    if (!d) return;
    const today = Visits.today(),
      had = (d.visits || []).some(v => v.d === today),
      visits = had
        ? d.visits.filter(v => v.d !== today)
        : SpotData.visits([{ d: today, wx: wx || Charly.wxSnapshot?.(d) }, ...(d.visits || [])]);
    if (persist(SPOTS.map(x => (x.id === id ? { ...x, visits } : x)))) {
      status(had ? tr('visits.removed') : tr('visits.added'), 3000);
      if (!had) CharlyHeading.arrived(d.lat, d.lon, d.id); // #229 : arrivé à destination
    }
  };
  function openEditor(d = null, fromManager = false) {
    editing = d?.id || null;
    returnToManager = fromManager;
    $('spotEditorTitle').textContent = editing
      ? tr('spots.editor.edit')
      : d?.avoid
        ? tr('spots.editor.addAvoid')
        : tr('ui.spotEditorTitle');
    $('spotName').value = d?.name || '';
    $('spotCountry').value = d?.country || '';
    $('spotLat').value = d?.lat ?? '';
    $('spotLon').value = d?.lon ?? '';
    $('spotDescription').value = d?.description || '';
    $('spotCategory').value = catLabel(d?.category);
    $('spotLists').value = (d?.lists || []).join(', ');
    $('spotFavorite').checked = !!d?.favorite;
    $('spotAvoid').checked = !!d?.avoid;
    $('spotPaid').checked = !!d?.paid;
    editVisits = SpotData.visits(d?.visits);
    renderVisits();
    $('categorySuggestions').replaceChildren(
      ...[
        ...new Set([
          'Nature',
          'Camping',
          'Aire de camping-car',
          'Parking',
          'Service',
          'Visite',
          ...SPOTS.map(x => x.category).filter(Boolean)
        ])
      ]
        .map(catLabel)
        .filter((v, i, a) => a.indexOf(v) === i)
        .map(v => new Option(v, v))
    );
    $('spotError').textContent = '';
    for (const id of ['spotName', 'spotLat', 'spotLon']) $(id).removeAttribute('aria-invalid');
    $('spotCoordsBox').open = false;
    $('spotMoreBox').open = !!(d?.country || d?.lists?.length || d?.description || d?.avoid);
    syncChips();
    showWhere(Number.isFinite(d?.lat) ? (editing ? 'saved' : 'map') : null);
    if (manager.open) manager.close();
    if (!editor.open) editor.showModal();
  }
  function closeEditor() {
    editor.close();
    if (picking) {
      picking = false;
      document.body.classList.remove('spot-picking');
      picker.hidden = true;
    }
    if (returnToManager) openManager();
  }
  $('manageSpots').onclick = openManager;
  $('spotClose').onclick = () => manager.close();
  $('spotSearch').oninput = render;
  $('spotCountryFilter').onchange = () => {
    filterMemo = null;
    render();
  };
  $('spotAdd').onclick = () => openEditor(null, true);
  Charly.newSpot = () => openEditor(null, false); // 3.8.2 : depuis l'accueil du premier lancement
  $('spotAddAvoid').onclick = () => openEditor({ avoid: true }, true);
  $('spotCancel').onclick = closeEditor;
  editor.addEventListener('cancel', e => {
    e.preventDefault();
    closeEditor();
  });
  $('spotForm').onsubmit = async e => {
    e.preventDefault();
    const num = id => {
      const v = $(id).value.trim().replace(',', '.');
      return v ? Number(v) : NaN;
    };
    const d = {
      id: editing || SpotData.id(),
      name: $('spotName').value,
      country: $('spotCountry').value,
      lat: num('spotLat'),
      lon: num('spotLon'),
      description: $('spotDescription').value,
      category: catValue($('spotCategory').value),
      lists: $('spotLists').value.split(','),
      favorite: $('spotFavorite').checked,
      avoid: $('spotAvoid').checked,
      paid: $('spotPaid').checked,
      visits: editVisits
    };
    // novalidate : la WebView Android n'affiche pas les bulles de « required », l'envoi échouait sans un mot.
    // #142 : un message par oubli, dans l'ordre de l'écran (Où ? puis Quoi ?), et le curseur sur le premier.
    const blank = !$('spotLat').value.trim() && !$('spotLon').value.trim(),
      badLat = !Number.isFinite(d.lat) || Math.abs(d.lat) > 90,
      badLon = !Number.isFinite(d.lon) || Math.abs(d.lon) > 180,
      badName = !d.name.trim();
    const flags = { spotLat: badLat && !blank, spotLon: badLon && !blank, spotName: badName };
    for (const [id, bad] of Object.entries(flags))
      bad ? $(id).setAttribute('aria-invalid', 'true') : $(id).removeAttribute('aria-invalid');
    $('spotWhere').classList.toggle('bad', blank);
    const errors = [];
    if (blank) errors.push(tr('spots.err.where'));
    else if (badLat || badLon) errors.push(tr('spots.err.coords'));
    if (badName) errors.push(tr('spots.err.name'));
    if (errors.length || !SpotData.valid(d)) {
      $('spotError').textContent = errors.join(' ') || tr('spots.invalid');
      if (blank) $('spotGPS').focus();
      else if (badLat || badLon) {
        $('spotCoordsBox').open = true;
        $(badLat ? 'spotLat' : 'spotLon').focus();
      } else $('spotName').focus();
      return;
    }
    if (
      SpotData.duplicate(
        SPOTS.filter(x => x.id !== editing),
        d
      ) &&
      !(await ask(tr('spots.duplicate'), tr('common.save')))
    )
      return;
    const n = SpotData.normalize(d, d.id),
      next = SPOTS.slice();
    const i = next.findIndex(x => x.id === editing);
    if (i >= 0) next[i] = n;
    else next.push(n);
    if (!persist(next)) {
      $('spotError').textContent = tr('spots.saveFailed');
      return;
    }
    closeEditor();
    status(n.avoid ? tr('spots.savedAvoid') : tr('spots.saved'), 2500);
  };
  $('spotGPS').onclick = () => {
    if (!navigator.geolocation) {
      $('spotError').textContent = tr('spots.noGeo');
      return;
    }
    $('spotError').textContent = '';
    $('spotWhereMain').textContent = tr('spots.locating');
    $('spotWhereSub').textContent = '';
    navigator.geolocation.getCurrentPosition(
      p => {
        $('spotLat').value = p.coords.latitude.toFixed(7);
        $('spotLon').value = p.coords.longitude.toFixed(7);
        for (const id of ['spotLat', 'spotLon']) $(id).removeAttribute('aria-invalid');
        showWhere('gps');
        $('spotWhereSub').textContent = tr('spots.where.gpsAccuracy', { m: Math.round(p.coords.accuracy) });
      },
      () => {
        showWhere();
        $('spotError').textContent = tr('spots.geoFailed');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }
    );
  };
  $('spotMap').onclick = () => {
    if (!map) {
      $('spotError').textContent = tr('spots.noMap');
      return;
    }
    editor.close();
    startPicking();
  };
  // #143 : choisir sur la carte se voit : une cible au centre de la carte (panneaux rangés), la carte glisse
  // dessous, « Placer ici » valide. Un toucher sur la carte place toujours le spot directement.
  const picker = $('spotPicker');
  function startPicking() {
    picking = true;
    document.body.classList.add('spot-picking');
    picker.hidden = false;
    const coord = id => parseFloat($(id).value.trim().replace(',', '.')),
      lat = coord('spotLat'),
      lon = coord('spotLon');
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180)
      map.jumpTo({ center: [lon, lat] });
    requestAnimationFrame(() => map.resize());
  }
  function stopPicking(ll) {
    picking = false;
    document.body.classList.remove('spot-picking');
    picker.hidden = true;
    status('');
    if (ll) {
      $('spotLat').value = ll.lat.toFixed(7);
      $('spotLon').value = ll.lng.toFixed(7);
      for (const id of ['spotLat', 'spotLon']) $(id).removeAttribute('aria-invalid');
      $('spotError').textContent = '';
      showWhere('map');
    }
    requestAnimationFrame(() => map?.resize());
    editor.showModal();
  }
  $('spotPickOk').onclick = () => stopPicking(map.getCenter());
  $('spotPickCancel').onclick = () => stopPicking();
  // #202 : extra.visits, pour une aire intégrée qu'on adopte en touchant « J'y suis ».
  Charly.addSpotAt = (lat, lon, name = '', category = '', description = '', avoid = false, paid = false, extra = {}) =>
    openEditor({ lat, lon, name, category, description, avoid, paid, visits: extra.visits }, false);
  Charly.toggleFavorite = id => persist(SPOTS.map(x => (x.id === id ? { ...x, favorite: !x.favorite } : x)));
  Charly.editSpot = id => {
    const d = SPOTS.find(x => x.id === id);
    if (d) openEditor(d, false);
  };
  onBack(70, () => {
    if (picking) {
      stopPicking();
      return true;
    }
    if (editor.open) {
      closeEditor();
      return true;
    }
    if (manager.open) {
      manager.close();
      return true;
    }
    return false;
  });
  let spotActionsMap = null;
  Charly.installSpotMapActions = () => {
    if (!map || spotActionsMap === map) return;
    spotActionsMap = map;
    const el = map.getCanvas();
    let timer = null,
      start = null,
      pressed = false;
    function cancel() {
      clearTimeout(timer);
      timer = null;
      start = null;
    }
    function contextAt(pt) {
      if (!showSpots || !spotLayers().length) return false;
      const [x, y] = pt,
        fs = map.queryRenderedFeatures(
          [
            [x - 16, y - 16],
            [x + 16, y + 16]
          ],
          { layers: spotLayers() }
        );
      const d = fs.length && SPOTS[fs[0].properties.index];
      if (!d || !Charly.spotContext) return false;
      Charly.spotContext(d.id);
      return true;
    }
    el.addEventListener('pointerdown', e => {
      if (picking || e.button !== 0 || e.isPrimary === false) {
        cancel();
        return;
      }
      cancel();
      start = { x: e.clientX, y: e.clientY };
      pressed = false;
      timer = setTimeout(() => {
        if (!start) return;
        const r = el.getBoundingClientRect(),
          ll = map.unproject([start.x - r.left, start.y - r.top]);
        pressed = true;
        suppressClickUntil = Date.now() + 900;
        const pt = [start.x - r.left, start.y - r.top];
        cancel();
        if (!contextAt(pt)) Charly.addSpotAt(ll.lat, ll.lng);
      }, 650);
    });
    el.addEventListener('pointermove', e => {
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 12) cancel();
    });
    for (const evt of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(evt, cancel);
    for (const evt of ['pointerup', 'pointercancel']) document.addEventListener(evt, cancel, true);
    map.on('dragstart', cancel);
    map.on('zoomstart', cancel);
    map.on('click', e => {
      if (!picking) return;
      suppressClickUntil = Date.now() + 300;
      stopPicking(e.lngLat);
    });
    el.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (pressed || picking || editor.open) return;
      const r = el.getBoundingClientRect(),
        ll = map.unproject([e.clientX - r.left, e.clientY - r.top]);
      suppressClickUntil = Date.now() + 900;
      if (!contextAt([e.clientX - r.left, e.clientY - r.top])) Charly.addSpotAt(ll.lat, ll.lng);
    });
  };
  if (map) Charly.installSpotMapActions();
  Charly.spotMapClickBlocked = () =>
    picking || Date.now() < suppressClickUntil || editor.open || manager.open || $('contextDialog').open;
  $('spotImport').onclick = () => {
    if (window.CharlyBridge?.importGPX) window.CharlyBridge.importGPX();
    else notice(tr('spots.importAndroid'));
  };
  $('spotExport').onclick = () => {
    if (window.CharlyBridge?.exportGPX) window.CharlyBridge.exportGPX(SpotData.exportGPX(SPOTS));
    else notice(tr('spots.exportAndroid'));
  };
  window.charlyImportGPX = async text => {
    try {
      const { points, invalid } = SpotData.parseGPX(text),
        next = SPOTS.slice();
      let added = 0,
        dupes = 0,
        updated = 0;
      // 3.5 : la question n'est posée que si des spots déjà présents ont des métadonnées à restaurer.
      const restore =
        points.some(
          d =>
            (d.category || d.favorite || d.avoid || d.lists?.length || d.visits?.length) && SpotData.duplicate(next, d)
        ) && (await ask(tr('spots.restore.ask'), tr('spots.restore.ok'), tr('spots.restore.skip')));
      for (const d of points) {
        if (SpotData.duplicate(next, d)) {
          dupes++;
          if (restore) {
            const i = next.findIndex(x => SpotData.duplicate([x], d));
            next[i] = {
              ...next[i],
              category: d.category,
              favorite: d.favorite,
              avoid: d.avoid || next[i].avoid,
              paid: d.paid,
              lists: d.lists,
              visits: SpotData.mergeVisits(next[i].visits, d.visits)
            };
            updated++;
          }
          continue;
        }
        next.push(d);
        added++;
      }
      if (!points.length) {
        notice(tr('spots.gpx.none'));
        return;
      }
      if ((added || updated) && !persist(next)) return;
      notice(
        tr('spots.gpx.result', { added, dupes, updated }) +
          (invalid ? ' · ' + tr('spots.gpx.invalid', { n: invalid }) : '') +
          '.'
      );
    } catch (e) {
      notice(e.message || tr('spots.importFailed'));
    }
  };
  window.charlyGPXNotice = notice;
  // 3.5 : rappel de sauvegarde. Les spots ne vivent que dans l'application (pas de sauvegarde Android) :
  // une désinstallation efface les modifications non exportées.
  const DAY = 864e5;
  function backupReminder() {
    const since = store.get('charly-unsaved-since', 0),
      days = since ? Math.floor((Date.now() - since) / DAY) : 0,
      show = !!since && days >= 7 && !!window.CharlyBridge?.exportGPX;
    $('backupReminder').hidden = !show;
    if (show) $('backupReminderText').textContent = tr('spots.backup', { n: days });
    return { since, days, show };
  }
  // Appelé par Android quand le fichier GPX est réellement écrit.
  window.charlyGPXExported = () => {
    store.set('charly-last-export', Date.now());
    store.set('charly-unsaved-since', 0);
    backupReminder();
  };
  $('backupNow').onclick = () => $('spotExport').click();
  $('spotTravel').onclick = () => {
    manager.close();
    $('travelOpen').click();
  };
  {
    const r = backupReminder(),
      lastNag = store.get('charly-backup-nag', 0);
    if (r.show && r.days >= 14 && Date.now() - lastNag > 7 * DAY) {
      store.set('charly-backup-nag', Date.now());
      setTimeout(() => status(tr('spots.backupNag'), 8000), 4000);
    }
  }
  render();
  // 3.5 : signaler un chargement partiel des spots (après les messages de démarrage de la carte).
  if (SpotData.issue) {
    notice('⚠ ' + SpotData.issue + '.');
    setTimeout(() => status('⚠ ' + SpotData.issue, 10000), 2500);
  }
})();
