'use strict';
(() => {
  const panel = $('localOverview');
  let shown = ''; // 3.5 : l'aperçu n'est reconstruit que si son contenu change (et non à chaque image du curseur)
  const hide = () => {
    panel.hidden = true;
    shown = '';
  };
  const toolbar = $('activityToolbar');
  $('discoveryPanel').prepend(toolbar);
  // 4.0.1 : tous les formats (virgule de Google Maps en français, degrés-minutes-secondes, liens).
  Charly.parseCoordinates = CharlyGeoSearch.parse;
  Charly.searchNearby = q => {
    const n = norm(q);
    if (n.length < 2) return [];
    return [...Charly.universes.values()]
      .flatMap(u => u.search())
      .filter(x => norm(x.name + ' ' + x.sub).includes(n))
      .slice(0, 8);
  };
  Charly.updateOverview = () => {
    if (!map || selected || activeUniverse()) {
      hide();
      return;
    }
    const loc = userMarker?.getLngLat() || map.getCenter(),
      origin = { lat: loc.lat, lon: loc.lng };
    let nearest = null,
      best = Infinity;
    for (const c of visible) {
      const r = cached.get(key(c));
      if (!r || Date.now() - r.at > KEEP) continue;
      const km = WaterData.distance(origin, c);
      if (km < best) {
        nearest = c;
        best = km;
      }
    }
    if (!nearest || best > 50) {
      hide();
      return;
    }
    const rec = cached.get(key(nearest)),
      w = at(rec.data, day, hour);
    if (!w) {
      hide();
      return;
    }
    const [ico, label] = sky(w.code, w.night),
      sig = [
        !!userMarker,
        nearest.name,
        key(nearest),
        ico,
        label,
        Math.round(w.t),
        Math.round(w.wind),
        Math.round(w.rainP)
      ].join('|');
    if (sig === shown && !panel.hidden) return;
    shown = sig;
    panel.hidden = false;
    panel.replaceChildren();
    const head = h('div', 'overview-text');
    head.append(
      h('small', null, tr(userMarker ? 'ux.nearMe' : 'ux.nearCenter') + ' · ' + nearest.name),
      h('strong', null, Math.round(w.t) + '° · ' + label),
      h(
        'small',
        null,
        (Number.isFinite(w.wind) ? tr('ux.wind', { n: Math.round(w.wind) }) : tr('ux.noWind')) +
          ' · ' +
          (Number.isFinite(w.rainP) ? tr('ux.rain', { n: Math.round(w.rainP) }) : tr('ux.noRain'))
      )
    );
    panel.append(
      h('span', 'overview-ico', ico),
      head,
      btn('overview-open', '›', () => selectPlace(nearest), tr('move.seeWeather.aria', { name: nearest.name }))
    );
  };
  Charly.updateOverview();
})();
