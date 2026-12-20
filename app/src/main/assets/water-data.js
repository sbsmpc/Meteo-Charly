'use strict';
const WaterData = (() => {
  const I = typeof CharlyI18n === 'object' ? CharlyI18n : require('./i18n.js');
  const cats = [
    { id: 'potable', icon: '💧', color: '#1976d2' },
    { id: 'fill', icon: '🚐', color: '#21834a' },
    { id: 'unknown', icon: '?', color: '#b96a11' },
    { id: 'no', icon: '!', color: '#bf3030' }
  ];
  // #81 : libellé dans la langue de l'app (locales : water.cat.<id>).
  for (const c of cats) Object.defineProperty(c, 'label', { get: () => I.t('water.cat.' + c.id), enumerable: true });
  const distance = (a, b) => {
    const r = Math.PI / 180,
      d = (b.lat - a.lat) * r,
      l = (b.lon - a.lon) * r;
    return (
      6371 *
      2 *
      Math.asin(
        Math.min(1, Math.sqrt(Math.sin(d / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(l / 2) ** 2))
      )
    );
  };
  function point(tags, lon, lat, id, source, approx = false) {
    if (!tags || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
      return null;
    let fill = tags.amenity === 'water_point' || tags.water_point === 'yes';
    let potable =
      tags.drinking_water === 'no'
        ? 'no'
        : tags.drinking_water === 'yes' || (!tags.drinking_water && tags.amenity === 'drinking_water')
          ? 'yes'
          : 'unknown';
    if (
      !fill &&
      tags.amenity !== 'drinking_water' &&
      tags.man_made !== 'water_tap' &&
      !['yes', 'no'].includes(tags.drinking_water)
    )
      return null;
    if (['private', 'no'].includes(tags.access)) return null;
    const cat = potable === 'no' ? 'no' : fill ? 'fill' : potable === 'yes' ? 'potable' : 'unknown';
    return {
      id,
      lat,
      lon,
      tags,
      source,
      approx,
      cat,
      potable,
      name:
        tags.name ||
        (fill
          ? I.t('water.name.fill')
          : tags.man_made === 'water_tap'
            ? I.t('water.name.tap')
            : tags.amenity === 'drinking_water'
              ? I.t('water.name.fountain')
              : I.t('water.name.point'))
    };
  }
  function tiles(features) {
    return features
      .map(f => {
        const p = f.properties || {},
          s = p.subclass || p.class,
          c = f.geometry?.coordinates;
        if (f.geometry?.type !== 'Point' || !c) return null;
        const t = { name: p.name };
        if (['drinking_water', 'water_point'].includes(s)) t.amenity = s;
        else if (s === 'water_tap') t.man_made = s;
        else return null;
        let lon = ((((c[0] + 180) % 360) + 360) % 360) - 180;
        return point(t, lon, c[1], 'tile:' + lon.toFixed(5) + ':' + c[1].toFixed(5), 'OpenFreeMap');
      })
      .filter(Boolean);
  }
  function detailed(doc) {
    if (!Array.isArray(doc?.features)) throw Error('Réponse non valide');
    return doc.features
      .map(f => {
        const p = f.properties || {},
          t = typeof p.tags === 'string' ? JSON.parse(p.tags) : p.tags || {},
          c = f.geometry?.coordinates;
        if (f.geometry?.type !== 'Point' || !c) return null;
        return point(
          t,
          c[0],
          c[1],
          ({ N: 'node', W: 'way', R: 'relation' }[p.osm_type] || 'node') + '/' + p.osm_id,
          'Postpass',
          p.osm_type !== 'N'
        );
      })
      .filter(Boolean);
  }
  function merge(...groups) {
    const out = [];
    for (const p of groups.flat()) {
      if (
        !out.some(
          q => q.id === p.id || ((p.source !== q.source || p.source === 'OpenFreeMap') && distance(q, p) < 0.012)
        )
      )
        out.push(p);
    }
    return out;
  }
  function sql(b) {
    if (!b.every(Number.isFinite) || b[0] >= b[2] || b[1] >= b[3]) throw Error('Zone invalide');
    const box = b.map(x => x.toFixed(5)).join(',');
    return (
      'SELECT osm_type,osm_id,tags,ST_PointOnSurface(geom) AS geom FROM postpass_pointpolygon WHERE geom && ST_MakeEnvelope(' +
      box +
      ",4326) AND (tags->>'amenity' IN ('drinking_water','water_point') OR tags->>'man_made'='water_tap' OR tags->>'water_point'='yes' OR tags->>'drinking_water'='yes' OR (tags->>'amenity'='fountain' AND tags->>'drinking_water'='no')) LIMIT 500"
    );
  }
  return { cats, distance, point, tiles, detailed, merge, sql };
})();
