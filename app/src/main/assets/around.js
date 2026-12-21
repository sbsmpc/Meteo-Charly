'use strict';
/* #168 : chercher autour d'un lieu précis (piste 3, tout dans la barre).
   - Chaque résultat de la recherche (ville, spot, adresse) porte un bouton « 🔎 Autour » : il pose un ancrage.
   - « laverie près de Gap » est compris : l'ancrage se pose sur Gap et la recherche porte sur « laverie ».
   - Ancrage posé : pastille « Autour de : X ✕ », « Changer », rayon 2 / 5 / 10 / 20 km, puces de types de lieux,
     résultats triés par distance à l'ancrage et « Voir les N sur la carte ».
   Types de lieux : OpenStreetMap via Postpass (déjà utilisé pour l'eau et les aires) ; texte libre : Photon,
   limité au carré du rayon. Rien n'est envoyé d'autre que le texte cherché et ce carré. */
(() => {
  const A = AroundData,
    q = $('query'),
    box = $('results'),
    RADIUS = 'charly-around-radius';
  let anchor = null, // { name, lat, lon }
    radius = A.RADII.includes(store.get(RADIUS)) ? store.get(RADIUS) : 5,
    pendingWhat = '', // texte à reprendre quand « Changer » pose un nouvel ancrage
    state = null, // { key, status: 'loading' | 'error' | 'ok', list, cat, text }
    timer = 0,
    ctl = null,
    pins = [],
    resolving = null, // saisie naturelle en cours : { q, status }
    savedPlaceholder = null;
  const cache = new Map();

  const kmText = km =>
    km < 1
      ? Math.round(km * 1000) + '\u00a0m'
      : km.toLocaleString(document.documentElement.lang || 'fr', {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1
        }) + '\u00a0km';
  const getJSON = async (url, signal) => {
    const r = await fetch(url, { signal: withTimeout(signal, 12000) });
    if (!r.ok) throw Error(r.status);
    return r.json();
  };

  /* ---------- Repères sur la carte ---------- */
  function clearPins() {
    for (const m of pins) m.remove();
    pins = [];
  }
  function showOnMap(list) {
    clearPins();
    if (!map || !list.length) return;
    pins = list.map((p, i) => {
      const el = btn('around-pin', null, e => {
        e.stopPropagation();
        selectPlace({ name: p.name, sub: p.sub || kmText(p.km), lat: p.lat, lon: p.lon, kind: 'search' });
      });
      el.append(h('b', null, String(i + 1)));
      el.setAttribute('aria-label', 'N° ' + (i + 1) + ' · ' + p.name);
      // MapLibre pose sa propre translation sur l'élément du repère : la goutte tournée vit dans une enveloppe.
      const wrap = h('div', 'around-pin-wrap');
      wrap.append(el);
      return new maplibregl.Marker({ element: wrap, anchor: 'bottom' }).setLngLat([p.lon, p.lat]).addTo(map);
    });
    const mark = h('div', 'around-anchor');
    mark.title = anchor.name;
    pins.push(new maplibregl.Marker({ element: mark }).setLngLat([anchor.lon, anchor.lat]).addTo(map));
    const pts = [...list, anchor];
    hideResults();
    q.blur();
    // Partie de la carte libre : sous la barre de recherche, au-dessus du panneau, à gauche des boutons.
    const top = document.querySelector('.top').getBoundingClientRect().bottom,
      shown = el => el && el.getClientRects().length > 0, // offsetParent est nul pour un élément fixe
      sheet = document.querySelector('.sheet'),
      floor = shown(sheet) ? sheet.getBoundingClientRect().top : innerHeight - 80,
      tools = document.querySelector('.tools'),
      side = shown(tools) ? innerWidth - tools.getBoundingClientRect().left + 12 : 40;
    map.fitBounds(
      [
        [Math.min(...pts.map(p => p.lon)), Math.min(...pts.map(p => p.lat))],
        [Math.max(...pts.map(p => p.lon)), Math.max(...pts.map(p => p.lat))]
      ],
      {
        padding: { top: top + 48, bottom: Math.max(40, innerHeight - floor + 16), left: 40, right: Math.max(40, side) },
        maxZoom: 15,
        duration: document.body.classList.contains('reduce-motion') ? 0 : 900
      }
    );
  }

  /* ---------- Ancrage ---------- */
  function start(place, what = pendingWhat) {
    anchor = { name: place.name, lat: +place.lat, lon: +place.lon };
    pendingWhat = '';
    resolving = null;
    clearPins();
    if (savedPlaceholder == null) savedPlaceholder = q.placeholder;
    q.placeholder = tr('around.placeholder');
    document.body.classList.add('around-on');
    q.value = what || '';
    q.focus();
    run();
  }
  function stop(keepQuery) {
    anchor = null;
    state = null;
    ctl?.abort();
    clearTimeout(timer);
    clearPins();
    document.body.classList.remove('around-on');
    if (savedPlaceholder != null) q.placeholder = savedPlaceholder;
    savedPlaceholder = null;
    if (!keepQuery) q.value = '';
  }
  function change() {
    if (!anchor) return;
    pendingWhat = q.value.trim();
    const name = anchor.name;
    stop(true);
    q.value = name;
    q.focus();
    q.dispatchEvent(new Event('input'));
  }

  /* ---------- Recherche autour ---------- */
  function run(delay = 0) {
    clearTimeout(timer);
    if (!anchor) return;
    clearPins(); // les repères d'une recherche précédente ne restent pas sur la carte
    const text = q.value.trim();
    if (text.length < 2) {
      ctl?.abort();
      state = null;
      return render();
    }
    const cat = A.category(text),
      key = [anchor.lat.toFixed(4), anchor.lon.toFixed(4), radius, cat ? 'cat:' + cat.id : A.norm(text)].join('|');
    if (cache.has(key)) {
      state = { key, status: 'ok', list: cache.get(key), cat, text };
      return render();
    }
    state = { key, status: 'loading', list: [], cat, text };
    render();
    timer = setTimeout(() => fetchAround(key, cat, text), delay);
  }
  async function fetchAround(key, cat, text) {
    ctl?.abort();
    const c = (ctl = new AbortController()),
      here = anchor,
      b = A.bbox(here, radius);
    try {
      let list;
      if (cat) {
        const doc = await getJSON(
          'https://postpass.geofabrik.de/api/interpreter?' + new URLSearchParams({ data: A.sql(b, cat) }),
          c.signal
        );
        list = A.places(doc, here, radius, cat);
      } else {
        const doc = await getJSON(
          CharlyGeoSearch.photonUrl(text, { lat: here.lat, lon: here.lon }, { bbox: b, limit: 20 }),
          c.signal
        );
        list = A.within(CharlyGeoSearch.photon(doc), here, radius).map(x => ({ ...x, icon: '📍' }));
      }
      cache.set(key, list);
      if (cache.size > 30) cache.delete(cache.keys().next().value);
      if (state?.key === key) state = { ...state, status: 'ok', list };
    } catch {
      if (c.signal.aborted && state?.key !== key) return;
      if (state?.key === key) state = { ...state, status: 'error' };
    } finally {
      if (ctl === c) ctl = null;
    }
    if (anchor === here && state?.key === key) render();
  }

  /* ---------- Saisie naturelle : « laverie près de Gap » ---------- */
  async function resolve(where) {
    const n = A.norm(where);
    const spot = SPOTS.find(d => A.norm(d.name) === n) || SPOTS.find(d => A.norm(d.name).startsWith(n));
    if (spot) return { name: spot.name, lat: spot.lat, lon: spot.lon };
    const c = (ctl = new AbortController());
    try {
      const cities = await getJSON(
        GEO + '?' + new URLSearchParams({ name: where, count: 1, language: 'fr' }),
        c.signal
      );
      const x = cities?.results?.[0];
      if (x) return { name: x.name, lat: x.latitude, lon: x.longitude };
    } catch {
      if (c.signal.aborted) throw Error('aborted');
    }
    const m = map?.getCenter(),
      doc = await getJSON(CharlyGeoSearch.photonUrl(where, m ? { lat: m.lat, lon: m.lng } : null), c.signal),
      p = CharlyGeoSearch.photon(doc)[0];
    return p ? { name: p.name, lat: p.lat, lon: p.lon } : null;
  }
  function natural(text) {
    const p = A.parse(text);
    if (!p) {
      resolving = null;
      return false;
    }
    resolving = { q: text, where: p.where, status: 'loading' };
    render();
    clearTimeout(timer);
    timer = setTimeout(async () => {
      ctl?.abort();
      try {
        const place = await resolve(p.where);
        if (q.value.trim() !== text) return;
        if (place) start(place, p.what);
        else {
          resolving = { ...resolving, status: 'none' };
          render();
        }
      } catch {
        if (q.value.trim() !== text) return;
        resolving = { ...resolving, status: 'error' };
        render();
      }
    }, 450);
    return true;
  }

  /* ---------- Affichage dans la liste de la barre ---------- */
  function header() {
    const row = h('div', 'around-head'),
      pill = btn('around-pill', null, () => {
        stop();
        q.focus();
        q.dispatchEvent(new Event('input'));
      });
    pill.setAttribute('aria-label', tr('around.clear.aria', { name: anchor.name }));
    pill.append(h('span', null, '📍 ' + tr('around.anchor', { name: anchor.name })), h('span', 'around-x', '✕'));
    row.append(pill, btn('around-change', tr('around.change'), change, tr('around.change.aria')));
    const seg = h('div', 'around-radius');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', tr('ui.nightRadius.aria'));
    for (const km of A.RADII) {
      const b = btn('', km + '\u00a0km', () => {
        radius = km;
        store.set(RADIUS, km);
        run();
      });
      b.setAttribute('aria-pressed', String(km === radius));
      seg.append(b);
    }
    return [row, seg];
  }
  function render() {
    const parts = [];
    if (resolving && !anchor) {
      parts.push(
        h(
          'div',
          'r-empty',
          tr(
            resolving.status === 'loading'
              ? 'around.resolving'
              : resolving.status === 'none'
                ? 'around.unknownPlace'
                : 'around.error',
            { name: resolving.where }
          )
        )
      );
      if (resolving.status !== 'loading') {
        const text = resolving.q;
        parts.push(
          btn('around-plain', tr('around.plain', { q: text }), () => {
            resolving = null;
            searchCities(text);
          })
        );
      }
      box.replaceChildren(...parts);
      box.hidden = false;
      return;
    }
    if (!anchor) return;
    parts.push(...header());
    const s = state;
    if (!s) {
      parts.push(h('h3', null, tr('around.what')));
      const chips = h('div', 'around-cats');
      for (const c of A.CATS)
        chips.append(
          btn('around-cat', c.icon + ' ' + c.label, () => {
            q.value = c.label;
            run();
          })
        );
      parts.push(chips, h('div', 'r-empty around-tip', tr('around.tip')));
    } else {
      const title = s.cat ? s.cat.plural : '« ' + s.text + ' »';
      parts.push(h('h3', 'around-title', tr('around.byDistance', { what: title, name: anchor.name })));
      if (s.status === 'loading') parts.push(h('div', 'r-empty', tr('around.loading', { name: anchor.name })));
      else if (s.status === 'error')
        parts.push(h('div', 'r-empty', tr(navigator.onLine === false ? 'around.offline' : 'around.error')));
      else if (!s.list.length) {
        parts.push(h('div', 'r-empty', tr('around.none', { km: radius })));
        const wider = A.RADII.find(k => k > radius);
        if (wider)
          parts.push(
            btn('around-plain', tr('around.wider', { km: wider }), () => {
              radius = wider;
              store.set(RADIUS, wider);
              run();
            })
          );
      } else {
        const list = s.list.slice(0, 20);
        list.forEach((p, i) => {
          const b = resultButton(p.icon || '📍', p.name, [p.sub, kmText(p.km)].filter(Boolean).join(' · '), () =>
            selectPlace({ name: p.name, sub: p.sub || kmText(p.km), lat: p.lat, lon: p.lon, kind: 'search' })
          );
          b.querySelector('.r-ico').textContent = String(i + 1);
          b.querySelector('.r-ico').classList.add('around-n');
          parts.push(b);
        });
        const all = btn('r-all around-map', null, () => showOnMap(list));
        all.append(h('span', null, tr('around.seeOnMap', { n: list.length })), h('span', null, '›'));
        parts.push(all);
      }
    }
    box.replaceChildren(...parts);
    box.hidden = false;
  }

  // Bouton « 🔎 Autour » à côté d'un résultat de la recherche normale.
  function decorate(b, place) {
    if (!place || !Number.isFinite(+place.lat) || !Number.isFinite(+place.lon)) return b;
    const row = h('div', 'r-row'),
      go = btn('r-around', '🔎 ' + tr('around.button'), e => {
        e.stopPropagation();
        start(place);
      });
    go.setAttribute('aria-label', tr('around.button.aria', { name: place.name }));
    row.append(b, go);
    return row;
  }

  Charly.around = {
    get active() {
      return !!anchor;
    },
    // Saisie : true si la recherche autour s'en charge (ancrage posé ou « X près de Y »).
    input(text) {
      if (anchor) {
        run(450);
        return true;
      }
      return natural(text);
    },
    render() {
      if (!anchor && !resolving) return false;
      render();
      return true;
    },
    submit() {
      if (!anchor) return natural(q.value.trim());
      run();
      return true;
    },
    decorate,
    start,
    stop,
    get anchor() {
      return anchor;
    },
    get radius() {
      return radius;
    }
  };
})();
