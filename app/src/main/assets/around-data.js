'use strict';
/* #168 : chercher autour d'un lieu précis (piste 3). Partie sans interface, testée sous Node :
   - lecture de la saisie naturelle « laverie près de Gap » ;
   - types de lieux utiles en van, reconnus aussi à la saisie (« laverie », « boulangerie », « gasoil »…) ;
   - requête OpenStreetMap (Postpass) dans le carré qui entoure le cercle choisi, puis tri par distance. */
const AroundData = (() => {
  const I = typeof CharlyI18n === 'object' ? CharlyI18n : require('./i18n.js');
  const norm = s =>
    String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[’']/g, "'")
      .trim();
  // Ordre des puces. « sql » : condition sur les étiquettes OSM ; « words » : mots qui désignent le type
  // (sans accents, en minuscules), en français et en anglais.
  const CATS = [
    {
      id: 'bakery',
      icon: '🥖',
      sql: "tags->>'shop' IN ('bakery','pastry')",
      words: ['boulangerie', 'boulangeries', 'boulanger', 'pain', 'patisserie', 'bakery', 'bread']
    },
    {
      id: 'food',
      icon: '🛒',
      sql: "tags->>'shop' IN ('supermarket','convenience','greengrocer')",
      words: [
        'courses',
        'supermarche',
        'supermarches',
        'epicerie',
        'epiceries',
        'superette',
        'magasin',
        'supermarket',
        'grocery',
        'groceries'
      ]
    },
    {
      id: 'laundry',
      icon: '🧺',
      sql: "(tags->>'shop' IN ('laundry','dry_cleaning') OR tags->>'amenity'='washing_machine')",
      words: ['laverie', 'laveries', 'lavomatic', 'linge', 'laundry', 'laundrette', 'launderette', 'laundromat']
    },
    {
      id: 'fuel',
      icon: '⛽',
      sql: "tags->>'amenity'='fuel'",
      words: [
        'carburant',
        'essence',
        'gasoil',
        'gazole',
        'diesel',
        'station-service',
        'station service',
        'fuel',
        'petrol',
        'gpl',
        'lpg'
      ]
    },
    {
      id: 'pharmacy',
      icon: '💊',
      sql: "tags->>'amenity'='pharmacy'",
      words: ['pharmacie', 'pharmacies', 'pharmacy', 'chemist', 'drugstore']
    },
    {
      id: 'garage',
      icon: '🔧',
      sql: "tags->>'shop' IN ('car_repair','tyres','caravan') OR tags->>'craft'='car_repair'",
      words: ['garage', 'garages', 'mecanicien', 'mecanique', 'pneu', 'pneus', 'mechanic', 'tyres', 'tires', 'repair']
    },
    {
      id: 'atm',
      icon: '🏧',
      sql: "(tags->>'amenity'='atm' OR (tags->>'amenity'='bank' AND tags->>'atm'='yes'))",
      words: ['distributeur', 'distributeurs', 'dab', 'billets', 'retrait', 'atm', 'cash', 'cashpoint']
    },
    {
      id: 'shower',
      icon: '🚿',
      sql: "tags->>'amenity'='shower'",
      words: ['douche', 'douches', 'shower', 'showers']
    },
    {
      id: 'toilets',
      icon: '🚻',
      sql: "tags->>'amenity'='toilets'",
      words: ['toilettes', 'wc', 'sanitaires', 'toilets', 'toilet', 'restroom']
    }
  ];
  for (const c of CATS) {
    Object.defineProperty(c, 'label', { get: () => I.t('around.cat.' + c.id), enumerable: true });
    Object.defineProperty(c, 'plural', { get: () => I.t('around.cats.' + c.id), enumerable: true });
  }
  const RADII = [2, 5, 10, 20];

  // Le type désigné par un texte : un mot de la liste (ou le libellé de la puce, dans la langue de l'app).
  function category(text) {
    const n = norm(text);
    if (!n) return null;
    return (
      CATS.find(c => [norm(c.label), norm(c.plural), ...c.words].includes(n)) ||
      CATS.find(c => c.words.some(w => w.length > 3 && (n === w + 's' || n.split(/\s+/).includes(w)))) ||
      null
    );
  }

  // « laverie près de Gap », « boulangerie autour d'Annecy », « fuel near Lyon ».
  // Pas de « à » tout seul : « pain à l'ancienne » ou « vue à 360° » ne sont pas des lieux.
  const LINK =
    /^(.+?)\s+(?:pr[eè]s\s+d(?:e\s+|['’]\s*)|autour\s+d(?:e\s+|['’]\s*)|[aà]\s+c[oô]t[eé]\s+d(?:e\s+|['’]\s*)|aux\s+alentours\s+d(?:e\s+|['’]\s*)|near\s+|around\s+|close\s+to\s+)(.+)$/i;
  function parse(raw) {
    const m = String(raw || '')
      .trim()
      .match(LINK);
    if (!m) return null;
    const what = m[1].trim(),
      where = m[2].trim();
    return what.length >= 2 && where.length >= 2 ? { what, where } : null;
  }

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
  // Le carré qui entoure le cercle : [ouest, sud, est, nord].
  function bbox(c, km) {
    const dlat = km / 111,
      dlon = km / (111 * Math.max(0.05, Math.cos((c.lat * Math.PI) / 180)));
    return [
      Math.max(-180, c.lon - dlon),
      Math.max(-85, c.lat - dlat),
      Math.min(180, c.lon + dlon),
      Math.min(85, c.lat + dlat)
    ];
  }
  function sql(b, cat) {
    if (!b.every(Number.isFinite) || b[0] >= b[2] || b[1] >= b[3]) throw Error('Zone invalide');
    const c = CATS.find(x => x.id === (cat?.id || cat));
    if (!c) throw Error('Type inconnu');
    return (
      'SELECT osm_type,osm_id,tags,ST_PointOnSurface(geom) AS geom FROM postpass_pointpolygon WHERE geom && ST_MakeEnvelope(' +
      b.map(x => x.toFixed(5)).join(',') +
      ',4326) AND (' +
      c.sql +
      ') LIMIT 300'
    );
  }
  // Réponse Postpass (GeoJSON) → lieux dans le cercle, du plus proche au plus loin.
  function places(doc, center, km, cat) {
    if (!Array.isArray(doc?.features)) throw Error('Réponse non valide');
    const c = CATS.find(x => x.id === (cat?.id || cat)),
      out = [];
    for (const f of doc.features) {
      const p = f.properties || {},
        t = typeof p.tags === 'string' ? JSON.parse(p.tags) : p.tags || {},
        g = f.geometry?.coordinates;
      if (f.geometry?.type !== 'Point' || !Array.isArray(g)) continue;
      const lon = +g[0],
        lat = +g[1];
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const d = distance(center, { lat, lon });
      if (d > km) continue;
      const street = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '),
        town = t['addr:city'] || t['addr:place'] || '';
      out.push({
        id: ({ N: 'node', W: 'way', R: 'relation' }[p.osm_type] || 'node') + '/' + p.osm_id,
        name: t.name || t.brand || t.operator || (c ? c.label : ''),
        sub: [street, town].filter(Boolean).join(', '),
        icon: c?.icon || '📍',
        lat,
        lon,
        km: d
      });
    }
    // Même lieu dessiné deux fois (point et bâtiment) : on garde le premier.
    const kept = [];
    for (const x of out.sort((a, b) => a.km - b.km))
      if (!kept.some(y => y.name === x.name && distance(x, y) < 0.05)) kept.push(x);
    return kept;
  }
  // Résultats Photon (texte libre) → dans le cercle, triés par distance.
  function within(list, center, km) {
    return list
      .map(x => ({ ...x, km: distance(center, x) }))
      .filter(x => x.km <= km)
      .sort((a, b) => a.km - b.km);
  }
  return { CATS, RADII, norm, category, parse, distance, bbox, sql, places, within };
})();
if (typeof module === 'object') module.exports = AroundData;
