'use strict';
/* 4.0.1 : recherche de coordonnées et d'adresses.
   - Coordonnées dans tous les formats qu'on copie autour de soi : décimales à point (« 39.749, -0.171 »),
     à virgule comme Google Maps en français (« 39,7494120, -0,1712880 »), degrés-minutes-secondes
     (« 39°44'57.9"N 0°10'16.6"W »), liens Google Maps (« …/@39.749,-0.171,15z »), liens geo:.
   - Adresses : Photon (komoot), géocodeur libre basé sur OpenStreetMap, qui accepte la saisie au fil de l'eau. */
const CharlyGeoSearch = (() => {
  const ok = (lat, lon) =>
    Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
  const n = s => Number(String(s).replace(',', '.'));

  function dms(q) {
    // 39°44'57.9"N 0°10'16.6"W · 39° 44.965' N, 0° 10.277' W · N 39°44'57.9" W 0°10'16.6"
    // Lettre devant (« N 39°… W 0°… ») ou derrière (« 39°…N 0°…W ») : une seule des deux écritures par saisie.
    const NUM =
        "(\\d{1,3}(?:[.,]\\d+)?)\\s*°\\s*(?:(\\d{1,2}(?:[.,]\\d+)?)\\s*['′’]\\s*)?(?:(\\d{1,2}(?:[.,]\\d+)?)\\s*(?:[\"″”]|''|′′)\\s*)?",
      before = /^\s*[NSEWO]/i.test(q),
      part = new RegExp(before ? '([NSEWO])\\s*' + NUM : NUM + '([NSEWO])', 'gi');
    const found = [];
    for (const m of q.matchAll(part)) {
      const [hemi, d, mi, se] = before ? [m[1], m[2], m[3], m[4]] : [m[4], m[1], m[2], m[3]];
      const v = n(d) + (mi ? n(mi) / 60 : 0) + (se ? n(se) / 3600 : 0),
        H = hemi.toUpperCase();
      found.push({ hemi: H, v: H === 'S' || H === 'W' || H === 'O' ? -v : v });
    }
    if (found.length !== 2) return null;
    const lat = found.find(x => 'NS'.includes(x.hemi)),
      lon = found.find(x => 'EWO'.includes(x.hemi));
    return lat && lon ? ok(+lat.v.toFixed(7), +lon.v.toFixed(7)) : null;
  }

  function parse(raw) {
    const q = String(raw || '').trim();
    if (!q) return null;
    // Liens : Google Maps (@lat,lon ou q=lat,lon), geo:lat,lon, OpenStreetMap (#map=z/lat/lon).
    let m =
      q.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/) ||
      q.match(/[?&](?:q|query|ll|daddr|destination)=(-?\d+(?:\.\d+)?)(?:,|%2C)\s*(-?\d+(?:\.\d+)?)/i) ||
      q.match(/^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/i);
    if (m) return ok(+m[1], +m[2]);
    m = q.match(/#map=\d+(?:\.\d+)?\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/);
    if (m) return ok(+m[1], +m[2]);
    // Décimales à point : « 39.749, -0.171 », « 39.749 -0.171 », « 39.749;-0.171 ».
    m = q.match(/^([+-]?\d+(?:\.\d+)?)\s*[,; ]\s*([+-]?\d+(?:\.\d+)?)$/);
    if (m) return ok(+m[1], +m[2]);
    // Décimales à virgule (Google Maps en français) : le séparateur est « , » suivi d'un espace, « ; » ou un espace.
    m = q.match(/^([+-]?\d+(?:,\d+)?)(?:\s*;\s*|,\s+|\s+)([+-]?\d+(?:,\d+)?)$/);
    if (m) return ok(n(m[1]), n(m[2]));
    return /°/.test(q) ? dms(q) : null;
  }

  // Photon renvoie du GeoJSON ; on en tire un nom lisible et une ligne de contexte (rue, ville, pays).
  function photon(doc) {
    const out = [],
      seen = new Set();
    for (const f of doc?.features || []) {
      const p = f?.properties || {},
        c = f?.geometry?.coordinates;
      if (!Array.isArray(c) || !ok(+c[1], +c[0])) continue;
      const street = [p.housenumber, p.street].filter(Boolean).join(' ');
      const name = p.name || street || p.city || p.county || p.state;
      if (!name) continue;
      const place = [p.postcode, p.city || p.town || p.village || p.county].filter(Boolean).join(' ');
      const sub = [p.name && street && street !== p.name ? street : null, place !== name ? place : null, p.country]
        .filter(Boolean)
        .join(', ');
      const key = (name + '|' + sub).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ name, sub, lat: +c[1], lon: +c[0], street: !!p.street || !!p.housenumber });
    }
    return out;
  }
  function photonUrl(q, near, opt = {}) {
    const params = { q, limit: opt.limit || 6, lang: 'fr' };
    if (near) Object.assign(params, { lat: near.lat.toFixed(3), lon: near.lon.toFixed(3) }); // préfère les résultats proches
    if (opt.bbox) params.bbox = opt.bbox.map(x => x.toFixed(3)).join(','); // #168 : limité au carré du rayon
    return 'https://photon.komoot.io/api/?' + new URLSearchParams(params);
  }
  return { parse, photon, photonUrl };
})();
if (typeof module !== 'undefined') module.exports = CharlyGeoSearch;
