'use strict';
/* #168 : chercher autour d'un lieu précis (piste 3, tout dans la barre).
   - Chaque résultat de la recherche (ville, spot, adresse) porte un bouton « 🔎 Autour » : il pose un ancrage.
   - « eau près de Gap » est compris : l'ancrage se pose sur Gap et la recherche porte sur l'eau.
   - Ancrage posé : pastille « Autour de : X ✕ », « Changer », rayon 2 / 5 / 10 / 20 km, trois puces seulement
     (💧 Eau, ♻️ Vidange, 🚐 Aire : Charly n'est pas un annuaire), résultats triés par distance à l'ancrage et
     « Voir les N sur la carte ».
   Les aires viennent du fichier intégré (sans réseau) ; pour l'eau s'ajoutent les robinets OSM via Postpass,
   qui ne reçoit que le carré du rayon. */
(() => {
  const A = AroundData,
    q = $('query'),
    box = $('results'),
    RADIUS = 'charly-around-radius';
  let anchor = null, // { name, lat, lon }
    radius = A.RADII.includes(store.get(RADIUS)) ? store.get(RADIUS) : 5,
    pendingWhat = '', // texte à reprendre quand « Changer » pose un nouvel ancrage
    state = null, // { key, status: 'loading' | 'unknown' | 'ok', list, cat, text, partial }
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
        open(p);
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
    const cat = A.category(text);
    if (!cat) {
      // Pendant la frappe (« ea… » avant « eau »), on attend la pause avant de dire « pas ici ».
      state = null;
      render();
      timer = setTimeout(() => {
        state = { status: 'unknown', list: [], text };
        render();
      }, delay);
      return;
    }
    const key = [anchor.lat.toFixed(4), anchor.lon.toFixed(4), radius, cat.id].join('|');
    if (cache.has(key)) {
      state = { key, status: 'ok', cat, text, ...cache.get(key) };
      return render();
    }
    state = { key, status: 'loading', list: [], cat, text };
    render();
    timer = setTimeout(() => fetchAround(key, cat), delay);
  }
  // Une aire trop basse ou interdite au poids du véhicule n'est pas proposée (comme dans Bouger).
  const fits = p => !(typeof Vehicle === 'object' && Vehicle.problems?.(p).length);
  async function fetchAround(key, cat) {
    ctl?.abort();
    const c = (ctl = new AbortController()),
      here = anchor;
    await Charly.aires?.load();
    const aires = (Charly.aires?.places || []).filter(fits);
    let water = [],
      partial = false;
    if (cat.id === 'water' && typeof WaterData === 'object') {
      if (navigator.onLine === false) partial = true;
      else
        try {
          const doc = await getJSON(
            'https://postpass.geofabrik.de/api/interpreter?' +
              new URLSearchParams({ data: WaterData.sql(A.bbox(here, radius)) }),
            c.signal
          );
          water = WaterData.detailed(doc);
        } catch {
          if (c.signal.aborted && state?.key !== key) return;
          partial = true; // les aires avec eau restent proposées
        }
    }
    if (ctl === c) ctl = null;
    const list = A.pick(cat, here, radius, aires, water).map(x => ({
      ...x,
      icon: cat.icon,
      sub: x.place
        ? [AiresData.kind(x.place.kind)?.label, ...AiresData.facts(x.place).slice(0, 2)].filter(Boolean).join(' · ')
        : x.water
          ? WaterData.cats.find(k => k.id === x.water.cat)?.label
          : ''
    }));
    if (!partial) {
      cache.set(key, { list, partial });
      if (cache.size > 30) cache.delete(cache.keys().next().value);
    }
    if (anchor === here && state?.key === key) {
      state = { ...state, status: 'ok', list, partial };
      render();
    }
  }
  // Une aire ouvre sa fiche (prix, services, gabarit) ; un robinet, la météo du lieu.
  function open(p) {
    hideResults();
    if (p.place && Charly.aires?.detail) Charly.aires.detail(p.place);
    else selectPlace({ name: p.name, sub: p.sub || kmText(p.km), lat: p.lat, lon: p.lon, kind: 'search' });
  }

  /* ---------- Saisie naturelle : « eau près de Gap » ---------- */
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
        if (place) start(place, p.cat.label);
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
    // Les trois puces restent visibles : on passe de l'eau à la vidange d'un toucher.
    const chips = h('div', 'around-cats');
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', tr('around.what.aria'));
    for (const c of A.CATS) {
      const b = btn('around-cat', c.icon + ' ' + c.label, () => {
        q.value = c.label;
        run();
      });
      b.setAttribute('aria-pressed', String(s?.cat === c));
      chips.append(b);
    }
    if (!s || s.status === 'unknown') {
      parts.push(h('h3', null, tr('around.what')), chips);
      if (s) parts.push(h('div', 'r-empty', tr('around.onlyThese', { q: s.text })));
    } else {
      parts.push(chips, h('h3', 'around-title', tr('around.byDistance', { what: s.cat.plural, name: anchor.name })));
      if (s.status === 'loading') parts.push(h('div', 'r-empty', tr('around.loading', { name: anchor.name })));
      else {
        if (s.partial) parts.push(h('div', 'r-empty around-tip', tr('around.partial')));
        if (!s.list.length) {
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
            const b = resultButton(p.icon, p.name, [p.sub, kmText(p.km)].filter(Boolean).join(' · '), () => open(p));
            b.querySelector('.r-ico').textContent = String(i + 1);
            b.querySelector('.r-ico').classList.add('around-n');
            parts.push(b);
          });
          const all = btn('r-all around-map', null, () => showOnMap(list));
          all.append(h('span', null, tr('around.seeOnMap', { n: list.length })), h('span', null, '›'));
          parts.push(all);
        }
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
