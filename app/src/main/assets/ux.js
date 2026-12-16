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
  Charly.parseCoordinates = q => {
    const m = q.match(/^\s*([+-]?\d+(?:\.\d+)?)\s*[,; ]\s*([+-]?\d+(?:\.\d+)?)\s*$/);
    if (!m) return null;
    const lat = +m[1],
      lon = +m[2];
    return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
  };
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
      h('small', null, (userMarker ? 'PRÈS DE MOI' : 'PRÈS DU CENTRE') + ' · ' + nearest.name),
      h('strong', null, Math.round(w.t) + '° · ' + label),
      h(
        'small',
        null,
        (Number.isFinite(w.wind) ? 'Vent ' + Math.round(w.wind) + ' km/h' : 'Vent non renseigné') +
          ' · ' +
          (Number.isFinite(w.rainP) ? Math.round(w.rainP) + ' % pluie' : 'Pluie non renseignée')
      )
    );
    panel.append(
      h('span', 'overview-ico', ico),
      head,
      btn('overview-open', '›', () => selectPlace(nearest), 'Voir la météo de ' + nearest.name)
    );
  };
  Charly.updateOverview();
})();
