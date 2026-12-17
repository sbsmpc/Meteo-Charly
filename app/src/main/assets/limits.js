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
    if (ft) m = parseFloat(ft[1].replace(',', '.')) * 0.3048 + (ft[2] ? parseFloat(ft[2].replace(',', '.')) * 0.0254 : 0);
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
  const fr = (v, d) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const meters = v => fr(v, 2) + ' m',
    tons = v => fr(v, v % 1 ? 1 : 0) + ' t';
  // Ce qui coince pour ce véhicule : [] si tout passe (ou si on ne sait pas).
  function problems(p, v) {
    const out = [];
    if (finite(v?.height) && finite(p?.maxheight) && v.height > p.maxheight)
      out.push('hauteur limitée à ' + meters(p.maxheight) + ' (ton véhicule : ' + meters(v.height) + ')');
    if (finite(v?.weight) && finite(p?.maxweight) && v.weight > p.maxweight)
      out.push('poids limité à ' + tons(p.maxweight) + ' (ton véhicule : ' + tons(v.weight) + ')');
    return out;
  }
  // Libellés courts pour les fiches : « ↧ 2,10 m max », « ⚖ 3,5 t max ».
  function labels(p) {
    const out = [];
    if (finite(p?.maxheight)) out.push('↧ ' + meters(p.maxheight) + ' max');
    if (finite(p?.maxweight)) out.push('⚖ ' + tons(p.maxweight) + ' max');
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
  return { height, weight, fromTags, problems, labels, vehicle, meters, tons };
})();
if (typeof module !== 'undefined') module.exports = CharlyLimits;
