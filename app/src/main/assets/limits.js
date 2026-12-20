'use strict';
/* 3.9 (#12, #13) : gabarit du véhicule et limites de hauteur / poids des lieux (OpenStreetMap).
   Logique pure, partagée par l'app et l'outil de récolte. Une limite inconnue n'écarte jamais un lieu ;
   un véhicule non renseigné (champ vide) n'a aucune limite. */
const CharlyLimits = (() => {
  const finite = v => typeof v === 'number' && Number.isFinite(v);
  const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
  const NONE = /^(none|no|default|unsigned|below_default|unknown)$/i;

  // « 2.1 », « 2,10 m », « 210 cm », « 6'6" », « 6 ft 6 in » → mètres (1 à 6 m), sinon null.
  function height(v) {
    if (v == null) return null;
    const s = String(v).trim();
    if (!s || NONE.test(s)) return null;
    let m;
    const ft = s.match(/^(\d+(?:[.,]\d+)?)\s*(?:'|ft|feet)\s*(?:(\d+(?:[.,]\d+)?)\s*(?:"|''|in|inch(?:es)?)?)?$/i);
    if (ft)
      m = parseFloat(ft[1].replace(',', '.')) * 0.3048 + (ft[2] ? parseFloat(ft[2].replace(',', '.')) * 0.0254 : 0);
    else {
      const x = s.match(/^(\d+(?:[.,]\d+)?)\s*(m|cm)?$/i);
      if (!x) return null;
      m = parseFloat(x[1].replace(',', '.')) / (x[2]?.toLowerCase() === 'cm' ? 100 : 1);
    }
    return m >= 1 && m <= 6 ? round(m, 2) : null;
  }
  // « 3.5 », « 3,5 t », « 7500 kg », « 12 st » (tonnes courtes) → tonnes (0,5 à 60 t), sinon null.
  function weight(v) {
    if (v == null) return null;
    const s = String(v).trim();
    if (!s || NONE.test(s)) return null;
    const x = s.match(/^(\d+(?:[.,]\d+)?)\s*(t|kg|st|lbs?)?$/i);
    if (!x) return null;
    const n = parseFloat(x[1].replace(',', '.')),
      u = (x[2] || 't').toLowerCase();
    const t = u === 'kg' ? n / 1000 : u === 'st' ? n * 0.907 : u.startsWith('lb') ? n * 0.000454 : n;
    return t >= 0.5 && t <= 60 ? round(t, 1) : null;
  }
  // Limites d'un lieu d'après ses étiquettes OSM (la plus stricte quand il y en a plusieurs).
  function fromTags(t) {
    const min = list => {
      const ok = list.filter(finite);
      return ok.length ? Math.min(...ok) : null;
    };
    return {
      maxheight: min([height(t?.maxheight), height(t?.['maxheight:physical'])]),
      maxweight: min([weight(t?.maxweight), weight(t?.maxweightrating)])
    };
  }
  /* #16 : barrières et voies limitées à moins de 60 m (jointure Postpass), pour parkings et vidanges seulement.
     near : [{ t: étiquettes OSM, d: distance en m }] (ou sa chaîne JSON). On garde la plus stricte, avec sa distance.
     Jamais bloquant : le portique ferme souvent le parking voisin, pas le lieu. */
  function nearFrom(near) {
    let list = near;
    if (typeof list === 'string')
      try {
        list = JSON.parse(list);
      } catch {
        list = null;
      }
    const out = { nearHeight: null, nearHeightAt: null, nearWeight: null, nearWeightAt: null };
    for (const b of Array.isArray(list) ? list : []) {
      const t = b?.t || {},
        d = finite(b?.d) ? Math.round(b.d) : null;
      if (d == null || d > 60) continue;
      const hh = [height(t.maxheight), height(t['maxheight:physical'])].filter(finite),
        ww = [weight(t.maxweight), weight(t.maxweightrating)].filter(finite);
      if (hh.length && (out.nearHeight == null || Math.min(...hh) < out.nearHeight))
        [out.nearHeight, out.nearHeightAt] = [Math.min(...hh), d];
      if (ww.length && (out.nearWeight == null || Math.min(...ww) < out.nearWeight))
        [out.nearWeight, out.nearWeightAt] = [Math.min(...ww), d];
    }
    return out;
  }
  // #81 : format de la langue choisie (français hors de l'app, par exemple dans les tests Node).
  const I = typeof CharlyI18n === 'object' ? CharlyI18n : require('./i18n.js'),
    t = (k, v) => I.t(k, v),
    fr = (v, d) => v.toLocaleString(I.locale, { minimumFractionDigits: d, maximumFractionDigits: d });
  const meters = v => fr(v, 2) + ' m',
    tons = v => fr(v, v % 1 ? 1 : 0) + ' t';
  // Ce qui coince pour ce véhicule : [] si tout passe (ou si on ne sait pas).
  function problems(p, v) {
    const out = [];
    if (finite(v?.height) && finite(p?.maxheight) && v.height > p.maxheight)
      out.push(t('limits.height', { max: meters(p.maxheight), mine: meters(v.height) }));
    if (finite(v?.weight) && finite(p?.maxweight) && v.weight > p.maxweight)
      out.push(t('limits.weight', { max: tons(p.maxweight), mine: tons(v.weight) }));
    return out;
  }
  // #16 : avertissements non bloquants (limite voisine plus basse que le véhicule).
  function warnings(p, v) {
    const out = [];
    if (finite(v?.height) && finite(p?.nearHeight) && v.height > p.nearHeight)
      out.push(t('limits.nearHeight', { max: meters(p.nearHeight), m: p.nearHeightAt }));
    if (finite(v?.weight) && finite(p?.nearWeight) && v.weight > p.nearWeight)
      out.push(t('limits.nearWeight', { max: tons(p.nearWeight), m: p.nearWeightAt }));
    return out;
  }
  // Libellés courts pour les fiches : « ↧ 2,10 m max », « ⚖ 3,5 t max », « portique 2,15 m à 3 m ».
  function labels(p) {
    const out = [];
    if (finite(p?.maxheight)) out.push('↧ ' + t('limits.max', { v: meters(p.maxheight) }));
    if (finite(p?.maxweight)) out.push('⚖ ' + t('limits.max', { v: tons(p.maxweight) }));
    if (finite(p?.nearHeight)) out.push(t('limits.gantry', { v: meters(p.nearHeight), m: p.nearHeightAt }));
    if (finite(p?.nearWeight)) out.push(t('limits.maxAt', { v: tons(p.nearWeight), m: p.nearWeightAt }));
    return out;
  }
  // Saisie de l'utilisateur : vide = sans limitation ; valeurs absurdes refusées (null).
  function vehicle(raw) {
    const h = raw?.height === '' || raw?.height == null ? null : Number(String(raw.height).replace(',', '.')),
      w = raw?.weight === '' || raw?.weight == null ? null : Number(String(raw.weight).replace(',', '.'));
    return {
      height: finite(h) && h >= 1 && h <= 6 ? round(h, 2) : null,
      weight: finite(w) && w >= 0.5 && w <= 60 ? round(w, 1) : null
    };
  }
  return { height, weight, fromTags, nearFrom, problems, warnings, labels, vehicle, meters, tons };
})();
if (typeof module !== 'undefined') module.exports = CharlyLimits;
