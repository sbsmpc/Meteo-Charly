'use strict';
// 3.9 : « Spots publics » — aires de camping-car, parkings autorisés aux camping-cars et aires de vidange
// d'OpenStreetMap. Partagé par l'appli (recherche en ligne, fichier intégré) et tools/build-public-spots.js,
// pour que le fichier Europe et la recherche en ligne suivent exactement les mêmes règles.
const AiresData = (() => {
  // Limites de gabarit : global dans l'app (limits.js chargé avant), module dans l'outil de récolte.
  const L = typeof CharlyLimits === 'object' ? CharlyLimits : require('./limits.js'),
    I = typeof CharlyI18n === 'object' ? CharlyI18n : require('./i18n.js');
  const KINDS = [
    { id: 'aire', icon: '🚐', color: '#26286b', category: 'Aire de camping-car' },
    { id: 'parking', icon: '🅿️', color: '#21834a', category: 'Parking' },
    { id: 'vidange', icon: '🚽', color: '#b96a11', category: 'Service' }
  ];
  // #81 : libellé dans la langue de l'app (locales : aires.kind.<id>).
  for (const k of KINDS) Object.defineProperty(k, 'label', { get: () => I.t('aires.kind.' + k.id), enumerable: true });
  const kind = id => KINDS.find(k => k.id === id);
  // Services sur place, stockés en bits dans le fichier intégré.
  const FLAGS = {
    water: 1,
    dump: 2,
    power: 4,
    toilets: 8,
    free: 16,
    paid: 32,
    customers: 64
  };
  const finite = Number.isFinite;
  const yes = v => v === 'yes' || v === 'designated';

  /* ---------- Requête Postpass (OpenStreetMap) ---------- */
  function sql(b) {
    if (!Array.isArray(b) || !b.every(finite) || b[0] >= b[2] || b[1] >= b[3]) throw Error('Zone invalide');
    const box = b.map(x => x.toFixed(4)).join(',');
    return (
      // #16 : pour les parkings et vidanges, barrières et voies limitées à moins de 60 m (jamais pour les aires dédiées :
      // le CASE n'exécute pas la sous-requête, le portique voisin y ferme presque toujours le parking des voitures).
      'SELECT s.osm_type,s.osm_id,s.tags,ST_PointOnSurface(s.geom) AS geom,' +
      " CASE WHEN s.tags->>'tourism'='caravan_site' THEN NULL ELSE (SELECT json_agg(json_build_object('t',b.tags,'d'," +
      'round(ST_Distance(s.geom::geography,b.geom::geography)))) FROM postpass_pointline b WHERE b.geom && ST_Expand(s.geom,0.0015)' +
      " AND (b.tags ? 'maxheight' OR b.tags ? 'maxheight:physical' OR b.tags ? 'maxweight')" +
      ' AND ST_DWithin(s.geom::geography,b.geom::geography,60)) END AS near' +
      ' FROM postpass_pointpolygon s WHERE s.geom && ST_MakeEnvelope(' +
      box +
      ",4326) AND (s.tags->>'tourism'='caravan_site' OR s.tags->>'amenity'='sanitary_dump_station'" +
      " OR (s.tags->>'amenity'='parking' AND s.tags->>'motorhome' IN ('yes','designated')))"
    );
  }

  /* ---------- Prix : mêmes règles que « Où dort-on ce soir ? » ---------- */
  function price(charge) {
    const m = String(charge || '').match(/(\d+(?:[.,]\d{1,2})?)\s*(?:€|eur\b|euros?\b)|€\s*(\d+(?:[.,]\d{1,2})?)/i);
    if (!m) return null;
    const v = parseFloat((m[1] || m[2]).replace(',', '.'));
    if (!finite(v)) return null;
    // Au-delà de 100 €, ce n'est pas une nuit (abonnement à l'année, coquille OSM) : payant, tarif inconnu.
    if (v > 100) return { value: v, text: null };
    const unit = /night|nuit|noche|nacht|24\s*h|day|jour|d[ií]a|tag/i.test(charge) ? '/nuit' : '';
    return { value: v, text: String(v).replace('.', ',') + ' €' + unit };
  }

  /* ---------- Lecture d'un lieu OSM ---------- */
  // tags → lieu, ou null s'il n'est pas utilisable en van (privé, désaffecté, interdit aux camping-cars…).
  function place(tags, lon, lat, id, near) {
    const t = tags || {};
    if (!finite(lat) || !finite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    if (['private', 'no'].includes(t.access) || t.disused === 'yes' || t.abandoned === 'yes') return null;
    if (t['disused:tourism'] || t['disused:amenity'] || t['was:tourism']) return null;
    let k;
    if (t.tourism === 'caravan_site') {
      if (t.motorhome === 'no') return null;
      k = 'aire';
    } else if (t.amenity === 'sanitary_dump_station') k = 'vidange';
    else if (t.amenity === 'parking' && yes(t.motorhome)) k = 'parking';
    else return null;
    const p = price(t.charge);
    const free = t.fee === 'no' || (p && p.value === 0),
      paid = !free && (t.fee === 'yes' || t.fee === 'donation' || !!p);
    let flags = 0;
    if (k === 'vidange' || yes(t.sanitary_dump_station) || t.sanitary_dump_station === 'customers') flags |= FLAGS.dump;
    if (yes(t.drinking_water) || yes(t.water_point) || (k === 'vidange' && yes(t.water_point))) flags |= FLAGS.water;
    if (t.power_supply && t.power_supply !== 'no') flags |= FLAGS.power;
    if (yes(t.toilets) || t['toilets:disposal'] === 'chemical') flags |= FLAGS.toilets;
    if (free) flags |= FLAGS.free;
    if (paid) flags |= FLAGS.paid;
    if (t.access === 'customers') flags |= FLAGS.customers;
    const name = String(t.name || t['name:fr'] || t.ref || '')
      .trim()
      .slice(0, 120);
    return {
      id: String(id),
      lat: Math.round(lat * 1e5) / 1e5,
      lon: Math.round(lon * 1e5) / 1e5,
      kind: k,
      name: name || kind(k).label,
      named: !!name,
      flags,
      price: free ? null : p ? p.text : null,
      ...L.fromTags(t), // 3.9 (#12) : maxheight (m), maxweight (t), null si inconnus
      ...(k === 'aire' ? L.nearFrom(null) : L.nearFrom(near)) // #16 : limites voisines, informatives
    };
  }
  function parse(doc) {
    const out = [];
    for (const f of doc?.features || []) {
      const c = f?.geometry?.coordinates,
        pr = f?.properties || {};
      if (!Array.isArray(c)) continue;
      const p = place(pr.tags, c[0], c[1], (pr.osm_type || 'N') + pr.osm_id, pr.near);
      if (p) out.push(p);
    }
    return out;
  }

  /* ---------- Fichier intégré (format compact) ---------- */
  // Une ligne par lieu : [id, lat, lon, type, nom ('' = nom générique), services, prix ('' = inconnu)].
  const KIND_CODE = { aire: 0, parking: 1, vidange: 2 };
  function pack(list) {
    // Colonnes facultatives : 7-8 hauteur et poids maximum (3.9), 9-12 limites voisines et leur distance (#16).
    // Les colonnes vides en fin de ligne sont omises.
    const EXTRA = ['maxheight', 'maxweight', 'nearHeight', 'nearHeightAt', 'nearWeight', 'nearWeightAt'];
    return list.map(p => {
      const r = [p.id, p.lat, p.lon, KIND_CODE[p.kind], p.named ? p.name : '', p.flags, p.price || ''],
        extra = EXTRA.map(k => (finite(p[k]) ? p[k] : ''));
      while (extra.length && extra[extra.length - 1] === '') extra.pop();
      return r.concat(extra);
    });
  }
  function unpack(rows) {
    const out = [];
    for (const r of Array.isArray(rows) ? rows : []) {
      if (!Array.isArray(r) || !finite(r[1]) || !finite(r[2])) continue;
      const k = KINDS[r[3]];
      if (!k) continue;
      out.push({
        id: String(r[0]),
        lat: r[1],
        lon: r[2],
        kind: k.id,
        name: r[4] || k.label,
        named: !!r[4],
        flags: r[5] | 0,
        price: r[6] || null,
        maxheight: finite(r[7]) ? r[7] : null,
        maxweight: finite(r[8]) ? r[8] : null,
        nearHeight: finite(r[9]) ? r[9] : null,
        nearHeightAt: finite(r[10]) ? r[10] : null,
        nearWeight: finite(r[11]) ? r[11] : null,
        nearWeightAt: finite(r[12]) ? r[12] : null
      });
    }
    return out;
  }
  // Doublons : même objet OSM, ou deux lieux du même type à moins de 30 m (nœud + contour d'une même aire).
  function dedupe(list) {
    const seen = new Set(),
      cells = new Map(),
      out = [];
    for (const p of list) {
      if (seen.has(p.id)) continue;
      const cell = p.kind + ':' + Math.round(p.lat * 1000) + ':' + Math.round(p.lon * 1000),
        near = (cells.get(cell) || []).some(q => distance(p, q) < 0.03);
      if (near) continue;
      seen.add(p.id);
      cells.set(cell, [...(cells.get(cell) || []), p]);
      out.push(p);
    }
    return out;
  }
  // Recherche en ligne plus récente que le fichier intégré : dans la zone cherchée, elle remplace le fichier.
  function merge(bundled, fresh, box) {
    const inBox = p => p.lon >= box[0] && p.lon <= box[2] && p.lat >= box[1] && p.lat <= box[3];
    return dedupe([...fresh, ...bundled.filter(p => !inBox(p))]);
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
  const has = (p, flag) => (p.flags & FLAGS[flag]) !== 0;
  // Résumé court : « Gratuit · eau · vidange », « 12 €/nuit · électricité »…
  function facts(p) {
    const out = [];
    if (has(p, 'free')) out.push(I.t('ui.waterFree'));
    else if (p.price) out.push(p.price);
    else if (has(p, 'paid')) out.push(I.t('aires.paid'));
    if (has(p, 'water')) out.push(I.t('move.fact.water'));
    if (has(p, 'dump') && p.kind !== 'vidange') out.push(I.t('move.fact.dump'));
    if (has(p, 'power')) out.push(I.t('aires.power'));
    if (has(p, 'toilets')) out.push(I.t('aires.toilets'));
    if (has(p, 'customers')) out.push(I.t('aires.customers'));
    return out.concat(L.labels(p));
  }
  return { KINDS, FLAGS, kind, sql, price, place, parse, pack, unpack, dedupe, merge, distance, has, facts };
})();
if (typeof module !== 'undefined') module.exports = AiresData;
